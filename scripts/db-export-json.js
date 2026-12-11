require("dotenv").config();

const fs = require("fs");
const path = require("path");

const { closePool, readDocuments } = require("../src/database");

const DOCUMENTS = [
  "season",
  "people",
  "teams",
  "season_teams",
  "roster_memberships",
  "transactions",
  "team_ignores",
  "matches",
  "assignments",
  "results",
  "reschedules",
  "oce_rings",
  "state"
];

async function main() {
  const dataDir =
    process.env.DATA_EXPORT_DIR ||
    path.join(__dirname, "..", "backups", "league-documents");

  fs.mkdirSync(dataDir, { recursive: true });

  const documents = await readDocuments(DOCUMENTS);

  for (const name of DOCUMENTS) {
    if (!documents.has(name)) {
      console.warn(`Skipped ${name}.json because it is missing from Postgres.`);
      continue;
    }

    const filePath = path.join(dataDir, `${name}.json`);
    fs.writeFileSync(
      filePath,
      `${JSON.stringify(documents.get(name), null, 2)}\n`,
      "utf8"
    );
    console.log(`Exported ${name}.json`);
  }

  console.log("Postgres data exported to JSON files.");
}

main()
  .catch((error) => {
    console.error("Failed to export Postgres data to JSON.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
