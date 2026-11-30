import { ApiProperty } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

/**
 * Tope por petición: cada envío cuesta un bcrypt (12 rondas) + una llamada al email_service.
 * Para "todos", el front envía por lotes de este tamaño.
 */
export const CREDENTIALS_EMAIL_MAX_USERS = 20;

export class SendCredentialsEmailDto {
  @ApiProperty({
    type: [String],
    maxItems: CREDENTIALS_EMAIL_MAX_USERS,
    description: 'IDs de usuarios a quienes se les restablece la contraseña por defecto y se les envía por correo.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CREDENTIALS_EMAIL_MAX_USERS)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  userIds: string[];
}

export type CredentialsEmailStatus = 'sent' | 'skipped' | 'failed';

export interface CredentialsEmailItemResult {
  userId: string;
  employeeNumber: string | null;
  email: string | null;
  status: CredentialsEmailStatus;
  /** Motivo cuando no es 'sent'. */
  reason?: string;
}

export interface CredentialsEmailResult {
  total: number;
  sent: number;
  skipped: number;
  failed: number;
  results: CredentialsEmailItemResult[];
}
