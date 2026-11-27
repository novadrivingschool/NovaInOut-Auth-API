import * as bcrypt from 'bcrypt';
import { LoginThrottleService } from '../login-throttle.service';
import { ExternalPasswordService } from './external-password.service';

const CURRENT = 'current-pass-1';
let storedHash: string;

beforeAll(async () => {
  storedHash = await bcrypt.hash(CURRENT, 4);
});

function build(found: { id: string; passwordHash: string } | null = { id: 'u1', passwordHash: '' }) {
  const user = found ? { ...found, passwordHash: found.passwordHash || storedHash } : null;
  const qb: any = {
    innerJoin: jest.fn(() => qb),
    addSelect: jest.fn(() => qb),
    where: jest.fn(() => qb),
    andWhere: jest.fn(() => qb),
    getOne: jest.fn(async () => user),
  };
  const users: any = { createQueryBuilder: jest.fn(() => qb), update: jest.fn(async () => ({ affected: 1 })) };
  return { svc: new ExternalPasswordService(users, new LoginThrottleService()), users, qb };
}

describe('ExternalPasswordService', () => {
  it('404 si no hay usuario NIO activo con ese número externo', async () => {
    const { svc, users } = build(null);
    await expect(svc.change('E1', CURRENT, 'new-pass-123')).rejects.toMatchObject({ status: 404, response: { code: 'NIO_ACCOUNT_NOT_FOUND' } });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('busca por número externo sin distinguir mayúsculas y solo usuarios activos', async () => {
    const { svc, qb } = build();
    await svc.change(' e1 ', CURRENT, 'new-pass-123');
    expect(qb.where).toHaveBeenCalledWith('u.isActive = true');
    expect(qb.andWhere).toHaveBeenCalledWith('UPPER(p.external_employee_number) = UPPER(:ext)', { ext: 'e1' });
  });

  it('400 INVALID_CURRENT_PASSWORD con la contraseña actual incorrecta (no guarda nada)', async () => {
    const { svc, users } = build();
    await expect(svc.change('E1', 'wrong-pass', 'new-pass-123')).rejects.toMatchObject({ status: 400, response: { code: 'INVALID_CURRENT_PASSWORD' } });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('tras 5 intentos fallidos bloquea (429) aunque la contraseña sea correcta', async () => {
    const { svc, users } = build();
    for (let i = 0; i < 5; i++) {
      await expect(svc.change('E1', 'wrong-pass', 'new-pass-123')).rejects.toMatchObject({ status: 400 });
    }
    await expect(svc.change('E1', CURRENT, 'new-pass-123')).rejects.toMatchObject({ status: 429 });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('el bloqueo es por número externo: otro usuario no se ve afectado', async () => {
    const { svc } = build();
    for (let i = 0; i < 5; i++) await svc.change('E1', 'wrong-pass', 'new-pass-123').catch(() => undefined);
    await expect(svc.change('E2', CURRENT, 'new-pass-123')).resolves.toEqual({ ok: true });
  });

  it('400 SAME_PASSWORD si la nueva es igual a la actual', async () => {
    const { svc, users } = build();
    await expect(svc.change('E1', CURRENT, CURRENT)).rejects.toMatchObject({ status: 400, response: { code: 'SAME_PASSWORD' } });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('400 PASSWORD_TOO_LONG si pasa de 72 bytes (caracteres multibyte)', async () => {
    const { svc, users } = build();
    await expect(svc.change('E1', CURRENT, 'ñ'.repeat(40))).rejects.toMatchObject({ status: 400, response: { code: 'PASSWORD_TOO_LONG' } });
    expect(users.update).not.toHaveBeenCalled();
  });

  it('guarda el hash bcrypt de la nueva contraseña', async () => {
    const { svc, users } = build();
    await expect(svc.change('E1', CURRENT, 'new-pass-123')).resolves.toEqual({ ok: true });
    expect(users.update).toHaveBeenCalledTimes(1);
    const [where, patch] = users.update.mock.calls[0];
    expect(where).toEqual({ id: 'u1' });
    expect(await bcrypt.compare('new-pass-123', patch.passwordHash)).toBe(true);
    expect(Object.keys(patch)).toEqual(['passwordHash']);
  });
});
