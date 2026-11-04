import { BadRequestException } from '@nestjs/common';
import {
  ScheduleEventStatus,
  ScheduleEventType,
} from './entities/schedule-event.entity';
import { daysBetweenInclusive, isIsoDate } from './schedule-dates.util';

export interface EventInput {
  type: ScheduleEventType;
  status?: ScheduleEventStatus | null;
  startDate: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  justified?: boolean | null;
  reason?: string | null;
}

export interface NormalizedEvent {
  type: ScheduleEventType;
  status: ScheduleEventStatus;
  startDate: string;
  endDate: string;
  startTime: string | null;
  endTime: string | null;
  justified: boolean | null;
  reason: string | null;
}

export type EventSpan = Pick<
  NormalizedEvent,
  'startDate' | 'endDate' | 'startTime' | 'endTime' | 'status'
>;

/** Rango razonable: detecta typos como 0206-10-26 o 2062-10-26. */
const MIN_DATE = '2000-01-01';
const MAX_DATE = '2100-12-31';

/** Un evento cubre a lo sumo un año (vacaciones largas, licencias). */
export const MAX_EVENT_DAYS = 366;
export const MAX_REASON_LENGTH = 500;

const TIME_24H = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Tipos que quitan tiempo trabajado cuando están aprobados. */
export const TIME_REMOVING_TYPES: readonly ScheduleEventType[] = [
  ScheduleEventType.VACATION,
  ScheduleEventType.DAY_OFF,
  ScheduleEventType.TIME_OFF,
  ScheduleEventType.ABSENCE,
];

/** 'HH:mm' → minutos desde medianoche. */
export function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

/**
 * Valida y normaliza un evento:
 *  - vacation / day_off: días completos (sin horas).
 *  - time_off / absence: días completos, o unas horas de UN solo día.
 *  - overtime: un solo día y con hora de inicio y fin.
 *  - Solo time_off admite status pending/rejected; solo absence lleva `justified`.
 * No se admiten tramos que cruzan la medianoche.
 */
export function normalizeEvent(input: EventInput): NormalizedEvent {
  const { type } = input;
  if (!Object.values(ScheduleEventType).includes(type)) {
    throw new BadRequestException('Unknown event type');
  }

  const startDate = input.startDate;
  const endDate = input.endDate ?? input.startDate;
  for (const [field, value] of [
    ['startDate', startDate],
    ['endDate', endDate],
  ] as const) {
    if (!isIsoDate(value)) {
      throw new BadRequestException(`${field} must be a valid date (YYYY-MM-DD)`);
    }
    if (value < MIN_DATE || value > MAX_DATE) {
      throw new BadRequestException(`${field} is out of the supported range`);
    }
  }
  if (endDate < startDate) {
    throw new BadRequestException('endDate cannot be before startDate');
  }
  if (daysBetweenInclusive(startDate, endDate) > MAX_EVENT_DAYS) {
    throw new BadRequestException(
      `An event can cover at most ${MAX_EVENT_DAYS} days`,
    );
  }

  const startTime = input.startTime ?? null;
  const endTime = input.endTime ?? null;
  if ((startTime === null) !== (endTime === null)) {
    throw new BadRequestException('Hours need both a start and an end (or neither)');
  }
  if (startTime !== null && endTime !== null) {
    if (!TIME_24H.test(startTime) || !TIME_24H.test(endTime)) {
      throw new BadRequestException('Hours must be in HH:mm (24h) format');
    }
    if (endTime <= startTime) {
      throw new BadRequestException('End time must be after start time');
    }
    if (startDate !== endDate) {
      throw new BadRequestException('An event with hours must be on a single day');
    }
  }

  if (
    (type === ScheduleEventType.VACATION || type === ScheduleEventType.DAY_OFF) &&
    startTime !== null
  ) {
    throw new BadRequestException(`${type} is always for whole days (no hours)`);
  }
  if (type === ScheduleEventType.OVERTIME && startTime === null) {
    throw new BadRequestException('Overtime needs a start and an end time');
  }

  const status = input.status ?? ScheduleEventStatus.APPROVED;
  if (!Object.values(ScheduleEventStatus).includes(status)) {
    throw new BadRequestException('Unknown event status');
  }
  if (
    type !== ScheduleEventType.TIME_OFF &&
    status !== ScheduleEventStatus.APPROVED
  ) {
    throw new BadRequestException('Only time off can be pending or rejected');
  }

  let justified: boolean | null = null;
  if (type === ScheduleEventType.ABSENCE) {
    justified = input.justified ?? false;
  } else if (input.justified !== undefined && input.justified !== null) {
    throw new BadRequestException('Only an absence can be justified or not');
  }

  const reason = input.reason?.trim() || null;
  if (reason && reason.length > MAX_REASON_LENGTH) {
    throw new BadRequestException(
      `reason must be at most ${MAX_REASON_LENGTH} characters`,
    );
  }

  return {
    type,
    status,
    startDate,
    endDate,
    startTime,
    endTime,
    justified,
    reason,
  };
}

/**
 * Dos eventos de un mismo usuario chocan si sus fechas se cruzan y alguno es de
 * día completo o sus horas se traslapan. Los rechazados no cuentan.
 */
export function eventsConflict(a: EventSpan, b: EventSpan): boolean {
  if (
    a.status === ScheduleEventStatus.REJECTED ||
    b.status === ScheduleEventStatus.REJECTED
  ) {
    return false;
  }
  if (a.endDate < b.startDate || b.endDate < a.startDate) return false;
  if (a.startTime === null || b.startTime === null) return true;
  return a.startTime < b.endTime! && b.startTime < a.endTime!;
}
