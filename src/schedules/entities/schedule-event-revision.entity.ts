import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ApiProperty } from '@nestjs/swagger';
import { User } from '../../users/entities/user.entity';

export type ScheduleEventRevisionAction = 'created' | 'updated' | 'deleted';

/**
 * Bitácora de auditoría de eventos: una fila por alta, edición o borrado, con
 * el estado completo resultante. `event_id` no tiene FK a propósito: el rastro
 * de un evento borrado debe sobrevivir.
 */
@Entity('schedule_event_revisions')
@Index('IDX_schedule_event_revisions_user_changed_at', ['userId', 'changedAt'])
export class ScheduleEventRevision {
  @ApiProperty()
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'event_id', type: 'uuid' })
  eventId: string;

  @Column({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @ApiProperty({ enum: ['created', 'updated', 'deleted'] })
  @Column({ type: 'varchar', length: 16 })
  action: ScheduleEventRevisionAction;

  @ApiProperty({ description: 'Estado completo del evento tras la acción' })
  @Column({ type: 'jsonb' })
  snapshot: Record<string, unknown>;

  @Column({ name: 'changed_by', type: 'uuid', nullable: true })
  changedBy: string | null;

  @ApiProperty()
  @Column({
    name: 'changed_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  changedAt: Date;
}
