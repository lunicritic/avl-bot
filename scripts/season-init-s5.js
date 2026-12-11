require("dotenv").config({ quiet: true });
const { acquireRuntimeLock, closePool } = require("../src/database");
const { flushDataStore, initDataStore, loadDataStoreDocuments, saveDataStoreDocuments, queueDataStoreAuditEvent } = require("../src/data");
const { planSeasonFiveTransition } = require("../src/season-five-transition");

async function main() {
  const apply = process.argv.includes("--apply");
  const locked = await acquireRuntimeLock();
  if (apply && !locked) throw new Error("Stop the bot before switching seasons.");
  await initDataStore({ ensureSchema: false });
  const plan = planSeasonFiveTransition(loadDataStoreDocuments());
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", changed: plan.changed, active_season: plan.documents.season.id }));
  if (!apply || !plan.changed) return;
  saveDataStoreDocuments({ season: plan.documents.season, state: plan.documents.state, people: plan.documents.people });
  queueDataStoreAuditEvent("season.five_started", null, { previous_season_id: "s4", season_id: "s5" });
  await flushDataStore();
}

main().catch((error) => { console.error(error); process.exitCode = 1; }).finally(closePool);
