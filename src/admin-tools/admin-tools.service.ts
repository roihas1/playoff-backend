import {
  BadRequestException,
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import {
  BulkCreateBetsDto,
  bulkCreateBetsHasRows,
} from './dto/bulk-create-bets.dto';
import { CloneBetsDto } from './dto/clone-bets.dto';
import { BulkCreateSeriesDto } from './dto/bulk-create-series.dto';
import {
  GetPlayerNamesQueryDto,
  PlayerNameUsage,
} from './dto/get-player-names-query.dto';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { Series } from 'src/series/series.entity';
import { SeriesService } from 'src/series/series.service';
import { AppCacheService } from 'src/memory-cache/app-cache.service';
import { invalidateAfterSeriesMetadataChange } from 'src/memory-cache/cache-invalidation.util';
import { UserMissingBetsService } from 'src/user-missing-bets/user-missing-bets.service';
import { CreatePlayerMatchupBetDto } from 'src/player-matchup-bet/dto/create-player-matchup-bet.dto';
import { CreateSpontaneousBetDto } from 'src/spontaneous-bet/dto/create-spontaneous-bet.dto';

@Injectable()
export class AdminToolsService {
  private logger = new Logger('AdminToolsService', { timestamp: true });

  constructor(
    private readonly dataSource: DataSource,
    private readonly seriesService: SeriesService,
    private readonly appCache: AppCacheService,
    @Inject(forwardRef(() => UserMissingBetsService))
    private readonly userMissingBetsService: UserMissingBetsService,
  ) {}

  async bulkCreateBets(dto: BulkCreateBetsDto): Promise<{
    playerMatchupBets: PlayerMatchupBet[];
    spontaneousBets: SpontaneousBet[];
  }> {
    const matchupCount = dto.playerMatchupBets?.length ?? 0;
    const spontaneousCount = dto.spontaneousBets?.length ?? 0;
    this.logger.log(
      `Bulk create bets start matchups=${matchupCount} spontaneous=${spontaneousCount}`,
    );

    if (!bulkCreateBetsHasRows(dto)) {
      throw new BadRequestException(
        'Provide at least one playerMatchupBets or spontaneousBets row.',
      );
    }

    try {
      const result = await this.dataSource.transaction(async (manager) => {
        const playerMatchupBets: PlayerMatchupBet[] = [];
        const spontaneousBets: SpontaneousBet[] = [];

        for (const row of dto.playerMatchupBets ?? []) {
          playerMatchupBets.push(
            await this.insertPlayerMatchupBet(manager, row),
          );
        }
        for (const row of dto.spontaneousBets ?? []) {
          spontaneousBets.push(await this.insertSpontaneousBet(manager, row));
        }

        return { playerMatchupBets, spontaneousBets };
      });

      await invalidateAfterSeriesMetadataChange(this.appCache);
      await this.userMissingBetsService.afterBetWrite();

      this.logger.verbose(
        `Bulk create bets done matchups=${result.playerMatchupBets.length} spontaneous=${result.spontaneousBets.length}`,
      );
      return result;
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      this.logger.error(
        `Bulk create bets failed`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException('Failed to bulk create bets');
    }
  }

  async cloneBets(
    sourceSeriesId: string,
    dto: CloneBetsDto,
  ): Promise<{
    playerMatchupBets: PlayerMatchupBet[];
    spontaneousBets: SpontaneousBet[];
  }> {
    const includeMatchups = dto.includePlayerMatchupBets !== false;
    const includeSpontaneous = dto.includeSpontaneousBets !== false;

    this.logger.log(
      `Clone bets start source=${sourceSeriesId} target=${dto.targetSeriesId} matchups=${includeMatchups} spontaneous=${includeSpontaneous}`,
    );

    if (sourceSeriesId === dto.targetSeriesId) {
      throw new BadRequestException(
        'source series and targetSeriesId must be distinct.',
      );
    }

    try {
      await this.ensureSeriesExists(sourceSeriesId);
      await this.ensureSeriesExists(dto.targetSeriesId);

      const result = await this.dataSource.transaction(async (manager) => {
        const playerMatchupBets: PlayerMatchupBet[] = [];
        const spontaneousBets: SpontaneousBet[] = [];

        if (includeMatchups) {
          const sourceMatchups = await manager
            .getRepository(PlayerMatchupBet)
            .createQueryBuilder('bet')
            .where('bet.seriesId = :seriesId', { seriesId: sourceSeriesId })
            .andWhere(
              'NOT EXISTS (SELECT 1 FROM spontaneous_bet s WHERE s.id = bet.id)',
            )
            .getMany();

          for (const bet of sourceMatchups) {
            playerMatchupBets.push(
              await this.insertPlayerMatchupBet(manager, {
                seriesId: dto.targetSeriesId,
                typeOfMatchup: bet.typeOfMatchup,
                categories: bet.categories,
                fantasyPoints: bet.fantasyPoints,
                player1: bet.player1,
                player2: bet.player2,
                differential: bet.differential,
              }),
            );
          }
        }

        if (includeSpontaneous) {
          const sourceSpontaneous = await manager
            .getRepository(SpontaneousBet)
            .createQueryBuilder('bet')
            .where('bet.seriesId = :seriesId', { seriesId: sourceSeriesId })
            .getMany();

          for (const bet of sourceSpontaneous) {
            spontaneousBets.push(
              await this.insertSpontaneousBet(manager, {
                seriesId: dto.targetSeriesId,
                typeOfMatchup: bet.typeOfMatchup,
                categories: bet.categories,
                fantasyPoints: bet.fantasyPoints,
                player1: bet.player1,
                player2: bet.player2,
                differential: bet.differential,
                gameNumber: bet.gameNumber,
                startTime:
                  bet.startTime instanceof Date
                    ? bet.startTime.toISOString()
                    : String(bet.startTime),
              }),
            );
          }
        }

        return { playerMatchupBets, spontaneousBets };
      });

      await invalidateAfterSeriesMetadataChange(this.appCache);
      await this.userMissingBetsService.afterBetWrite();

      this.logger.verbose(
        `Clone bets done source=${sourceSeriesId} target=${dto.targetSeriesId} matchups=${result.playerMatchupBets.length} spontaneous=${result.spontaneousBets.length}`,
      );
      return result;
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      this.logger.error(
        `Clone bets failed source=${sourceSeriesId} target=${dto.targetSeriesId}`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException('Failed to clone bets');
    }
  }

  async getPlayerNames(
    query: GetPlayerNamesQueryDto,
  ): Promise<PlayerNameUsage[]> {
    const q = query.q?.trim() ?? '';
    this.logger.log(`Player names lookup q="${q}"`);

    try {
      const key = this.appCache.buildPublicKey('admin/player-names', {
        q: q.toLowerCase(),
      });
      const names = await this.appCache.wrap(key, () =>
        this.loadPlayerNameUsages(q),
      );
      this.logger.verbose(`Player names lookup done count=${names.length}`);
      return names;
    } catch (error) {
      this.logger.error(
        `Player names lookup failed q="${q}"`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException('Failed to load player names');
    }
  }

  async bulkCreateSeries(dto: BulkCreateSeriesDto): Promise<Series[]> {
    this.logger.log(`Bulk create series start count=${dto.series.length}`);
    try {
      const created = await this.seriesService.createSeriesBulk(dto.series);
      this.logger.verbose(`Bulk create series done count=${created.length}`);
      return created;
    } catch (error) {
      if (
        error instanceof BadRequestException ||
        error instanceof NotFoundException
      ) {
        throw error;
      }
      this.logger.error(
        `Bulk create series failed`,
        error instanceof Error ? error.stack : String(error),
      );
      throw new InternalServerErrorException('Failed to bulk create series');
    }
  }

  /**
   * Distinct player1/player2 from player_matchup_bet and spontaneous_bet.
   * Spontaneous bets use joined inheritance, so names live on the parent table;
   * we still UNION both tables so the query stays correct if schema drifts.
   */
  private async loadPlayerNameUsages(q: string): Promise<PlayerNameUsage[]> {
    const filter = q ? 'WHERE LOWER(name) LIKE $1' : '';
    const params = q ? [`%${q.toLowerCase()}%`] : [];

    const rows: Array<{ name: string; count: string | number }> =
      await this.dataSource.query(
        `
        SELECT name, SUM(cnt)::int AS count
        FROM (
          SELECT player1 AS name, COUNT(*)::int AS cnt
          FROM player_matchup_bet
          WHERE player1 IS NOT NULL AND TRIM(player1) <> ''
          GROUP BY player1
          UNION ALL
          SELECT player2 AS name, COUNT(*)::int AS cnt
          FROM player_matchup_bet
          WHERE player2 IS NOT NULL AND TRIM(player2) <> ''
          GROUP BY player2
        ) AS names
        ${filter}
        GROUP BY name
        ORDER BY count DESC, name ASC
        LIMIT 100
        `,
        params,
      );

    return rows.map((row) => ({
      name: row.name,
      count: Number(row.count),
    }));
  }

  private async ensureSeriesExists(seriesId: string): Promise<void> {
    const exists = await this.dataSource
      .getRepository(Series)
      .exist({ where: { id: seriesId } });
    if (!exists) {
      throw new NotFoundException(`Series with ID "${seriesId}" not found.`);
    }
  }

  private async insertPlayerMatchupBet(
    manager: EntityManager,
    row: Omit<CreatePlayerMatchupBetDto, 'result'> & { result?: number },
  ): Promise<PlayerMatchupBet> {
    await this.ensureSeriesExistsInManager(manager, row.seriesId);
    const bet = manager.create(PlayerMatchupBet, {
      seriesId: row.seriesId as unknown as string,
      typeOfMatchup: row.typeOfMatchup,
      categories: row.categories,
      fantasyPoints: row.fantasyPoints,
      player1: row.player1,
      player2: row.player2,
      differential: row.differential,
      result: row.result ?? null,
      currentStats: [0, 0],
      playerGames: [0, 0],
    });
    return manager.save(bet);
  }

  private async insertSpontaneousBet(
    manager: EntityManager,
    row: Omit<CreateSpontaneousBetDto, 'result'> & { result?: number },
  ): Promise<SpontaneousBet> {
    await this.ensureSeriesExistsInManager(manager, row.seriesId);
    const bet = manager.create(SpontaneousBet, {
      seriesId: row.seriesId as unknown as string,
      typeOfMatchup: row.typeOfMatchup,
      categories: row.categories,
      fantasyPoints: row.fantasyPoints,
      player1: row.player1,
      player2: row.player2,
      differential: row.differential,
      result: row.result ?? null,
      gameNumber: row.gameNumber,
      startTime: new Date(row.startTime),
      currentStats: [0, 0],
      playerGames: [0, 0],
    });
    return manager.save(bet);
  }

  private async ensureSeriesExistsInManager(
    manager: EntityManager,
    seriesId: string,
  ): Promise<void> {
    const exists = await manager.getRepository(Series).exist({
      where: { id: seriesId },
    });
    if (!exists) {
      throw new NotFoundException(`Series with ID "${seriesId}" not found.`);
    }
  }
}
