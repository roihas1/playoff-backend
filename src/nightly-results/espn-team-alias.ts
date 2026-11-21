/**
 * ESPN scoreboard abbreviations that differ from common NBA / our Team.abbreviation values.
 */
const ESPN_TO_DB_ABBR: Record<string, string> = {
  UTAH: 'UTA',
  UT: 'UTA',
  WSH: 'WAS',
  NO: 'NOP',
  NY: 'NYK',
  SA: 'SAS',
  GS: 'GSW',
  PHO: 'PHX',
  CHA: 'CHA',
  CHO: 'CHA',
  BK: 'BKN',
};

export function normalizeEspnAbbr(value: string | null | undefined): string {
  const raw = String(value ?? '')
    .trim()
    .toUpperCase();
  if (!raw) {
    return '';
  }
  return ESPN_TO_DB_ABBR[raw] ?? raw;
}
