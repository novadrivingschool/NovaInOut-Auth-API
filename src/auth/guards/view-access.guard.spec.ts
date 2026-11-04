import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RequireView, SuperAdminAlways } from '../decorators/require-view.decorator';
import { Role } from '../../users/entities/user.entity';
import { ViewAccessGuard } from './view-access.guard';

class Dummy {
  @RequireView('master-schedule', 'users')
  gated() {}
  open() {}
  @RequireView('users')
  @SuperAdminAlways()
  manage() {}
}

const ctx = (handler: () => void, userId?: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user: userId ? { userId } : undefined }) }),
    getHandler: () => handler,
    getClass: () => Dummy,
  }) as unknown as ExecutionContext;

const build = (row: unknown) =>
  new ViewAccessGuard(new Reflector(), { findOne: jest.fn().mockResolvedValue(row) } as any);

describe('ViewAccessGuard (auth API)', () => {
  it('sin @RequireView deja pasar', async () => {
    await expect(build(null).canActivate(ctx(Dummy.prototype.open))).resolves.toBe(true);
  });

  it('pasa con alguna de las vistas requeridas', async () => {
    const g = build({ isActive: true, roles: [Role.EMPLOYEE], viewPermissions: ['users'] });
    await expect(g.canActivate(ctx(Dummy.prototype.gated, 'u'))).resolves.toBe(true);
  });

  it('prohíbe sin la vista aunque el rol sea admin', async () => {
    const g = build({ isActive: true, roles: [Role.ADMIN], viewPermissions: ['settings'] });
    await expect(g.canActivate(ctx(Dummy.prototype.gated, 'u'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('super_admin sin la vista es prohibido; con la vista pasa', async () => {
    const sin = build({ isActive: true, roles: [Role.SUPER_ADMIN], viewPermissions: [] });
    await expect(sin.canActivate(ctx(Dummy.prototype.gated, 'u'))).rejects.toBeInstanceOf(ForbiddenException);
    const con = build({ isActive: true, roles: [Role.SUPER_ADMIN], viewPermissions: ['users'] });
    await expect(con.canActivate(ctx(Dummy.prototype.gated, 'u'))).resolves.toBe(true);
  });

  it('@SuperAdminAlways deja pasar a super_admin, pero no a un admin', async () => {
    const sa = build({ isActive: true, roles: [Role.SUPER_ADMIN], viewPermissions: [] });
    await expect(sa.canActivate(ctx(Dummy.prototype.manage, 'u'))).resolves.toBe(true);
    const ad = build({ isActive: true, roles: [Role.ADMIN], viewPermissions: [] });
    await expect(ad.canActivate(ctx(Dummy.prototype.manage, 'u'))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rechaza inexistente, inactivo o sin sesión', async () => {
    await expect(build(null).canActivate(ctx(Dummy.prototype.gated, 'u'))).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(
      build({ isActive: false, roles: [Role.SUPER_ADMIN], viewPermissions: [] }).canActivate(ctx(Dummy.prototype.gated, 'u')),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(build(null).canActivate(ctx(Dummy.prototype.gated))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
