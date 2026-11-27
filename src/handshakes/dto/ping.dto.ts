import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import { CreateHandshakeDto } from './create-handshake.dto';

/** Animaciones que el NIO puede mostrar en la prueba de conexión. */
export const PING_EFFECTS = ['stars', 'cows'] as const;
export type PingEffect = (typeof PING_EFFECTS)[number];

export class PingDto extends CreateHandshakeDto {
  @ApiPropertyOptional({ enum: PING_EFFECTS, default: 'stars', description: 'Animación que se muestra en el NIO' })
  @IsOptional()
  @IsIn(PING_EFFECTS)
  effect?: PingEffect;
}
