import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequireView } from '../auth/decorators/require-view.decorator';
import { ViewAccessGuard } from '../auth/guards/view-access.guard';
import { MasterScheduleQueryDto } from './dto/schedule-event.dto';
import { MasterScheduleService } from './master-schedule.service';

@ApiTags('master-schedule')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Requiere rol admin o super_admin' })
@RequireView('master-schedule')
@UseGuards(ViewAccessGuard)
@Controller('master-schedule')
export class MasterScheduleController {
  constructor(private readonly service: MasterScheduleService) {}

  @Get()
  @ApiOkResponse({
    description:
      'Grilla del equipo: horario base + eventos resueltos por persona y fecha',
  })
  @ApiBadRequestResponse({ description: 'Rango inválido o mayor a 42 días' })
  grid(@Query() query: MasterScheduleQueryDto) {
    return this.service.grid(query);
  }
}
