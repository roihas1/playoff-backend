import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';

export class NightlyTeamDto {
  @IsString()
  teamId: string;

  @IsString()
  abbreviation: string;

  @IsString()
  teamName: string;

  @IsNumber()
  score: number;
}

export class NightlyGameDto {
  @IsString()
  gameId: string;

  @IsString()
  status: string;

  @IsBoolean()
  completed: boolean;

  @IsOptional()
  @IsString()
  boxScoreError: string | null;

  @ValidateNested()
  @Type(() => NightlyTeamDto)
  home: NightlyTeamDto;

  @ValidateNested()
  @Type(() => NightlyTeamDto)
  away: NightlyTeamDto;

  @IsOptional()
  @IsString()
  winnerTeamId: string | null;

  @IsOptional()
  @IsString()
  winnerAbbreviation: string | null;
}

export class NightlyPlayerDto {
  @IsString()
  gameId: string;

  @IsString()
  playerName: string;

  @IsOptional()
  @IsString()
  playerId: string | null;

  @IsString()
  teamAbbreviation: string;

  @IsOptional()
  @IsNumber()
  points: number | null;

  @IsOptional()
  @IsNumber()
  rebounds: number | null;

  @IsOptional()
  @IsNumber()
  assists: number | null;

  @IsOptional()
  @IsNumber()
  steals: number | null;

  @IsOptional()
  @IsNumber()
  blocks: number | null;

  @IsOptional()
  @IsNumber()
  turnovers: number | null;

  @IsOptional()
  @IsNumber()
  threesMade: number | null;

  @IsOptional()
  @IsNumber()
  fieldGoalPercentage: number | null;

  @IsOptional()
  @IsNumber()
  freeThrowPercentage: number | null;

  @IsOptional()
  @IsNumber()
  minutesPlayed: number | null;
}

export class NightlyWinnerGameDto {
  @IsString()
  gameId: string;

  @IsString()
  winnerTeamId: string;
}

export class NightlyLastNightWinnersDto {
  @IsString()
  date: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NightlyWinnerGameDto)
  games: NightlyWinnerGameDto[];

  @IsNumber()
  count: number;
}

export class NightlyResultsMetaDto {
  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsNumber()
  eventsOnScoreboard?: number;

  @IsOptional()
  @IsNumber()
  finalGames?: number;

  @IsOptional()
  @IsNumber()
  playerCount?: number;
}

/**
 * Body shape produced by jobs/espn-result-update Lambda.
 */
export class ApplyNightlyResultsDto {
  @IsString()
  gameDate: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => NightlyLastNightWinnersDto)
  lastNightWinners?: NightlyLastNightWinnersDto;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NightlyGameDto)
  games: NightlyGameDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => NightlyPlayerDto)
  players: NightlyPlayerDto[];

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NightlyResultsMetaDto)
  meta?: NightlyResultsMetaDto;
}
