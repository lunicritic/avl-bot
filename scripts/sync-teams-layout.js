require("dotenv").config();

const { closePool } = require("../src/database");
const { initDataStore, loadData } = require("../src/data");
const { syncSeasonTeamsLayout } = require("../src/sheets");
const {
  buildCurrentSeasonTeamHeaderSlots,
  buildCurrentSeasonTeamRosterSlots
} = require("../src/team-sheet-projection");

async function main() {
  await initDataStore({ ensureSchema: false });

  const data = loadData();
  const rosterBySlot = new Map(
    buildCurrentSeasonTeamRosterSlots(data).map((slot) => [slot.slot, slot.rosterValues])
  );
  const slots = buildCurrentSeasonTeamHeaderSlots(data).map((slot) => ({
    ...slot,
    rosterValues: rosterBySlot.get(slot.slot) || []
  }));
  const result = await syncSeasonTeamsLayout(slots);

  console.log(`Synced ${slots.length} active team slot(s) to ${result.tabName}.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
