import { PlayoffStage } from 'src/playoffs-stage/playoffs-stage.entity';
import { SeriesForHomePage } from 'src/series/series.service';
import { HomeStandingsPreviewDto } from 'src/auth/dto/home-standings-preview.dto';

export type SeriesGuessStatus = 'complete' | 'missing' | 'no_bets';

export class HomepageDataDto {
  userGuessedAll: { [seriesId: string]: SeriesGuessStatus };
  seriesList: SeriesForHomePage[];
  playoffsStages: PlayoffStage[];
  userPoints: { [seriesId: string]: number };
  leagueStandingsPreview: HomeStandingsPreviewDto | null;
}
