import { ServiceUnavailableException } from '@nestjs/common';
import { Role } from '../entities/user.entity';
import { CredentialsEmailService } from './credentials-email.service';

const makeUser = (o: Record<string, any> = {}) => ({
  id: 'u1',
  email: 'jane@example.com',
  isActive: true,
  roles: [Role.EMPLOYEE],
  profile: { firstName: 'Jane', lastName: 'Doe', employee_number: 'NIOJD000001' },
  ...o,
});

describe('CredentialsEmailService', () => {
  const usersService = { findOne: jest.fn(), resetPasswordToDefault: jest.fn() };
  const fetchMock = jest.fn();
  let service: CredentialsEmailService;
  const env = { ...process.env };

  beforeEach(() => {
    jest.resetAllMocks();
    process.env.EMAIL_SERVICE_URL = 'https://email.test/';
    process.env.EMAIL_SERVICE_API_KEY = 'k';
    process.env.NIO_WEB_URL = 'https://nio.test';
    process.env.BULK_DEFAULT_PASSWORD = 'default-pass-1';
    (global as any).fetch = fetchMock;
    fetchMock.mockResolvedValue({ ok: true, text: async () => '' });
    usersService.resetPasswordToDefault.mockResolvedValue(undefined);
    service = new CredentialsEmailService(usersService as any);
  });
  afterAll(() => { process.env = env; });

  it('503 y NO resetea contraseñas si falta la configuración', async () => {
    delete process.env.EMAIL_SERVICE_API_KEY;
    await expect(service.send(['u1'], { roles: [Role.ADMIN] })).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(usersService.resetPasswordToDefault).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resetea y envía con la x-api-key y la contraseña por defecto', async () => {
    usersService.findOne.mockResolvedValue(makeUser());
    const r = await service.send(['u1'], { roles: [Role.ADMIN] });
    expect(r).toMatchObject({ total: 1, sent: 1, skipped: 0, failed: 0 });
    expect(usersService.resetPasswordToDefault).toHaveBeenCalledWith('u1');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://email.test/nio-email/credentials');
    expect(init.headers['x-api-key']).toBe('k');
    expect(JSON.parse(init.body)).toMatchObject({
      recipient: 'jane@example.com',
      employee_number: 'NIOJD000001',
      password: 'default-pass-1',
      web_url: 'https://nio.test',
    });
  });

  it.each([
    ['no existe', null, 'User not found'],
    ['inactivo', makeUser({ isActive: false }), 'User is inactive'],
    ['sin email', makeUser({ email: null }), 'User has no email'],
    ['sin employee number', makeUser({ profile: { firstName: 'J', employee_number: null } }), 'User has no employee number'],
    ['super_admin y actor admin', makeUser({ roles: [Role.SUPER_ADMIN] }), 'Only a super admin can send credentials to a super admin'],
  ])('omite usuario %s sin tocar su contraseña', async (_n, user, reason) => {
    usersService.findOne.mockResolvedValue(user);
    const r = await service.send(['u1'], { roles: [Role.ADMIN] });
    expect(r.skipped).toBe(1);
    expect(r.results[0].reason).toBe(reason);
    expect(usersService.resetPasswordToDefault).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('un super_admin sí puede enviar a otro super_admin', async () => {
    usersService.findOne.mockResolvedValue(makeUser({ roles: [Role.SUPER_ADMIN] }));
    const r = await service.send(['u1'], { roles: [Role.SUPER_ADMIN] });
    expect(r.sent).toBe(1);
  });

  it('reporta failed (sin filtrar la contraseña) cuando el email_service responde error', async () => {
    usersService.findOne.mockResolvedValue(makeUser());
    fetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'boom' });
    const r = await service.send(['u1'], { roles: [Role.ADMIN] });
    expect(r).toMatchObject({ sent: 0, failed: 1 });
    expect(JSON.stringify(r)).not.toContain('default-pass-1');
  });

  it('un fallo no detiene al resto del lote', async () => {
    usersService.findOne
      .mockResolvedValueOnce(makeUser({ id: 'a' }))
      .mockResolvedValueOnce(makeUser({ id: 'b' }));
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ ok: true, text: async () => '' });
    const r = await service.send(['a', 'b'], { roles: [Role.ADMIN] });
    expect(r.results.map((x) => x.status)).toEqual(['failed', 'sent']);
  });
});
