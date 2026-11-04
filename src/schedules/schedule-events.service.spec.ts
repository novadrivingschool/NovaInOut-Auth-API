import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { User } from '../users/entities/user.entity';
import { ScheduleEventRevision } from './entities/schedule-event-revision.entity';
import {
  ScheduleEvent,
  ScheduleEventStatus as S,
  ScheduleEventType as T,
} from './entities/schedule-event.entity';
import { ScheduleEventsService } from './schedule-events.service';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ACTOR = '22222222-2222-4222-8222-222222222222';

const makeEvent = (o: Partial<ScheduleEvent> = {}): ScheduleEvent =>
  ({
    id: 'e1', userId: USER_ID, type: T.VACATION, status: S.APPROVED,
    startDate: '2026-12-22', endDate: '2026-12-26', startTime: null, endTime: null,
    justified: null, reason: null, ...o,
  }) as ScheduleEvent;

describe('ScheduleEventsService', () => {
  let service: ScheduleEventsService;
  let manager: any;
  let candidates: ScheduleEvent[];
  let stored: ScheduleEvent | null;

  beforeEach(async () => {
    candidates = [];
    stored = null;

    const qb: any = {
      where: jest.fn().mockReturnThis(),
      andWhere: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      getMany: jest.fn().mockImplementation(async () => candidates),
    };
    manager = {
      findOne: jest.fn().mockImplementation(async (entity: any) => {
        if (entity === User) return { id: USER_ID };
        if (entity === ScheduleEvent) return stored;
        return null;
      }),
      createQueryBuilder: jest.fn().mockReturnValue(qb),
      create: jest.fn().mockImplementation((_e: any, data: any) => ({ ...data })),
      save: jest.fn().mockImplementation(async (e: any) => {
        if (!e.id) e.id = 'new-event';
        return e;
      }),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        ScheduleEventsService,
        {
          provide: getRepositoryToken(ScheduleEvent),
          useValue: { findOne: jest.fn().mockImplementation(async () => stored ?? makeEvent({ id: 'new-event' })) },
        },
        { provide: getRepositoryToken(ScheduleEventRevision), useValue: { find: jest.fn().mockResolvedValue([]) } },
        { provide: getRepositoryToken(User), useValue: { exists: jest.fn().mockResolvedValue(true), find: jest.fn().mockResolvedValue([]) } },
        { provide: DataSource, useValue: { transaction: (cb: any) => cb(manager) } },
      ],
    }).compile();
    service = moduleRef.get(ScheduleEventsService);
  });

  const revisionActions = () =>
    manager.create.mock.calls.filter((c: any[]) => c[0] === ScheduleEventRevision).map((c: any[]) => c[1].action);

  describe('create', () => {
    it('crea el evento, bloquea al usuario y registra la revisión "created"', async () => {
      await service.create(USER_ID, { type: T.VACATION, startDate: '2026-12-22', endDate: '2026-12-26' } as any, ACTOR);
      const created = manager.create.mock.calls.find((c: any[]) => c[0] === ScheduleEvent)[1];
      expect(created).toMatchObject({ userId: USER_ID, type: T.VACATION, status: S.APPROVED, createdBy: ACTOR, updatedBy: ACTOR });
      expect(manager.findOne).toHaveBeenCalledWith(User, expect.objectContaining({ lock: { mode: 'pessimistic_write' } }));
      expect(revisionActions()).toEqual(['created']);
    });

    it('409 con el detalle si se traslapa con otro evento', async () => {
      candidates = [makeEvent({ startDate: '2026-12-24', endDate: '2026-12-28' })];
      const err = await service
        .create(USER_ID, { type: T.DAY_OFF, startDate: '2026-12-26' } as any, ACTOR)
        .catch((e) => e);
      expect(err).toBeInstanceOf(ConflictException);
      expect(err.getResponse().conflicts).toHaveLength(1);
      expect(manager.save).not.toHaveBeenCalled();
    });

    it('permite un parcial que no se traslapa en horas con otro del mismo día', async () => {
      candidates = [makeEvent({ type: T.TIME_OFF, startDate: '2026-12-22', endDate: '2026-12-22', startTime: '09:00', endTime: '10:00' })];
      await expect(service.create(USER_ID, {
        type: T.OVERTIME, startDate: '2026-12-22', startTime: '18:00', endTime: '20:00',
      } as any, ACTOR)).resolves.toBeDefined();
    });

    it('ignora los eventos rechazados al buscar traslapes', async () => {
      candidates = [makeEvent({ type: T.TIME_OFF, status: S.REJECTED })];
      await expect(service.create(USER_ID, { type: T.VACATION, startDate: '2026-12-22' } as any, ACTOR)).resolves.toBeDefined();
    });

    it('400 por datos inválidos, sin tocar la BD', async () => {
      await expect(service.create(USER_ID, { type: T.OVERTIME, startDate: '2026-12-22' } as any, ACTOR))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(manager.findOne).not.toHaveBeenCalled();
    });
  });

  describe('list', () => {
    it('400 (no 500) con una fecha que no existe en el calendario', async () => {
      await expect(service.list(USER_ID, { from: '2026-02-30' })).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.list(USER_ID, { to: '2026-13-45' })).rejects.toBeInstanceOf(BadRequestException);
    });
  });

  describe('update', () => {
    it('sin cambios reales no escribe ni registra revisión', async () => {
      stored = makeEvent();
      await service.update(USER_ID, 'e1', { reason: null, startDate: '2026-12-22' }, ACTOR);
      expect(manager.update).not.toHaveBeenCalled();
      expect(revisionActions()).toEqual([]);
    });

    it('mover un evento de un solo día conserva su duración', async () => {
      stored = makeEvent({ type: T.DAY_OFF, startDate: '2026-12-22', endDate: '2026-12-22' });
      await service.update(USER_ID, 'e1', { startDate: '2026-12-23' }, ACTOR);
      expect(manager.update).toHaveBeenCalledWith(
        ScheduleEvent, { id: 'e1' },
        expect.objectContaining({ startDate: '2026-12-23', endDate: '2026-12-23', updatedBy: ACTOR }),
      );
      expect(revisionActions()).toEqual(['updated']);
    });

    it('reclasificar una falta como permiso quita justified', async () => {
      stored = makeEvent({ type: T.ABSENCE, justified: false, startDate: '2026-12-22', endDate: '2026-12-22' });
      await service.update(USER_ID, 'e1', { type: T.TIME_OFF }, ACTOR);
      expect(manager.update).toHaveBeenCalledWith(
        ScheduleEvent, { id: 'e1' }, expect.objectContaining({ type: T.TIME_OFF, justified: null }),
      );
    });

    it('aprobar un permiso pendiente cambia solo el status', async () => {
      stored = makeEvent({ type: T.TIME_OFF, status: S.PENDING, startDate: '2026-12-22', endDate: '2026-12-22' });
      await service.update(USER_ID, 'e1', { status: S.APPROVED }, ACTOR);
      expect(manager.update).toHaveBeenCalledWith(
        ScheduleEvent, { id: 'e1' }, expect.objectContaining({ status: S.APPROVED, type: T.TIME_OFF }),
      );
    });

    it('excluye al propio evento al buscar traslapes y devuelve 409 si choca con otro', async () => {
      stored = makeEvent();
      candidates = [makeEvent({ id: 'other', startDate: '2026-12-27', endDate: '2026-12-31' })];
      await expect(service.update(USER_ID, 'e1', { endDate: '2026-12-28' }, ACTOR)).rejects.toBeInstanceOf(ConflictException);
      const qb = manager.createQueryBuilder.mock.results[0].value;
      expect(qb.andWhere).toHaveBeenCalledWith('e.id <> :excludeId', { excludeId: 'e1' });
    });

    it('404 si el evento no es de ese usuario', async () => {
      stored = null;
      await expect(service.update(USER_ID, 'nope', { reason: 'x' }, ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('remove', () => {
    it('registra la revisión "deleted" con el snapshot y borra', async () => {
      stored = makeEvent();
      await service.remove(USER_ID, 'e1', ACTOR);
      const rev = manager.create.mock.calls.find((c: any[]) => c[0] === ScheduleEventRevision)[1];
      expect(rev).toMatchObject({ action: 'deleted', eventId: 'e1', changedBy: ACTOR });
      expect(rev.snapshot).toMatchObject({ type: T.VACATION, startDate: '2026-12-22' });
      expect(manager.delete).toHaveBeenCalledWith(ScheduleEvent, { id: 'e1' });
    });
  });
});
