const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/archive-s4-rosters.js --slot-team-id=ID [--apply] (Season IV only, complete registered archive)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config({ quiet: true });
const { google } = require("googleapis");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { acquireRuntimeLock, closePool } = require("../src/database");
const { initDataStore, loadDataStoreDocuments, saveDataStoreDocuments,
  validateDocument, flushDataStore, queueDataStoreAuditEvent } = require("../src/data");
const { planSeasonFourFullArchive } = require("../src/season-four-archive");
const { TEAM_LAYOUT_SLOTS } = require("../src/sheets");

async function main() {
  const apply = process.argv.includes("--apply");
  const locked = apply ? await acquireRuntimeLock() : false;
  if (apply && !locked) throw new Error("The running bot owns the writer lock; archive requires its maintenance shutdown.");
  await initDataStore({ ensureSchema: false });
  const documents = loadDataStoreDocuments();
  if (documents.season.id !== "s4") throw Error("The selected archive only supports the active Season IV schema.");
  const slotTeamId = adminOption("slot-team-id");
  const plan = planSeasonFourFullArchive(documents);
  const team = documents.teams.find((item) => item.id === slotTeamId &&
    documents.season_teams.some((entry) => entry.season_id === "s4" && entry.team_id === item.id &&
      ["active", "archived"].includes(entry.status)));
  const seasonTeam = documents.season_teams.find((item) => item.season_id === "s4" &&
    item.team_id === team?.id && ["active", "archived"].includes(item.status));
  const layout = TEAM_LAYOUT_SLOTS.find((item) => item.slot === Number(seasonTeam?.slot_number));
  if (!layout) throw new Error("The selected team's Season IV slot could not be verified.");
  const auth = new google.auth.JWT({ email: config.googleSheets.clientEmail,
    key: config.googleSheets.privateKey.replace(/\\n/g, "\n"),
    scopes: ["https://www.googleapis.com/auth/spreadsheets"] });
  const sheets = google.sheets({ version: "v4", auth });
  const spreadsheetId = config.googleSheets.season4SpreadsheetId;
  const title = config.googleSheets.layoutTeamsTabName || "TEAMS";
  const metadata = await sheets.spreadsheets.get({ spreadsheetId, fields: "sheets.properties" });
  const tab = metadata.data.sheets.find((item) => item.properties.title === title);
  if (!tab) throw new Error("The configured roster tab does not exist.");
  const cell = layout.rosterRange.split(":")[0];
  const headerRange = `'${title}'!${layout.teamCell}`;
  const range = `'${title}'!${cell}`;
  const before = await sheets.spreadsheets.get({ spreadsheetId, ranges: [headerRange, range],
    includeGridData: true, fields: "sheets.data(startRow,startColumn,rowData.values(userEnteredValue,dataValidation))" });
  const values = before.data.sheets.flatMap((item) => item.data || [])
    .flatMap((grid) => grid.rowData || []).flatMap((row) => row.values || []);
  if (!values.some((value) => String(value.userEnteredValue?.stringValue || "").includes(team.name.toUpperCase()))) {
    throw new Error("The selected team's live spreadsheet header does not match its stored slot.");
  }
  const current = values.find((value) => value.userEnteredValue?.stringValue === "[ELIMINATED]");
  console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", writerLockAvailable: locked,
    teams: documents.season_teams.filter((item) => item.season_id === "s4" && item.status === "active").length,
    memberships: documents.roster_memberships.filter((item) => item.season_id === "s4" && item.status === "active").length,
    spreadsheetId, range, clearEliminated: Boolean(current) }));
  if (!apply) return;
  const changed = Object.fromEntries(["season", "season_teams", "roster_memberships", "state"]
    .map((name) => [name, plan.documents[name]]));
  for (const [name, value] of Object.entries(changed)) validateDocument(name, value);
  saveDataStoreDocuments(changed);
  queueDataStoreAuditEvent("season.rosters_archived", null, { season_id: "s4" });
  await flushDataStore();
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  let after = "0";
  let removed = 0;
  for (;;) {
    const members = await rest.get(Routes.guildMembers(config.discord.guildId), {
      query: new URLSearchParams({ limit: "1000", after }) });
    for (const member of members) {
      for (const roleId of [config.roles.captain, config.roles.viceCaptain]) {
        if (!member.roles.includes(roleId)) continue;
        await rest.delete(Routes.guildMemberRole(config.discord.guildId, member.user.id, roleId), {
          reason: "Archive all Season IV captain and vice captain relationships" });
        removed += 1;
      }
    }
    if (members.length < 1000) break;
    after = members[members.length - 1].user.id;
  }
  if (current) {
    const reread = await sheets.spreadsheets.values.get({ spreadsheetId, range });
    if (reread.data.values?.[0]?.[0] !== "[ELIMINATED]") throw new Error("Selected team cell changed before the edit.");
    await sheets.spreadsheets.values.clear({ spreadsheetId, range });
  }
  const verified = await sheets.spreadsheets.values.get({ spreadsheetId, range });
  if (verified.data.values?.[0]?.[0]) throw new Error("Selected captain cell is not blank.");
  console.log(JSON.stringify({ archived: true, spreadsheetSyncEnabled: false, leadershipRolesRemoved: removed,
    teamCellBlank: true }));
}
main().catch((error) => { adminLogger.error(adminError(error)); process.exitCode = 1; }).finally(closePool);
