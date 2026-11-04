import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Permisos de vista por usuario (`users.view_permissions`).
 *
 * Reemplaza la decisión "qué vistas ve" que antes salía solo del rol. Se siembra con el mismo
 * criterio que `defaultViewsForRoles()` para que a nadie le cambie el acceso al desplegar:
 *   - admin / super_admin → todas las vistas
 *   - employee            → solo activity-report
 *   - resto               → ninguna
 * Solo siembra filas que están vacías, así que es idempotente y no pisa cambios posteriores.
 */
export class AddViewPermissions1790000000008 implements MigrationInterface {
  name = 'AddViewPermissions1790000000008';

  private readonly allViews = [
    'activity-report',
    'external-activity-report',
    'screenshots',
    'live-staff-activity',
    'admin-dashboard',
    'users',
    'master-schedule',
    'settings',
  ];

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "view_permissions" text[] NOT NULL DEFAULT '{}'`,
    );

    await q.query(
      `UPDATE "users" SET "view_permissions" = $1::text[]
         WHERE cardinality("view_permissions") = 0
           AND "roles" && ARRAY['admin','super_admin']::text[]`,
      [this.allViews],
    );

    await q.query(
      `UPDATE "users" SET "view_permissions" = ARRAY['activity-report']::text[]
         WHERE cardinality("view_permissions") = 0
           AND NOT ("roles" && ARRAY['admin','super_admin']::text[])
           AND "roles" && ARRAY['employee']::text[]`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "view_permissions"`);
  }
}
