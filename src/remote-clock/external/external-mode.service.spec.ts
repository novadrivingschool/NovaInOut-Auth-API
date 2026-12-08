import { ExternalModeService, arModeOf } from './external-mode.service';
import { ExternalServiceKeyGuard } from './external-service-key.guard';

const user = (p: Partial<{ activity_linked: boolean; use_external_ar: boolean }>) =>
  ({ id: 'u1', isActive: true, profile: { activity_linked: false, use_external_ar: false, ...p } }) as any;

function build(found: any) {
  const qb: any = { innerJoinAndSelect: () => qb, where: () => qb, andWhere: () => qb, getOne: async () => found };
  const users: any = { createQueryBuilder: () => qb };
  const handshake: any = { issue: jest.fn(() => ({ nonce: 'n', expires_at: 'x' })), evaluate: jest.fn(() => null) };
  const remote: any = { requestForExternalMode: jest.fn(async () => ({ ok: true })) };
  const registry: any = { getByUser: jest.fn(() => ({ onShift: true })) };
  const usersService: any = { update: jest.fn(async () => ({})) };
  return { svc: new ExternalModeService(users, handshake, remote, registry, usersService), handshake, remote, registry, usersService };
}

describe('arModeOf', () => {
  it('cubre los 4 modos', () => {
    expect(arModeOf({ activity_linked: true, use_external_ar: true })).toBe('NIO_AR_VOUT');
    expect(arModeOf({ activity_linked: true, use_external_ar: false })).toBe('NIO_AR');
    expect(arModeOf({ activity_linked: false, use_external_ar: true })).toBe('NIO_VOUT_INDEPENDENT');
    expect(arModeOf(null)).toBe('NIO_INDEPENDENT');
  });
});

describe('ExternalModeService', () => {
  it('status: no encontrado', async () => {
    expect(await build(null).svc.status('E1')).toEqual({ found: false });
  });
  it('status: modo y app conectada', async () => {
    const r: any = await build(user({ activity_linked: true, use_external_ar: true })).svc.status('E1');
    expect(r).toMatchObject({ found: true, mode: 'NIO_AR_VOUT', connected: true, onShift: true });
  });
  it('handshake: 404 sin usuario, 409 si no es NIO + AR VOUT', async () => {
    await expect(build(null).svc.issueHandshake('E1')).rejects.toMatchObject({ status: 404 });
    await expect(build(user({ activity_linked: true })).svc.issueHandshake('E1')).rejects.toMatchObject({ status: 409 });
  });
  it('handshake ok en NIO + AR VOUT', async () => {
    const b = build(user({ activity_linked: true, use_external_ar: true }));
    expect(await b.svc.issueHandshake('E1')).toMatchObject({ nonce: 'n' });
  });
  it('request: rechaza si el handshake falla y no manda comando', async () => {
    const b = build(user({ activity_linked: true, use_external_ar: true }));
    b.handshake.evaluate.mockReturnValue('DESKTOP_APP_NOT_LOCAL');
    await expect(b.svc.request('E1', 'CLOCK_IN', 'n'.repeat(20))).rejects.toMatchObject({ status: 409 });
    expect(b.remote.requestForExternalMode).not.toHaveBeenCalled();
  });
  it('setMode: 404 si no hay usuario con ese número externo', async () => {
    const b = build(null);
    await expect(b.svc.setMode('E1', 'NIO')).rejects.toMatchObject({ status: 404 });
    expect(b.usersService.update).not.toHaveBeenCalled();
  });
  it('setMode: NIO + AR VOUT enciende ambos flags y NIO los apaga (vía UsersService)', async () => {
    const b = build(user({}));
    expect(await b.svc.setMode('E1', 'NIO_AR_VOUT')).toEqual({ ok: true, mode: 'NIO_AR_VOUT' });
    expect(b.usersService.update).toHaveBeenLastCalledWith('u1', { profile: { activity_linked: true, use_external_ar: true } });
    expect(await b.svc.setMode('E1', 'NIO')).toEqual({ ok: true, mode: 'NIO_INDEPENDENT' });
    expect(b.usersService.update).toHaveBeenLastCalledWith('u1', { profile: { activity_linked: false, use_external_ar: false } });
  });
  it('request: handshake ok manda el comando', async () => {
    const b = build(user({ activity_linked: true, use_external_ar: true }));
    await b.svc.request('E1', 'LUNCH_IN', 'n'.repeat(20));
    expect(b.remote.requestForExternalMode).toHaveBeenCalledWith('u1', 'LUNCH_IN');
  });
});

describe('ExternalServiceKeyGuard', () => {
  const ctx = (h: any) => ({ switchToHttp: () => ({ getRequest: () => ({ headers: h }) }) }) as any;
  const guard = (k?: string) => new ExternalServiceKeyGuard({ get: () => k } as any);
  it('falla cerrado sin env', () => expect(() => guard().canActivate(ctx({ 'x-service-key': 'a' }))).toThrow());
  it('rechaza sin header o incorrecta', () => {
    expect(() => guard('k').canActivate(ctx({}))).toThrow();
    expect(() => guard('k').canActivate(ctx({ 'x-service-key': 'z' }))).toThrow();
  });
  it('acepta la correcta', () => expect(guard('k').canActivate(ctx({ 'x-service-key': 'k' }))).toBe(true));
});
