import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { UsersService } from './users.service';
import { User, Role } from './entities/user.entity';
import { UserProfile } from './entities/user-profile.entity';
import { BadRequestException } from '@nestjs/common';

const SUPER = [Role.SUPER_ADMIN];
const ADMIN = [Role.ADMIN];

describe('UsersService bulk', () => {
  let service: UsersService;
  let profileRepo: { findOne: jest.Mock };
  let userRepo: { findOne: jest.Mock };
  let createSpy: jest.SpyInstance;
  let updateSpy: jest.SpyInstance;

  beforeEach(async () => {
    profileRepo = { findOne: jest.fn() };
    userRepo = { findOne: jest.fn().mockResolvedValue(null) }; // userName libre por defecto
    const module = await Test.createTestingModule({
      providers: [
        UsersService,
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: getRepositoryToken(UserProfile), useValue: profileRepo },
        { provide: DataSource, useValue: {} },
      ],
    }).compile();
    service = module.get(UsersService);
    createSpy = jest.spyOn(service, 'create');
    updateSpy = jest.spyOn(service, 'update');
  });

  describe('bulkCreate', () => {
    const validRow = (extra: Record<string, any> = {}) => ({
      email: 'ana@example.com',
      password: 'StrongPass123',
      roles: [Role.EMPLOYEE],
      profile: { firstName: 'Ana', lastName: 'Lopez' },
      ...extra,
    });

    it('procesa filas independientes: una falla no revierte las demás', async () => {
      createSpy
        .mockResolvedValueOnce({ id: 'u1', profile: { employee_number: 'NIOAL1' } } as any)
        .mockRejectedValueOnce(new BadRequestException('Email already registered'));

      const res = await service.bulkCreate(
        [validRow({ row: 2 }), validRow({ row: 3, email: 'dup@example.com' })],
        SUPER,
      );

      expect(res).toMatchObject({ total: 2, succeeded: 1, failed: 1 });
      expect(res.results[0]).toMatchObject({ row: 2, ok: true, employee_number: 'NIOAL1' });
      expect(res.results[1]).toMatchObject({ row: 3, ok: false, error: 'Email already registered' });
    });

    it('aplica defaults del servidor: contraseña por defecto, employee, activo y userName único', async () => {
      userRepo.findOne.mockResolvedValueOnce({ id: 'taken' }).mockResolvedValueOnce(null); // anaL ocupado → anaL2
      createSpy.mockResolvedValue({ id: 'u1', profile: { employee_number: 'N1' } } as any);

      const res = await service.bulkCreate(
        [{ email: 'ana@example.com', profile: { firstName: 'Ana', lastName: 'Lopez' } }],
        ADMIN, // un admin NO elige rol, pero el default employee sí se aplica
      );

      expect(res.succeeded).toBe(1);
      const dto = createSpy.mock.calls[0][0];
      expect(dto).toMatchObject({
        roles: [Role.EMPLOYEE],
        isActive: true,
        profile: { firstName: 'Ana', lastName: 'Lopez', userName: 'anaL2' },
      });
      expect(dto.password).toBe('secreto123');
    });

    it('rechaza contraseñas cortas y campos desconocidos sin llamar a create', async () => {
      const res = await service.bulkCreate(
        [validRow({ password: 'short' }), validRow({ hacker: true })],
        SUPER,
      );
      expect(res.failed).toBe(2);
      expect(res.results[0].error).toMatch(/8 characters/);
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('exige nombre y apellido', async () => {
      const res = await service.bulkCreate([validRow({ profile: { firstName: 'Ana' } })], SUPER);
      expect(res.results[0].error).toMatch(/firstName and lastName/);
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('un admin no puede asignar roles', async () => {
      const res = await service.bulkCreate([validRow()], ADMIN);
      expect(res.results[0].error).toMatch(/super admin/);
      expect(createSpy).not.toHaveBeenCalled();
    });

    it('ignora celdas vacías y no deja "undefined" como email', async () => {
      createSpy.mockResolvedValue({ id: 'u1', profile: {} } as any);
      await service.bulkCreate(
        [{ password: 'StrongPass123', email: '', profile: { firstName: 'Ana', lastName: 'L', phone: '' } }],
        ADMIN,
      );
      const dto = createSpy.mock.calls[0][0];
      expect(dto.email).toBeUndefined();
      expect(dto.profile.phone).toBeUndefined();
    });
  });

  describe('bulkUpdate', () => {
    const target = (roles = [Role.EMPLOYEE]) => ({
      employee_number: 'NIOAL123456',
      user: { id: 'u1', roles },
    });

    it('falla si el employee_number no existe', async () => {
      profileRepo.findOne.mockResolvedValue(null);
      const res = await service.bulkUpdate([{ employee_number: 'NOPE', profile: { phone: '1' } }], SUPER);
      expect(res.results[0]).toMatchObject({ ok: false });
      expect(res.results[0].error).toMatch(/No user with employee number/);
    });

    it('actualiza por employee_number y respeta null como "borrar"', async () => {
      profileRepo.findOne.mockResolvedValue(target());
      updateSpy.mockResolvedValue({ id: 'u1' } as any);
      const res = await service.bulkUpdate(
        [{ employee_number: 'NIOAL123456', profile: { phone: null, firstName: 'Ana' } }],
        ADMIN,
      );
      expect(res.succeeded).toBe(1);
      expect(updateSpy).toHaveBeenCalledWith('u1', { profile: { phone: null, firstName: 'Ana' } });
    });

    it('roles iguales a los actuales se ignoran (un admin puede reenviar el archivo exportado)', async () => {
      profileRepo.findOne.mockResolvedValue(target([Role.EMPLOYEE]));
      updateSpy.mockResolvedValue({ id: 'u1' } as any);
      const res = await service.bulkUpdate(
        [{ employee_number: 'NIOAL123456', roles: [Role.EMPLOYEE], profile: { phone: '55' } }],
        ADMIN,
      );
      expect(res.succeeded).toBe(1);
      expect(updateSpy.mock.calls[0][1].roles).toBeUndefined();
    });

    it('cambiar roles sin ser super_admin se rechaza', async () => {
      profileRepo.findOne.mockResolvedValue(target([Role.EMPLOYEE]));
      const res = await service.bulkUpdate(
        [{ employee_number: 'NIOAL123456', roles: [Role.ADMIN] }],
        ADMIN,
      );
      expect(res.results[0].error).toMatch(/super admin/);
      expect(updateSpy).not.toHaveBeenCalled();
    });
  });
});
