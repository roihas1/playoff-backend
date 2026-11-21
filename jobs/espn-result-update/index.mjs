/**
 * Standalone AWS Lambda — ESPN nightly NBA results scrape.
 * No Nest coupling. No input required. Nest will filter what is relevant later.
 *
 * Output:
 *   {
 *     gameDate: "YYYY-MM-DD",
 *     lastNightWinners: { date, games: [{ gameId, winnerTeamId, winnerAbbreviation }], count },
 *     games: [{ gameId, status, home, away, winnerTeamId, boxScoreError }],
 *     players: [{ gameId, playerName, playerId, teamAbbreviation, points, rebounds, ... }]
 *   }
 *
 * winnerTeamId is the team abbreviation (Nest maps abbr → Team.id later).
 *
 * Handler: index.handler
 * Local:   node index.mjs
 */

const ESPN_SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';
const JERUSALEM = 'Asia/Jerusalem';
const REQUEST_DELAY_MS = 200;

export async function handler(_event = {}, gameDateOverride = null) {
  // Lambda: no input — always yesterday Asia/Jerusalem.
  // Local CLI only: node index.mjs YYYY-MM-DD
  const gameDate =
    gameDateOverride && /^\d{4}-\d{2}-\d{2}$/.test(gameDateOverride)
      ? gameDateOverride
      : yesterdayInJerusalem();
  const scoreboard = await fetchJson(
    `${ESPN_SITE}/scoreboard?dates=${toEspnDate(gameDate)}`,
  );
  const events = scoreboard.events ?? [];

  const games = [];
  const players = [];
  const winners = [];

  for (const eventRow of events) {
    const competition = (eventRow.competitions ?? [])[0] ?? {};
    const status = competition.status?.type ?? {};
    const gameId = String(eventRow.id);
    const competitors = competition.competitors ?? [];
    const home = competitors.find((c) => c.homeAway === 'home');
    const away = competitors.find((c) => c.homeAway === 'away');
    const statusName = status.name ?? status.state ?? 'unknown';

    if (!status.completed) {
      games.push({
        gameId,
        status: statusName,
        completed: false,
        boxScoreError: `not_final:${statusName}`,
        home: toTeam(home),
        away: toTeam(away),
        winnerTeamId: null,
        winnerAbbreviation: null,
      });
      continue;
    }

    await sleep(REQUEST_DELAY_MS);

    let summary;
    try {
      summary = await fetchJson(`${ESPN_SITE}/summary?event=${gameId}`);
    } catch (err) {
      games.push({
        gameId,
        status: statusName,
        completed: true,
        boxScoreError: `summary_error:${err instanceof Error ? err.message : String(err)}`,
        home: toTeam(home),
        away: toTeam(away),
        winnerTeamId: null,
        winnerAbbreviation: null,
      });
      continue;
    }

    const winner =
      competitors.find((c) => c.winner) ?? pickWinnerByScore(home, away);
    const winnerAbbreviation = normalizeAbbr(winner?.team?.abbreviation) || null;
    const winnerTeamId = winnerAbbreviation;

    games.push({
      gameId,
      status: statusName,
      completed: true,
      boxScoreError: null,
      home: toTeam(home),
      away: toTeam(away),
      winnerTeamId,
      winnerAbbreviation,
    });

    if (winnerTeamId) {
      winners.push({
        gameId,
        winnerTeamId,
        winnerAbbreviation,
      });
    }

    players.push(...extractPlayersFromSummary(summary, gameId));
  }

  const payload = {
    gameDate,
    lastNightWinners: {
      date: gameDate,
      games: winners.map(({ gameId, winnerTeamId }) => ({
        gameId,
        winnerTeamId,
      })),
      count: winners.length,
    },
    games,
    players,
    meta: {
      source: 'espn-site-api',
      eventsOnScoreboard: events.length,
      finalGames: winners.length,
      playerCount: players.length,
    },
  };

  console.error(
    JSON.stringify({
      msg: 'espn-result-update complete',
      gameDate,
      finalGames: winners.length,
      players: players.length,
    }),
  );

  return payload;
}

function yesterdayInJerusalem() {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: JERUSALEM,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todayJerusalem = fmt.format(new Date());
  const [y, m, d] = todayJerusalem.split('-').map(Number);
  const utcNoon = Date.UTC(y, m - 1, d, 12, 0, 0);
  return fmt.format(new Date(utcNoon - 24 * 60 * 60 * 1000));
}

function toEspnDate(isoDate) {
  return isoDate.replaceAll('-', '');
}

async function fetchJson(url) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} for ${url}: ${text.slice(0, 200)}`);
  }
  return res.json();
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeAbbr(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase();
}

function toTeam(competitor) {
  const team = competitor?.team ?? {};
  const abbreviation = normalizeAbbr(team.abbreviation);
  return {
    teamId: abbreviation || String(team.id ?? ''),
    abbreviation,
    teamName: team.displayName ?? team.name ?? abbreviation,
    score: Number(competitor?.score ?? 0),
  };
}

function pickWinnerByScore(home, away) {
  const hs = Number(home?.score ?? 0);
  const as = Number(away?.score ?? 0);
  if (hs === as) return null;
  return hs > as ? home : away;
}

function extractPlayersFromSummary(summary, gameId) {
  const rows = [];
  for (const block of summary?.boxscore?.players ?? []) {
    const teamAbbreviation = normalizeAbbr(block?.team?.abbreviation);
    const statsGroup = (block.statistics ?? [])[0];
    if (!statsGroup) continue;
    const keys = statsGroup.keys ?? [];
    for (const athleteRow of statsGroup.athletes ?? []) {
      const athlete = athleteRow.athlete ?? {};
      const rawStats = athleteRow.stats ?? [];
      const byKey = {};
      for (let i = 0; i < keys.length; i += 1) {
        byKey[keys[i]] = rawStats[i];
      }
      const fg = parseMadeAttempted(
        byKey['fieldGoalsMade-fieldGoalsAttempted'],
      );
      const ft = parseMadeAttempted(byKey['freeThrowsMade-freeThrowsAttempted']);
      const tp = parseMadeAttempted(
        byKey['threePointFieldGoalsMade-threePointFieldGoalsAttempted'],
      );

      rows.push({
        gameId,
        playerName: athlete.displayName ?? athlete.shortName ?? '',
        playerId: athlete.id ? String(athlete.id) : null,
        teamAbbreviation,
        points: toNumber(byKey.points),
        rebounds: toNumber(byKey.rebounds),
        assists: toNumber(byKey.assists),
        steals: toNumber(byKey.steals),
        blocks: toNumber(byKey.blocks),
        turnovers: toNumber(byKey.turnovers),
        threesMade: tp.made,
        fieldGoalPercentage: fg.pct,
        freeThrowPercentage: ft.pct,
        minutesPlayed: parseMinutes(byKey.minutes),
      });
    }
  }
  return rows;
}

function parseMadeAttempted(value) {
  if (value == null || value === '') {
    return { made: null, attempted: null, pct: null };
  }
  const [madeRaw, attemptedRaw] = String(value).split('-');
  const made = toNumber(madeRaw);
  const attempted = toNumber(attemptedRaw);
  const pct =
    made != null && attempted != null && attempted > 0
      ? Number(((made / attempted) * 100).toFixed(1))
      : null;
  return { made, attempted, pct };
}

function parseMinutes(value) {
  if (value == null || value === '') return null;
  const text = String(value);
  if (text.includes(':')) {
    const [min, sec] = text.split(':').map(Number);
    if (Number.isFinite(min) && Number.isFinite(sec)) {
      return Number((min + sec / 60).toFixed(2));
    }
  }
  return toNumber(text);
}

function toNumber(value) {
  if (value == null || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  (process.argv[1].endsWith('espn-result-update/index.mjs') ||
    process.argv[1].endsWith('espn-result-update\\index.mjs'));

if (isDirectRun) {
  const cliDate = process.argv[2] || null;
  handler({}, cliDate)
    .then((payload) => {
      console.log(JSON.stringify(payload, null, 2));
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}
