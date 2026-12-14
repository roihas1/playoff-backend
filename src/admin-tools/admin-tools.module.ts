import { forwardRef, Module } from '@nestjs/common';
import { AdminToolsController } from './admin-tools.controller';
import { AdminToolsService } from './admin-tools.service';
import { SeriesModule } from 'src/series/series.module';
import { UserMissingBetsModule } from 'src/user-missing-bets/user-missing-bets.module';
import { AuthModule } from 'src/auth/auth.module';

@Module({
  imports: [
    forwardRef(() => AuthModule),
    forwardRef(() => SeriesModule),
    forwardRef(() => UserMissingBetsModule),
  ],
  controllers: [AdminToolsController],
  providers: [AdminToolsService],
  exports: [AdminToolsService],
})
export class AdminToolsModule {}
