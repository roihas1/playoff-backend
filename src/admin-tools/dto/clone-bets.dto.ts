import { IsBoolean, IsNotEmpty, IsOptional, IsUUID } from 'class-validator';

export class CloneBetsDto {
  @IsUUID()
  @IsNotEmpty()
  targetSeriesId: string;

  @IsOptional()
  @IsBoolean()
  includePlayerMatchupBets?: boolean;

  @IsOptional()
  @IsBoolean()
  includeSpontaneousBets?: boolean;
}
