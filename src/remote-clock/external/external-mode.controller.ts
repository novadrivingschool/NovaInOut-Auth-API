import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../auth/decorators/public.decorator';
import { AdminEmployeeDto, AdminScreenshotDto } from '../dto/remote-clock.dto';
import { RemoteClockService } from '../remote-clock.service';
import { ExternalHandshakeDto, ExternalRequestDto, ExternalSetModeDto } from './external-mode.dto';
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
  constructor(
    private readonly service: ExternalModeService,
    private readonly remote: RemoteClockService,
  ) {}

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

  @Post('mode')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout cambia el modo del usuario: NIO (independiente) o NIO_AR_VOUT (vinculado)' })
  setMode(@Body() dto: ExternalSetModeDto) {
    return this.service.setMode(dto.external_employee_number, dto.mode);
  }

  // ── Force clock out iniciado desde Vout (mismas acciones que `remote-clock/admin/*`, sin token de admin NIO) ──

  @Post('admin/lunch-back')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout force clock out: la app del empleado en lunch registra el regreso (con screenshot). Siempre 200.' })
  adminLunchBack(@Body() dto: AdminEmployeeDto) {
    return this.remote.requestForcedLunchBack(dto.employee_number);
  }

  @Post('admin/brb-back')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout force clock out: la app del empleado en BRB registra el regreso (con screenshot). Siempre 200.' })
  adminBrbBack(@Body() dto: AdminEmployeeDto) {
    return this.remote.requestForcedBrbBack(dto.employee_number);
  }

  @Post('admin/bio-back')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout force clock out: la app del empleado en bio break registra el regreso (con screenshot). Siempre 200.' })
  adminBioBack(@Body() dto: AdminEmployeeDto) {
    return this.remote.requestForcedBioBack(dto.employee_number);
  }

  @Post('admin/force-screenshot')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout force clock out: screenshot de la app para el CLOCK_OUT forzado. Siempre 200.' })
  adminForceScreenshot(@Body() dto: AdminScreenshotDto) {
    return this.remote.requestForcedScreenshot(dto.employee_number, dto.record_id);
  }

  @Post('admin/records-changed')
  @HttpCode(200)
  @ApiOperation({ summary: 'Vout force clock out: avisa a la app del empleado que recargue sus registros' })
  adminRecordsChanged(@Body() dto: AdminEmployeeDto) {
    return this.remote.notifyRecordsChanged(dto.employee_number);
  }
}
