import { createHmac, timingSafeEqual } from 'crypto';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
} from '@nestjs/common';

/**
 * Candado extra para cambiar permisos de vista: además de ser super_admin, hay que teclear una
 * contraseña que vive SOLO en la variable de entorno PERMISSIONS_UNLOCK_PASSWORD (nunca en el front
 * ni en la BD). Al validarla se emite un token firmado de corta vida, ligado al usuario; el PUT de
 * view-permissions lo exige en el header `x-permissions-unlock`.
 *
 * Sin la variable configurada falla cerrado (503). Los intentos fallidos se limitan por usuario.
 */
export const UNLOCK_HEADER = 'x-permissions-unlock';
const TTL_MS = 15 * 60_000;
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;

const fails = new Map<string, { count: number; until: number }>();

const secret = (): string => {
  const s = process.env.JWT_ACCESS_SECRET;
  if (!s) throw new ServiceUnavailableException('Server is not configured');
  return s;
};

const sign = (userId: string, exp: number): string =>
  createHmac('sha256', secret()).update(`perm-unlock.${userId}.${exp}`).digest('hex');

function safeEqual(a: string, b: string): boolean {
  const ha = createHmac('sha256', 'cmp').update(a).digest();
  const hb = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** Valida la contraseña contra el entorno y devuelve un token de desbloqueo. */
export function unlockPermissions(userId: string, password: string, now = Date.now()) {
  const expected = process.env.PERMISSIONS_UNLOCK_PASSWORD;
  if (!expected) {
    throw new ServiceUnavailableException('PERMISSIONS_UNLOCK_PASSWORD is not configured');
  }

  const state = fails.get(userId);
  if (state && state.until > now) {
    throw new HttpException('Too many attempts. Try again later.', HttpStatus.TOO_MANY_REQUESTS);
  }

  if (!safeEqual(password, expected)) {
    const count = (state?.count ?? 0) + 1;
    fails.set(userId, count >= MAX_FAILS ? { count: 0, until: now + LOCK_MS } : { count, until: 0 });
    throw new ForbiddenException('Invalid password');
  }

  fails.delete(userId);
  const exp = now + TTL_MS;
  return { token: `${exp}.${sign(userId, exp)}`, expiresAt: new Date(exp).toISOString() };
}

/** Lanza 403 con code PERMISSIONS_LOCKED si falta, es inválido o expiró. */
export function assertUnlocked(userId: string, token: string | undefined, now = Date.now()): void {
  const [expRaw, mac] = (token ?? '').split('.');
  const exp = Number(expRaw);
  const ok =
    !!mac &&
    Number.isFinite(exp) &&
    exp > now &&
    safeEqual(mac, sign(userId, exp));
  if (!ok) {
    throw new ForbiddenException({
      code: 'PERMISSIONS_LOCKED',
      message: 'Enter the permissions password to continue',
    });
  }
}
