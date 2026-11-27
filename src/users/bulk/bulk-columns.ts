// src/users/bulk/bulk-columns.ts
//
// Lógica PURA (sin exceljs) de la carga masiva de usuarios: definición de columnas,
// normalización de celdas, validación previa y armado de los payloads de la API.
// La lectura/escritura del .xlsx vive en `users-excel.service.ts`.

import { Role } from '../entities/user.entity'

export type BulkMode = 'create' | 'update'

export type BulkColumnKey =
  | 'employee_number'
  | 'email'
  | 'password'
  | 'firstName'
  | 'lastName'
  | 'phone'
  | 'birthdate'
  | 'gender'
  | 'userName'
  | 'external_employee_number'
  | 'roles'
  | 'isActive'

export interface BulkColumn {
  key: BulkColumnKey
  /** Texto de la cabecera en el .xlsx (coincide con el nombre del campo de la API). */
  header: string
  width: number
  /** Obligatoria en esos modos. */
  requiredIn: BulkMode[]
  modes: BulkMode[]
  /** Solo se ofrece (y se acepta) si quien sube es super_admin: el backend ya lo exige. */
  superAdminOnly?: boolean
  /** Texto de ayuda de la cabecera y de la hoja de instrucciones. */
  help: string
}

export const BULK_MAX_ROWS = 1000
export const BULK_BATCH_SIZE = 50
export const BULK_MAX_FILE_BYTES = 5 * 1024 * 1024
/** Marcador para borrar un valor opcional en una edición (celda vacía = "sin cambio"). */
export const CLEAR_TOKEN = '[CLEAR]'

/**
 * `gender` es varchar(16) en BD: 'Prefer not to say' (17 caracteres) la desbordaría, así que no se
 * ofrece en la plantilla. Si se amplía la columna, agregarlo aquí.
 */
export const GENDER_OPTIONS: string[] = ['Male', 'Female']
export const ROLE_OPTIONS: string[] = Object.values(Role) as string[]
const MIN_AGE_YEARS = 16

export const BULK_COLUMNS: BulkColumn[] = [
  {
    key: 'employee_number',
    header: 'employee_number',
    width: 18,
    requiredIn: ['update'],
    modes: ['update'],
    help: 'NIO employee number. It identifies the user: do not edit it.',
  },
  {
    key: 'email',
    header: 'email',
    width: 30,
    requiredIn: [],
    modes: ['create', 'update'],
    help: 'Optional. Must be unique.',
  },
  {
    key: 'password',
    header: 'password',
    width: 18,
    requiredIn: [],
    modes: ['update'],
    help: 'Optional, min 8 characters. Leave empty to keep the current one.',
  },
  {
    key: 'firstName',
    header: 'firstName',
    width: 18,
    requiredIn: ['create'],
    modes: ['create', 'update'],
    help: 'Create: required (used to generate the employee number).',
  },
  {
    key: 'lastName',
    header: 'lastName',
    width: 18,
    requiredIn: ['create'],
    modes: ['create', 'update'],
    help: 'Create: required (used to generate the employee number).',
  },
  {
    key: 'phone',
    header: 'phone',
    width: 16,
    requiredIn: [],
    modes: ['create', 'update'],
    help: 'Optional. Digits and + only, max 16 characters.',
  },
  {
    key: 'birthdate',
    header: 'birthdate',
    width: 14,
    requiredIn: [],
    modes: ['create', 'update'],
    help: `Optional. Format YYYY-MM-DD. Minimum age ${MIN_AGE_YEARS}.`,
  },
  {
    key: 'gender',
    header: 'gender',
    width: 18,
    requiredIn: [],
    modes: ['create', 'update'],
    help: `Optional. One of: ${GENDER_OPTIONS.join(', ')}.`,
  },
  {
    key: 'userName',
    header: 'userName',
    width: 18,
    requiredIn: [],
    modes: ['update'],
    help: 'Optional. Must be unique. (On create it is generated automatically.)',
  },
  {
    key: 'external_employee_number',
    header: 'external_employee_number',
    width: 26,
    requiredIn: [],
    modes: ['create', 'update'],
    help: 'Optional. HR app employee number. Unique, max 50 characters.',
  },
  {
    key: 'roles',
    header: 'roles',
    width: 22,
    requiredIn: [],
    modes: ['update'],
    superAdminOnly: true,
    help: `Super admin only. One or more of ${ROLE_OPTIONS.join(', ')} separated by commas. Empty = unchanged.`,
  },
  {
    key: 'isActive',
    header: 'isActive',
    width: 12,
    requiredIn: [],
    modes: ['update'],
    help: 'TRUE or FALSE. Empty = unchanged.',
  },
]

export function columnsFor(mode: BulkMode, isSuperAdmin: boolean): BulkColumn[] {
  return BULK_COLUMNS.filter(
    (c) => c.modes.includes(mode) && (!c.superAdminOnly || isSuperAdmin),
  )
}

/** "First Name", "first_name" y "firstName" apuntan a la misma columna. */
const normalizeHeader = (h: unknown): string =>
  String(h ?? '')
    .toLowerCase()
    .replace(/[\s_*#-]/g, '')

const HEADER_TO_KEY = new Map<string, BulkColumnKey>(
  BULK_COLUMNS.map((c) => [normalizeHeader(c.header), c.key]),
)

export interface RawSheet {
  headers: unknown[]
  rows: Array<{ row: number; cells: unknown[] }>
}

export interface BulkPreviewRow {
  /** Número de fila en el Excel (1 = cabecera). */
  row: number
  /** Texto corto para identificar la fila en pantalla. */
  key: string
  /** Payload listo para la API; solo se envía si `errors` está vacío. */
  payload: Record<string, any>
  errors: string[]
}

export interface BulkParseResult {
  rows: BulkPreviewRow[]
  /** Errores de estructura del archivo (cabeceras que faltan, demasiadas filas…). */
  fileErrors: string[]
  /** Cabeceras que no se reconocieron (se ignoran; se avisan para detectar typos). */
  ignoredHeaders: string[]
}

const EMPTY = Symbol('empty')

function cellToText(value: unknown): string | typeof EMPTY {
  if (value === null || value === undefined) return EMPTY
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return EMPTY
    // Excel guarda fechas a medianoche UTC: usar los componentes UTC evita el desfase de un día.
    const y = value.getUTCFullYear()
    const m = String(value.getUTCMonth() + 1).padStart(2, '0')
    const d = String(value.getUTCDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  if (typeof value === 'object') {
    const v = value as {
      text?: unknown
      result?: unknown
      richText?: Array<{ text?: string }>
      error?: unknown
    }
    if (Array.isArray(v.richText)) {
      return cellToText(v.richText.map((r) => r.text ?? '').join(''))
    }
    if (v.error) return String(v.error)
    if ('result' in v) return cellToText(v.result) // fórmula: se usa el valor calculado
    if (v.text !== undefined) return cellToText(v.text) // hipervínculo
    return EMPTY
  }
  const text = String(value).trim()
  return text === '' ? EMPTY : text
}

function parseBoolean(text: string): boolean | undefined {
  const t = text.toLowerCase()
  if (['true', 'yes', 'y', '1', 'active', 'si', 'sí'].includes(t)) return true
  if (['false', 'no', 'n', '0', 'inactive', 'inactivo'].includes(t)) return false
  return undefined
}

function isValidIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false
  const [y, m, d] = text.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  )
}

/**
 * Excel guarda las fechas como número de serie (días desde 1899-12-30). Si la celda llega así
 * (formato de fecha en lugar de texto) se convierte a YYYY-MM-DD; cualquier otro texto no se toca.
 */
function excelSerialToIsoDate(value: string | undefined): string | undefined {
  if (!value || !/^\d{4,6}(\.\d+)?$/.test(value)) return value;
  const serial = Math.floor(Number(value));
  if (serial < 1 || serial > 2958465) return value;
  return new Date(Date.UTC(1899, 11, 30) + serial * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function maxBirthdate(): string {
  const d = new Date()
  d.setFullYear(d.getFullYear() - MIN_AGE_YEARS)
  return d.toISOString().slice(0, 10)
}

/** Mismo criterio que el formulario de alta: primer nombre en minúsculas + inicial del apellido. */
export function buildUsername(firstName: string, lastName: string): string {
  const first = firstName.trim().split(/\s+/)[0]?.toLowerCase() ?? ''
  const initial = lastName.trim()[0]?.toUpperCase() ?? ''
  return `${first}${initial}`
}

/**
 * Convierte la hoja leída en filas validadas.
 *
 * Semántica de celdas (igual que el backend):
 *  - vacía  → "sin cambio" (no se envía)
 *  - `[CLEAR]` (solo edición, campos opcionales) → se envía `null` para borrar
 */
export function parseBulkSheet(
  mode: BulkMode,
  sheet: RawSheet,
  isSuperAdmin: boolean,
): BulkParseResult {
  const fileErrors: string[] = []
  const allowed = columnsFor(mode, isSuperAdmin)
  const allowedKeys = new Set(allowed.map((c) => c.key))

  const colIndex = new Map<BulkColumnKey, number>()
  const ignoredHeaders: string[] = []
  sheet.headers.forEach((h, i) => {
    const text = cellToText(h)
    if (text === EMPTY) return
    const key = HEADER_TO_KEY.get(normalizeHeader(text))
    if (key && allowedKeys.has(key) && !colIndex.has(key)) colIndex.set(key, i)
    else ignoredHeaders.push(String(text))
  })

  for (const col of allowed) {
    if (col.requiredIn.includes(mode) && !colIndex.has(col.key)) {
      fileErrors.push(`Missing required column "${col.header}". Download a fresh template.`)
    }
  }
  // Las plantillas traen formato hasta la fila 1001: las filas totalmente vacías no cuentan.
  const dataRows = sheet.rows.filter((r) => r.cells.some((c) => cellToText(c) !== EMPTY))
  if (dataRows.length > BULK_MAX_ROWS) {
    fileErrors.push(`The file has ${dataRows.length} rows; the maximum is ${BULK_MAX_ROWS}.`)
  }
  if (fileErrors.length) return { rows: [], fileErrors, ignoredHeaders }

  const text = (cells: unknown[], key: BulkColumnKey): string | undefined => {
    const idx = colIndex.get(key)
    if (idx === undefined) return undefined
    const t = cellToText(cells[idx])
    return t === EMPTY ? undefined : t
  }

  const maxBirth = maxBirthdate()
  const rows: BulkPreviewRow[] = []

  for (const { row, cells } of dataRows) {
    const errors: string[] = []
    const payload: Record<string, any> = { row }
    const profile: Record<string, any> = {}

    /** `[CLEAR]` solo vale en edición; devuelve true si el campo debe enviarse como null. */
    const wantsClear = (value: string | undefined, field: string): boolean => {
      if (value?.toUpperCase() !== CLEAR_TOKEN) return false
      if (mode !== 'update') errors.push(`${field}: ${CLEAR_TOKEN} is only valid when editing`)
      return mode === 'update'
    }

    const employeeNumber = text(cells, 'employee_number')
    if (mode === 'update') {
      if (!employeeNumber) errors.push('employee_number is required')
      else payload.employee_number = employeeNumber
    }

    const email = text(cells, 'email')
    if (email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('email: invalid format')
      else payload.email = email.toLowerCase()
    }

    const password = text(cells, 'password')
    if (password && password.length < 8) errors.push('password: min 8 characters')
    if (password) payload.password = password

    const firstName = text(cells, 'firstName')
    const lastName = text(cells, 'lastName')
    if (mode === 'create') {
      if (!firstName) errors.push('firstName is required')
      if (!lastName) errors.push('lastName is required')
    }
    if (firstName) profile.firstName = firstName
    if (lastName) profile.lastName = lastName

    const phone = text(cells, 'phone')
    if (wantsClear(phone, 'phone')) profile.phone = null
    else if (phone) {
      if (phone.length > 16) errors.push('phone: max 16 characters')
      else if (!/^[+0-9]*$/.test(phone)) errors.push('phone: only numbers and + allowed')
      else profile.phone = phone
    }

    const birthdate = excelSerialToIsoDate(text(cells, 'birthdate'))
    if (wantsClear(birthdate, 'birthdate')) profile.birthdate = null
    else if (birthdate) {
      if (!isValidIsoDate(birthdate)) errors.push('birthdate: use YYYY-MM-DD')
      else if (birthdate > maxBirth) errors.push(`birthdate: minimum age is ${MIN_AGE_YEARS}`)
      else profile.birthdate = birthdate
    }

    const gender = text(cells, 'gender')
    if (wantsClear(gender, 'gender')) profile.gender = null
    else if (gender) {
      const match = GENDER_OPTIONS.find((g) => g.toLowerCase() === gender.toLowerCase())
      if (!match) errors.push(`gender: must be one of ${GENDER_OPTIONS.join(', ')}`)
      else profile.gender = match
    }

    // En el alta no hay columna userName: lo genera el servidor (único) al guardar.
    const userName = text(cells, 'userName')
    if (wantsClear(userName, 'userName')) profile.userName = null
    else {
      if (userName) {
        if (userName.length > 200) errors.push('userName: max 200 characters')
        else profile.userName = userName
      }
    }

    const external = text(cells, 'external_employee_number')
    if (wantsClear(external, 'external_employee_number')) profile.external_employee_number = null
    else if (external) {
      if (external.length > 50) errors.push('external_employee_number: max 50 characters')
      else profile.external_employee_number = external
    }

    const rolesText = text(cells, 'roles')
    if (rolesText) {
      const parsed = rolesText
        .split(/[,;]/)
        .map((r) => r.trim().toLowerCase().replace(/\s+/g, '_'))
        .filter(Boolean)
      const invalid = parsed.filter((r) => !ROLE_OPTIONS.includes(r))
      if (invalid.length) errors.push(`roles: unknown ${invalid.join(', ')}`)
      else payload.roles = [...new Set(parsed)]
    }

    const activeText = text(cells, 'isActive')
    if (activeText) {
      const parsed = parseBoolean(activeText)
      if (parsed === undefined) errors.push('isActive: use TRUE or FALSE')
      else payload.isActive = parsed
    }

    if (Object.keys(profile).length) payload.profile = profile

    if (mode === 'update' && Object.keys(payload).length <= 2 && !errors.length) {
      // Solo `row` y `employee_number`: no hay nada que cambiar.
      errors.push('No values to update')
    }

    const label =
      mode === 'update'
        ? employeeNumber ?? `row ${row}`
        : [firstName, lastName].filter(Boolean).join(' ') || email || `row ${row}`

    rows.push({ row, key: label, payload, errors })
  }

  // Duplicados dentro del propio archivo: se detectan antes de enviar para no depender del orden.
  const markDuplicates = (
    label: string,
    pick: (r: BulkPreviewRow) => string | undefined,
  ): void => {
    const seen = new Map<string, number>()
    for (const r of rows) {
      const value = pick(r)?.toLowerCase()
      if (!value) continue
      const first = seen.get(value)
      if (first === undefined) seen.set(value, r.row)
      else r.errors.push(`${label}: duplicated in the file (also on row ${first})`)
    }
  }
  markDuplicates('email', (r) => r.payload.email)
  markDuplicates('userName', (r) => r.payload.profile?.userName)
  markDuplicates('external_employee_number', (r) => r.payload.profile?.external_employee_number)
  if (mode === 'update') markDuplicates('employee_number', (r) => r.payload.employee_number)

  return { rows, fileErrors, ignoredHeaders }
}
