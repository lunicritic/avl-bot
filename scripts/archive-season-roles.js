const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/archive-season-roles.js --retain-team-id=ID [--apply] (Season IV role archive, retained team remains active)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config();

const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { closePool } = require("../src/database");
const { initDataStore, loadData } = require("../src/data");
const { isSeasonFourRoleArchive } = require("../src/season-four-archive");

async function guildMembers(rest, guildId) {
  const members = [];
  let after = "0";

  for (;;) {
    const page = await rest.get(Routes.guildMembers(guildId), {
      query: new URLSearchParams({ limit: "1000", after })
    });
    members.push(...page);

    if (page.length < 1000) {
      return members;
    }

    after = page[page.length - 1].user.id;
  }
}

async function main() {
  const apply = process.argv.includes("--apply");
  await initDataStore({ ensureSchema: false });
  const data = loadData();
  const retainedTeamId = adminOption("retain-team-id");
  if (data.season.id !== "s4") throw Error("The Season IV roles can only be reconciled while Season IV is the active season.");

  if (apply && (!isSeasonFourRoleArchive(data) || data.season.role_archive.preserved_team_id !== retainedTeamId)) {
    throw new Error("The Season IV archive migration has not been applied.");
  }

  const activeTeams = data.seasonTeams.filter((team) =>
    team.season_id === "s4" && team.status === "active"
  );
  const retained = activeTeams.find((team) => team.team_id === retainedTeamId);

  if (!retained || data.teams.find((team) => team.id === retainedTeamId)?.id !== retainedTeamId) {
    throw new Error("The active retained team could not be verified.");
  }

  const archivedRoleIds = activeTeams
    .filter((team) => team.team_id !== retainedTeamId)
    .map((team) => data.teams.find((candidate) => candidate.id === team.team_id)?.discord_role_id);

  if (!archivedRoleIds.length || archivedRoleIds.some((roleId) => !roleId)) {
    throw new Error("Expected configured roles for every retiring team.");
  }

  const discordIdForPerson = (personId) =>
    data.people.find((person) => person.id === personId)?.discord_id || null;
  const retainedCaptainId = discordIdForPerson(retained.captain_person_id);
  const retainedViceIds = new Set((retained.vice_captain_person_ids || [])
    .map(discordIdForPerson)
    .filter(Boolean));

  if (!retainedCaptainId) throw Error('The retained captain could not be resolved.');
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const currentRoleIds = new Set([...Object.values(config.roles).filter(role => typeof role === 'string'), config.discord.guildId, data.teams.find(team => team.id === retainedTeamId).discord_role_id].filter(Boolean));
  if (archivedRoleIds.some(id => currentRoleIds.has(id))) throw Error("A retiring team role overlaps a guild or leadership role.");
  const members = await guildMembers(rest, config.discord.guildId);
  const removals = [];

  for (const member of members) {
    const userId = member.user.id;
    for (const roleId of archivedRoleIds) {
      if (member.roles.includes(roleId)) {
        removals.push({ userId, roleId });
      }
    }

    if (userId !== retainedCaptainId && member.roles.includes(config.roles.captain)) {
      removals.push({ userId, roleId: config.roles.captain });
    }

    if (!retainedViceIds.has(userId) && member.roles.includes(config.roles.viceCaptain)) {
      removals.push({ userId, roleId: config.roles.viceCaptain });
    }
  }

  console.log(JSON.stringify({
    mode: apply ? "apply" : "dry-run",
    scannedMembers: members.length,
    affectedMembers: new Set(removals.map((item) => item.userId)).size,
    roleRemovals: removals.length,
    retainedTeamRoleId: data.teams.find((team) => team.id === retainedTeamId).discord_role_id,
    retainedCaptainId: retainedCaptainId,
    retainedViceIds: [...retainedViceIds]
  }));

  if (!apply) {
    return;
  }

  for (const { userId, roleId } of removals) {
    await rest.delete(Routes.guildMemberRole(config.discord.guildId, userId, roleId), {
      reason: "Archive Season IV roles except retained team"
    });
  }

  console.log(`Removed ${removals.length} archived role assignments.`);
}

main()
  .catch((error) => {
    adminLogger.error(error);
    process.exitCode = 1;
  })
  .finally(() => closePool());
