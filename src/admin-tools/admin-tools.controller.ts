import {
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { Role } from 'src/auth/user-role.enum';
import { GetUser } from 'src/auth/get-user.decorator';
import { User } from 'src/auth/user.entity';
import { AdminToolsService } from './admin-tools.service';
import { BulkCreateBetsDto } from './dto/bulk-create-bets.dto';
import { CloneBetsDto } from './dto/clone-bets.dto';
import { BulkCreateSeriesDto } from './dto/bulk-create-series.dto';
import {
  GetPlayerNamesQueryDto,
  PlayerNameUsage,
} from './dto/get-player-names-query.dto';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { Series } from 'src/series/series.entity';

@Controller('admin')
@UseGuards(JwtAuthGuard)
export class AdminToolsController {
  private logger = new Logger('AdminToolsController', { timestamp: true });

  constructor(private readonly adminToolsService: AdminToolsService) {}

  @Post('bets/bulk')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async bulkCreateBets(
    @Body() dto: BulkCreateBetsDto,
    @GetUser() user: User,
  ): Promise<{
    playerMatchupBets: PlayerMatchupBet[];
    spontaneousBets: SpontaneousBet[];
  }> {
    this.logger.log(
      `User "${user.username}" bulk creating bets matchups=${dto.playerMatchupBets?.length ?? 0} spontaneous=${dto.spontaneousBets?.length ?? 0}`,
    );
    return this.adminToolsService.bulkCreateBets(dto);
  }

  @Post('series/:id/clone-bets')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async cloneBets(
    @Param('id') sourceSeriesId: string,
    @Body() dto: CloneBetsDto,
    @GetUser() user: User,
  ): Promise<{
    playerMatchupBets: PlayerMatchupBet[];
    spontaneousBets: SpontaneousBet[];
  }> {
    this.logger.log(
      `User "${user.username}" cloning bets from series ${sourceSeriesId} to ${dto.targetSeriesId}`,
    );
    return this.adminToolsService.cloneBets(sourceSeriesId, dto);
  }

  @Get('player-names')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async getPlayerNames(
    @Query() query: GetPlayerNamesQueryDto,
    @GetUser() user: User,
  ): Promise<PlayerNameUsage[]> {
    this.logger.log(
      `User "${user.username}" looking up player names q="${query.q ?? ''}"`,
    );
    return this.adminToolsService.getPlayerNames(query);
  }

  @Post('series/bulk')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async bulkCreateSeries(
    @Body() dto: BulkCreateSeriesDto,
    @GetUser() user: User,
  ): Promise<Series[]> {
    this.logger.log(
      `User "${user.username}" bulk creating series count=${dto.series.length}`,
    );
    return this.adminToolsService.bulkCreateSeries(dto);
  }
}
