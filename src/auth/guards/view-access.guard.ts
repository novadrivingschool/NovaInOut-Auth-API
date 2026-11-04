import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role, User } from '../../users/entities/user.entity';
import {
  REQUIRED_VIEWS_KEY,
  SUPER_ADMIN_ALWAYS_KEY,
} from '../decorators/require-view.decorator';
import type { ViewKey } from '../../users/view-permissions';

/**
 * Autoriza por vista otorgada (`users.view_permissions`), no por rol. Se aplica DESPUÉS del
 * JwtAuthGuard global (que puebla `req.user`).
 *
 * Lee al usuario de la BD en cada request: revocar una vista o desactivar a alguien surte efecto
 * al instante, sin esperar a que expire el access token. super_admin se rige por sus vistas como
 * cualquiera (salvo `@SuperAdminAlways`). Sin `@RequireView` no restringe.
 *
 * Requiere `TypeOrmModule.forFeature([User])` en el módulo que lo usa.
 */
@Injectable()
export class ViewAccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @InjectRepository(User) private readonly users: Repository<User>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<ViewKey[] | undefined>(
      REQUIRED_VIEWS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!required?.length) return true;

    const userId = context.switchToHttp().getRequest().user?.userId as
      | string
      | undefined;
    if (!userId) throw new UnauthorizedException('User not authenticated');

    const user = await this.users.findOne({
      where: { id: userId },
      select: { id: true, isActive: true, roles: true, viewPermissions: true },
    });
    if (!user || !user.isActive) throw new UnauthorizedException('Invalid user');

    // Ser super_admin NO da vistas: se otorgan igual que a cualquiera. Solo lo marcado con
    // @SuperAdminAlways (administrar permisos) pasa por rol.
    const always = this.reflector.getAllAndOverride<boolean | undefined>(
      SUPER_ADMIN_ALWAYS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (always && user.roles?.includes(Role.SUPER_ADMIN)) return true;
    if (!required.some((view) => user.viewPermissions?.includes(view))) {
      throw new ForbiddenException('No access to this view');
    }
    return true;
  }
}
