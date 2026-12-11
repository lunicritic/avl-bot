const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/setup-slot-roles.js --prefix=PREFIX --count=COUNT [--apply] (requires configured template role)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config();

const { Client, GatewayIntentBits, PermissionFlagsBits } = require("discord.js");

const config = require("../src/config");

const MAX_SEASON_TEAMS = Number(adminOption("count"));
if (!Number.isInteger(MAX_SEASON_TEAMS) || MAX_SEASON_TEAMS < 1 || MAX_SEASON_TEAMS > 64) throw Error("Expected --count between 1 and 64.");
const SLOT_PREFIX = adminOption("prefix");

function slotRoleName(slotNumber) {
  return `${slotNumber}${SLOT_PREFIX}`;
}

async function main() {
  if (!config.discord.token || !config.discord.guildId) {
    throw new Error("DISCORD_TOKEN and DISCORD_GUILD_ID are required.");
  }

  if (!config.roles.teamSlotTemplate) {
    throw new Error("TEAM_SLOT_TEMPLATE_ROLE_ID is required.");
  }

  const client = new Client({ intents: [GatewayIntentBits.Guilds] });

  await new Promise((resolve, reject) => {
    client.once("clientReady", resolve);
    client.once("error", reject);
    client.login(config.discord.token).catch(reject);
  });

  try {
    const guild = await (await client.guilds.fetch(config.discord.guildId)).fetch();
    const me = await guild.members.fetchMe();

    if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      throw new Error("The bot is missing Manage Roles.");
    }

    await guild.roles.fetch();

    const template = guild.roles.cache.get(config.roles.teamSlotTemplate) ||
      await guild.roles.fetch(config.roles.teamSlotTemplate).catch(() => null);

    if (!template) {
      throw new Error(`Template role ${config.roles.teamSlotTemplate} was not found.`);
    }

    if (!template.editable) {
      throw new Error("The bot role must be above the template role.");
    }

    const sensitive = ["Administrator", "ManageGuild", "ManageRoles", "ManageChannels", "ManageWebhooks",
      "KickMembers", "BanMembers", "ModerateMembers", "ManageMessages", "MentionEveryone", "ViewAuditLog",
      "ManageThreads", "ManageEvents", "ManageGuildExpressions", "ManageNicknames", "MuteMembers",
      "DeafenMembers", "MoveMembers"].map(name => PermissionFlagsBits[name]).filter(Boolean);
    if (template.managed || template.permissions.any(sensitive)) throw Error("Choose a non-privileged team-role template.");
    const protectedRoles = new Set(Object.values(config.roles).filter(role => typeof role === "string"));
    for (let slot = 1; slot <= MAX_SEASON_TEAMS; slot++) {
      const existing = guild.roles.cache.filter(role => role.name === slotRoleName(slot));
      if (existing.size > 1 || existing.some(role => role.managed || !role.editable || protectedRoles.has(role.id) || role.permissions.any(sensitive))) {
        throw Error("A slot name overlaps an unrelated, duplicate or protected guild role.");
      }
    }
    if (!process.argv.includes("--apply")) {
      const slots = Array.from({ length: MAX_SEASON_TEAMS }, (_, i) => slotRoleName(i + 1));
      console.log(JSON.stringify({ mode: "preview", templateId: template.id, slots }, null, 2));
      return;
    }
    const slotRoles = [];

    for (let slot = 1; slot <= MAX_SEASON_TEAMS; slot += 1) {
      const name = slotRoleName(slot);
      let role = guild.roles.cache.find((candidate) => candidate.name === name);

      if (!role) {
        role = await guild.roles.create({
          name,
          color: template.color,
          hoist: template.hoist,
          mentionable: template.mentionable,
          permissions: template.permissions.bitfield,
          reason: "League team slot setup"
        });
        console.log(`Created ${name} (${role.id})`);
      } else {
        console.log(`Found ${name} (${role.id})`);
      }

      slotRoles.push({ slot, role });
    }

    for (const { role } of [...slotRoles].reverse()) {
      await guild.roles.fetch();
      const freshTemplate = guild.roles.cache.get(template.id);
      await role.setPosition(freshTemplate.position - 1, "League team slot ordering");
    }

    await guild.roles.fetch();
    const freshTemplate = guild.roles.cache.get(template.id);
    console.log("");
    console.log(`Placed slot roles under ${freshTemplate.name}:`);

    for (const { slot, role } of slotRoles) {
      const updated = guild.roles.cache.get(role.id);
      console.log(`- ${slotRoleName(slot)} (${updated.id}) position=${updated.position}`);
    }
  } finally {
    client.destroy();
  }
}

main().catch((error) => {
  adminLogger.error(error);
  process.exitCode = 1;
});
