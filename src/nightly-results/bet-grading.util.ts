import { MatchupCategory } from 'src/player-matchup-bet/matchup-category.enum';
import { PlayerMatchupBet } from 'src/player-matchup-bet/player-matchup-bet.entity';
import { SpontaneousBet } from 'src/spontaneous-bet/spontaneousBet.entity';
import { NightlyPlayerDto } from './dto/nightly-results.dto';

const CATEGORY_TO_FIELD: Record<string, keyof NightlyPlayerDto> = {
  [MatchupCategory.POINTS]: 'points',
  [MatchupCategory.REBOUNDS]: 'rebounds',
  [MatchupCategory.ASSISTS]: 'assists',
  [MatchupCategory.THREE_POINT_SHOTS_MADE]: 'threesMade',
  [MatchupCategory.STEALS]: 'steals',
  [MatchupCategory.BLOCKS]: 'blocks',
  [MatchupCategory.TURNOVERS]: 'turnovers',
  [MatchupCategory.FIELD_GOAL_PERCENTAGE]: 'fieldGoalPercentage',
  [MatchupCategory.FREE_THROW_PERCENTAGE]: 'freeThrowPercentage',
  [MatchupCategory.MINUTES_PLAYED]: 'minutesPlayed',
  points: 'points',
  rebounds: 'rebounds',
  assists: 'assists',
  threesMade: 'threesMade',
  steals: 'steals',
  blocks: 'blocks',
  turnovers: 'turnovers',
  fieldGoalPercentage: 'fieldGoalPercentage',
  freeThrowPercentage: 'freeThrowPercentage',
  minutesPlayed: 'minutesPlayed',
};

export function recomputeResultForBet(
  bet: PlayerMatchupBet | SpontaneousBet,
): void {
  const epsilon = 0.0001;
  const avg1 =
    (bet.playerGames?.[0] ?? 0) !== 0
      ? (bet.currentStats?.[0] ?? 0) / (bet.playerGames?.[0] ?? 0)
      : 0;
  const avg2 =
    (bet.playerGames?.[1] ?? 0) !== 0
      ? (bet.currentStats?.[1] ?? 0) / (bet.playerGames?.[1] ?? 0)
      : 0;

  if (bet.typeOfMatchup === 'UNDER/OVER') {
    if (avg1 < bet.differential) {
      bet.result = 1;
    } else if (Math.abs(avg1 - bet.differential) < epsilon) {
      bet.result = 0;
    } else {
      bet.result = 2;
    }
    return;
  }

  const adjustedAvg2 = avg2 + bet.differential;
  if (avg1 > adjustedAvg2 + epsilon) {
    bet.result = 1;
  } else if (Math.abs(avg1 - adjustedAvg2) < epsilon) {
    bet.result = 0;
  } else {
    bet.result = 2;
  }
}

export function extractPlayerStatValue(
  player: NightlyPlayerDto,
  categories: Array<MatchupCategory | string> | null | undefined,
): number | null {
  const source = (categories ?? []).map(String);
  const hasDoubleDouble = source.includes(MatchupCategory.DOUBLE_DOUBLE);
  const hasTripleDouble = source.includes(MatchupCategory.TRIPLE_DOUBLE);

  if (hasDoubleDouble || hasTripleDouble) {
    const ddCategories: Array<keyof NightlyPlayerDto> = [
      'points',
      'rebounds',
      'assists',
      'steals',
      'blocks',
    ];
    const reached = ddCategories.reduce((count, key) => {
      const value = player[key];
      return count + (typeof value === 'number' && value >= 10 ? 1 : 0);
    }, 0);
    if (hasTripleDouble) {
      return reached >= 3 ? 1 : 0;
    }
    return reached >= 2 ? 1 : 0;
  }

  const firstCategory = source[0];
  if (!firstCategory) {
    return player.points;
  }
  const field = CATEGORY_TO_FIELD[firstCategory];
  if (!field) {
    return null;
  }
  const value = player[field];
  return typeof value === 'number' ? value : null;
}

export function isPlayablePlayerRow(player: NightlyPlayerDto): boolean {
  return (
    player.points != null ||
    player.rebounds != null ||
    player.assists != null ||
    player.minutesPlayed != null
  );
}

export function summarizeReasons(
  items: Array<{ reason: string }>,
): Record<string, number> {
  return items.reduce<Record<string, number>>((acc, item) => {
    acc[item.reason] = (acc[item.reason] ?? 0) + 1;
    return acc;
  }, {});
}
