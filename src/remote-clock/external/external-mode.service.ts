import { HttpException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { DevicesRegistry } from '../../devices/devices.registry';
import { User } from '../../users/entities/user.entity';
import { HANDSHAKE_MESSAGES, LocalHandshakeService } from '../local-handshake.service';
import { RemoteClockResult, RemoteClockService } from '../remote-clock.service';
import { UsersService } from '../../users/users.service';
import type { UpdateUserDto } from '../../users/dto/update-user.dto';
import { ExternalModeAction, ExternalSettableMode } from './external-mode.dto';

export type ArMode = 'NIO_AR' | 'NIO_AR_VOUT' | 'NIO_INDEPENDENT' | 'NIO_VOUT_INDEPENDENT';

/** Modo del Activity Report a partir de los dos flags del perfil. */
export function arModeOf(p: { activity_linked?: boolean | null; use_external_ar?: boolean | null } | null | undefined): ArMode {
  const linked = p?.activity_linked === true;
  const external = p?.use_external_ar === true;
  if (linked && external) return 'NIO_AR_VOUT';
  if (linked) return 'NIO_AR';
  if (external) return 'NIO_VOUT_INDEPENDENT';
  return 'NIO_INDEPENDENT';
}

const fail = (status: number, code: string, message: string) => new HttpException({ statusCode: status, code, message }, status);

/**
 * Modo NIO + AR VOUT: el Activity Report de Vout.net manda clock / lunch / BRB a la app NIO del usuario.
 * Identifica al usuario por su número EXTERNO (el que Vout conoce). Reutiliza el handshake de
 * "misma máquina" y el canal WebSocket existentes; no cambia el comportamiento de `remote-clock` para los demás modos.
 */
@Injectable()
export class ExternalModeService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly handshake: LocalHandshakeService,
    private readonly remote: RemoteClockService,
    private readonly registry: DevicesRegistry,
    private readonly usersService: UsersService,
  ) {}

  /** Usuario activo dueño de un número externo (o null). */
  async userByExternal(external: string): Promise<User | null> {
    const value = external.trim();
    if (!value) return null;
    return this.users
      .createQueryBuilder('u')
      .innerJoinAndSelect('u.profile', 'p')
      .where('u.isActive = true')
      .andWhere('UPPER(p.external_employee_number) = UPPER(:value)', { value })
      .getOne();
  }

  /** Usuario en modo NIO + AR VOUT o error 409/404 con código. */
  private async requireVoutLinked(external: string): Promise<User> {
    const user = await this.userByExternal(external);
    if (!user) throw fail(404, 'NO_NIO_USER', 'No hay un usuario NIO con ese número externo.');
    if (arModeOf(user.profile) !== 'NIO_AR_VOUT') {
      throw fail(409, 'NOT_LINKED', 'Tu usuario no está en modo NIO + AR VOUT.');
    }
    return user;
  }

  /** Estado para pintar el modo y la app en vout-net. Nunca lanza por "no encontrado". */
  async status(external: string) {
    const user = await this.userByExternal(external);
    if (!user) return { found: false as const };
    const p = this.registry.getByUser(user.id);
    return {
      found: true as const,
      mode: arModeOf(user.profile),
      connected: !!p,
      onShift: !!p && p.onShift,
    };
  }

  /**
   * Vout cambia el modo del usuario (por su número externo). Reutiliza `UsersService.update`: mismas reglas que la
   * página Users del NIO y mismo aviso en vivo a la app de escritorio (`profile:linked`).
   *   NIO         → activity_linked=false, use_external_ar=false
   *   NIO_AR_VOUT → activity_linked=true,  use_external_ar=true
   */
  async setMode(external: string, mode: ExternalSettableMode): Promise<{ ok: true; mode: ArMode }> {
    const user = await this.userByExternal(external);
    if (!user) throw fail(404, 'NO_NIO_USER', 'No hay un usuario NIO con ese número externo.');
    const linked = mode === 'NIO_AR_VOUT';
    await this.usersService.update(user.id, { profile: { activity_linked: linked, use_external_ar: linked } } as unknown as UpdateUserDto);
    return { ok: true, mode: linked ? 'NIO_AR_VOUT' : 'NIO_INDEPENDENT' };
  }

  async issueHandshake(external: string): Promise<{ nonce: string; expires_at: string }> {
    const user = await this.requireVoutLinked(external);
    return this.handshake.issue(user.id);
  }

  /** Verifica las 3 validaciones (nonce de un solo uso) y manda el comando a la app. */
  async request(external: string, action: ExternalModeAction, nonce: string): Promise<RemoteClockResult> {
    const user = await this.requireVoutLinked(external);
    const code = this.handshake.evaluate(user.id, nonce);
    if (code) throw fail(409, code, HANDSHAKE_MESSAGES[code]);
    return this.remote.requestForExternalMode(user.id, action);
  }
}
