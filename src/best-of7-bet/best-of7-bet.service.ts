import {
  forwardRef,
  Inject,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { BestOf7BetRepository } from './bestOf7.repository';
import { CreateBestOf7BetDto } from './dto/create-best-of7-bet.dto';
import { BestOf7Bet } from './bestOf7.entity';
import { UpdateResultDto } from './dto/update-result.dto';
import { UpdateFantasyPointsDto } from './dto/update-fantasy-points.dto';
import { SeriesService } from 'src/series/series.service';
import { UpdateGameDto } from '../series/dto/update-game.dto';
import { UserSeriesPointsService } from 'src/user-series-points/user-series-points.service';
import { BestOf7GuessService } from 'src/best-of7-guess/best-of7-guess.service';
import { BestOf7Guess } from 'src/best-of7-guess/best-of7-guess.entity';
import { AppCacheService } from 'src/memory-cache/app-cache.service';
import { invalidateAfterSeriesMetadataChange } from 'src/memory-cache/cache-invalidation.util';
import { UserMissingBetsService } from 'src/user-missing-bets/user-missing-bets.service';

@Injectable()
export class BestOf7BetService {
  private logger = new Logger('BestOf7BetService', { timestamp: true });
  constructor(
    private bestOf7BetRepository: BestOf7BetRepository,
    @Inject(forwardRef(() => SeriesService))
    private seriesService: SeriesService,
    @Inject(forwardRef(() => UserSeriesPointsService))
    private userSeriesPointsService: UserSeriesPointsService,
    @Inject(forwardRef(() => BestOf7GuessService))
    private bestOf7GuessService: BestOf7GuessService,
    private readonly appCache: AppCacheService,
    @Inject(forwardRef(() => UserMissingBetsService))
    private readonly userMissingBetsService: UserMissingBetsService,
  ) {}

  async createBestOf7Bet(
    createBestOf7BetDto: CreateBestOf7BetDto,
    options?: { skipInvalidation?: boolean },
  ): Promise<BestOf7Bet> {
    this.logger.verbose(`Trying to create bestOf7Bet.`);
    const series = await this.seriesService.getSeriesByID(
      createBestOf7BetDto.seriesId,
    );
    const bet = await this.bestOf7BetRepository.createBestOf7Bet(
      series,
      createBestOf7BetDto.fantasyPoints,
    );
    if (!options?.skipInvalidation) {
      await invalidateAfterSeriesMetadataChange(this.appCache);
    }
    return bet;
  }
  async getAllBets(): Promise<
    {
      id: string;
      seriesId: string;
    }[]
  > {
    const raw = await this.bestOf7BetRepository
      .createQueryBuilder('bet')
      .innerJoin('bet.series', 'series')
      .select(['bet.id AS id', 'series.id AS "seriesId"'])
      .getRawMany();

    return raw;
  }
  async getBySeriesIds(seriesIds: string[]): Promise<
    {
      id: string;
      result: number;
      fantasyPoints: number;
      seriesScore: number[];
      seriesId: string;
    }[]
  > {
    if (seriesIds.length === 0) {
      return [];
    }
    return await this.bestOf7BetRepository
      .createQueryBuilder('bet')
      .leftJoin('bet.series', 'series')
      .select([
        'bet.id AS id',
        'bet.result AS result',
        'bet.fantasyPoints AS "fantasyPoints"',
        'bet.seriesScore AS "seriesScore"',
        'series.id AS "seriesId"',
      ])
      .where('bet.seriesId IN (:...seriesIds)', { seriesIds })
      .getRawMany();
  }
  async getBySeriesId(seriesId: string): Promise<BestOf7Bet> {
    try {
      const raw = await this.bestOf7BetRepository
        .createQueryBuilder('bet')
        .innerJoin('bet.series', 'series')
        .where('series.id = :seriesId', { seriesId })
        .getOne();
      return raw;
    } catch (error) {
      this.logger.error(`faild to get betfor series: ${seriesId} ${error}`);
      throw new InternalServerErrorException(
        `faild to get betfor series: ${seriesId}`,
      );
    }
  }
  async getActiveBets(): Promise<
    {
      id: string;
      fantasyPoints: number;
      seriesScore: number;
      result: number;
      seriesId: string;
    }[]
  > {
    const raw = await this.bestOf7BetRepository
      .createQueryBuilder('bet')
      .innerJoin('bet.series', 'series')
      .where(
        `(series."timeOfStart" IS NULL OR (series."dateOfStart" + series."timeOfStart") AT TIME ZONE 'Asia/Jerusalem' > :now)`,
        { now: new Date() },
      )
      .select([
        'bet.id AS id',
        'bet.fantasyPoints AS fantasyPoints',
        'bet.seriesScore AS seriesScore',
        'bet.result AS result',
        'series.id AS "seriesId"',
      ])
      .getRawMany();

    return raw;
  }

  async getAllWithResults(): Promise<
    {
      id: string;
      result: number;
      seriesId: string;
      seriesScore: number[];
      fantasyPoints: number;
    }[]
  > {
    try {
      const raw = await this.bestOf7BetRepository
        .createQueryBuilder('bet')
        .leftJoin('bet.series', 'series')
        .select([
          'bet.id AS id',
          'bet.result AS result',
          'bet.fantasyPoints AS "fantasyPoints"',
          'bet.seriesScore AS "seriesScore"',
          'series.id AS "seriesId"',
        ])
        .getRawMany();
      return raw;
    } catch (error) {
      this.logger.error(`faild to get all bets, series and results ${error}`);
      throw new InternalServerErrorException(
        `faild to get all bets, series and results`,
      );
    }
  }

  async getBestOf7betById(bestOf7BetId: string): Promise<BestOf7Bet> {
    const found = await this.bestOf7BetRepository.findOne({
      where: { id: bestOf7BetId },
      relations: ['guesses', 'guesses.createdBy'],
    });

    if (!found) {
      this.logger.error(`BestOf7Bet with ID ${bestOf7BetId} not found.`);
      throw new NotFoundException(
        `BestOf7Bet with ID ${bestOf7BetId} not found.`,
      );
    }
    return found;
  }

  async deleteBestOf7Bet(id: string): Promise<void> {
    try {
      const found = await this.getBestOf7betById(id);
      await Promise.all(
        found.guesses.map(async (guess) => {
          await this.bestOf7GuessService.deleteGuess(guess.id);
        }),
      );
      await this.bestOf7BetRepository.delete(found.id);
      this.logger.verbose(
        `best of 7 Bet with ID "${id}" successfully deleted.`,
      );
      await invalidateAfterSeriesMetadataChange(this.appCache);
      await this.userMissingBetsService.afterBetWrite();
    } catch (error) {
      this.logger.error(`Failed to delete bet with ID: "${id}".`, error.stack);
      throw error;
    }
  }

  async updateResult(
    updateResultDto: UpdateResultDto,
    id: string,
  ): Promise<BestOf7Bet> {
    const bet = await this.getBestOf7betById(id);
    bet.result = updateResultDto.result;
    try {
      const savedBet = await this.bestOf7BetRepository.save(bet);
      this.logger.verbose(`BestOf7 Bet with ID "${id}" successfully updated.`);
      const userIds = new Set(
        savedBet.guesses
          .map((g) => g.createdBy?.id ?? g.createdById)
          .filter(Boolean),
      );
      await Promise.all(
        [...userIds].map((userId) =>
          this.userSeriesPointsService.updatePointsForUser(userId),
        ),
      );
      await invalidateAfterSeriesMetadataChange(this.appCache);
      return savedBet;
    } catch (error) {
      this.logger.error(`Failed to update bet with ID: "${id}".`, error.stack);
      throw error;
    }
  }
  async getBestOf7BetLight(
    id: string,
  ): Promise<
    Pick<BestOf7Bet, 'id' | 'seriesScore' | 'result' | 'fantasyPoints'>
  > {
    return this.bestOf7BetRepository
      .createQueryBuilder('bet')
      .select(['bet.id', 'bet.seriesScore', 'bet.result', 'bet.fantasyPoints'])
      .where('bet.id = :id', { id })
      .getOne();
  }

  async updateResultForSeries(id: string): Promise<BestOf7Bet> {
    const bet = await this.getBestOf7BetLight(id);
    const games = bet.seriesScore[0] + bet.seriesScore[1];
    bet.result = games;
    try {
      const savedBet = await this.bestOf7BetRepository.save(bet);
      this.logger.verbose(`BestOf7 Bet with ID "${id}" successfully updated.`);

      return savedBet;
    } catch (error) {
      this.logger.error(`Failed to update bet with ID: "${id}".`, error.stack);
      throw error;
    }
  }
  async updateFantasyPoints(
    updateFantasyPointsDto: UpdateFantasyPointsDto,
    id: string,
  ): Promise<BestOf7Bet> {
    const bet = await this.getBestOf7betById(id);
    bet.fantasyPoints = updateFantasyPointsDto.fantasyPoints;
    try {
      const savedBet = await this.bestOf7BetRepository.save(bet);
      this.logger.verbose(`Bet with ID "${id}" successfully updated.`);
      await invalidateAfterSeriesMetadataChange(this.appCache);
      return savedBet;
    } catch (error) {
      this.logger.error(`Failed to update bet with ID: "${id}".`, error.stack);
      throw error;
    }
  }
  async getUserGuess(
    bestOf7Bet: BestOf7Bet,
    userId: string,
  ): Promise<BestOf7Guess> {
    try {
      const guess = bestOf7Bet.guesses.filter((g) => g.createdById === userId);
      return guess[0];
    } catch (error) {
      this.logger.error(
        `Failed to get user guess for bet with ID: "${bestOf7Bet.id}" and user:${userId}.`,
        error.stack,
      );
      throw error;
    }
  }

  async incrementGameWin(betId: string, teamWon: 1 | 2): Promise<void> {
    const bet = await this.getBestOf7BetLight(betId);
    if (!bet.seriesScore || bet.seriesScore.length < 2) {
      bet.seriesScore = [0, 0];
    }
    bet.seriesScore[teamWon - 1] += 1;
    try {
      await this.bestOf7BetRepository.save(bet);
      this.logger.verbose(
        `BestOf7Bet with ID "${betId}" incremented series score for team ${teamWon}.`,
      );
      await invalidateAfterSeriesMetadataChange(this.appCache);
    } catch (error) {
      this.logger.error(
        `Failed to increment bet series score with ID: "${betId}".`,
        error.stack,
      );
      throw error;
    }
  }

  async updateGame(id: string, updateGame: UpdateGameDto): Promise<void> {
    const bet = await this.getBestOf7betById(id);
    const { teamWon } = updateGame;
    bet.seriesScore[teamWon - 1] += 1;
    try {
      await this.bestOf7BetRepository.save(bet);
      this.logger.verbose(
        `BestOf7Bet with ID "${id}" successfully updated series score.`,
      );
      await invalidateAfterSeriesMetadataChange(this.appCache);
    } catch (error) {
      this.logger.error(
        `Failed to update bet series score with ID: "${id}".`,
        error.stack,
      );
      throw error;
    }
  }
}
