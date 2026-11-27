import { Body, Controller, HttpCode, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../decorators/public.decorator';
import { ExternalServiceKeyGuard } from '../../remote-clock/external/external-service-key.guard';
import { ExternalChangePasswordDto } from './external-password.dto';
import { ExternalPasswordService } from './external-password.service';

/**
 * Server-to-server (backend NIO → auth-api): cambio de contraseña desde My NIO (vout-net).
 * Público para el JwtAuthGuard global, protegido por `x-service-key` (= VOUT_SERVICE_KEY).
 */
@ApiTags('auth (external / Vout)')
@Public()
@UseGuards(ExternalServiceKeyGuard)
@Controller('auth/external')
export class ExternalPasswordController {
  constructor(private readonly service: ExternalPasswordService) {}

  @Post('password')
  @HttpCode(200)
  @ApiOperation({ summary: 'Cambia la contraseña del usuario NIO vinculado a un número externo (exige la contraseña actual)' })
  @ApiResponse({ status: 200, description: '{ ok: true }' })
  @ApiResponse({ status: 400, description: 'INVALID_CURRENT_PASSWORD | SAME_PASSWORD | PASSWORD_TOO_LONG | validación' })
  @ApiResponse({ status: 404, description: 'NIO_ACCOUNT_NOT_FOUND' })
  @ApiResponse({ status: 429, description: 'TOO_MANY_ATTEMPTS' })
  change(@Body() dto: ExternalChangePasswordDto) {
    return this.service.change(dto.external_employee_number, dto.current_password, dto.new_password);
  }
}
