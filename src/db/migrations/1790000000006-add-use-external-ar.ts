import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Interruptor por usuario: usar el número de empleado EXTERNO (app de RR.HH.) en el Activity Report.
 *
 * - false (default): el AR se identifica con el employee_number del NIO (el mismo del login).
 * - true: el AR exige y valida el external_employee_number.
 *
 * Default false para TODOS (incluidos los que ya tienen número externo): usar el externo es un
 * permiso que se da de forma explícita. Idempotente.
 */
export class AddUseExternalAr1790000000006 implements MigrationInterface {
  name = 'AddUseExternalAr1790000000006';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "user_profiles" ADD COLUMN IF NOT EXISTS "use_external_ar" boolean NOT NULL DEFAULT false`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "user_profiles" DROP COLUMN IF EXISTS "use_external_ar"`,
    );
  }
}
