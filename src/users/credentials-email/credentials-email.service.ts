import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Role } from '../entities/user.entity';
import { UsersService, bulkDefaultPassword } from '../users.service';
import type {
  CredentialsEmailItemResult,
  CredentialsEmailResult,
} from './credentials-email.dto';

export interface CredentialsEmailActor {
  userId?: string;
  roles?: string[];
}

const EMAIL_TIMEOUT_MS = 30_000;

/**
 * Envía a cada usuario su employee number y la contraseña por defecto vía el módulo `nio-email`
 * del email_service. El navegador nunca habla con el email_service (llevaría la API key).
 *
 * Por cada usuario: restablece la contraseña a la inicial y envía el correo, para que lo enviado
 * siempre sea verdad. Si el envío falla, la contraseña ya quedó en la inicial: se informa como
 * `failed` y el admin puede reintentar.
 */
@Injectable()
export class CredentialsEmailService {
  private readonly logger = new Logger('UsersCredentialsEmail');

  constructor(private readonly usersService: UsersService) {}

  /** Lee la configuración en cada uso; falla ANTES de tocar contraseñas si falta algo. */
  private config(): { url: string; apiKey: string; webUrl?: string } {
    const url = (process.env.EMAIL_SERVICE_URL ?? '').trim().replace(/\/+$/, '');
    const apiKey = (process.env.EMAIL_SERVICE_API_KEY ?? '').trim();
    if (!url || !apiKey) {
      throw new ServiceUnavailableException(
        'Email service is not configured (EMAIL_SERVICE_URL / EMAIL_SERVICE_API_KEY)',
      );
    }
    const webUrl = (process.env.NIO_WEB_URL ?? '').trim() || undefined;
    return { url, apiKey, webUrl };
  }

  private async post(
    cfg: { url: string; apiKey: string },
    body: Record<string, unknown>,
  ): Promise<void> {
    const res = await fetch(`${cfg.url}/nio-email/credentials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': cfg.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
    });
    if (!res.ok) {
      // El cuerpo del email_service no incluye la contraseña; aun así se recorta.
      const detail = (await res.text().catch(() => '')).slice(0, 200);
      throw new Error(`email service responded ${res.status}${detail ? `: ${detail}` : ''}`);
    }
  }

  async send(userIds: string[], actor: CredentialsEmailActor): Promise<CredentialsEmailResult> {
    const cfg = this.config();
    const actorIsSuperAdmin = !!actor.roles?.includes(Role.SUPER_ADMIN);

    const actorUser = actor.userId ? await this.usersService.findOne(actor.userId) : null;
    const sentBy =
      [actorUser?.profile?.firstName, actorUser?.profile?.lastName].filter(Boolean).join(' ').trim() ||
      'Nova IT';

    const results: CredentialsEmailItemResult[] = [];

    for (const userId of userIds) {
      const user = await this.usersService.findOne(userId);
      const employeeNumber = user?.profile?.employee_number ?? null;
      const email = user?.email?.trim() || null;
      const base = { userId, employeeNumber, email };

      const skip = (reason: string) => results.push({ ...base, status: 'skipped', reason });

      if (!user) { skip('User not found'); continue; }
      if (!user.isActive) { skip('User is inactive'); continue; }
      if (!email) { skip('User has no email'); continue; }
      if (!employeeNumber) { skip('User has no employee number'); continue; }
      if (user.roles?.includes(Role.SUPER_ADMIN) && !actorIsSuperAdmin) {
        skip('Only a super admin can send credentials to a super admin');
        continue;
      }

      try {
        await this.usersService.resetPasswordToDefault(userId);
        const fullName =
          [user.profile?.firstName, user.profile?.lastName].filter(Boolean).join(' ').trim() ||
          employeeNumber;
        await this.post(cfg, {
          recipient: email,
          employee_number: employeeNumber,
          full_name: fullName,
          password: bulkDefaultPassword(),
          ...(cfg.webUrl ? { web_url: cfg.webUrl } : {}),
          sent_by: sentBy,
        });
        results.push({ ...base, status: 'sent' });
      } catch (err: any) {
        // Nunca se loguea la contraseña ni el cuerpo enviado.
        this.logger.error(`Credentials email failed: user=${userId} (${err?.message ?? err})`);
        results.push({
          ...base,
          status: 'failed',
          reason: 'Could not send the email (password was reset to the default; retry)',
        });
      }
    }

    const count = (s: string) => results.filter((r) => r.status === s).length;
    this.logger.log(
      `Credentials email by ${actor.userId ?? 'unknown'}: sent=${count('sent')} skipped=${count('skipped')} failed=${count('failed')}`,
    );
    return {
      total: results.length,
      sent: count('sent'),
      skipped: count('skipped'),
      failed: count('failed'),
      results,
    };
  }
}
