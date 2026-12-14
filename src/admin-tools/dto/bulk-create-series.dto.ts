import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, ValidateNested } from 'class-validator';
import { CreateSeriesDto } from 'src/series/dto/create-series.dto';

export class BulkCreateSeriesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateSeriesDto)
  series: CreateSeriesDto[];
}
