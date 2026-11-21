import { IsOptional, IsString, MaxLength } from 'class-validator';

export class GetPlayerNamesQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export interface PlayerNameUsage {
  name: string;
  count: number;
}
