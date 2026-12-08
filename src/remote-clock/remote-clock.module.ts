import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DevicesModule } from '../devices/devices.module';
import { User } from '../users/entities/user.entity';
import { UsersModule } from '../users/users.module';
import { RemoteClockController } from './remote-clock.controller';
import { RemoteClockService } from './remote-clock.service';
import { LocalHandshakeService } from './local-handshake.service';
import { ExternalModeController } from './external/external-mode.controller';
import { ExternalModeService } from './external/external-mode.service';
import { ExternalServiceKeyGuard } from './external/external-service-key.guard';

@Module({
  imports: [ConfigModule, DevicesModule, UsersModule, TypeOrmModule.forFeature([User])],
  controllers: [RemoteClockController, ExternalModeController],
  providers: [RemoteClockService, LocalHandshakeService, ExternalModeService, ExternalServiceKeyGuard],
})
export class RemoteClockModule {}
