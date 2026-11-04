import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { User } from '../users/entities/user.entity';
import {
  CreateScheduleEventDto,
  ListScheduleEventsQueryDto,
  UpdateScheduleEventDto,
} from './dto/schedule-event.dto';
import {
  ScheduleEventRevision,
  ScheduleEventRevisionAction,
} from './entities/schedule-event-revision.entity';
import {
  ScheduleEvent,
  ScheduleEventType,
} from './entities/schedule-event.entity';
import { isIsoDate } from './schedule-dates.util';
import {
  eventsConflict,
  normalizeEvent,
  NormalizedEvent,
} from './schedule-event-rules';

const DEFAULT_HISTORY_LIMIT = 100;

export interface ScheduleEventRevisionView {
  id: string;
  eventId: string;
  action: ScheduleEventRevisionAction;
  snapshot: Record<string, unknown>;
  changedBy: string | null;
  changedByName: string | null;
  changedAt: Date;
}

@Injectable()
export class ScheduleEventsService {
  private readonly logger = new Logger(ScheduleEventsService.name);

  constructor(
    @InjectRepository(ScheduleEvent)
    private readonly events: Repository<ScheduleEvent>,
    @InjectRepository(ScheduleEventRevision)
    private readonly revisions: Repository<ScheduleEventRevision>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly dataSource: DataSource,
  ) {}

  // ───────────────────────────── Lecturas ─────────────────────────────

  async list(
    userId: string,
    query: ListScheduleEventsQueryDto = {},
  ): Promise<ScheduleEvent[]> {
    await this.assertUserExists(userId);

    // Un 2026-02-30 pasa el patrón del DTO pero Postgres lo rechazaría con un 500.
    for (const [field, value] of [
      ['from', query.from],
      ['to', query.to],
    ] as const) {
      if (value && !isIsoDate(value)) {
        throw new BadRequestException(`${field} must be a valid date (YYYY-MM-DD)`);
      }
    }

    const qb = this.events
      .createQueryBuilder('e')
      .where('e.userId = :userId', { userId });
    if (query.type) qb.andWhere('e.type = :type', { type: query.type });
    // Eventos cuyas fechas tocan el rango pedido.
    if (query.from) qb.andWhere('e.endDate >= :from', { from: query.from });
    if (query.to) qb.andWhere('e.startDate <= :to', { to: query.to });

    return qb.orderBy('e.startDate', 'DESC').addOrderBy('e.startTime', 'ASC').getMany();
  }

  async history(
    userId: string,
    options: { limit?: number; eventId?: string } = {},
  ): Promise<ScheduleEventRevisionView[]> {
    await this.assertUserExists(userId);

    const rows = await this.revisions.find({
      where: {
        userId,
        ...(options.eventId ? { eventId: options.eventId } : {}),
      },
      order: { changedAt: 'DESC' },
      take: options.limit ?? DEFAULT_HISTORY_LIMIT,
    });

    const actorIds = [
      ...new Set(rows.map((r) => r.changedBy).filter((id): id is string => !!id)),
    ];
    const actors = actorIds.length
      ? await this.users.find({
          where: { id: In(actorIds) },
          relations: { profile: true },
        })
      : [];
    const nameById = new Map(
      actors.map((u) => [
        u.id,
        [u.profile?.firstName, u.profile?.lastName].filter(Boolean).join(' ') ||
          u.email ||
          null,
      ]),
    );

    return rows.map((r) => ({
      id: r.id,
      eventId: r.eventId,
      action: r.action,
      snapshot: r.snapshot,
      changedBy: r.changedBy,
      changedByName: r.changedBy ? (nameById.get(r.changedBy) ?? null) : null,
      changedAt: r.changedAt,
    }));
  }

  async getOne(userId: string, eventId: string): Promise<ScheduleEvent> {
    const event = await this.events.findOne({ where: { id: eventId, userId } });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  // ───────────────────────────── Escrituras ─────────────────────────────

  async create(
    userId: string,
    dto: CreateScheduleEventDto,
    actorId: string | null,
  ): Promise<ScheduleEvent> {
    const normalized = normalizeEvent(dto);

    const createdId = await this.dataSource.transaction(async (m) => {
      await this.lockUser(m, userId);
      await this.assertNoConflict(m, userId, normalized);

      const event = await m.save(
        m.create(ScheduleEvent, {
          userId,
          ...normalized,
          createdBy: actorId,
          updatedBy: actorId,
        }),
      );
      await this.recordRevision(m, event, 'created', actorId);
      return event.id;
    });

    return this.getOne(userId, createdId);
  }

  async update(
    userId: string,
    eventId: string,
    dto: UpdateScheduleEventDto,
    actorId: string | null,
  ): Promise<ScheduleEvent> {
    await this.dataSource.transaction(async (m) => {
      await this.lockUser(m, userId);
      const current = await this.loadEvent(m, userId, eventId);

      const type = dto.type ?? current.type;
      const typeChanged = type !== current.type;
      const startDate = dto.startDate ?? current.startDate;
      // Un evento de un solo día que se mueve de fecha conserva su duración de 1 día.
      const endDate =
        dto.endDate ??
        (dto.startDate && current.startDate === current.endDate
          ? dto.startDate
          : current.endDate);

      const next = normalizeEvent({
        type,
        status:
          dto.status ??
          (typeChanged && type !== ScheduleEventType.TIME_OFF
            ? undefined
            : current.status),
        startDate,
        endDate,
        startTime: dto.startTime === undefined ? current.startTime : dto.startTime,
        endTime: dto.endTime === undefined ? current.endTime : dto.endTime,
        justified:
          dto.justified === undefined
            ? type === ScheduleEventType.ABSENCE
              ? current.justified
              : null
            : dto.justified,
        reason: dto.reason === undefined ? current.reason : dto.reason,
      });

      if (!this.hasChanged(current, next)) return;

      await this.assertNoConflict(m, userId, next, current.id);
      await m.update(ScheduleEvent, { id: current.id }, { ...next, updatedBy: actorId });

      const after = await this.loadEvent(m, userId, eventId);
      await this.recordRevision(m, after, 'updated', actorId);
    });

    return this.getOne(userId, eventId);
  }

  /** Borra el evento; el rastro queda en la bitácora con su snapshot completo. */
  async remove(
    userId: string,
    eventId: string,
    actorId: string | null,
  ): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      await this.lockUser(m, userId);
      const current = await this.loadEvent(m, userId, eventId);
      await this.recordRevision(m, current, 'deleted', actorId);
      await m.delete(ScheduleEvent, { id: current.id });
    });
  }

  // ───────────────────────────── Helpers ─────────────────────────────

  private async assertUserExists(userId: string): Promise<void> {
    if (!(await this.users.exists({ where: { id: userId } }))) {
      throw new NotFoundException('User not found');
    }
  }

  /** Serializa las escrituras de eventos de un mismo usuario (anti-traslape). */
  private async lockUser(m: EntityManager, userId: string): Promise<void> {
    const user = await m.findOne(User, {
      where: { id: userId },
      select: { id: true },
      lock: { mode: 'pessimistic_write' },
    });
    if (!user) throw new NotFoundException('User not found');
  }

  private async loadEvent(
    m: EntityManager,
    userId: string,
    eventId: string,
  ): Promise<ScheduleEvent> {
    const event = await m.findOne(ScheduleEvent, {
      where: { id: eventId, userId },
    });
    if (!event) throw new NotFoundException('Event not found');
    return event;
  }

  private async assertNoConflict(
    m: EntityManager,
    userId: string,
    next: NormalizedEvent,
    excludeId?: string,
  ): Promise<void> {
    const qb = m
      .createQueryBuilder(ScheduleEvent, 'e')
      .where('e.userId = :userId', { userId })
      .andWhere('e.endDate >= :from', { from: next.startDate })
      .andWhere('e.startDate <= :to', { to: next.endDate });
    if (excludeId) qb.andWhere('e.id <> :excludeId', { excludeId });

    const candidates = await qb.orderBy('e.startDate', 'ASC').getMany();
    const conflicts = candidates.filter((e) => eventsConflict(e, next));
    if (conflicts.length === 0) return;

    const first = conflicts[0];
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      message: `Overlaps an existing ${first.type.replace('_', ' ')} (${first.startDate}${first.endDate !== first.startDate ? ` → ${first.endDate}` : ''}${first.startTime ? ` ${first.startTime}–${first.endTime}` : ''}). Edit or delete it first.`,
      conflicts: conflicts.map((e) => ({
        id: e.id,
        type: e.type,
        status: e.status,
        startDate: e.startDate,
        endDate: e.endDate,
        startTime: e.startTime,
        endTime: e.endTime,
      })),
    });
  }

  private hasChanged(current: ScheduleEvent, next: NormalizedEvent): boolean {
    return (
      current.type !== next.type ||
      current.status !== next.status ||
      current.startDate !== next.startDate ||
      current.endDate !== next.endDate ||
      current.startTime !== next.startTime ||
      current.endTime !== next.endTime ||
      current.justified !== next.justified ||
      current.reason !== next.reason
    );
  }

  private async recordRevision(
    m: EntityManager,
    event: ScheduleEvent,
    action: ScheduleEventRevisionAction,
    actorId: string | null,
  ): Promise<void> {
    await m.save(
      m.create(ScheduleEventRevision, {
        eventId: event.id,
        userId: event.userId,
        action,
        changedBy: actorId,
        snapshot: {
          id: event.id,
          type: event.type,
          status: event.status,
          startDate: event.startDate,
          endDate: event.endDate,
          startTime: event.startTime,
          endTime: event.endTime,
          justified: event.justified,
          reason: event.reason,
        },
      }),
    );
    this.logger.log(
      `schedule event ${action}: event=${event.id} user=${event.userId} type=${event.type} by=${actorId ?? 'system'}`,
    );
  }
}
