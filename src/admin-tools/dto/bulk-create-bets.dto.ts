import { Type } from 'class-transformer';
import { IsArray, IsOptional, ValidateNested } from 'class-validator';
import { CreatePlayerMatchupBetDto } from 'src/player-matchup-bet/dto/create-player-matchup-bet.dto';
import { CreateSpontaneousBetDto } from 'src/spontaneous-bet/dto/create-spontaneous-bet.dto';

export class BulkCreateBetsDto {
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePlayerMatchupBetDto)
  playerMatchupBets?: CreatePlayerMatchupBetDto[];

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateSpontaneousBetDto)
  spontaneousBets?: CreateSpontaneousBetDto[];
}

export function bulkCreateBetsHasRows(dto: BulkCreateBetsDto): boolean {
  const matchupCount = dto.playerMatchupBets?.length ?? 0;
  const spontaneousCount = dto.spontaneousBets?.length ?? 0;
  return matchupCount + spontaneousCount > 0;
}
