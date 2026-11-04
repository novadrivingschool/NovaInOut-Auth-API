import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequireView } from '../auth/decorators/require-view.decorator';
import { ViewAccessGuard } from '../auth/guards/view-access.guard';
import {
  CreateScheduleEventDto,
  ListScheduleEventsQueryDto,
  ScheduleEventHistoryQueryDto,
  UpdateScheduleEventDto,
} from './dto/schedule-event.dto';
import { ScheduleEvent } from './entities/schedule-event.entity';
import { ScheduleEventsService } from './schedule-events.service';

type AuthenticatedRequest = { user?: { userId?: string } };

const actorOf = (req: AuthenticatedRequest) => req.user?.userId ?? null;

@ApiTags('schedule-events')
@ApiBearerAuth()
@ApiForbiddenResponse({ description: 'Requiere la vista master-schedule' })
@RequireView('master-schedule')
@UseGuards(ViewAccessGuard)
@Controller('users/:userId/schedule-events')
export class ScheduleEventsController {
  constructor(private readonly service: ScheduleEventsService) {}

  @RequireView('master-schedule', 'users')
  @Get()
  @ApiOkResponse({ type: ScheduleEvent, isArray: true })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  list(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: ListScheduleEventsQueryDto,
  ) {
    return this.service.list(userId, query);
  }

  @RequireView('master-schedule', 'users')
  @Get('history')
  @ApiOkResponse({ description: 'Bitácora de cambios, más reciente primero' })
  history(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Query() query: ScheduleEventHistoryQueryDto,
  ) {
    return this.service.history(userId, query);
  }

  @Post()
  @HttpCode(201)
  @ApiConflictResponse({ description: 'Se traslapa con otro evento del usuario' })
  create(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: CreateScheduleEventDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.create(userId, dto, actorOf(req));
  }

  @Patch(':eventId')
  @ApiConflictResponse({ description: 'Se traslapa con otro evento del usuario' })
  update(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Body() dto: UpdateScheduleEventDto,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.update(userId, eventId, dto, actorOf(req));
  }

  @Delete(':eventId')
  @HttpCode(204)
  remove(
    @Param('userId', ParseUUIDPipe) userId: string,
    @Param('eventId', ParseUUIDPipe) eventId: string,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.service.remove(userId, eventId, actorOf(req));
  }
}
