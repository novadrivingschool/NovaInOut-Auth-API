import { IsIn, IsNotEmpty, IsString, Length, MaxLength } from 'class-validator';

/** Acciones que el AR de Vout puede mandar a la app NIO en el modo NIO + AR VOUT. */
export const EXTERNAL_MODE_ACTIONS = ['CLOCK_IN', 'CLOCK_OUT', 'LUNCH_IN', 'LUNCH_OUT', 'BRB_IN', 'BRB_OUT', 'BIO_IN', 'BIO_OUT'] as const;
export type ExternalModeAction = (typeof EXTERNAL_MODE_ACTIONS)[number];

export class ExternalHandshakeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  external_employee_number: string;
}

export class ExternalRequestDto extends ExternalHandshakeDto {
  @IsIn(EXTERNAL_MODE_ACTIONS as unknown as string[])
  action: ExternalModeAction;

  /** Nonce del handshake "misma máquina": obligatorio en TODAS las acciones de este modo. */
  @IsString()
  @Length(16, 128)
  nonce: string;
}

/** Modos que Vout puede asignar a un usuario: "NIO" (independiente) o "NIO + AR VOUT" (vinculado al AR de Vout). */
export const EXTERNAL_SETTABLE_MODES = ['NIO', 'NIO_AR_VOUT'] as const;
export type ExternalSettableMode = (typeof EXTERNAL_SETTABLE_MODES)[number];

export class ExternalSetModeDto extends ExternalHandshakeDto {
  @IsIn(EXTERNAL_SETTABLE_MODES as unknown as string[])
  mode: ExternalSettableMode;
}
