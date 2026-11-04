import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  ScheduleEventStatus,
  ScheduleEventType,
} from '../entities/schedule-event.entity';
import { MAX_REASON_LENGTH } from '../schedule-event-rules';
import { ISO_DATE, TIME_24H } from './schedule.dto';

const TIME_MESSAGE = 'must be a time in HH:mm (24h) format';
const DATE_MESSAGE = 'must be a date in YYYY-MM-DD format';

export class CreateScheduleEventDto {
  @ApiProperty({ enum: ScheduleEventType })
  @IsEnum(ScheduleEventType)
  type: ScheduleEventType;

  @ApiProperty({ example: '2026-12-22' })
  @Matches(ISO_DATE, { message: `startDate ${DATE_MESSAGE}` })
  startDate: string;

  @ApiPropertyOptional({
    example: '2026-12-26',
    nullable: true,
    description: 'Inclusive. Si se omite, es igual a startDate.',
  })
  @IsOptional()
  @Matches(ISO_DATE, { message: `endDate ${DATE_MESSAGE}` })
  endDate?: string | null;

  @ApiPropertyOptional({
    example: '14:00',
    nullable: true,
    description:
      'Solo time_off / absence parciales y overtime (obligatorio en overtime). Un solo día.',
  })
  @IsOptional()
  @Matches(TIME_24H, { message: `startTime ${TIME_MESSAGE}` })
  startTime?: string | null;

  @ApiPropertyOptional({ example: '18:00', nullable: true })
  @IsOptional()
  @Matches(TIME_24H, { message: `endTime ${TIME_MESSAGE}` })
  endTime?: string | null;

  @ApiPropertyOptional({
    enum: ScheduleEventStatus,
    default: ScheduleEventStatus.APPROVED,
    description: 'Solo time_off admite pending / rejected.',
  })
  @IsOptional()
  @IsEnum(ScheduleEventStatus)
  status?: ScheduleEventStatus;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Solo absence (default false).',
  })
  @IsOptional()
  @IsBoolean()
  justified?: boolean | null;

  @ApiPropertyOptional({ maxLength: MAX_REASON_LENGTH, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_REASON_LENGTH)
  reason?: string | null;
}

/**
 * Los campos omitidos no cambian; `null` en startTime/endTime/reason los borra.
 * Se puede cambiar el tipo (p. ej. reclasificar una falta como permiso).
 */
export class UpdateScheduleEventDto {
  @ApiPropertyOptional({ enum: ScheduleEventType })
  @IsOptional()
  @IsEnum(ScheduleEventType)
  type?: ScheduleEventType;

  @ApiPropertyOptional({ example: '2026-12-22' })
  @IsOptional()
  @Matches(ISO_DATE, { message: `startDate ${DATE_MESSAGE}` })
  startDate?: string;

  @ApiPropertyOptional({ example: '2026-12-26' })
  @IsOptional()
  @Matches(ISO_DATE, { message: `endDate ${DATE_MESSAGE}` })
  endDate?: string;

  @ApiPropertyOptional({ example: '14:00', nullable: true })
  @IsOptional()
  @Matches(TIME_24H, { message: `startTime ${TIME_MESSAGE}` })
  startTime?: string | null;

  @ApiPropertyOptional({ example: '18:00', nullable: true })
  @IsOptional()
  @Matches(TIME_24H, { message: `endTime ${TIME_MESSAGE}` })
  endTime?: string | null;

  @ApiPropertyOptional({ enum: ScheduleEventStatus })
  @IsOptional()
  @IsEnum(ScheduleEventStatus)
  status?: ScheduleEventStatus;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @IsBoolean()
  justified?: boolean | null;

  @ApiPropertyOptional({ maxLength: MAX_REASON_LENGTH, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_REASON_LENGTH)
  reason?: string | null;
}

export class ListScheduleEventsQueryDto {
  @ApiPropertyOptional({ example: '2026-11-01' })
  @IsOptional()
  @Matches(ISO_DATE, { message: `from ${DATE_MESSAGE}` })
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @Matches(ISO_DATE, { message: `to ${DATE_MESSAGE}` })
  to?: string;

  @ApiPropertyOptional({ enum: ScheduleEventType })
  @IsOptional()
  @IsEnum(ScheduleEventType)
  type?: ScheduleEventType;
}

export class ScheduleEventHistoryQueryDto {
  @ApiPropertyOptional({ example: 100, description: 'Máximo 200' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ description: 'Filtra por un evento concreto' })
  @IsOptional()
  @IsUUID()
  eventId?: string;
}

export class MasterScheduleQueryDto {
  @ApiProperty({ example: '2026-11-02' })
  @Matches(ISO_DATE, { message: `from ${DATE_MESSAGE}` })
  from: string;

  @ApiProperty({ example: '2026-11-08', description: 'Inclusive; máx. 42 días' })
  @Matches(ISO_DATE, { message: `to ${DATE_MESSAGE}` })
  to: string;

  @ApiPropertyOptional({ description: 'Nombre, correo o número de empleado' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}
