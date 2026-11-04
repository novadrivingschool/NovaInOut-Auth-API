import { ApiProperty } from '@nestjs/swagger';
import { ArrayUnique, IsArray, IsIn } from 'class-validator';
import { VIEW_KEYS } from '../view-permissions';

export class UpdateViewPermissionsDto {
  @ApiProperty({
    enum: VIEW_KEYS,
    isArray: true,
    example: ['activity-report', 'screenshots'],
    description:
      'Lista COMPLETA de vistas permitidas. Reemplaza la anterior; vacía = sin acceso a ninguna.',
  })
  @IsArray()
  @ArrayUnique()
  @IsIn(VIEW_KEYS as unknown as string[], { each: true })
  viewPermissions: string[];
}
