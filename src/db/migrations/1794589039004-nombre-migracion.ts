import { MigrationInterface, QueryRunner } from "typeorm";

export class NombreMigracion1794589039004 implements MigrationInterface {
    name = 'NombreMigracion1794589039004'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "users" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying(160), "password_hash" character varying NOT NULL, "roles" text array NOT NULL DEFAULT '{customer}', "view_permissions" text array NOT NULL DEFAULT '{}', "is_active" boolean NOT NULL DEFAULT true, "refresh_token_hash" character varying, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_97672ac88f789774dd47f7c8be" ON "users" ("email") `);
        await queryRunner.query(`CREATE TABLE "user_profiles" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "first_name" character varying(120), "last_name" character varying(120), "birthdate" date, "phone" character varying(40), "user_name" character varying(200), "gender" character varying(16), "avatar_url" character varying(512), "metadata" jsonb, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "employee_number" character varying(16), "external_employee_number" character varying(50), "activity_linked" boolean NOT NULL DEFAULT false, "use_external_ar" boolean NOT NULL DEFAULT false, "dev_activity_bot" boolean NOT NULL DEFAULT false, "devtools_enabled" boolean NOT NULL DEFAULT false, "user_id" uuid, CONSTRAINT "REL_6ca9503d77ae39b4b5a6cc3ba8" UNIQUE ("user_id"), CONSTRAINT "PK_1ec6662219f4605723f1e41b6cb" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_d6f3bde760ae6b813887921b29" ON "user_profiles" ("user_name") WHERE user_name IS NOT NULL`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_user_profiles_employee_number" ON "user_profiles" ("employee_number") WHERE employee_number IS NOT NULL`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_user_profiles_external_employee_number" ON "user_profiles" ("external_employee_number") WHERE external_employee_number IS NOT NULL`);
        await queryRunner.query(`CREATE TABLE "auth_sessions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "client" character varying(20) NOT NULL DEFAULT 'electron', "device_id" character varying(60) NOT NULL, "label" character varying(120), "refresh_token_hash" character varying, "prev_refresh_token_hash" character varying, "prev_rotated_at" TIMESTAMP WITH TIME ZONE, "last_used_at" TIMESTAMP WITH TIME ZONE, "revoked_at" TIMESTAMP WITH TIME ZONE, "is_active" boolean NOT NULL DEFAULT true, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_641507381f32580e8479efc36cd" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "IDX_78d4fd32e661034f6786222537" ON "auth_sessions" ("user_id", "client") `);
        await queryRunner.query(`CREATE TABLE "schedule_events" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "type" character varying(16) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'approved', "start_date" date NOT NULL, "end_date" date NOT NULL, "start_time" TIME, "end_time" TIME, "justified" boolean, "reason" character varying(500), "created_by" uuid, "updated_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_c14624cf0aa0f238ace86e789aa" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_schedule_events_user_dates" ON "schedule_events" ("user_id", "start_date", "end_date") `);
        await queryRunner.query(`CREATE TABLE "schedule_event_revisions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "event_id" uuid NOT NULL, "user_id" uuid NOT NULL, "action" character varying(16) NOT NULL, "snapshot" jsonb NOT NULL, "changed_by" uuid, "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_e49f347cf19cfcac7cd6e6bc07a" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_schedule_event_revisions_user_changed_at" ON "schedule_event_revisions" ("user_id", "changed_at") `);
        await queryRunner.query(`CREATE TABLE "app_settings" ("key" character varying(100) NOT NULL, "value" jsonb NOT NULL, "updated_by" uuid, "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_975c2db59c65c05fd9c6b63a2ab" PRIMARY KEY ("key"))`);
        await queryRunner.query(`CREATE TABLE "employee_schedule_revisions" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "schedule_id" uuid NOT NULL, "user_id" uuid NOT NULL, "action" character varying(16) NOT NULL, "snapshot" jsonb NOT NULL, "changed_by" uuid, "changed_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_24d8cc4916b601921bd2ab3f251" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_employee_schedule_revisions_user_changed_at" ON "employee_schedule_revisions" ("user_id", "changed_at") `);
        await queryRunner.query(`CREATE TABLE "employee_schedules" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "user_id" uuid NOT NULL, "type" character varying(16) NOT NULL, "valid_from" date NOT NULL, "valid_to" date, "notes" character varying(500), "created_by" uuid, "updated_by" uuid, "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_a82f7aa2134e860b889d1cf78b3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_employee_schedules_user_valid_from" ON "employee_schedules" ("user_id", "valid_from") `);
        await queryRunner.query(`CREATE TABLE "employee_schedule_days" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "schedule_id" uuid NOT NULL, "weekday" smallint NOT NULL, "date" date, "start_time" TIME NOT NULL, "end_time" TIME NOT NULL, "lunch_start" TIME, "lunch_end" TIME, CONSTRAINT "PK_8a71a57bee1b281431fb2877b55" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_employee_schedule_days_schedule_date" ON "employee_schedule_days" ("schedule_id", "date") WHERE "date" IS NOT NULL`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_employee_schedule_days_schedule_weekday" ON "employee_schedule_days" ("schedule_id", "weekday") WHERE "date" IS NULL`);
        await queryRunner.query(`CREATE TABLE "handshake_captures" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "target_user_id" uuid NOT NULL, "target_device_id" character varying(60), "requested_by" uuid NOT NULL, "employee_number" character varying(50), "status" character varying(20) NOT NULL DEFAULT 'pending', "requested_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "responded_at" TIMESTAMP WITH TIME ZONE, "image_key" text, "thumb_key" text, "activity" jsonb, "error" text, CONSTRAINT "PK_03b1f895c8bb6ae8f1dda219cb5" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_93ce0751489ecb3734b4a490fb" ON "handshake_captures" ("target_user_id", "requested_at") `);
        await queryRunner.query(`ALTER TABLE "user_profiles" ADD CONSTRAINT "FK_6ca9503d77ae39b4b5a6cc3ba88" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "auth_sessions" ADD CONSTRAINT "FK_50ccaa6440288a06f0ba693ccc6" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE NO ACTION ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "schedule_events" ADD CONSTRAINT "FK_305e4a6fc729677b4c47c6b1cad" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "schedule_event_revisions" ADD CONSTRAINT "FK_493287daf13acc86da4c77e809b" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "employee_schedule_revisions" ADD CONSTRAINT "FK_a1eb8f3537e4152088f815028a2" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "employee_schedules" ADD CONSTRAINT "FK_bea53ad2cf486a2205af170a918" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "employee_schedule_days" ADD CONSTRAINT "FK_3315e5fd29dad500773d4400855" FOREIGN KEY ("schedule_id") REFERENCES "employee_schedules"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "employee_schedule_days" DROP CONSTRAINT "FK_3315e5fd29dad500773d4400855"`);
        await queryRunner.query(`ALTER TABLE "employee_schedules" DROP CONSTRAINT "FK_bea53ad2cf486a2205af170a918"`);
        await queryRunner.query(`ALTER TABLE "employee_schedule_revisions" DROP CONSTRAINT "FK_a1eb8f3537e4152088f815028a2"`);
        await queryRunner.query(`ALTER TABLE "schedule_event_revisions" DROP CONSTRAINT "FK_493287daf13acc86da4c77e809b"`);
        await queryRunner.query(`ALTER TABLE "schedule_events" DROP CONSTRAINT "FK_305e4a6fc729677b4c47c6b1cad"`);
        await queryRunner.query(`ALTER TABLE "auth_sessions" DROP CONSTRAINT "FK_50ccaa6440288a06f0ba693ccc6"`);
        await queryRunner.query(`ALTER TABLE "user_profiles" DROP CONSTRAINT "FK_6ca9503d77ae39b4b5a6cc3ba88"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_93ce0751489ecb3734b4a490fb"`);
        await queryRunner.query(`DROP TABLE "handshake_captures"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_employee_schedule_days_schedule_weekday"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_employee_schedule_days_schedule_date"`);
        await queryRunner.query(`DROP TABLE "employee_schedule_days"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_employee_schedules_user_valid_from"`);
        await queryRunner.query(`DROP TABLE "employee_schedules"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_employee_schedule_revisions_user_changed_at"`);
        await queryRunner.query(`DROP TABLE "employee_schedule_revisions"`);
        await queryRunner.query(`DROP TABLE "app_settings"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_schedule_event_revisions_user_changed_at"`);
        await queryRunner.query(`DROP TABLE "schedule_event_revisions"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_schedule_events_user_dates"`);
        await queryRunner.query(`DROP TABLE "schedule_events"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78d4fd32e661034f6786222537"`);
        await queryRunner.query(`DROP TABLE "auth_sessions"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_user_profiles_external_employee_number"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_user_profiles_employee_number"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d6f3bde760ae6b813887921b29"`);
        await queryRunner.query(`DROP TABLE "user_profiles"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_97672ac88f789774dd47f7c8be"`);
        await queryRunner.query(`DROP TABLE "users"`);
    }

}
