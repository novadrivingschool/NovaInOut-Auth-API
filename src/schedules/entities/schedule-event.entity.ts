import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { User } from '../../users/entities/user.entity';
import { TIME_HHMM } from './time-hhmm.transformer';

export enum ScheduleEventType {
  /** Vacaciones: uno o varios días completos. */
  VACATION = 'vacation',
  /** Descanso puntual (cambio de día de descanso, compensación, etc.). */
  DAY_OFF = 'day_off',
  /** Permiso para faltar: días completos o unas horas de un día. */
  TIME_OFF = 'time_off',
  /** Horas extra de un día, con hora de inicio y de fin. */
  OVERTIME = 'overtime',
  /** Falta (justificada o no): días completos o unas horas de un día. */
  ABSENCE = 'absence',
}

export enum ScheduleEventStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

/**
 * Evento de calendario de un usuario. Se superpone al horario base:
 * `vacation`, `day_off`, `time_off` y `absence` quitan tiempo trabajado;
 * `overtime` lo agrega. Todo lo captura un admin; solo `time_off` admite
 * status distinto de 'approved'.
 */
@Entity('schedule_events')
@Index('IDX_schedule_events_user_dates', ['userId', 'startDate', 'endDate'])
export class ScheduleEvent {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ApiProperty({ enum: ScheduleEventType })
  @Column({ type: 'varchar', length: 16 })
  type: ScheduleEventType;

  @ApiProperty({ enum: ScheduleEventStatus })
  @Column({ type: 'varchar', length: 16, default: ScheduleEventStatus.APPROVED })
  status: ScheduleEventStatus;

  @ApiProperty({ example: '2026-12-22' })
  @Column({ name: 'start_date', type: 'date' })
  startDate: string;

  @ApiProperty({ example: '2026-12-26', description: 'Inclusive' })
  @Column({ name: 'end_date', type: 'date' })
  endDate: string;

  @ApiPropertyOptional({ example: '14:00', nullable: true })
  @Column({
    name: 'start_time',
    type: 'time',
    nullable: true,
    transformer: TIME_HHMM,
  })
  startTime: string | null;

  @ApiPropertyOptional({ example: '18:00', nullable: true })
  @Column({
    name: 'end_time',
    type: 'time',
    nullable: true,
    transformer: TIME_HHMM,
  })
  endTime: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Solo type=absence: true si la falta está justificada.',
  })
  @Column({ type: 'boolean', nullable: true })
  justified: boolean | null;

  @ApiPropertyOptional({ nullable: true })
  @Column({ type: 'varchar', length: 500, nullable: true })
  reason: string | null;

  @Column({ name: 'created_by', type: 'uuid', nullable: true })
  createdBy: string | null;

  @Column({ name: 'updated_by', type: 'uuid', nullable: true })
  updatedBy: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
