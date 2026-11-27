import { HttpException, Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import * as bcrypt from 'bcrypt';
import { Repository } from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { LoginThrottleService } from '../login-throttle.service';

/** Mismo costo que UsersService (alta y edición de usuarios). */
const SALT_ROUNDS = 12;
/** bcrypt solo usa los primeros 72 bytes: una contraseña más larga se truncaría sin avisar. */
const BCRYPT_MAX_BYTES = 72;

const fail = (status: number, code: string, message: string) => new HttpException({ statusCode: status, code, message }, status);

/**
 * Cambio de contraseña del NIO por el propio usuario, desde My NIO (Vout). El usuario se identifica por
 * su número EXTERNO (lo garantiza vout-api con el JWT de Vout) y debe confirmar su contraseña actual.
 *
 * - Lockout: 5 contraseñas actuales incorrectas en 15 min → 429 durante 15 min (LoginThrottleService).
 *   Contador propio por número externo, separado del login: todas las llamadas llegan desde vout-api
 *   (misma IP), así que el límite por IP del login no sirve aquí; se pasa la misma clave como "ip".
 * - No revoca las sesiones abiertas (igual que cuando un admin cambia la contraseña en Users): revocar la
 *   sesión de la app de escritorio la cerraría a media jornada. La nueva contraseña aplica al siguiente login.
 */
@Injectable()
export class ExternalPasswordService {
  private readonly log = new Logger(ExternalPasswordService.name);

  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly throttle: LoginThrottleService,
  ) {}

  async change(external: string, currentPassword: string, newPassword: string): Promise<{ ok: true }> {
    const ext = external.trim();
    if (!ext) throw fail(400, 'INVALID_EXTERNAL_EMPLOYEE_NUMBER', 'external_employee_number is required.');

    const key = `nio-password:${ext.toUpperCase()}`;
    this.throttle.check(key, key);

    const user = await this.users
      .createQueryBuilder('u')
      .innerJoin('u.profile', 'p')
      .addSelect('u.passwordHash')
      .where('u.isActive = true')
      .andWhere('UPPER(p.external_employee_number) = UPPER(:ext)', { ext })
      .getOne();
    if (!user) throw fail(404, 'NIO_ACCOUNT_NOT_FOUND', 'No NIO account is linked to this user.');

    const valid = !!user.passwordHash && (await bcrypt.compare(currentPassword, user.passwordHash));
    if (!valid) {
      this.throttle.registerFailure(key, key);
      this.log.warn(`Cambio de contraseña desde My NIO rechazado (contraseña actual incorrecta) para el usuario ${user.id}`);
      throw fail(400, 'INVALID_CURRENT_PASSWORD', 'The current password is incorrect.');
    }
    this.throttle.registerSuccess(key, key);

    if (newPassword === currentPassword) {
      throw fail(400, 'SAME_PASSWORD', 'The new password must be different from the current one.');
    }
    if (Buffer.byteLength(newPassword, 'utf8') > BCRYPT_MAX_BYTES) {
      throw fail(400, 'PASSWORD_TOO_LONG', 'The new password is too long.');
    }

    await this.users.update({ id: user.id }, { passwordHash: await bcrypt.hash(newPassword, SALT_ROUNDS) });
    this.log.log(`Contraseña cambiada desde My NIO (Vout) para el usuario ${user.id}`);
    return { ok: true };
  }
}
