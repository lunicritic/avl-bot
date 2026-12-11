const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/sync-playoff-round-one.js [--apply] (imports the configured Season IV playoff round-one sheet)"); process.exit(0); }
require("dotenv").config();

const {
  acquireRuntimeLock,
  closePool,
  isPostgresBackendEnabled
} = require("../src/database");
const {
  flushDataStore,
  initDataStore,
  loadData,
  updateSeasonTeam,
  upsertMatch
} = require("../src/data");
const {
  buildSeasonFourPlayoffRoundOneImport
} = require("../src/playoff-format");
const { readSeasonFourPlayoffRound } = require("../src/sheets");

async function main() {
  const dryRun = !process.argv.includes("--apply");

  if (!dryRun && isPostgresBackendEnabled() && !await acquireRuntimeLock()) {
    throw new Error("Another AVL bot runtime currently owns the PostgreSQL writer lock.");
  }

  await initDataStore({ ensureSchema: false });
  if (loadData().season.id !== "s4") throw Error("This importer requires the Season IV sheet layout.");
  const rows = await readSeasonFourPlayoffRound(1);
  const imported = buildSeasonFourPlayoffRoundOneImport(loadData(), rows);

  if (!dryRun) {
    for (const match of imported.matches) {
      upsertMatch(match.id, match);
    }

    for (const seed of imported.seedAssignments) {
      updateSeasonTeam("s4", seed.teamId, {
        playoff_seed: seed.playoffSeed
      });
    }

    await flushDataStore();
  }

  const data = loadData();
  const teamNames = new Map(data.teams.map((team) => [team.id, team.name]));
  const summary = imported.matches.map((match) => ({
    reference: match.reference_id,
    teams: [match.team_a_id, match.team_b_id]
      .filter(Boolean)
      .map((teamId) => teamNames.get(teamId) || teamId)
      .join(match.is_bye ? "" : " vs "),
    schedule: match.start_timestamp || null,
    bye: Boolean(match.is_bye)
  }));

  console.log(JSON.stringify({ dryRun, matches: summary }, null, 2));
}

main()
  .catch((error) => {
    console.error("Failed to synchronize Season IV Playoff Round I.");
    adminLogger.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
