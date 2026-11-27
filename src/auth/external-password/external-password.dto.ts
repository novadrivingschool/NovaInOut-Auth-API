import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

/** Cambio de contraseña del NIO pedido desde My NIO (vout-net → vout-api → backend NIO → auth-api). */
export class ExternalChangePasswordDto {
  /** Número externo (Vout) del usuario; vout-api lo toma del JWT de Vout, nunca del cliente. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  external_employee_number: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  current_password: string;

  /** Misma regla que el alta de usuarios (mínimo 8). Tope de 72: bcrypt ignora lo que pasa de 72 bytes. */
  @IsString()
  @MinLength(8, { message: 'Password must be at least 8 characters' })
  @MaxLength(72, { message: 'Password must be at most 72 characters' })
  new_password: string;
}
