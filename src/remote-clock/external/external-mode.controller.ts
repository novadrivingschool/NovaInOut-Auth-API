import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { ExternalHandshakeDto, ExternalRequestDto } from './external-mode.dto';
import { ExternalModeService } from './external-mode.service';
import { ExternalServiceKeyGuard } from './external-service-key.guard';

/**
 * Modo NIO + AR VOUT (server-to-server desde el backend NIO). Público para el JwtAuthGuard global,
 * protegido por `x-service-key`. El usuario se identifica por su número externo; vout-api lo toma del JWT de Vout.
 */
@ApiTags('remote-clock (external AR / Vout)')
@Public()
@UseGuards(ExternalServiceKeyGuard)
@Controller('remote-clock/external')
export class ExternalModeController {
  constructor(private readonly service: ExternalModeService) {}

  @Get('status')
  @ApiOperation({ summary: 'Modo del usuario y estado de su app NIO (por número externo)' })
  status(@Query('external_employee_number') external?: string) {
    return this.service.status(external ?? '');
  }

  @Post('handshake')
  @HttpCode(200)
  @ApiOperation({ summary: 'Emite el nonce del handshake "misma máquina" para el usuario en modo NIO + AR VOUT' })
  handshake(@Body() dto: ExternalHandshakeDto) {
    return this.service.issueHandshake(dto.external_employee_number);
  }

  @Post('request')
  @HttpCode(200)
  @ApiOperation({ summary: 'Manda clock / lunch / BRB a la app NIO (exige el nonce canjeado por la app local)' })
  request(@Body() dto: ExternalRequestDto) {
    return this.service.request(dto.external_employee_number, dto.action, dto.nonce);
  }
}
