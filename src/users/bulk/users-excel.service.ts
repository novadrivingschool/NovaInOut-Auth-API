import { BadRequestException, Injectable } from '@nestjs/common';
import type { Workbook, Worksheet } from 'exceljs';
import { User } from '../entities/user.entity';
import type { BulkRowResult } from '../dto/bulk-users.dto';
import {
  BULK_MAX_ROWS,
  CLEAR_TOKEN,
  GENDER_OPTIONS,
  ROLE_OPTIONS,
  columnsFor,
  type BulkColumn,
  type BulkColumnKey,
  type BulkMode,
  type RawSheet,
} from './bulk-columns';

type ExcelJSModule = typeof import('exceljs');

const SHEET_NAME = 'Users';
/**
 * Filas con listas desplegables y formato de texto en las plantillas. Cada celda formateada cuesta
 * tiempo de generación; pasada esta fila el archivo sigue siendo válido (solo sin desplegables).
 */
const TEMPLATE_FORMATTED_ROWS = 501;
/** Tope de filas/columnas que se recorren al leer: un archivo con formato hasta la fila 1.048.576 no debe colgar el API. */
const MAX_SCANNED_ROWS = BULK_MAX_ROWS + 1 + 4000;
const MAX_SCANNED_COLUMNS = 40;

const COLOR_REQUIRED = 'FFB42318';
const COLOR_OPTIONAL = 'FF1F3A5F';
const COLOR_KEY = 'FF6B7280';

/** Columnas cuyo contenido debe tratarse como texto (ceros a la izquierda, fechas ISO, '+34…'). */
const TEXT_COLUMNS = new Set<BulkColumnKey>([
  'employee_number',
  'password',
  'phone',
  'birthdate',
  'userName',
  'external_employee_number',
]);

/** Mismo criterio que el selector "NIO / AR clock" del front. */
function clockModeLabel(p?: {
  activity_linked?: boolean | null;
  use_external_ar?: boolean | null;
}): string {
  const linked = p?.activity_linked === true;
  const external = p?.use_external_ar === true;
  if (linked && external) return 'NIO + AR VOUT';
  if (linked) return 'NIO + AR';
  if (external) return 'NIO | AR VOUT';
  return 'NIO';
}

const pad = (n: number) => String(n).padStart(2, '0');

function formatDateTime(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Genera y lee los .xlsx de la carga masiva y de los reportes de usuarios.
 * `exceljs` se importa de forma diferida: solo se carga la primera vez que se usa.
 */
@Injectable()
export class UsersExcelService {
  private async excel(): Promise<ExcelJSModule> {
    return import('exceljs');
  }

  private async toBuffer(wb: Workbook): Promise<Buffer> {
    return Buffer.from(await wb.xlsx.writeBuffer());
  }

  private styleHeader(
    ws: Worksheet,
    columns: BulkColumn[],
    mode: BulkMode,
  ): void {
    const header = ws.getRow(1);
    header.height = 22;
    columns.forEach((col, i) => {
      const cell = header.getCell(i + 1);
      const isKey = col.key === 'employee_number';
      const required = col.requiredIn.includes(mode);
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: {
          argb: isKey ? COLOR_KEY : required ? COLOR_REQUIRED : COLOR_OPTIONAL,
        },
      };
      cell.alignment = { vertical: 'middle' };
      cell.note = col.help;
    });
  }

  private applyColumnFormats(
    ws: Worksheet,
    columns: BulkColumn[],
    lastRow: number,
  ): void {
    columns.forEach((col, i) => {
      for (let r = 2; r <= lastRow; r++) {
        const cell = ws.getCell(r, i + 1);
        if (TEXT_COLUMNS.has(col.key)) cell.numFmt = '@';
        if (col.key === 'gender') {
          cell.dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`"${GENDER_OPTIONS.join(',')}"`],
            showErrorMessage: true,
            errorTitle: 'Invalid gender',
            error: `Use one of: ${GENDER_OPTIONS.join(', ')}`,
          };
        } else if (col.key === 'isActive') {
          cell.dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: ['"TRUE,FALSE"'],
            showErrorMessage: true,
            errorTitle: 'Invalid value',
            error: 'Use TRUE or FALSE',
          };
        } else if (col.key === 'roles') {
          // Aviso y no error: se admiten varios roles separados por coma.
          cell.dataValidation = {
            type: 'list',
            allowBlank: true,
            formulae: [`"${ROLE_OPTIONS.join(',')}"`],
            showErrorMessage: true,
            errorStyle: 'warning',
            errorTitle: 'Role',
            error: `Valid roles: ${ROLE_OPTIONS.join(', ')} (several separated by commas)`,
          };
        }
      }
    });
  }

  private addInstructions(
    wb: Workbook,
    mode: BulkMode,
    columns: BulkColumn[],
  ): void {
    const ws = wb.addWorksheet('Instructions');
    ws.getColumn(1).width = 28;
    ws.getColumn(2).width = 12;
    ws.getColumn(3).width = 90;

    ws.addRow([
      mode === 'create' ? 'Bulk user creation' : 'Bulk user edit',
    ]).font = { bold: true, size: 14 };
    ws.addRow([]);

    const rules =
      mode === 'create'
        ? [
            `Fill the "${SHEET_NAME}" sheet: one user per row, starting at row 2. Do not rename the sheet or the headers.`,
            `Maximum ${BULK_MAX_ROWS} users per file.`,
            'The employee number (login ID) is generated automatically on save.',
            'Every new user gets: the default password, role "employee", status active and an automatic userName (first name + last initial). Ask them to change the password on first login.',
            'Rows are independent: a row with errors does not block the others.',
          ]
        : [
            `Edit the "${SHEET_NAME}" sheet in place. Do not rename the sheet or the headers, and do not change employee_number.`,
            'Empty cell = unchanged (the current value is kept).',
            `To erase an optional value (phone, birthdate, gender, userName, external_employee_number) type ${CLEAR_TOKEN}.`,
            'Delete a row to leave that user untouched. Users not in the file are never modified.',
            `Maximum ${BULK_MAX_ROWS} users per file.`,
          ];
    rules.forEach((r) => ws.addRow([r]));
    ws.addRow([]);
    ws.addRow([
      'Security: this file may contain passwords in plain text. Delete it after uploading and do not share it.',
    ]).font = { bold: true, color: { argb: COLOR_REQUIRED } };
    ws.addRow([]);

    ws.addRow(['Column', 'Required', 'Description']).font = { bold: true };
    columns.forEach((c) =>
      ws.addRow([c.header, c.requiredIn.includes(mode) ? 'Yes' : 'No', c.help]),
    );
  }

  /** Plantilla vacía para altas masivas. */
  async createTemplate(isSuperAdmin: boolean): Promise<Buffer> {
    const ExcelJS = await this.excel();
    const columns = columnsFor('create', isSuperAdmin);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nova In-Out';
    const ws = wb.addWorksheet(SHEET_NAME, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));
    this.styleHeader(ws, columns, 'create');
    this.applyColumnFormats(ws, columns, TEMPLATE_FORMATTED_ROWS);
    this.addInstructions(wb, 'create', columns);
    return this.toBuffer(wb);
  }

  /** Plantilla de edición precargada con los usuarios recibidos. */
  async updateTemplate(users: User[], isSuperAdmin: boolean): Promise<Buffer> {
    const ExcelJS = await this.excel();
    const columns = columnsFor('update', isSuperAdmin);
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nova In-Out';
    const ws = wb.addWorksheet(SHEET_NAME, {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width,
    }));

    const valueOf = (u: User, key: BulkColumnKey): string => {
      const p = u.profile;
      switch (key) {
        case 'employee_number':
          return p?.employee_number ?? '';
        case 'email':
          return u.email ?? '';
        case 'password':
          return '';
        case 'firstName':
          return p?.firstName ?? '';
        case 'lastName':
          return p?.lastName ?? '';
        case 'phone':
          return p?.phone ?? '';
        case 'birthdate':
          return String(p?.birthdate ?? '').slice(0, 10);
        case 'gender':
          return p?.gender ?? '';
        case 'userName':
          return p?.userName ?? '';
        case 'external_employee_number':
          return p?.external_employee_number ?? '';
        case 'roles':
          return (u.roles ?? []).join(',');
        case 'isActive':
          return u.isActive ? 'TRUE' : 'FALSE';
        default:
          return '';
      }
    };

    // Sin employee_number no hay clave para editar: esos usuarios no pueden ir en la plantilla.
    users
      .filter((u) => !!u.profile?.employee_number)
      .forEach((u) => ws.addRow(columns.map((c) => valueOf(u, c.key))));

    this.styleHeader(ws, columns, 'update');
    this.applyColumnFormats(ws, columns, Math.max(ws.rowCount, 2));
    const keyIdx = columns.findIndex((c) => c.key === 'employee_number') + 1;
    for (let r = 2; r <= ws.rowCount; r++) {
      ws.getCell(r, keyIdx).font = { color: { argb: COLOR_KEY } };
    }
    this.addInstructions(wb, 'update', columns);
    return this.toBuffer(wb);
  }

  /** Reporte de usuarios (los que devuelve el listado con los filtros aplicados). */
  async usersReport(users: User[], filterSummary: string[]): Promise<Buffer> {
    const ExcelJS = await this.excel();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nova In-Out';
    const ws = wb.addWorksheet('Users report', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    const cols: Array<{
      header: string;
      width: number;
      value: (u: User) => string;
    }> = [
      { header: 'Employee #', width: 16, value: (u) => u.profile?.employee_number ?? '' },
      { header: 'First name', width: 18, value: (u) => u.profile?.firstName ?? '' },
      { header: 'Last name', width: 18, value: (u) => u.profile?.lastName ?? '' },
      { header: 'Email', width: 30, value: (u) => u.email ?? '' },
      { header: 'Username', width: 18, value: (u) => u.profile?.userName ?? '' },
      { header: 'Phone', width: 16, value: (u) => u.profile?.phone ?? '' },
      { header: 'Birthdate', width: 12, value: (u) => String(u.profile?.birthdate ?? '').slice(0, 10) },
      { header: 'Gender', width: 16, value: (u) => u.profile?.gender ?? '' },
      { header: 'Roles', width: 22, value: (u) => (u.roles ?? []).join(', ') },
      { header: 'Status', width: 10, value: (u) => (u.isActive ? 'Active' : 'Inactive') },
      { header: 'External employee #', width: 20, value: (u) => u.profile?.external_employee_number ?? '' },
      { header: 'Clock mode', width: 16, value: (u) => clockModeLabel(u.profile) },
      { header: 'Created', width: 18, value: (u) => (u.createdAt ? formatDateTime(new Date(u.createdAt)) : '') },
    ];

    ws.columns = cols.map((c) => ({ header: c.header, width: c.width }));
    users.forEach((u) => ws.addRow(cols.map((c) => c.value(u))));

    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.height = 22;
    header.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OPTIONAL } };
      cell.alignment = { vertical: 'middle' };
    });
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    // Todo se escribe como cadena (nunca como fórmula): un valor "=1+1" no se ejecuta al abrirlo.
    for (let r = 2; r <= ws.rowCount; r++) {
      for (let c = 1; c <= cols.length; c++) ws.getCell(r, c).numFmt = '@';
    }

    const info = wb.addWorksheet('Info');
    info.getColumn(1).width = 22;
    info.getColumn(2).width = 60;
    info.addRow(['Generated', formatDateTime(new Date())]);
    info.addRow(['Users', users.length]);
    filterSummary.forEach((line) => {
      const [k, ...rest] = line.split(': ');
      info.addRow([k, rest.join(': ')]);
    });
    info.getColumn(1).font = { bold: true };

    return this.toBuffer(wb);
  }

  /** Resultado de una carga masiva, para guardar o compartir con quien corrige el archivo. */
  async resultReport(results: BulkRowResult[]): Promise<Buffer> {
    const ExcelJS = await this.excel();
    const wb = new ExcelJS.Workbook();
    wb.creator = 'Nova In-Out';
    const ws = wb.addWorksheet('Results', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });
    ws.columns = [
      { header: 'Row', width: 8 },
      { header: 'User', width: 28 },
      { header: 'Result', width: 12 },
      { header: 'Employee #', width: 18 },
      { header: 'Detail', width: 80 },
    ];
    results.forEach((r) =>
      ws.addRow([r.row, r.key, r.ok ? 'OK' : 'Failed', r.employee_number ?? '', r.error ?? '']),
    );
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLOR_OPTIONAL } };
    });
    for (let r = 2; r <= ws.rowCount; r++) {
      if (ws.getCell(r, 3).value === 'Failed') {
        ws.getRow(r).font = { color: { argb: COLOR_REQUIRED } };
      }
      for (let c = 1; c <= 5; c++) ws.getCell(r, c).numFmt = '@';
    }
    return this.toBuffer(wb);
  }

  /** Lee la hoja "Users" (o la primera) de un .xlsx subido. */
  async readSheet(buffer: Buffer): Promise<RawSheet> {
    const ExcelJS = await this.excel();
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
    } catch {
      throw new BadRequestException(
        'The file could not be read. Make sure it is a valid .xlsx workbook.',
      );
    }

    const ws =
      wb.worksheets.find(
        (s) => s.name.trim().toLowerCase() === SHEET_NAME.toLowerCase(),
      ) ?? wb.worksheets[0];
    if (!ws) throw new BadRequestException('The workbook has no sheets.');

    const colCount = Math.min(ws.columnCount, MAX_SCANNED_COLUMNS);
    const headerRow = ws.getRow(1);
    const headers: unknown[] = [];
    for (let c = 1; c <= colCount; c++) headers.push(headerRow.getCell(c).value);

    const lastRow = Math.min(ws.rowCount, MAX_SCANNED_ROWS);
    const rows: RawSheet['rows'] = [];
    for (let r = 2; r <= lastRow; r++) {
      const row = ws.getRow(r);
      const cells: unknown[] = [];
      for (let c = 1; c <= colCount; c++) cells.push(row.getCell(c).value);
      rows.push({ row: r, cells });
    }
    return { headers, rows };
  }
}
