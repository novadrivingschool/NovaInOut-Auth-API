import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { EmployeeScheduleDay } from './entities/employee-schedule-day.entity';
import { EmployeeScheduleRevision } from './entities/employee-schedule-revision.entity';
import { EmployeeSchedule } from './entities/employee-schedule.entity';
import { ScheduleEventRevision } from './entities/schedule-event-revision.entity';
import { ScheduleEvent } from './entities/schedule-event.entity';
import { MasterScheduleController } from './master-schedule.controller';
import { MasterScheduleService } from './master-schedule.service';
import { ScheduleEventsController } from './schedule-events.controller';
import { ScheduleEventsService } from './schedule-events.service';
import { SchedulesController } from './schedules.controller';
import { SchedulesService } from './schedules.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([
      EmployeeSchedule,
      EmployeeScheduleDay,
      EmployeeScheduleRevision,
      ScheduleEvent,
      ScheduleEventRevision,
      User,
    ]),
  ],
  controllers: [
    SchedulesController,
    ScheduleEventsController,
    MasterScheduleController,
  ],
  providers: [SchedulesService, ScheduleEventsService, MasterScheduleService],
  exports: [SchedulesService, ScheduleEventsService, MasterScheduleService],
})
export class SchedulesModule {}
