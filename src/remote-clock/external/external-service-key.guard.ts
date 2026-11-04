import { CanActivate, ExecutionContext, Injectable, InternalServerErrorException, Logger, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'crypto';

/**
 * Server-to-server (backend NIO → auth-api) para el modo NIO + AR VOUT.
 * Exige `x-service-key` igual a `VOUT_SERVICE_KEY` (misma clave compartida con el backend NIO y vout-api).
 * Falla CERRADO si la env no está configurada. Comparación en tiempo constante.
 */
@Injectable()
export class ExternalServiceKeyGuard implements CanActivate {
  private readonly log = new Logger(ExternalServiceKeyGuard.name);

  constructor(private readonly config: ConfigService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const expected = this.config.get<string>('VOUT_SERVICE_KEY')?.trim();
    if (!expected) {
      this.log.error('VOUT_SERVICE_KEY no configurada: remote-clock/external deshabilitado');
      throw new InternalServerErrorException('External AR misconfigured');
    }
    const raw = ctx.switchToHttp().getRequest().headers?.['x-service-key'];
    const provided = Array.isArray(raw) ? raw[0] : raw;
    if (typeof provided !== 'string' || !provided) throw new UnauthorizedException('Service key requerida');
    const a = createHash('sha256').update(provided).digest();
    const b = createHash('sha256').update(expected).digest();
    if (!timingSafeEqual(a, b)) {
      this.log.warn('x-service-key inválida');
      throw new UnauthorizedException('Service key inválida');
    }
    return true;
  }
}
