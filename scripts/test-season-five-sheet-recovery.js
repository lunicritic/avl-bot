const assert = require("assert/strict");
const jobs = require("../src/job-store");
const { createSeasonFiveSheetSync, sheetRevision, JOB_TYPE } = require("../src/season-five-sheet-sync");

async function main() {
  process.env.DATA_BACKEND = "json";
  jobs.clearMemoryJobs();
  let state = {}, clock = Date.parse("2026-10-13T00:00:00Z"), fail = true, writes = 0, writtenRoster;
  let imageUrls = [];
  const data = { season: { id: "s5" }, seasonTeams: [], teams: [], people: [], rosterMemberships: [] };
  const first = { ...data, teams: [{ id: "t", name: "AVL" }], seasonTeams: [{ season_id: "s5", team_id: "t" }] };
  assert.equal(sheetRevision(first, clock), sheetRevision({ ...first, teams: [{ name: "AVL", id: "t" }] }, clock));
  const options = { ...jobs, loadData: () => data, loadState: () => state,
    saveState: (value) => { state = structuredClone(value); }, flushDataStore: async () => {},
    now: () => clock, writeSheets: async () => {
      writes++;
      writtenRoster = structuredClone(data.rosterMemberships);
      if (fail) throw new Error("Sheets temporarily unavailable");
      return { imageUrls };
    } };
  let service = createSeasonFiveSheetSync(options);
  await service.reconcile();
  await assert.rejects(service.processDue(), /temporarily unavailable/);
  assert.equal(state.s5_sheet_sync.applied_generation, undefined);
  service = createSeasonFiveSheetSync(options); // process restart
  await service.reconcile();
  await service.processDue();
  assert.equal(writes, 1, "pending retry respects its delay");
  fail = false;
  data.rosterMemberships.push({ id: "spy", season_id: "s5", person_id: "p", status: "active" });
  clock += 31000;
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 2, "coalesce old and new jobs into one current projection");
  assert.equal(writtenRoster[0].id, "spy");
  assert.equal(state.s5_sheet_sync.applied_generation, state.s5_sheet_sync.generation);
  assert.equal(state.s5_sheet_sync.last_error, null);
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 2, "unchanged state does not rewrite sheets every poll");
  data.rosterMemberships = [];
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 3, "returning to an earlier roster still creates a new durable generation");
  assert.deepEqual(writtenRoster, []);
  clock += 60 * 60 * 1000;
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 4, "signed image URLs are refreshed periodically");

  // Recover a crash after persisting intent but before job enqueue.
  state.s5_sheet_sync.generation++;
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 5);
  service = createSeasonFiveSheetSync(options);
  imageUrls = [`https://cdn.discordapp.com/attachments/1/2/flag.png?ex=${Math.floor((clock + 45 * 60 * 1000) / 1000).toString(16)}`];
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 6, "restart renews previously successful images immediately");
  assert.equal(Date.parse(state.s5_sheet_sync.next_refresh_at), clock + 15 * 60 * 1000);
  clock += 15 * 60 * 1000;
  imageUrls = [];
  await service.reconcile();
  await Promise.all([service.processDue(), service.processDue()]);
  assert.equal(writes, 7, "expiry deadline refreshes unchanged data once, without overlapping writes");
  data.season.id = "s4";
  await jobs.ensureScheduledJob({ id: "old-s5-job", type: JOB_TYPE, dueAt: new Date(clock) });
  await service.reconcile(); await service.processDue();
  assert.equal(writes, 7, "never write S5 projections during another season");
  console.log("Season V sheet retry, restart, latest-roster and generation tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
