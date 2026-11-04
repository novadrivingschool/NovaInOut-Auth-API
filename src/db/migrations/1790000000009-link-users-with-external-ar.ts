import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * El AR externo (Vout) es un modo VINCULADO: use_external_ar = true implica activity_linked = true
 * (modo NIO + AR VOUT). Antes se podía guardar use_external_ar = true con activity_linked = false.
 * Esta migración vincula a esos usuarios. Idempotente. No es reversible (no se sabe cuáles estaban así).
 */
export class LinkUsersWithExternalAr1790000000009 implements MigrationInterface {
  name = 'LinkUsersWithExternalAr1790000000009';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `UPDATE "user_profiles" SET "activity_linked" = true WHERE "use_external_ar" = true AND "activity_linked" = false`,
    );
  }

  public async down(): Promise<void> {
    // Sin reversa: no hay forma de saber qué filas estaban desvinculadas antes.
  }
}
