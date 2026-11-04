import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength, MinLength } from 'class-validator';

export class UnlockPermissionsDto {
  @ApiProperty({ description: 'Contraseña de PERMISSIONS_UNLOCK_PASSWORD' })
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password: string;
}
