import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { GetUser, AuthUserPayload } from 'src/auth/get-user.decorator';
import { PushNotificationService } from './push-notification.service';
import { SubscribePushDto, UnsubscribePushDto } from './dto/subscribe-push.dto';

@Controller('push-notifications')
@UseGuards(JwtAuthGuard)
export class PushNotificationController {
  private readonly logger = new Logger('PushNotificationController', {
    timestamp: true,
  });

  constructor(private readonly pushService: PushNotificationService) {}

  @Get('public-key')
  getPublicKey(): { publicKey: string | null } {
    return { publicKey: this.pushService.getPublicKey() };
  }

  /** Whether this device endpoint is stored for the current user. */
  @Get('status')
  async status(
    @GetUser() user: AuthUserPayload,
    @Query('endpoint') endpoint?: string,
  ): Promise<{ registered: boolean }> {
    if (!endpoint || typeof endpoint !== 'string' || endpoint.length > 2048) {
      return { registered: false };
    }
    const registered = await this.pushService.isEndpointRegistered(
      user.id,
      endpoint,
    );
    return { registered };
  }

  @Post('subscribe')
  async subscribe(
    @GetUser() user: AuthUserPayload,
    @Body() dto: SubscribePushDto,
  ): Promise<{ id: string }> {
    this.logger.log(`Subscribe push userId=${user.id}`);
    const sub = await this.pushService.upsertSubscription(user.id, dto);
    return { id: sub.id };
  }

  @Delete('subscribe')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unsubscribe(
    @GetUser() user: AuthUserPayload,
    @Body() dto: UnsubscribePushDto,
  ): Promise<void> {
    this.logger.log(`Unsubscribe push userId=${user.id}`);
    await this.pushService.removeSubscription(user.id, dto.endpoint);
  }
}
