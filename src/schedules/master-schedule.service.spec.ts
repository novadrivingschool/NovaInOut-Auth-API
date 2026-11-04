import { BadRequestException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { EmployeeSchedule, ScheduleType } from './entities/employee-schedule.entity';
import {
  ScheduleEvent,
  ScheduleEventStatus as S,
  ScheduleEventType as T,
} from './entities/schedule-event.entity';
import { MasterScheduleService } from './master-schedule.service';

const block = { startTime: '09:00', endTime: '18:00', lunchStart: '14:00', lunchEnd: '15:00' };
const user = (id: string, firstName: string, lastName: string, extra: any = {}) =>
  ({ id, email: `${firstName.toLowerCase()}@nova.test`, profile: { firstName, lastName, employee_number: `NOVA-${id}` }, ...extra }) as User;

const qb = (rows: any[]) => {
  const q: any = {};
  for (const m of ['innerJoinAndSelect', 'leftJoinAndSelect', 'where', 'andWhere', 'orderBy', 'addOrderBy']) {
    q[m] = jest.fn().mockReturnValue(q);
  }
  q.getMany = jest.fn().mockResolvedValue(rows);
  return q;
};

describe('MasterScheduleService.grid', () => {
  let service: MasterScheduleService;
  let userQb: any;
  let schedQb: any;
  let eventQb: any;

  beforeEach(async () => {
    userQb = qb([user('b', 'Zoe', 'Adams'), user('a', 'Ana', 'Zapata')]);
    schedQb = qb([
      {
        id: 's1', userId: 'a', type: ScheduleType.FIXED, validFrom: '2026-01-05', validTo: null,
        days: [1, 2, 3, 4, 5].map((weekday) => ({ weekday, date: null, ...block })),
      },
    ]);
    eventQb = qb([
      {
        id: 'e1', userId: 'a', type: T.VACATION, status: S.APPROVED, startDate: '2026-11-04', endDate: '2026-11-04',
        startTime: null, endTime: null, justified: null, reason: 'Trip',
      },
    ]);
    const moduleRef = await Test.createTestingModule({
      providers: [
        MasterScheduleService,
        { provide: getRepositoryToken(User), useValue: { createQueryBuilder: () => userQb } },
        { provide: getRepositoryToken(EmployeeSchedule), useValue: { createQueryBuilder: () => schedQb } },
        { provide: getRepositoryToken(ScheduleEvent), useValue: { createQueryBuilder: () => eventQb } },
      ],
    }).compile();
    service = moduleRef.get(MasterScheduleService);
  });

  it('resuelve cada persona y fecha: horario base + eventos, ordenado por apellido', async () => {
    const r = await service.grid({ from: '2026-11-02', to: '2026-11-08' });

    expect(r.users.map((u) => u.lastName)).toEqual(['Adams', 'Zapata']);
    const [adams, ana] = r.users;
    expect(adams.days.every((d) => d.kind === 'unscheduled')).toBe(true); // sin horario registrado
    expect(ana.days.map((d) => d.kind)).toEqual(['work', 'work', 'off', 'work', 'work', 'rest', 'rest']);
    expect(ana.days[2]).toMatchObject({ date: '2026-11-04', offReason: T.VACATION, plannedMinutes: 0 });
    expect(ana.days[2].events[0]).toMatchObject({ id: 'e1', reason: 'Trip' });
    expect(ana.days[0].plannedMinutes).toBe(480);
  });

  it('filtra por nombre, correo o número de empleado', async () => {
    expect((await service.grid({ from: '2026-11-02', to: '2026-11-02', search: 'zoe' })).users).toHaveLength(1);
    expect((await service.grid({ from: '2026-11-02', to: '2026-11-02', search: 'NOVA-a' })).users[0].userId).toBe('a');
    expect((await service.grid({ from: '2026-11-02', to: '2026-11-02', search: 'ana zap' })).users).toHaveLength(1);
  });

  it('sin personal no consulta horarios ni eventos', async () => {
    userQb.getMany.mockResolvedValue([]);
    const r = await service.grid({ from: '2026-11-02', to: '2026-11-08' });
    expect(r.users).toEqual([]);
    expect(schedQb.getMany).not.toHaveBeenCalled();
    expect(eventQb.getMany).not.toHaveBeenCalled();
  });

  it('valida el rango: fechas, orden y máximo de 42 días', async () => {
    await expect(service.grid({ from: 'x', to: '2026-11-08' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.grid({ from: '2026-11-08', to: '2026-11-02' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.grid({ from: '2026-11-01', to: '2026-12-13' })).rejects.toThrow(/at most 42/);
    await expect(service.grid({ from: '2026-11-01', to: '2026-12-12' })).resolves.toBeDefined();
  });
});
