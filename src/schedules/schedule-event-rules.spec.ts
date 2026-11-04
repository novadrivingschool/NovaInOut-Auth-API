import { BadRequestException } from '@nestjs/common';
import {
  ScheduleEventStatus as S,
  ScheduleEventType as T,
} from './entities/schedule-event.entity';
import { eventsConflict, normalizeEvent } from './schedule-event-rules';

const base = { startDate: '2026-12-22' };

describe('normalizeEvent', () => {
  it('vacaciones: rango de días completos, endDate por omisión = startDate', () => {
    expect(normalizeEvent({ type: T.VACATION, ...base, endDate: '2026-12-26' })).toMatchObject({
      type: T.VACATION, status: S.APPROVED, startDate: '2026-12-22', endDate: '2026-12-26',
      startTime: null, endTime: null, justified: null,
    });
    expect(normalizeEvent({ type: T.DAY_OFF, ...base }).endDate).toBe('2026-12-22');
  });

  it('vacaciones / día de descanso no admiten horas', () => {
    for (const type of [T.VACATION, T.DAY_OFF]) {
      expect(() => normalizeEvent({ type, ...base, startTime: '09:00', endTime: '10:00' }))
        .toThrow(BadRequestException);
    }
  });

  it('overtime exige horas y un solo día', () => {
    expect(() => normalizeEvent({ type: T.OVERTIME, ...base })).toThrow(/start and an end/);
    expect(() => normalizeEvent({
      type: T.OVERTIME, ...base, endDate: '2026-12-23', startTime: '18:00', endTime: '20:00',
    })).toThrow(/single day/);
    expect(normalizeEvent({ type: T.OVERTIME, ...base, startTime: '18:00', endTime: '20:30' }))
      .toMatchObject({ startTime: '18:00', endTime: '20:30' });
  });

  it('permiso parcial: horas completas y válidas, fin posterior al inicio', () => {
    expect(() => normalizeEvent({ type: T.TIME_OFF, ...base, startTime: '15:00' })).toThrow(/both/);
    expect(() => normalizeEvent({ type: T.TIME_OFF, ...base, startTime: '15:00', endTime: '14:00' }))
      .toThrow(/after start/);
    expect(() => normalizeEvent({ type: T.TIME_OFF, ...base, startTime: '25:00', endTime: '26:00' }))
      .toThrow(/HH:mm/);
  });

  it('solo time_off puede quedar pending o rejected', () => {
    expect(normalizeEvent({ type: T.TIME_OFF, ...base, status: S.PENDING }).status).toBe(S.PENDING);
    expect(() => normalizeEvent({ type: T.VACATION, ...base, status: S.REJECTED }))
      .toThrow(/Only time off/);
  });

  it('absence: justified por omisión false; en otros tipos se rechaza', () => {
    expect(normalizeEvent({ type: T.ABSENCE, ...base }).justified).toBe(false);
    expect(normalizeEvent({ type: T.ABSENCE, ...base, justified: true }).justified).toBe(true);
    expect(() => normalizeEvent({ type: T.TIME_OFF, ...base, justified: true }))
      .toThrow(/absence/);
  });

  it('valida fechas: inexistentes, orden, rango y duración máxima', () => {
    expect(() => normalizeEvent({ type: T.VACATION, startDate: '2026-02-30' })).toThrow(/valid date/);
    expect(() => normalizeEvent({ type: T.VACATION, ...base, endDate: '2026-12-01' })).toThrow(/before/);
    expect(() => normalizeEvent({ type: T.VACATION, startDate: '0206-10-26' })).toThrow(/range/);
    expect(() => normalizeEvent({ type: T.VACATION, startDate: '2026-01-01', endDate: '2027-01-02' }))
      .toThrow(/at most 366/);
  });

  it('recorta el motivo y lo deja null si queda vacío', () => {
    expect(normalizeEvent({ type: T.VACATION, ...base, reason: '  Family trip ' }).reason).toBe('Family trip');
    expect(normalizeEvent({ type: T.VACATION, ...base, reason: '   ' }).reason).toBeNull();
  });
});

describe('eventsConflict', () => {
  const full = (startDate: string, endDate = startDate, status = S.APPROVED) =>
    ({ startDate, endDate, startTime: null, endTime: null, status });
  const part = (date: string, startTime: string, endTime: string, status = S.APPROVED) =>
    ({ startDate: date, endDate: date, startTime, endTime, status });

  it('rangos que se cruzan chocan; los contiguos no', () => {
    expect(eventsConflict(full('2026-12-22', '2026-12-26'), full('2026-12-26', '2026-12-30'))).toBe(true);
    expect(eventsConflict(full('2026-12-22', '2026-12-25'), full('2026-12-26'))).toBe(false);
  });

  it('un día completo choca con cualquier parcial de ese día', () => {
    expect(eventsConflict(full('2026-12-22'), part('2026-12-22', '09:00', '10:00'))).toBe(true);
  });

  it('parciales del mismo día solo chocan si sus horas se traslapan', () => {
    expect(eventsConflict(part('2026-12-22', '09:00', '11:00'), part('2026-12-22', '10:00', '12:00'))).toBe(true);
    expect(eventsConflict(part('2026-12-22', '09:00', '11:00'), part('2026-12-22', '11:00', '12:00'))).toBe(false);
  });

  it('los rechazados no cuentan', () => {
    expect(eventsConflict(full('2026-12-22', '2026-12-22', S.REJECTED), full('2026-12-22'))).toBe(false);
  });
});
