import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsObject,
  IsOptional,
  ValidateNested,
} from 'class-validator';
import { QueryFiltersDto } from './query-filters.dto';

/** Tope por petición: cada alta cuesta un bcrypt (12 rondas); el front envía por lotes. */
export const BULK_USERS_MAX_ROWS = 100;

/**
 * Cuerpo de `POST /users/bulk` y `PATCH /users/bulk`.
 *
 * Las filas se declaran sin tipar a propósito: el `ValidationPipe` global rechazaría TODO el lote
 * ante una sola fila inválida. Cada fila se valida en el servicio (`UsersService.bulk*`) y los
 * errores se reportan fila por fila.
 */
export class BulkUsersDto {
  @ApiProperty({
    type: 'array',
    items: { type: 'object' },
    maxItems: BULK_USERS_MAX_ROWS,
    description:
      'Alta: forma de CreateUserDto. Edición: igual que UpdateUserDto más `employee_number` (clave). `row` opcional = nº de fila en el archivo.',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(BULK_USERS_MAX_ROWS)
  @IsObject({ each: true })
  rows: Record<string, any>[];
}

/** Cuerpo de `POST /users/bulk/template`. */
export class BulkTemplateDto {
  @ApiProperty({ enum: ['create', 'update'] })
  @IsIn(['create', 'update'])
  mode: 'create' | 'update';

  @ApiPropertyOptional({
    type: QueryFiltersDto,
    description:
      'Solo en modo update: usuarios que se precargan en la plantilla (mismos filtros del listado).',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => QueryFiltersDto)
  filter?: QueryFiltersDto;
}

/** Cuerpo de `POST /users/bulk/report` (resultado de una carga, para descargarlo en Excel). */
export class BulkReportDto {
  @ApiProperty({ type: 'array', items: { type: 'object' } })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5000)
  @IsObject({ each: true })
  results: Record<string, any>[];
}

export interface BulkRowResult {
  /** Número de fila tal como lo envió el cliente (o posición 1-based en el lote). */
  row: number;
  /** Identificador legible de la fila: employee_number, email o nombre. */
  key: string;
  ok: boolean;
  id?: string;
  employee_number?: string;
  error?: string;
}

export interface BulkUsersResult {
  total: number;
  succeeded: number;
  failed: number;
  results: BulkRowResult[];
}
