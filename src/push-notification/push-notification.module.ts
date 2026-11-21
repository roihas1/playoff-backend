import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from 'src/auth/auth.module';
import { PushSubscription } from './push-subscription.entity';
import { PushNotificationEvent } from './push-notification-event.entity';
import { PushDelivery } from './push-delivery.entity';
import { PushNotificationRepository } from './push-notification.repository';
import { PushNotificationService } from './push-notification.service';
import { PushNotificationWorker } from './push-notification.worker';
import { PushNotificationController } from './push-notification.controller';

@Module({
  imports: [
    ConfigModule,
    AuthModule,
    TypeOrmModule.forFeature([
      PushSubscription,
      PushNotificationEvent,
      PushDelivery,
    ]),
  ],
  controllers: [PushNotificationController],
  providers: [
    PushNotificationRepository,
    PushNotificationService,
    PushNotificationWorker,
  ],
  exports: [PushNotificationService],
})
export class PushNotificationModule {}
