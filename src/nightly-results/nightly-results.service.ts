import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { SeriesService } from 'src/series/series.service';
import { TeamService } from 'src/team/team.service';
import { PlayerMatchupBetService } from 'src/player-matchup-bet/player-matchup-bet.service';
import { SpontaneousBetService } from 'src/spontaneous-bet/spontaneous-bet.service';
import { UserSeriesPointsService } from 'src/user-series-points/user-series-points.service';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { BetStatUpdate } from 'src/bet-stat-update/bet-stat-update.entity';
import { PlayerMatchupType } from 'src/player-matchup-bet/player-matchup-type.enum';
import { AppCacheService } from 'src/memory-cache/app-cache.service';
import { invalidateAfterSlateGrading } from 'src/memory-cache/cache-invalidation.util';
import {
  ApplyNightlyResultsDto,
  NightlyPlayerDto,
} from './dto/nightly-results.dto';
import { normalizeEspnAbbr } from './espn-team-alias';
import {
  isAbbreviatedFirstName,
  lastNameToken,
  normalizePlayerName,
  toInitialLastNameKey,
} from './player-name.util';
import {
  extractPlayerStatValue,
  isPlayablePlayerRow,
  recomputeResultForBet,
  summarizeReasons,
} from './bet-grading.util';
import { PushNotificationService } from 'src/push-notification/push-notification.service';

type PlayerResolveResult =
  | { status: 'resolved'; player: NightlyPlayerDto }
  | { status: 'missing' }
  | { status: 'ambiguous' };

export interface NightlyResultsSummary {
  gameDate: string;
  series: {
    updated: number;
    closed: number;
    details: Array<{
      gameId: string;
      winnerTeamId: string;
      outcome: string;
      seriesId?: string;
      teamThatWonThisGame?: 1 | 2;
      seriesScoreAfter?: [number, number];
    }>;
    skippedUnknownTeam: Array<{ gameId: string; abbreviation: string }>;
  };
  bets: {
    candidates: number;
    applied: number;
    alreadyApplied: number;
    unresolved: number;
    skipped: number;
    reasons: Record<string, number>;
  };
}

@Injectable()
export class NightlyResultsService {
  private readonly logger = new Logger('NightlyResultsService', {
    timestamp: true,
  });

  constructor(
    private readonly seriesService: SeriesService,
    private readonly teamService: TeamService,
    private readonly playerMatchupBetService: PlayerMatchupBetService,
    private readonly spontaneousBetService: SpontaneousBetService,
    private readonly userSeriesPointsService: UserSeriesPointsService,
    private readonly dataSource: DataSource,
    private readonly appCache: AppCacheService,
    private readonly pushNotificationService: PushNotificationService,
  ) {}

  async applyNightlyResults(
    payload: ApplyNightlyResultsDto,
  ): Promise<NightlyResultsSummary> {
    this.logger.log(
      `Nightly results start gameDate=${payload.gameDate} games=${payload.games?.length ?? 0} players=${payload.players?.length ?? 0}`,
    );

    try {
      const seriesResult = await this.applySeriesUpdates(payload);
      const betsResult = await this.applyBetUpdates(payload);

      await this.userSeriesPointsService.updateAllUserPointsTotalFSP();
      await invalidateAfterSlateGrading(this.appCache);

      if ((payload.games ?? []).some((g) => g.completed)) {
        await this.pushNotificationService.enqueueNightlyResultsComplete(
          payload.gameDate,
        );
      }

      const summary: NightlyResultsSummary = {
        gameDate: payload.gameDate,
        series: seriesResult,
        bets: betsResult,
      };

      this.logger.verbose(
        `Nightly results done gameDate=${payload.gameDate} seriesUpdated=${seriesResult.updated} seriesClosed=${seriesResult.closed} betsApplied=${betsResult.applied} betsUnresolved=${betsResult.unresolved}`,
      );
      return summary;
    } catch (error) {
      this.logger.error(
        `Nightly results failed gameDate=${payload.gameDate}: ${error instanceof Error ? error.message : error}`,
        error instanceof Error ? error.stack : undefined,
      );
      throw error;
    }
  }

  private async applySeriesUpdates(
    payload: ApplyNightlyResultsDto,
  ): Promise<NightlyResultsSummary['series']> {
    const skippedUnknownTeam: Array<{ gameId: string; abbreviation: string }> =
      [];
    const mappedGames: Array<{ gameId: string; winnerTeamId: string }> = [];

    const completedGames = (payload.games ?? []).filter(
      (game) =>
        game.completed && (game.winnerAbbreviation || game.winnerTeamId),
    );

    for (const game of completedGames) {
      const rawAbbr = game.winnerAbbreviation || game.winnerTeamId || '';
      const abbr = normalizeEspnAbbr(rawAbbr);
      if (!abbr) {
        skippedUnknownTeam.push({ gameId: game.gameId, abbreviation: rawAbbr });
        continue;
      }

      const team = await this.teamService.findByAbbreviation(abbr);
      if (!team) {
        this.logger.warn(
          `Nightly series skip gameId=${game.gameId}: unknown team abbr=${abbr} (raw=${rawAbbr})`,
        );
        skippedUnknownTeam.push({ gameId: game.gameId, abbreviation: abbr });
        continue;
      }

      mappedGames.push({ gameId: game.gameId, winnerTeamId: team.id });
    }

    if (mappedGames.length === 0) {
      this.logger.log(
        `Nightly series: no mappable winners for gameDate=${payload.gameDate}`,
      );
      return {
        updated: 0,
        closed: 0,
        details: [],
        skippedUnknownTeam,
      };
    }

    const result = await this.seriesService.updateSeriesFromLastNightWinners({
      date: payload.gameDate,
      games: mappedGames,
    });

    return {
      updated: result.updated,
      closed: result.closed,
      details: result.details,
      skippedUnknownTeam,
    };
  }

  private buildPlayerIndexes(players: NightlyPlayerDto[]): {
    byFullName: Map<string, NightlyPlayerDto[]>;
    byInitialLast: Map<string, NightlyPlayerDto[]>;
  } {
    const byFullName = new Map<string, NightlyPlayerDto[]>();
    const byInitialLast = new Map<string, NightlyPlayerDto[]>();

    for (const player of players) {
      if (!isPlayablePlayerRow(player)) {
        continue;
      }
      const fullKey = normalizePlayerName(player.playerName);
      if (!fullKey) {
        continue;
      }

      const fullList = byFullName.get(fullKey) ?? [];
      fullList.push(player);
      byFullName.set(fullKey, fullList);

      const initialKey = toInitialLastNameKey(fullKey);
      if (initialKey) {
        const list = byInitialLast.get(initialKey) ?? [];
        list.push(player);
        byInitialLast.set(initialKey, list);
      }
    }

    return { byFullName, byInitialLast };
  }

  /**
   * Fail closed when the same display name maps to multiple playerIds or gameIds.
   * Same playerId (or missing ids) on a single gameId is treated as one row.
   */
  private pickUniquePlayerRow(rows: NightlyPlayerDto[]): PlayerResolveResult {
    if (rows.length === 0) {
      return { status: 'missing' };
    }
    if (rows.length === 1) {
      return { status: 'resolved', player: rows[0] };
    }

    const playerIds = new Set(
      rows.map((row) => row.playerId).filter((id): id is string => Boolean(id)),
    );
    const gameIds = new Set(rows.map((row) => row.gameId));

    if (playerIds.size > 1 || gameIds.size > 1) {
      return { status: 'ambiguous' };
    }

    return { status: 'resolved', player: rows[0] };
  }

  private resolvePlayer(
    rawName: string,
    indexes: {
      byFullName: Map<string, NightlyPlayerDto[]>;
      byInitialLast: Map<string, NightlyPlayerDto[]>;
    },
  ): PlayerResolveResult {
    const fullKey = normalizePlayerName(rawName);
    if (!fullKey) {
      return { status: 'missing' };
    }

    const exactRows = indexes.byFullName.get(fullKey) ?? [];
    if (exactRows.length > 0) {
      return this.pickUniquePlayerRow(exactRows);
    }

    // Abbreviated bets only ("J. Johnson"), never expand a full first name via initial.
    if (!isAbbreviatedFirstName(fullKey)) {
      return { status: 'missing' };
    }

    const betLast = lastNameToken(fullKey);
    const initialKey = toInitialLastNameKey(fullKey);
    if (!betLast || !initialKey) {
      return { status: 'missing' };
    }

    const candidates = (indexes.byInitialLast.get(initialKey) ?? []).filter(
      (row) => lastNameToken(normalizePlayerName(row.playerName)) === betLast,
    );

    return this.pickUniquePlayerRow(candidates);
  }

  private async applyBetUpdates(
    payload: ApplyNightlyResultsDto,
  ): Promise<NightlyResultsSummary['bets']> {
    const [baseBets, spontBets] = await Promise.all([
      this.playerMatchupBetService.findUnsettledBasePointsBetsWithGuesses(),
      this.spontaneousBetService.findUnsettledPointsBetsWithGuesses(),
    ]);

    const allBets: Array<{
      bet: PlayerMatchupBet | SpontaneousBet;
      isSpontaneous: boolean;
    }> = [
      ...baseBets.map((bet) => ({ bet, isSpontaneous: false as const })),
      ...spontBets.map((bet) => ({ bet, isSpontaneous: true as const })),
    ];

    if (allBets.length === 0) {
      this.logger.log(
        `Nightly bets: no unsettled matchup bets for gameDate=${payload.gameDate}`,
      );
      return {
        candidates: 0,
        applied: 0,
        alreadyApplied: 0,
        unresolved: 0,
        skipped: 0,
        reasons: {},
      };
    }

    const indexes = this.buildPlayerIndexes(payload.players ?? []);
    const unresolvedSummary: Array<{ betId: string; reason: string }> = [];
    const skippedOtherSummary: Array<{ betId: string; reason: string }> = [];
    const alreadyAppliedSummary: Array<{ betId: string; gameId: string }> = [];
    let applied = 0;

    for (const { bet, isSpontaneous } of allBets) {
      const isUnderOver = bet.typeOfMatchup === PlayerMatchupType.UNDEROVER;
      const categories = (bet.categories ?? []).map(String);
      const p1Result = this.resolvePlayer(bet.player1, indexes);
      const p2Result = isUnderOver
        ? null
        : this.resolvePlayer(bet.player2, indexes);

      if (p1Result.status !== 'resolved') {
        unresolvedSummary.push({
          betId: bet.id,
          reason:
            p1Result.status === 'ambiguous'
              ? 'ambiguous_player1'
              : 'missing_player1',
        });
        continue;
      }
      if (!isUnderOver && p2Result && p2Result.status !== 'resolved') {
        unresolvedSummary.push({
          betId: bet.id,
          reason:
            p2Result.status === 'ambiguous'
              ? 'ambiguous_player2'
              : 'missing_player2',
        });
        continue;
      }

      const p1 = p1Result.player;
      const p2 =
        !isUnderOver && p2Result?.status === 'resolved'
          ? p2Result.player
          : null;

      if (!isUnderOver && (!p2 || p1.gameId !== p2.gameId)) {
        unresolvedSummary.push({
          betId: bet.id,
          reason: !p2
            ? 'missing_player2'
            : `gameId_mismatch p1=${p1.gameId} p2=${p2.gameId}`,
        });
        continue;
      }

      const p1Value = extractPlayerStatValue(p1, categories);
      const p2Value = isUnderOver ? 0 : extractPlayerStatValue(p2!, categories);
      if (p1Value == null || (!isUnderOver && p2Value == null)) {
        unresolvedSummary.push({
          betId: bet.id,
          reason: `null_category_value p1=${p1Value} p2=${p2Value}`,
        });
        continue;
      }

      const gameId = p1.gameId;
      const statsBefore: [number, number] = [
        bet.currentStats?.[0] ?? 0,
        bet.currentStats?.[1] ?? 0,
      ];
      const playerGamesBefore: [number, number] = [
        bet.playerGames?.[0] ?? 0,
        bet.playerGames?.[1] ?? 0,
      ];

      try {
        const wasApplied = await this.dataSource.transaction(
          async (manager) => {
            const insertRes = await manager
              .createQueryBuilder()
              .insert()
              .into(BetStatUpdate)
              .values({
                betId: bet.id,
                gameId,
                gameDate: payload.gameDate,
                betKind: isSpontaneous ? 'spontaneous' : 'base',
                categories,
                player1Name: bet.player1,
                player2Name: isUnderOver ? null : bet.player2,
                player1Value: p1Value,
                player2Value: isUnderOver ? null : (p2Value as number),
                rawSource: {
                  player1Row: p1 as unknown as Record<string, unknown>,
                  player2Row: isUnderOver
                    ? null
                    : (p2 as unknown as Record<string, unknown>),
                },
              })
              .orIgnore()
              .returning('id')
              .execute();

            if ((insertRes.raw ?? []).length === 0) {
              return false;
            }

            if (!bet.currentStats) {
              bet.currentStats = [0, 0];
            }
            if (!bet.playerGames) {
              bet.playerGames = [0, 0];
            }

            const player2ValueToAdd = isUnderOver ? 0 : (p2Value as number);
            const player2GameToAdd = isUnderOver ? 0 : 1;
            bet.currentStats[0] = (bet.currentStats[0] ?? 0) + p1Value;
            bet.currentStats[1] =
              (bet.currentStats[1] ?? 0) + player2ValueToAdd;
            bet.playerGames[0] = (bet.playerGames[0] ?? 0) + 1;
            bet.playerGames[1] = (bet.playerGames[1] ?? 0) + player2GameToAdd;
            recomputeResultForBet(bet);

            await manager.save(
              isSpontaneous ? SpontaneousBet : PlayerMatchupBet,
              bet,
            );
            return true;
          },
        );

        if (!wasApplied) {
          alreadyAppliedSummary.push({ betId: bet.id, gameId });
          continue;
        }
        applied += 1;
      } catch (err) {
        this.logger.error(
          `Nightly betId=${bet.id} save/result: ${err instanceof Error ? err.message : err}`,
        );
        bet.currentStats = [...statsBefore];
        bet.playerGames = [...playerGamesBefore];
        skippedOtherSummary.push({
          betId: bet.id,
          reason: `save_error:${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }

    const reasons = {
      ...summarizeReasons(unresolvedSummary),
      ...summarizeReasons(skippedOtherSummary),
    };

    this.logger.log(
      `Nightly bets summary gameDate=${payload.gameDate} candidates=${allBets.length} applied=${applied} alreadyApplied=${alreadyAppliedSummary.length} unresolved=${unresolvedSummary.length} other=${skippedOtherSummary.length}`,
    );

    return {
      candidates: allBets.length,
      applied,
      alreadyApplied: alreadyAppliedSummary.length,
      unresolved: unresolvedSummary.length,
      skipped: skippedOtherSummary.length,
      reasons,
    };
  }
}
