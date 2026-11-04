import { ScheduleType } from './entities/employee-schedule.entity';
import {
  ScheduleEventStatus,
  ScheduleEventType,
} from './entities/schedule-event.entity';
import { addDays, daysBetweenInclusive, isoWeekday } from './schedule-dates.util';
import { toMinutes } from './schedule-event-rules';

export interface BaseBlock {
  startTime: string;
  endTime: string;
  lunchStart: string | null;
  lunchEnd: string | null;
}

export interface ScheduleLike {
  id: string;
  type: ScheduleType;
  validFrom: string;
  validTo: string | null;
  days: Array<
    BaseBlock & {
      weekday: number;
      date?: string | null;
    }
  >;
}

export interface EventLike {
  id: string;
  type: ScheduleEventType;
  status: ScheduleEventStatus;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
}

/**
 * work        → día laborable según el horario base, sin eventos que lo quiten.
 * rest        → hay horario vigente pero ese día no tiene bloque (descanso).
 * off         → un evento aprobado de día completo lo quita (ver `offReason`).
 * unscheduled → no hay ningún horario vigente ese día.
 */
export type DayKind = 'work' | 'rest' | 'off' | 'unscheduled';

export interface BaseForDate {
  scheduleId: string;
  scheduleType: ScheduleType;
  /** null = el horario vigente no trabaja ese día. */
  block: BaseBlock | null;
}

export interface ResolvedDay<E extends EventLike = EventLike> {
  date: string;
  kind: DayKind;
  base: BaseForDate | null;
  events: E[];
  offReason: ScheduleEventType | null;
  /** Minutos que se espera trabajar: base − lunch − horas libres + horas extra. */
  plannedMinutes: number;
}

/** Prioridad para explicar por qué el día está libre. */
const OFF_PRIORITY: ScheduleEventType[] = [
  ScheduleEventType.VACATION,
  ScheduleEventType.DAY_OFF,
  ScheduleEventType.TIME_OFF,
  ScheduleEventType.ABSENCE,
];

const OFF_TYPES = new Set<ScheduleEventType>(OFF_PRIORITY);

export function baseForDate(
  date: string,
  schedules: ScheduleLike[],
): BaseForDate | null {
  // Los horarios de un usuario no se traslapan; por seguridad gana el más reciente.
  const active = schedules
    .filter((s) => s.validFrom <= date && (s.validTo === null || s.validTo >= date))
    .sort((a, b) => (a.validFrom < b.validFrom ? 1 : -1))[0];
  if (!active) return null;

  const weekday = isoWeekday(date);
  const day =
    active.type === ScheduleType.VARIABLE
      ? active.days.find((d) => d.date === date)
      : active.days.find((d) => !d.date && d.weekday === weekday);

  return {
    scheduleId: active.id,
    scheduleType: active.type,
    block: day
      ? {
          startTime: day.startTime,
          endTime: day.endTime,
          lunchStart: day.lunchStart ?? null,
          lunchEnd: day.lunchEnd ?? null,
        }
      : null,
  };
}

const overlap = (a1: number, a2: number, b1: number, b2: number): number =>
  Math.max(0, Math.min(a2, b2) - Math.max(a1, b1));

export function resolveDay<E extends EventLike>(
  date: string,
  schedules: ScheduleLike[],
  allEvents: E[],
): ResolvedDay<E> {
  const base = baseForDate(date, schedules);
  const events = allEvents.filter((e) => e.startDate <= date && e.endDate >= date);
  const approved = events.filter((e) => e.status === ScheduleEventStatus.APPROVED);

  const fullDayOff = approved.filter(
    (e) => e.startTime === null && OFF_TYPES.has(e.type),
  );
  const offReason =
    OFF_PRIORITY.find((t) => fullDayOff.some((e) => e.type === t)) ?? null;

  const overtimeEvents = approved.filter(
    (e) => e.type === ScheduleEventType.OVERTIME && e.startTime && e.endTime,
  );
  /**
   * Minutos de horas extra. Con `shift`, lo que cae dentro del turno ya cuenta
   * como trabajo normal y no se suma otra vez.
   */
  const overtimeOutside = (shift?: [number, number]): number =>
    overtimeEvents.reduce((sum, e) => {
      const s = toMinutes(e.startTime!);
      const f = toMinutes(e.endTime!);
      return sum + (f - s) - (shift ? overlap(s, f, shift[0], shift[1]) : 0);
    }, 0);

  if (offReason) {
    return { date, kind: 'off', base, events, offReason, plannedMinutes: 0 };
  }

  if (!base || !base.block) {
    return {
      date,
      kind: base ? 'rest' : 'unscheduled',
      base,
      events,
      offReason: null,
      plannedMinutes: overtimeOutside(),
    };
  }

  const start = toMinutes(base.block.startTime);
  const end = toMinutes(base.block.endTime);
  const lunchStart = base.block.lunchStart ? toMinutes(base.block.lunchStart) : null;
  const lunchEnd = base.block.lunchEnd ? toMinutes(base.block.lunchEnd) : null;
  const lunch = lunchStart !== null && lunchEnd !== null ? lunchEnd - lunchStart : 0;

  // Horas libres parciales: solo cuenta lo que cae dentro del turno y fuera del lunch.
  const partialOff = approved
    .filter((e) => e.startTime && e.endTime && OFF_TYPES.has(e.type))
    .reduce((sum, e) => {
      const s = toMinutes(e.startTime!);
      const f = toMinutes(e.endTime!);
      const inShift = overlap(s, f, start, end);
      const inLunch =
        lunchStart !== null && lunchEnd !== null ? overlap(s, f, lunchStart, lunchEnd) : 0;
      return sum + inShift - inLunch;
    }, 0);

  return {
    date,
    kind: 'work',
    base,
    events,
    offReason: null,
    plannedMinutes:
      Math.max(0, end - start - lunch - partialOff) + overtimeOutside([start, end]),
  };
}

/** Fechas 'YYYY-MM-DD' de [from, to], ambas inclusive. */
export function dateRange(from: string, to: string): string[] {
  const total = daysBetweenInclusive(from, to);
  return Array.from({ length: total }, (_, i) => addDays(from, i));
}
