import { assertUnlocked, unlockPermissions } from './permissions-unlock';

describe('permissions-unlock', () => {
  const OLD = { ...process.env };
  beforeEach(() => {
    process.env.JWT_ACCESS_SECRET = 'test-secret';
    process.env.PERMISSIONS_UNLOCK_PASSWORD = 'good-pass';
  });
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('con la contraseña correcta emite un token válido solo para ese usuario', () => {
    const { token } = unlockPermissions('u1', 'good-pass');
    expect(() => assertUnlocked('u1', token)).not.toThrow();
    expect(() => assertUnlocked('u2', token)).toThrow();
  });

  it('rechaza contraseña incorrecta, token ausente, alterado o vencido', () => {
    expect(() => unlockPermissions('u3', 'bad')).toThrow('Invalid password');
    expect(() => assertUnlocked('u1', undefined)).toThrow();
    const { token } = unlockPermissions('u1', 'good-pass');
    expect(() => assertUnlocked('u1', token.slice(0, -2) + 'aa')).toThrow();
    expect(() => assertUnlocked('u1', token, Date.now() + 16 * 60_000)).toThrow();
  });

  it('falla cerrado sin variable de entorno', () => {
    delete process.env.PERMISSIONS_UNLOCK_PASSWORD;
    expect(() => unlockPermissions('u1', 'x')).toThrow('not configured');
  });

  it('bloquea tras 5 intentos fallidos', () => {
    for (let i = 0; i < 5; i++) expect(() => unlockPermissions('u9', 'bad')).toThrow('Invalid password');
    expect(() => unlockPermissions('u9', 'good-pass')).toThrow('Too many attempts');
  });
});
