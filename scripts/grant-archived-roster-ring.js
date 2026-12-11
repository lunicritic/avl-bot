const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/grant-archived-roster-ring.js --season-id=ID --team-id=ID --ring-role-id=ID --ring-season=LABEL [--apply]"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config({ quiet: true });
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { initDataStore, loadData } = require("../src/data");
const { closePool } = require("../src/database");


async function main() {
  await initDataStore({ ensureSchema: false });
  const data = loadData();
  const teamId = adminOption("team-id"), seasonId = adminOption("season-id");
  const ringRoleId = adminOption("ring-role-id"), ringSeason = adminOption("ring-season");
  const team = data.teams.find(t => t.id === teamId);
  if (!team) throw Error("No matching team.");
  const ring = data.oceRings.find(r => r.season === ringSeason && String(r.role_id) === ringRoleId);
  if (!ring) throw new Error("The registered ring role could not be verified.");
  const roster = data.rosterMemberships.filter((entry) => entry.season_id === seasonId &&
    entry.team_id === teamId && entry.status === "archived");
  if (!roster.length) throw new Error("The selected archived roster is empty.");
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const roles = await rest.get(Routes.guildRoles(config.discord.guildId));
  if (!roles.some((entry) => entry.id === ring.role_id && !entry.managed && BigInt(entry.permissions) === 0n)) throw new Error("Ring role is missing in Discord.");
  const recipients = [];
  for (const membership of roster) {
    const person = data.people.find((entry) => entry.id === membership.person_id);
    if (!person?.discord_id) throw new Error(`Missing Discord identity for ${membership.person_id}`);
    let member;
    try { member = await rest.get(Routes.guildMember(config.discord.guildId, person.discord_id)); }
    catch (error) { if (Number(error.code) !== 10007) throw error; }
    recipients.push({ username: person.roblox_username, userId: person.discord_id,
      present: Boolean(member), alreadyGranted: Boolean(member?.roles.includes(ring.role_id)) });
  }
  const apply = process.argv.includes("--apply");
  for (const recipient of recipients) {
    if (!apply || !recipient.present) continue;
    if (!recipient.alreadyGranted) {
      await rest.put(Routes.guildMemberRole(config.discord.guildId, recipient.userId, ring.role_id), {
        reason: "Registered championship ring for the final archived roster"
      });
    }
    const member = await rest.get(Routes.guildMember(config.discord.guildId, recipient.userId));
    if (!member.roles.includes(ring.role_id)) throw new Error(`Ring verification failed for ${recipient.username}`);
  }
  console.log(JSON.stringify({ mode: apply ? "applied and verified" : "dry-run",
    ringRoleId: ring.role_id, recipients }, null, 2));
}
main().catch((error) => { adminLogger.error(adminError(error)); process.exitCode = 1; }).finally(closePool);
