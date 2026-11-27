import { UsersExcelService } from './users-excel.service';
import { parseBulkSheet, type RawSheet } from './bulk-columns';
import { Role, User } from '../entities/user.entity';

// Generar y comprimir un .xlsx real tarda más que el timeout por defecto en equipos lentos.
jest.setTimeout(30_000);

const sheet = (headers: string[], rows: unknown[][]): RawSheet => ({
  headers,
  rows: rows.map((cells, i) => ({ row: i + 2, cells })),
});

describe('parseBulkSheet', () => {
  const H = ['email', 'firstName', 'lastName', 'phone', 'birthdate', 'gender'];

  it('alta: normaliza y NO pide contraseña, userName, roles ni isActive (los pone el servidor)', () => {
    const res = parseBulkSheet(
      'create',
      sheet(H, [['ANA@Example.com', 'Ana María', 'Lopez', '+5255', '1990-05-20', 'female']]),
      true,
    );
    expect(res.fileErrors).toEqual([]);
    const row = res.rows[0];
    expect(row.errors).toEqual([]);
    expect(row.payload).toEqual({
      row: 2,
      email: 'ana@example.com',
      profile: { firstName: 'Ana María', lastName: 'Lopez', gender: 'Female', phone: '+5255', birthdate: '1990-05-20' },
    });
  });

  it('alta: si el archivo trae columnas de edición (password, roles…) se ignoran y se avisan', () => {
    const res = parseBulkSheet(
      'create',
      sheet([...H, 'password', 'roles', 'isActive', 'userName'], [['a@x.com', 'A', 'B', '', '', '', 'x', 'super_admin', 'FALSE', 'hack']]),
      true,
    );
    expect(res.ignoredHeaders).toEqual(['password', 'roles', 'isActive', 'userName']);
    expect(res.rows[0].payload.password).toBeUndefined();
    expect(res.rows[0].payload.roles).toBeUndefined();
  });

  it('alta: reporta errores por fila (password corta, fecha, teléfono, menor de 16)', () => {
    const young = new Date();
    young.setFullYear(young.getFullYear() - 10);
    const res = parseBulkSheet(
      'create',
      sheet(H, [
        ['bad', 'A', 'B', '12ab', '2020-13-40', 'x'],
        ['', 'C', 'D', '', young.toISOString().slice(0, 10), ''],
      ]),
      true,
    );
    expect(res.rows[0].errors.join('|')).toMatch(/email.*phone.*birthdate.*gender/);
    expect(res.rows[1].errors).toEqual([expect.stringMatching(/minimum age/)]);
  });

  it('ignora filas totalmente vacías (formato de plantilla) y detecta duplicados dentro del archivo', () => {
    const res = parseBulkSheet(
      'create',
      sheet(H, [
        ['a@x.com', 'A', 'B', '', '', ''],
        ['', '', '', '', '', ''],
        ['A@x.com', 'C', 'D', '', '', ''],
      ]),
      true,
    );
    expect(res.rows).toHaveLength(2);
    expect(res.rows[1].errors).toEqual([expect.stringMatching(/email: duplicated in the file \(also on row 2\)/)]);
  });

  it('edición: un admin no ve ni acepta la columna roles (se ignora y se avisa)', () => {
    const res = parseBulkSheet(
      'update',
      sheet(['employee_number', 'phone', 'roles'], [['NIOAB123456', '55', 'super_admin']]),
      false,
    );
    expect(res.ignoredHeaders).toContain('roles');
    expect(res.rows[0].payload.roles).toBeUndefined();
  });

  it('edición: acepta password, userName, roles e isActive', () => {
    const res = parseBulkSheet(
      'update',
      sheet(['employee_number', 'password', 'userName', 'roles', 'isActive'], [['NIOAB123456', 'NewPass123', 'ana2', 'admin', 'FALSE']]),
      true,
    );
    expect(res.rows[0].errors).toEqual([]);
    expect(res.rows[0].payload).toMatchObject({ password: 'NewPass123', roles: ['admin'], isActive: false, profile: { userName: 'ana2' } });
  });

  it('edición: vacío = sin cambio, [CLEAR] = null, y exige employee_number', () => {
    const res = parseBulkSheet(
      'update',
      sheet(['employee_number', 'phone', 'gender', 'firstName'], [
        ['NIOAB123456', '[CLEAR]', '', 'Nuevo'],
        ['', '55', '', ''],
        ['NIOCD654321', '', '', ''],
      ]),
      false,
    );
    expect(res.rows[0].payload).toMatchObject({
      employee_number: 'NIOAB123456',
      profile: { phone: null, firstName: 'Nuevo' },
    });
    expect(res.rows[0].payload.profile.gender).toBeUndefined();
    expect(res.rows[1].errors).toContain('employee_number is required');
    expect(res.rows[2].errors).toContain('No values to update');
  });

  it('[CLEAR] no vale en alta', () => {
    const res = parseBulkSheet(
      'create',
      sheet(['firstName', 'lastName', 'phone'], [['A', 'B', '[CLEAR]']]),
      false,
    );
    expect(res.rows[0].errors.join()).toMatch(/only valid when editing/);
  });

  it('falta una columna obligatoria → error de archivo', () => {
    const res = parseBulkSheet('create', sheet(['email'], [['a@x.com']]), true);
    expect(res.fileErrors.join()).toMatch(/Missing required column "firstName"/);
  });
});

describe('UsersExcelService (xlsx real)', () => {
  const service = new UsersExcelService();

  it('la plantilla de alta se puede rellenar, releer y validar', async () => {
    const ExcelJS = await import('exceljs');
    const buf = await service.createTemplate(true);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as any);
    const ws = wb.getWorksheet('Users')!;
    expect(ws.getRow(1).values).toEqual(expect.arrayContaining(['email', 'firstName', 'lastName']));
    for (const absent of ['password', 'userName', 'roles', 'isActive']) {
      expect(ws.getRow(1).values).not.toContain(absent);
    }

    const headers = (ws.getRow(1).values as any[]).slice(1);
    const put = (r: number, key: string, value: unknown) => (ws.getCell(r, headers.indexOf(key) + 1).value = value as any);
    put(2, 'email', 'ana@example.com');
    put(2, 'firstName', 'Ana');
    put(2, 'lastName', 'Lopez');
    put(2, 'birthdate', new Date(Date.UTC(1990, 4, 20))); // Excel guarda fechas a medianoche UTC
    const filled = Buffer.from(await wb.xlsx.writeBuffer());

    const parsed = parseBulkSheet('create', await service.readSheet(filled), true);
    expect(parsed.fileErrors).toEqual([]);
    expect(parsed.rows).toHaveLength(1); // las ~1000 filas con formato pero vacías no cuentan
    expect(parsed.rows[0].errors).toEqual([]);
    expect(parsed.rows[0].payload.profile.birthdate).toBe('1990-05-20');
  });

  it('la plantilla de edición se precarga y sobrevive al ciclo leer → validar', async () => {
    const users = [
      {
        id: 'u1', email: 'a@x.com', roles: [Role.EMPLOYEE], isActive: true, createdAt: new Date(),
        profile: { employee_number: 'NIOAB123456', firstName: 'Ana', lastName: 'B', birthdate: '1990-05-20', gender: 'Female' },
      },
      { id: 'u2', email: 'sin@numero.com', roles: [Role.CUSTOMER], isActive: true, profile: {} },
    ] as unknown as User[];
    const buf = await service.updateTemplate(users, true);
    const parsed = parseBulkSheet('update', await service.readSheet(buf), true);
    expect(parsed.rows).toHaveLength(1); // sin employee_number no hay clave: se omite
    expect(parsed.rows[0].errors).toEqual([]);
    expect(parsed.rows[0].payload).toMatchObject({
      employee_number: 'NIOAB123456',
      email: 'a@x.com',
      roles: [Role.EMPLOYEE],
      isActive: true,
      profile: { firstName: 'Ana', birthdate: '1990-05-20', gender: 'Female' },
    });
    expect(parsed.rows[0].payload.password).toBeUndefined();
  });

  it('el reporte de usuarios y el de resultados se generan como .xlsx válidos', async () => {
    const users = [{ id: 'u1', email: '=HYPERLINK("x")', roles: [Role.ADMIN], isActive: false, createdAt: new Date(), profile: { employee_number: 'N1' } }] as unknown as User[];
    const report = await service.usersReport(users, ['Status: All']);
    expect(report.subarray(0, 2).toString()).toBe('PK');
    const results = await service.resultReport([{ row: 2, key: 'x', ok: false, error: 'boom' }]);
    expect(results.subarray(0, 2).toString()).toBe('PK');
  });

  it('rechaza archivos que no son .xlsx', async () => {
    await expect(service.readSheet(Buffer.from('not a zip'))).rejects.toThrow(/could not be read/);
  });
});
