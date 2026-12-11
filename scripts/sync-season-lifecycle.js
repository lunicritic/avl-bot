require("dotenv").config();

const {
  flushDataStore,
  initDataStore,
  loadData,
  queueDataStoreAuditEvent,
  saveSeason
} = require("../src/data");
const {
  acquireRuntimeLock,
  closePool,
  isPostgresBackendEnabled,
  releaseRuntimeLock
} = require("../src/database");
const { reconcileSeasonDocument } = require("../src/season-lifecycle");

async function main() {
  if (!isPostgresBackendEnabled()) {
    throw new Error("Season lifecycle synchronization requires DATA_BACKEND=postgres.");
  }

  if (!await acquireRuntimeLock()) {
    throw new Error("The AVL bot is running. Deploy the lifecycle reconciliation and let startup apply it.");
  }

  await initDataStore({ ensureSchema: false });
  const data = loadData();
  const previousSeason = data.season;
  const result = reconcileSeasonDocument(data);

  if (result.changed) {
    saveSeason(result.season);
    queueDataStoreAuditEvent("season.lifecycle_reconciled", null, {
      status: result.season.status,
      spreadsheet_sync_enabled: result.season.spreadsheet_sync_enabled,
      previous_stage_statuses: previousSeason.stage_statuses || null,
      stage_statuses: result.season.stage_statuses
    });
  }

  await flushDataStore();
  console.log(JSON.stringify({
    season_id: result.season.id,
    status: result.season.status,
    previous_stage_statuses: previousSeason.stage_statuses || null,
    stage_statuses: result.season.stage_statuses,
    spreadsheet_sync_enabled: result.season.spreadsheet_sync_enabled,
    season_changed: result.changed
  }, null, 2));
}

main()
  .catch((error) => {
    console.error("Failed to synchronize the live season lifecycle.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await releaseRuntimeLock().catch(() => null);
    await closePool();
  });
