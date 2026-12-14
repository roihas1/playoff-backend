import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { SeriesService } from './series.service';
import { GetUser } from '../auth/get-user.decorator';
import { User } from 'src/auth/user.entity';
import { Series } from './series.entity';
import { CreateSeriesDto } from './dto/create-series.dto';
import { GetSeriesWithFilterDto } from './dto/get-series-filter.dto';
import { CreateGuessesDto } from './dto/create-guesses.dto';
import { TeamWinGuess } from 'src/team-win-guess/team-win-guess.entity';
import { BestOf7Guess } from 'src/best-of7-guess/best-of7-guess.entity';
import { PlayerMatchupGuess } from 'src/player-matchup-guess/player-matchup-guess.entity';
import { UpdateResultTeamGamesDto } from './dto/update-team-games-result.dto';
import { UpdateGameDto } from './dto/update-game.dto';
import { JwtAuthGuard } from 'src/auth/jwt-auth.guard';
import { BestOf7Bet } from 'src/best-of7-bet/bestOf7.entity';
import { TeamWinBet } from 'src/team-win-bet/team-win-bet.entity';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { Conference } from './conference.enum';
import { Round } from './round.enum';
import { UpdateSeriesTimeDto } from './dto/update-series-time.dto';
import { Roles } from 'src/auth/roles.decorator';
import { RolesGuard } from 'src/auth/roles.guard';
import { Role } from 'src/auth/user-role.enum';
import { SpontaneousGuess } from 'src/spontaneous-guess/spontaneous-guess.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { GetAllSeriesGuessesDto } from './dto/get-series-guesses-stats.dto';

@Controller('series')
@UseGuards(JwtAuthGuard)
export class SeriesController {
  private logger = new Logger('SeriesController', { timestamp: true });
  constructor(private seriesServie: SeriesService) {}

  @Get()
  async getSeries(
    @Query() getSeriesFilterDto: GetSeriesWithFilterDto,
    @GetUser() user: User,
  ): Promise<Series[]> {
    this.logger.verbose(
      `User "${user.username}" attempting to retrieve all series.`,
    );
    return await this.seriesServie.getSeriesWithFilters(getSeriesFilterDto);
  }

  @Post()
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async createSeries(
    @Body() createSeriesDto: CreateSeriesDto,
    @GetUser() user: User,
  ): Promise<Series> {
    this.logger.verbose(
      `User "${user.username}" creating new series. Data: ${JSON.stringify(createSeriesDto)}.`,
    );
    return await this.seriesServie.createSeries(createSeriesDto); // todo: decide if I need to save the user to series.
  }

  @Get('/:id')
  async getSeriesByID(
    @Param('id') id: string,
    @GetUser() user: User,
  ): Promise<Series> {
    this.logger.verbose(
      `User "${user.username}" retrieving series with id: ${id}.`,
    );
    return await this.seriesServie.getSeriesNoGuesses(id);
  }
  @Get('/:id/score')
  async getSeriesScore(
    @Param('id') id: string,
    @GetUser() user: User,
  ): Promise<number[]> {
    this.logger.verbose(
      `User "${user.username}" retrieving series score with id: ${id}.`,
    );
    return await this.seriesServie.getSeriesScore(id);
  }

  @Delete('/:id')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async deleteSeries(
    @Param('id') id: string,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User "${user.username}"attempt to delete series with id: ${id}.`,
    );
    return await this.seriesServie.deleteSeries(id);
  }
  @Post('/:seriesId/createGuesses')
  async createAllGuesses(
    @Param('seriesId') seriesId: string,
    @Body() createGuessesDto: CreateGuessesDto,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User "${user.username}"attempt to create series guesses with id: ${seriesId}.`,
    );
    await this.seriesServie.createAllGuesses(seriesId, createGuessesDto, user);
  }
  @Patch('/:seriesId/updateGuesses')
  async updateGuesses(
    @Param('seriesId') seriesId: string,
    @Body() updateGuessesDto: CreateGuessesDto,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User "${user.username}"attempt to update series guesses with id: ${seriesId}.`,
    );
    await this.seriesServie.updateGuesses(seriesId, updateGuessesDto, user);
  }
  @Get('/:seriesId/getGuesses')
  async getGuessesByUser(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<{
    teamWinGuess: TeamWinGuess;
    bestOf7Guess: BestOf7Guess;
    playerMatchupGuess: PlayerMatchupGuess[];
  }> {
    this.logger.verbose(
      `User "${user.username}" attempt to retrieve series guesses with id: ${seriesId}.`,
    );
    const guesses = await this.seriesServie.getGuessesByUser(seriesId, user);

    return guesses;
  }
  @Get('/:seriesId/getAllGuesses')
  async getAllGuessForUser(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<{
    bestOf7: BestOf7Guess | null;
    teamWon: TeamWinGuess | null;
    playerMatchups: {
      guesses: PlayerMatchupGuess[];
      player1: string;
      player2: string;
    }[];
    spontaneousGuesses: {
      guesses: SpontaneousGuess[];
      player1: string;
      player2: string;
    }[];
  }> {
    this.logger.verbose(
      `User "${user.username}" attempt to retrieve series all guesses with id: ${seriesId}.`,
    );
    return await this.seriesServie.getAllGuessesForUser(seriesId, user.id);
  }
  @Patch('/:seriesId/updateResult')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async updateResultTeamGames(
    @Param('seriesId') seriesId: string,
    @Body() updateResultTeamGamesDto: UpdateResultTeamGamesDto,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User "${user.username}" attempt to update series team and games result. Series with id: ${seriesId}.`,
    );
    return await this.seriesServie.updateResultTeamGames(
      seriesId,
      updateResultTeamGamesDto,
      user,
    );
  }
  @Patch('/:seriesId/updateGame')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async updateGameResult(
    @Param('seriesId') id: string,
    @Body() updateGame: UpdateGameDto,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to update bestOf7Bet game in series ID: "${id}".`,
    );
    return await this.seriesServie.updateGame(id, updateGame, user);
  }

  @Patch('/:seriesId/closeBets')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async closeAllBetsInSeries(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<void> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to close all bets in series with ID: "${seriesId}".`,
    );
    return await this.seriesServie.optimizedCloseAllBetsInSeries(
      seriesId,
      user,
    );
  }
  @Get('/bets/allMissingBets')
  async getAllMissingBets(
    @GetUser() user: User,
    @Query('tournamentId') tournamentId?: string,
  ): Promise<{
    [key: string]: {
      seriesName: string;
      gamesAndWinner: boolean;
      playerMatchup: PlayerMatchupBet[];
      spontaneousBets: SpontaneousBet[];
      tournament: {
        id: string;
        sportType: string;
        year: number;
        name: string;
      } | null;
    };
  }> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to get all his missing bets.`,
    );
    return await this.seriesServie.getOptimizedMissingBets(user, tournamentId);
  }
  @Get('/:seriesId/getAllGuessesForUser/:userId')
  async getAllGuessesForUser(
    @Param('seriesId') seriesId: string,
    @Param('userId') userId: string,
    @GetUser() user: User,
  ): Promise<{
    bestOf7: BestOf7Guess | null;
    teamWon: TeamWinGuess | null;
    playerMatchups: {
      guesses: PlayerMatchupGuess[];
      player1: string;
      player2: string;
    }[];
    spontaneousGuesses: {
      guesses: SpontaneousGuess[];
      player1: string;
      player2: string;
    }[];
  }> {
    this.logger.verbose(
      `User "${user.username}" attempt to retrieve guesses for user id "${userId}" in series "${seriesId}".`,
    );
    return await this.seriesServie.getAllGuessesForUser(
      seriesId,
      userId,
      'series/all-guesses-for-user',
    );
  }

  @Get('/isUserGuessed/All')
  async checkIfUserGuessedAll(
    @GetUser() user: User,
    @Query('tournamentId') tournamentId?: string,
  ): Promise<{ [key: string]: 'complete' | 'missing' | 'no_bets' }> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to check if he guessed all bets.`,
    );
    return await this.seriesServie.checkIfUserGuessedAll(user, tournamentId);
  }
  // @Get('/:seriesId/getOverallPointsPerSeries')
  // async getPointsForUser(
  //   @Param('seriesId') seriesId: string,
  //   @GetUser() user: User,
  // ): Promise<number> {
  //   this.logger.verbose(
  //     `User with username: "${user.username}" is attempting to get his points for series id:${seriesId}.`,
  //   );
  //   return await this.seriesServie.getPointsForUser(seriesId, user);
  // }
  @Get('/getOverallPoints/allSeries')
  async getPointsPerSeriesForUser(
    @GetUser() user: User,
    @Query('tournamentId') tournamentId?: string,
  ): Promise<{ [key: string]: number }> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to get his points for all series.`,
    );
    return await this.seriesServie.getPointsPerSeriesForUser(
      user.id,
      tournamentId,
    );
  }
  @Get('/getAll/bets')
  async getAllBets(
    @GetUser() user: User,
    @Query('tournamentId') tournamentId?: string,
  ): Promise<{
    [key: string]: {
      team1Id: string;
      team2Id: string;
      team1Name: string;
      team2Name: string;
      team1Abbreviation: string;
      team2Abbreviation: string;
      conference: Conference;
      round: Round;
      startDate: Date;
      timeOfStart: string;
      tournament: {
        id: string;
        sportType: string;
        year: number;
        name: string;
      } | null;
      bestOf7Bet: BestOf7Bet;
      teamWinBet: TeamWinBet;
      playerMatchupBets: PlayerMatchupBet[];
      spontaneousBets: SpontaneousBet[];
    };
  }> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to get all bets`,
    );
    return await this.seriesServie.getAllBets(tournamentId);
  }
  @Get('/:seriesId/bets')
  async getBetsForSeries(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
    @Query('tournamentId') tournamentId?: string,
  ): Promise<{
    team1Id: string;
    team2Id: string;
    team1: string;
    team2: string;
    team1Name: string;
    team2Name: string;
    team1Abbreviation: string;
    team2Abbreviation: string;
    conference: Conference;
    round: Round;
    startDate: Date;
    timeOfStart: string;
    tournament: {
      id: string;
      sportType: string;
      year: number;
      name: string;
    } | null;
    bestOf7Bet: BestOf7Bet;
    teamWinBet: TeamWinBet;
    playerMatchupBets: PlayerMatchupBet[];
    spontaneousBets: SpontaneousBet[];
  }> {
    this.logger.verbose(
      `User "${user.username}" is attempting to get bets for series id: ${seriesId}`,
    );
    return await this.seriesServie.getBetsForSeries(seriesId, tournamentId);
  }
  @Patch('/:seriesId/updateTime')
  @Roles(Role.ADMIN)
  @UseGuards(RolesGuard)
  async updateSeriesTime(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
    @Body() updateSeriesTimeDto: UpdateSeriesTimeDto,
  ): Promise<void> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to update series time with id:${seriesId}`,
    );
    await this.seriesServie.updateSeriesTime(seriesId, updateSeriesTimeDto);
  }
  @Get('/:seriesId/getPercentages')
  async getGuessesPercentage(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<{
    teamWin: { 1: number; 2: number };
    playerMatchup: { [key: string]: { 1: number; 2: number } };
    spontaneousMacthups: { [key: string]: { 1: number; 2: number } };
  }> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to get guesses percentages , id:${seriesId}`,
    );
    return await this.seriesServie.getGuessesPercentage(seriesId);
  }

  @Get('/:seriesId/getSpontaneousGuesses')
  async getSpontaneousGuesses(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<SpontaneousGuess[]> {
    this.logger.verbose(
      `User with username: "${user.username}" is attempting to get spontaneous guesses  , id:${seriesId}`,
    );
    return await this.seriesServie.getSpontaneousGuesses(seriesId, user);
  }

  @Get('/:seriesId/full-data')
  async getAllGuessData(
    @Param('seriesId') seriesId: string,
    @GetUser() user: User,
  ): Promise<GetAllSeriesGuessesDto> {
    return this.seriesServie.getAllGuessesAndStats(seriesId, user);
  }
}
