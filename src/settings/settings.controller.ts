import { Body, Controller, Get, Put, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { UpdateCaptureIntervalDto } from './dto/update-capture-interval.dto';
import { SettingsService } from './settings.service';
import { RequireView } from '../auth/decorators/require-view.decorator';
import { ViewAccessGuard } from '../auth/guards/view-access.guard';

@ApiTags('Settings')
@Controller('settings')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  /** Lo lee cualquier usuario autenticado (la app de escritorio lo necesita). */
  @Get('capture-interval')
  @ApiOperation({ summary: 'Intervalo global de registro de actividad/capturas' })
  getCaptureInterval() {
    return this.settings.getCaptureInterval();
  }

  /** Solo quien tenga la vista `settings` (super_admin siempre). */
  @Put('capture-interval')
  @RequireView('settings')
  @UseGuards(ViewAccessGuard)
  @ApiOperation({ summary: 'Cambia el intervalo global (se propaga a todos los dispositivos)' })
  updateCaptureInterval(@Req() req: Request, @Body() dto: UpdateCaptureIntervalDto) {
    const me = req.user as { userId?: string } | undefined;
    return this.settings.setCaptureInterval(dto.seconds, me?.userId ?? null);
  }
}
