require("dotenv").config();

const fs = require("fs");
const path = require("path");

const {
  acquireRuntimeLock,
  closePool,
  ensureSchema,
  query,
  upsertDocuments
} = require("../src/database");
const { validateDocument } = require("../src/data");
const {
  planDuplicateDiscordPeopleDocuments
} = require("../src/identity-migrations");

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

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

async function main() {
  if (process.env.DATA_BACKEND?.toLowerCase() !== "postgres") {
    throw new Error("Set DATA_BACKEND=postgres to import into PostgreSQL with the writer lock.");
  }
  const dataDir = process.env.DATA_IMPORT_DIR || path.join(__dirname, "..", "seeds", "league-documents");

  if (!await acquireRuntimeLock()) {
    throw new Error("The AVL bot is running. Stop it before replacing league documents.");
  }

  await ensureSchema();
  if (!process.env.DATA_IMPORT_DIR) {
    const existing = await query("SELECT EXISTS (SELECT FROM league_documents) AS populated");
    if (existing.rows[0].populated) {
      throw new Error("The database contains league records. Set DATA_IMPORT_DIR to a private export for an intentional restore.");
    }
  }

  const sourceDocuments = {};

  for (const name of DOCUMENTS) {
    const filePath = path.join(dataDir, `${name}.json`);
    sourceDocuments[name] = readJson(filePath);
  }

  const identityPlan = planDuplicateDiscordPeopleDocuments(sourceDocuments);
  const documents = Object.entries(identityPlan.documents);

  for (const [name, data] of documents) {
    validateDocument(name, data);
  }

  await upsertDocuments(documents);

  for (const name of DOCUMENTS) {
    console.log(`Imported ${name}.json`);
  }

  if (identityPlan.merges.length > 0) {
    console.log(
      `Merged ${identityPlan.merges.length} duplicate Discord identity group(s) during import.`
    );
  }

  console.log(`JSON data imported into Postgres from ${dataDir}.`);
}

main()
  .catch((error) => {
    console.error("Failed to import JSON data into Postgres.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
