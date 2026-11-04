import { SetMetadata } from '@nestjs/common';
import type { ViewKey } from '../../users/view-permissions';

export const REQUIRED_VIEWS_KEY = 'required_views';
export const SUPER_ADMIN_ALWAYS_KEY = 'super_admin_always';

/**
 * Deja pasar a super_admin aunque no tenga la vista. SOLO para lo que necesita para administrar
 * permisos (listar usuarios, desbloquear, guardar): así nunca se queda fuera de su propia consola.
 * No concede ninguna vista.
 */
export const SuperAdminAlways = () => SetMetadata(SUPER_ADMIN_ALWAYS_KEY, true);

/**
 * Exige que el usuario tenga ALGUNA de estas vistas (super_admin siempre pasa).
 * Un decorador en el método tiene prioridad sobre el de la clase.
 */
export const RequireView = (...views: ViewKey[]) =>
  SetMetadata(REQUIRED_VIEWS_KEY, views);
