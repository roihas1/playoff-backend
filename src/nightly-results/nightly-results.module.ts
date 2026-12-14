import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { SeriesModule } from 'src/series/series.module';
import { TeamModule } from 'src/team/team.module';
import { PlayerMatchupBetModule } from 'src/player-matchup-bet/player-matchup-bet.module';
import { SpontaneousBetModule } from 'src/spontaneous-bet/spontaneous-bet.module';
import { UserSeriesPointsModule } from 'src/user-series-points/user-series-points.module';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { BetStatUpdate } from 'src/bet-stat-update/bet-stat-update.entity';
import { NightlyResultsController } from './nightly-results.controller';
import { NightlyResultsService } from './nightly-results.service';
import { InternalApiKeyGuard } from './internal-api-key.guard';
import { PushNotificationModule } from 'src/push-notification/push-notification.module';

@Module({
  imports: [
    ConfigModule,
    SeriesModule,
    TeamModule,
    PlayerMatchupBetModule,
    SpontaneousBetModule,
    UserSeriesPointsModule,
    PushNotificationModule,
    TypeOrmModule.forFeature([PlayerMatchupBet, SpontaneousBet, BetStatUpdate]),
  ],
  controllers: [NightlyResultsController],
  providers: [NightlyResultsService, InternalApiKeyGuard],
})
export class NightlyResultsModule {}
