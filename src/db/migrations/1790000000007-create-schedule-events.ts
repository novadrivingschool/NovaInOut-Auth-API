import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Master Schedule: eventos de calendario por usuario que se superponen al
 * horario base (employee_schedules).
 *
 *  - schedule_events: vacation | day_off | time_off | overtime | absence.
 *    Un evento cubre un rango de fechas (end_date inclusive). Con horas
 *    (start_time/end_time) es parcial y debe ser de un solo día. Solo
 *    `time_off` admite status distinto de 'approved' (solicitud pendiente o
 *    rechazada); `justified` aplica únicamente a 'absence'.
 *  - schedule_event_revisions: bitácora de auditoría (sin FK a event_id para
 *    que el rastro de un evento borrado sobreviva).
 *
 * Los traslapes entre eventos de un mismo usuario los previene el servicio
 * dentro de una transacción con bloqueo del usuario (igual que employee_schedules).
 */
export class CreateScheduleEvents1790000000007 implements MigrationInterface {
  name = 'CreateScheduleEvents1790000000007';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "schedule_events" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "user_id" uuid NOT NULL,
        "type" character varying(16) NOT NULL,
        "status" character varying(16) NOT NULL DEFAULT 'approved',
        "start_date" date NOT NULL,
        "end_date" date NOT NULL,
        "start_time" time,
        "end_time" time,
        "justified" boolean,
        "reason" character varying(500),
        "created_by" uuid,
        "updated_by" uuid,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_schedule_events" PRIMARY KEY ("id"),
        CONSTRAINT "FK_schedule_events_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_schedule_events_type"
          CHECK ("type" IN ('vacation', 'day_off', 'time_off', 'overtime', 'absence')),
        CONSTRAINT "CHK_schedule_events_status"
          CHECK ("status" IN ('pending', 'approved', 'rejected')),
        CONSTRAINT "CHK_schedule_events_status_time_off"
          CHECK ("type" = 'time_off' OR "status" = 'approved'),
        CONSTRAINT "CHK_schedule_events_range"
          CHECK ("end_date" >= "start_date"),
        CONSTRAINT "CHK_schedule_events_times_pair"
          CHECK (("start_time" IS NULL) = ("end_time" IS NULL)),
        CONSTRAINT "CHK_schedule_events_times_order"
          CHECK ("start_time" IS NULL OR "end_time" > "start_time"),
        CONSTRAINT "CHK_schedule_events_partial_single_day"
          CHECK ("start_time" IS NULL OR "start_date" = "end_date"),
        CONSTRAINT "CHK_schedule_events_overtime_has_times"
          CHECK ("type" <> 'overtime' OR "start_time" IS NOT NULL),
        CONSTRAINT "CHK_schedule_events_full_day_types"
          CHECK ("type" NOT IN ('vacation', 'day_off') OR "start_time" IS NULL),
        CONSTRAINT "CHK_schedule_events_justified_absence"
          CHECK (("type" = 'absence') = ("justified" IS NOT NULL))
      )
    `);
    await q.query(
      `CREATE INDEX "IDX_schedule_events_user_dates" ON "schedule_events" ("user_id", "start_date", "end_date")`,
    );
    await q.query(
      `CREATE INDEX "IDX_schedule_events_dates" ON "schedule_events" ("start_date", "end_date")`,
    );

    await q.query(`
      CREATE TABLE "schedule_event_revisions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "event_id" uuid NOT NULL,
        "user_id" uuid NOT NULL,
        "action" character varying(16) NOT NULL,
        "snapshot" jsonb NOT NULL,
        "changed_by" uuid,
        "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_schedule_event_revisions" PRIMARY KEY ("id"),
        CONSTRAINT "FK_schedule_event_revisions_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "CHK_schedule_event_revisions_action"
          CHECK ("action" IN ('created', 'updated', 'deleted'))
      )
    `);
    await q.query(
      `CREATE INDEX "IDX_schedule_event_revisions_user_changed_at" ON "schedule_event_revisions" ("user_id", "changed_at")`,
    );
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "schedule_event_revisions"`);
    await q.query(`DROP TABLE IF EXISTS "schedule_events"`);
  }
}
