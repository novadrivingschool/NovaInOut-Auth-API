import { ScheduleType } from './entities/employee-schedule.entity';
import {
  ScheduleEventStatus as S,
  ScheduleEventType as T,
} from './entities/schedule-event.entity';
import {
  baseForDate,
  dateRange,
  EventLike,
  resolveDay,
  ScheduleLike,
} from './effective-schedule';

const block = { startTime: '09:00', endTime: '18:00', lunchStart: '14:00', lunchEnd: '15:00' };

// Lun–Vie 09:00–18:00 con lunch de 1 h = 8 h = 480 min
const fixed: ScheduleLike = {
  id: 'fixed', type: ScheduleType.FIXED, validFrom: '2026-01-05', validTo: null,
  days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, date: null, ...block })),
};
// Variable: solo el 2026-11-04 (miércoles), 12:00–18:00 sin lunch
const variable: ScheduleLike = {
  id: 'var', type: ScheduleType.VARIABLE, validFrom: '2026-11-02', validTo: '2026-11-08',
  days: [{ weekday: 3, date: '2026-11-04', startTime: '12:00', endTime: '18:00', lunchStart: null, lunchEnd: null }],
};

let seq = 0;
const ev = (e: Partial<EventLike> & Pick<EventLike, 'type'>): EventLike => ({
  id: `e${++seq}`, status: S.APPROVED, startDate: '2026-11-03', endDate: '2026-11-03',
  startTime: null, endTime: null, ...e,
});

describe('baseForDate', () => {
  it('fixed: toma el bloque del día de la semana; fin de semana = descanso', () => {
    expect(baseForDate('2026-11-03', [fixed])).toMatchObject({ scheduleId: 'fixed', block });
    expect(baseForDate('2026-11-07', [fixed])).toMatchObject({ scheduleId: 'fixed', block: null });
  });

  it('variable: por fecha; una fecha sin bloque es descanso', () => {
    expect(baseForDate('2026-11-04', [variable])?.block?.startTime).toBe('12:00');
    expect(baseForDate('2026-11-05', [variable])?.block).toBeNull();
  });

  it('sin horario vigente → null; respeta validFrom / validTo', () => {
    expect(baseForDate('2025-12-31', [fixed])).toBeNull();
    expect(baseForDate('2026-11-09', [variable])).toBeNull();
  });
});

describe('resolveDay', () => {
  it('día normal: work con 480 min', () => {
    expect(resolveDay('2026-11-03', [fixed], [])).toMatchObject({ kind: 'work', plannedMinutes: 480 });
  });

  it('descanso semanal y sin horario', () => {
    expect(resolveDay('2026-11-07', [fixed], [])).toMatchObject({ kind: 'rest', plannedMinutes: 0 });
    expect(resolveDay('2025-01-01', [fixed], [])).toMatchObject({ kind: 'unscheduled', plannedMinutes: 0 });
  });

  it('vacaciones de día completo → off, 0 min', () => {
    const r = resolveDay('2026-11-03', [fixed], [ev({ type: T.VACATION, startDate: '2026-11-02', endDate: '2026-11-06' })]);
    expect(r).toMatchObject({ kind: 'off', offReason: T.VACATION, plannedMinutes: 0 });
  });

  it('prioridad del motivo cuando hay varios (vacaciones > ausencia)', () => {
    // No pueden coexistir por la regla de traslape, pero la prioridad debe ser estable.
    const r = resolveDay('2026-11-03', [fixed], [ev({ type: T.ABSENCE }), ev({ type: T.VACATION })]);
    expect(r.offReason).toBe(T.VACATION);
  });

  it('permiso pendiente o rechazado NO quita el día', () => {
    for (const status of [S.PENDING, S.REJECTED]) {
      const r = resolveDay('2026-11-03', [fixed], [ev({ type: T.TIME_OFF, status })]);
      expect(r).toMatchObject({ kind: 'work', plannedMinutes: 480 });
      expect(r.events).toHaveLength(1);
    }
  });

  it('permiso parcial resta solo lo que cae dentro del turno y fuera del lunch', () => {
    // 16:00–19:00 → 2 h dentro del turno (16–18)
    const late = resolveDay('2026-11-03', [fixed], [ev({ type: T.TIME_OFF, startTime: '16:00', endTime: '19:00' })]);
    expect(late.plannedMinutes).toBe(480 - 120);
    // 13:00–16:00 → 3 h menos 1 h de lunch que ya estaba descontado
    const mid = resolveDay('2026-11-03', [fixed], [ev({ type: T.TIME_OFF, startTime: '13:00', endTime: '16:00' })]);
    expect(mid.plannedMinutes).toBe(480 - 120);
    // fuera del turno: no resta
    const out = resolveDay('2026-11-03', [fixed], [ev({ type: T.ABSENCE, startTime: '19:00', endTime: '20:00' })]);
    expect(out.plannedMinutes).toBe(480);
  });

  it('overtime suma en día laborable y en descanso', () => {
    const o = ev({ type: T.OVERTIME, startTime: '18:00', endTime: '20:30' });
    expect(resolveDay('2026-11-03', [fixed], [o]).plannedMinutes).toBe(480 + 150);
    const sat = ev({ type: T.OVERTIME, startDate: '2026-11-07', endDate: '2026-11-07', startTime: '09:00', endTime: '13:00' });
    expect(resolveDay('2026-11-07', [fixed], [sat])).toMatchObject({ kind: 'rest', plannedMinutes: 240 });
  });

  it('overtime empalmado con el turno solo suma lo que cae fuera de él', () => {
    // Turno 09–18; overtime 17:00–19:00 → solo 18–19 (60 min) es extra.
    const o = ev({ type: T.OVERTIME, startTime: '17:00', endTime: '19:00' });
    expect(resolveDay('2026-11-03', [fixed], [o]).plannedMinutes).toBe(480 + 60);
    // Totalmente dentro del turno: no suma nada.
    const inside = ev({ type: T.OVERTIME, startTime: '10:00', endTime: '12:00' });
    expect(resolveDay('2026-11-03', [fixed], [inside]).plannedMinutes).toBe(480);
  });

  it('ignora eventos de otras fechas', () => {
    const r = resolveDay('2026-11-04', [fixed], [ev({ type: T.VACATION })]);
    expect(r.kind).toBe('work');
    expect(r.events).toHaveLength(0);
  });
});

describe('dateRange', () => {
  it('incluye ambos extremos y cruza el cambio de mes', () => {
    expect(dateRange('2026-10-30', '2026-11-02')).toEqual(['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  });
});
