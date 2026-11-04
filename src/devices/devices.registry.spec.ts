import { DevicesRegistry } from './devices.registry';

const presence = (socketId: string, connectedAt: number) => ({
  deviceId: 'dev-1',
  socketId,
  userId: 'user-1',
  sid: 'sid-1',
  connectedAt,
  onShift: false,
  onLunch: false,
  onBrb: false,
  onBio: false,
});

describe('DevicesRegistry', () => {
  let registry: DevicesRegistry;
  beforeEach(() => {
    registry = new DevicesRegistry();
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('un socket obsoleto que se desconecta tarde NO borra la presencia del socket nuevo', () => {
    registry.set(presence('old', 1)); // app abierta
    registry.set(presence('new', 2)); // Exit + reabrir: el socket nuevo se registra primero
    registry.deleteBySocket('old'); // el servidor detecta tarde la caída del viejo
    expect(registry.getByUser('user-1')?.socketId).toBe('new');
    expect(registry.setOnShift('new', true)?.onShift).toBe(true);
  });

  it('la desconexión del socket vigente sí elimina la presencia', () => {
    registry.set(presence('s1', 1));
    registry.deleteBySocket('s1');
    expect(registry.getByUser('user-1')).toBeNull();
  });

  it('lunch: solo vale con turno abierto y se limpia al cerrar el turno', () => {
    registry.set(presence('s1', 1));
    expect(registry.setOnLunch('s1', true)?.onLunch).toBe(false); // sin turno no hay lunch
    registry.setOnShift('s1', true);
    expect(registry.setOnLunch('s1', true)?.onLunch).toBe(true);
    expect(registry.getByUser('user-1')?.onLunch).toBe(true);
    expect(registry.setOnLunch('s1', false)?.onLunch).toBe(false);
    registry.setOnLunch('s1', true);
    expect(registry.setOnShift('s1', false)?.onLunch).toBe(false); // clock out limpia el lunch
  });

  it('lunch: un socket desconocido no cambia nada', () => {
    expect(registry.setOnLunch('nope', true)).toBeNull();
  });

  it('brb: solo vale con turno abierto y se limpia al cerrar el turno', () => {
    registry.set(presence('s1', 1));
    expect(registry.setOnBrb('s1', true)?.onBrb).toBe(false); // sin turno no hay BRB
    registry.setOnShift('s1', true);
    expect(registry.setOnBrb('s1', true)?.onBrb).toBe(true);
    expect(registry.getByUser('user-1')?.onBrb).toBe(true);
    expect(registry.setOnBrb('s1', false)?.onBrb).toBe(false);
    registry.setOnBrb('s1', true);
    expect(registry.setOnShift('s1', false)?.onBrb).toBe(false); // clock out limpia el BRB
  });

  it('brb y lunch son excluyentes: solo una pausa abierta a la vez', () => {
    registry.set(presence('s1', 1));
    registry.setOnShift('s1', true);
    registry.setOnLunch('s1', true);
    expect(registry.setOnBrb('s1', true)).toMatchObject({ onBrb: true, onLunch: false });
    expect(registry.setOnLunch('s1', true)).toMatchObject({ onLunch: true, onBrb: false });
  });

  it('brb: un socket desconocido no cambia nada', () => {
    expect(registry.setOnBrb('nope', true)).toBeNull();
  });

  it('bio: solo vale con turno abierto y se limpia al cerrar el turno', () => {
    registry.set(presence('s1', 1));
    expect(registry.setOnBio('s1', true)?.onBio).toBe(false); // sin turno no hay bio break
    registry.setOnShift('s1', true);
    expect(registry.setOnBio('s1', true)?.onBio).toBe(true);
    expect(registry.getByUser('user-1')?.onBio).toBe(true);
    expect(registry.setOnBio('s1', false)?.onBio).toBe(false);
    registry.setOnBio('s1', true);
    expect(registry.setOnShift('s1', false)?.onBio).toBe(false); // clock out limpia el bio break
  });

  it('bio, brb y lunch son excluyentes: solo una pausa abierta a la vez', () => {
    registry.set(presence('s1', 1));
    registry.setOnShift('s1', true);
    registry.setOnLunch('s1', true);
    expect(registry.setOnBio('s1', true)).toMatchObject({ onBio: true, onLunch: false, onBrb: false });
    expect(registry.setOnBrb('s1', true)).toMatchObject({ onBrb: true, onBio: false, onLunch: false });
    expect(registry.setOnBio('s1', true)).toMatchObject({ onBio: true, onBrb: false, onLunch: false });
    expect(registry.setOnLunch('s1', true)).toMatchObject({ onLunch: true, onBio: false, onBrb: false });
  });

  it('bio: un socket desconocido no cambia nada', () => {
    expect(registry.setOnBio('nope', true)).toBeNull();
  });
});
