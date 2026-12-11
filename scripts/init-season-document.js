const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/init-season-document.js --document=FILE [--apply] [--force] (validated season JSON; force required to overwrite any existing season)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config();

const fs = require("fs");
const path = require("path");

const config = require("../src/config");
const {
  acquireRuntimeLock,
  closePool,
  ensureSchema,
  isPostgresBackendEnabled,
  readDocuments,
  upsertDocument
} = require("../src/database");

const { validateDocument } = require("../src/data");

async function main() {
  const season = JSON.parse(fs.readFileSync(adminOption("document"), "utf8"));
  validateDocument("season", season);
  if (!season.id || !season.league_name) throw Error("Season document needs an id and league name.");
  if (!process.argv.includes("--apply")) {
    console.log(JSON.stringify({ mode: "preview", season: season.id, league: season.league_name }));
    return;
  }
  const force = process.argv.includes("--force");

  if (isPostgresBackendEnabled()) {
    if (!await acquireRuntimeLock()) {
      throw new Error("The AVL bot is running. Stop it before changing the active season.");
    }

    await ensureSchema();
    const existingSeason = (await readDocuments(["season"])).get("season");

    if (existingSeason?.id && !force) {
      throw new Error(
        "A season document already exists. Use npm run season:sync to reconcile its lifecycle, or pass -- --force to deliberately reset the season document."
      );
    }

    await upsertDocument("season", season);
    console.log("PostgreSQL active season is updated from the supplied document.");
  } else {
    fs.mkdirSync(config.dataDir, { recursive: true });
    const seasonPath = path.join(config.dataDir, "season.json");
    const existingSeason = fs.existsSync(seasonPath)
      ? JSON.parse(fs.readFileSync(seasonPath, "utf8"))
      : null;

    if (existingSeason?.id && !force) {
      throw new Error(
        "A season document already exists. Re-run with --force only if resetting the local season document is intentional."
      );
    }

    const temporary = seasonPath + "." + require("node:crypto").randomUUID() + ".tmp";
    try {
      fs.writeFileSync(
      temporary,
      `${JSON.stringify(season, null, 2)}\n`,
      "utf8"
    );
      fs.renameSync(temporary, seasonPath);
    } finally { fs.rmSync(temporary, { force: true }); }
    console.log("Local active season is updated from the supplied document.");
  }

  console.log("Season document written.");
}

main()
  .catch((error) => {
    console.error("Failed to initialize the season.");
    adminLogger.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
