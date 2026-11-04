import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../auth/decorators/roles.decorator';
import { Role } from './entities/user.entity';
import { UsersController } from './users.controller';
import {
  VIEW_KEYS,
  defaultViewsForRoles,
  isViewKey,
  normalizeViewPermissions,
} from './view-permissions';

describe('view-permissions', () => {
  it('isViewKey solo acepta claves del catálogo', () => {
    expect(isViewKey('screenshots')).toBe(true);
    expect(isViewKey('permissions')).toBe(false); // no delegable
    expect(isViewKey(undefined)).toBe(false);
  });

  it('normalizeViewPermissions quita duplicados, descarta desconocidas y ordena como el catálogo', () => {
    expect(
      normalizeViewPermissions(['users', 'activity-report', 'users', 'nope']),
    ).toEqual(['activity-report', 'users']);
  });

  it('defaultViewsForRoles replica el acceso previo por rol', () => {
    expect(defaultViewsForRoles([Role.SUPER_ADMIN])).toEqual([...VIEW_KEYS]);
    expect(defaultViewsForRoles([Role.ADMIN])).toEqual([...VIEW_KEYS]);
    expect(defaultViewsForRoles([Role.EMPLOYEE])).toEqual(['activity-report']);
    expect(defaultViewsForRoles([Role.CUSTOMER])).toEqual([]);
  });

  it('PUT :id/view-permissions queda restringido a super_admin', () => {
    const roles = new Reflector().get<Role[]>(
      ROLES_KEY,
      UsersController.prototype.setViewPermissions,
    );
    expect(roles).toEqual([Role.SUPER_ADMIN]);
  });
});
