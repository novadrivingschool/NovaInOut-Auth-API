import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role, User } from '../users/entities/user.entity';
import { MasterScheduleQueryDto } from './dto/schedule-event.dto';
import { EmployeeSchedule } from './entities/employee-schedule.entity';
import { ScheduleEvent } from './entities/schedule-event.entity';
import {
  BaseForDate,
  dateRange,
  DayKind,
  resolveDay,
} from './effective-schedule';
import {
  daysBetweenInclusive,
  isIsoDate,
  SCHEDULE_TIME_ZONE,
} from './schedule-dates.util';

/** Seis semanas: suficiente para un mes completo en la grilla. */
export const MAX_GRID_DAYS = 42;

/** Quién aparece en la grilla: personal con acceso laboral, no clientes. */
const STAFF_ROLES = [Role.EMPLOYEE, Role.ADMIN, Role.SUPER_ADMIN];

export interface MasterScheduleEventView {
  id: string;
  type: ScheduleEvent['type'];
  status: ScheduleEvent['status'];
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  justified: boolean | null;
  reason: string | null;
}

export interface MasterScheduleDayView {
  date: string;
  kind: DayKind;
  base: BaseForDate | null;
  events: MasterScheduleEventView[];
  offReason: ScheduleEvent['type'] | null;
  plannedMinutes: number;
}

export interface MasterScheduleUserView {
  userId: string;
  employeeNumber: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  days: MasterScheduleDayView[];
}

export interface MasterScheduleView {
  from: string;
  to: string;
  timeZone: string;
  users: MasterScheduleUserView[];
}

@Injectable()
export class MasterScheduleService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(EmployeeSchedule)
    private readonly schedules: Repository<EmployeeSchedule>,
    @InjectRepository(ScheduleEvent)
    private readonly events: Repository<ScheduleEvent>,
  ) {}

  /**
   * Grilla del equipo: por cada persona activa y cada fecha del rango, el
   * horario base vigente más los eventos que lo modifican, ya resueltos.
   */
  async grid(query: MasterScheduleQueryDto): Promise<MasterScheduleView> {
    const { from, to } = this.validateRange(query);

    const staff = await this.users
      .createQueryBuilder('u')
      // left: alguien activo sin fila de perfil también debe poder programarse.
      .leftJoinAndSelect('u.profile', 'p')
      .where('u.isActive = :active', { active: true })
      .andWhere('u.roles && :roles::text[]', { roles: STAFF_ROLES })
      .getMany();

    const term = query.search?.trim().toLowerCase();
    const selected = term
      ? staff.filter((u) =>
          [
            u.profile?.firstName,
            u.profile?.lastName,
            [u.profile?.firstName, u.profile?.lastName].filter(Boolean).join(' '),
            u.profile?.employee_number,
            u.email,
          ].some((value) => value?.toLowerCase().includes(term)),
        )
      : staff;

    if (selected.length === 0) {
      return { from, to, timeZone: SCHEDULE_TIME_ZONE, users: [] };
    }

    const ids = selected.map((u) => u.id);
    const [schedules, events] = await Promise.all([
      this.schedules
        .createQueryBuilder('s')
        .leftJoinAndSelect('s.days', 'd')
        .where('s.userId IN (:...ids)', { ids })
        .andWhere('(s.validTo IS NULL OR s.validTo >= :from)', { from })
        .andWhere('s.validFrom <= :to', { to })
        .getMany(),
      this.events
        .createQueryBuilder('e')
        .where('e.userId IN (:...ids)', { ids })
        .andWhere('e.endDate >= :from', { from })
        .andWhere('e.startDate <= :to', { to })
        .orderBy('e.startDate', 'ASC')
        .addOrderBy('e.startTime', 'ASC')
        .getMany(),
    ]);

    const schedulesByUser = groupBy(schedules, (s) => s.userId);
    const eventsByUser = groupBy(events, (e) => e.userId);
    const dates = dateRange(from, to);

    const users = selected
      .map((u): MasterScheduleUserView => {
        const userSchedules = schedulesByUser.get(u.id) ?? [];
        const userEvents = eventsByUser.get(u.id) ?? [];
        return {
          userId: u.id,
          employeeNumber: u.profile?.employee_number ?? null,
          firstName: u.profile?.firstName ?? null,
          lastName: u.profile?.lastName ?? null,
          email: u.email,
          days: dates.map((date) => {
            const day = resolveDay(date, userSchedules, userEvents);
            return { ...day, events: day.events.map(toEventView) };
          }),
        };
      })
      .sort(byName);

    return { from, to, timeZone: SCHEDULE_TIME_ZONE, users };
  }

  private validateRange(query: MasterScheduleQueryDto): { from: string; to: string } {
    const { from, to } = query;
    if (!isIsoDate(from) || !isIsoDate(to)) {
      throw new BadRequestException('from and to must be valid dates (YYYY-MM-DD)');
    }
    if (to < from) {
      throw new BadRequestException('to cannot be before from');
    }
    if (daysBetweenInclusive(from, to) > MAX_GRID_DAYS) {
      throw new BadRequestException(
        `The range can cover at most ${MAX_GRID_DAYS} days`,
      );
    }
    return { from, to };
  }
}

function toEventView(e: ScheduleEvent): MasterScheduleEventView {
  return {
    id: e.id,
    type: e.type,
    status: e.status,
    startDate: e.startDate,
    endDate: e.endDate,
    startTime: e.startTime,
    endTime: e.endTime,
    justified: e.justified,
    reason: e.reason,
  };
}

function groupBy<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const list = map.get(k);
    if (list) list.push(item);
    else map.set(k, [item]);
  }
  return map;
}

function byName(a: MasterScheduleUserView, b: MasterScheduleUserView): number {
  const key = (u: MasterScheduleUserView) =>
    `${u.lastName ?? ''}\u0000${u.firstName ?? ''}\u0000${u.email ?? ''}`.toLowerCase();
  return key(a).localeCompare(key(b));
}
