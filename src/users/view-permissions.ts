import { Role } from './entities/user.entity';

/**
 * Catálogo ÚNICO de vistas del front que se pueden otorgar por usuario.
 *
 * Las claves son contrato con el front (`meta.view` de cada ruta y menú) y con el backend NIO
 * (`@RequireView`). Si se agrega una vista, se agrega aquí y en esos dos lugares.
 *
 * La vista de administración de permisos NO está en el catálogo a propósito: solo la usa
 * super_admin y no se puede delegar.
 */
export const VIEW_KEYS = [
  'activity-report',
  'external-activity-report',
  'screenshots',
  'live-staff-activity',
  'admin-dashboard',
  'users',
  'master-schedule',
  'settings',
] as const;

export type ViewKey = (typeof VIEW_KEYS)[number];

export function isViewKey(value: unknown): value is ViewKey {
  return typeof value === 'string' && (VIEW_KEYS as readonly string[]).includes(value);
}

/** Quita duplicados y conserva el orden del catálogo (resultado estable y comparable). */
export function normalizeViewPermissions(input: readonly string[]): ViewKey[] {
  const wanted = new Set(input);
  return VIEW_KEYS.filter((key) => wanted.has(key));
}

/**
 * Vistas con las que nace un usuario nuevo. Es el mismo criterio con el que la migración
 * 1790000000008 sembró a los usuarios existentes, para que nada cambie de golpe:
 * admin/super_admin ven todo; employee solo el Activity Report; el resto, nada.
 */
export function defaultViewsForRoles(roles: readonly string[]): ViewKey[] {
  if (roles.includes(Role.SUPER_ADMIN) || roles.includes(Role.ADMIN)) {
    return [...VIEW_KEYS];
  }
  if (roles.includes(Role.EMPLOYEE)) return ['activity-report'];
  return [];
}
