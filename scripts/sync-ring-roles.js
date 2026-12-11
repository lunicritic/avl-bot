require("dotenv").config({ quiet: true });

const { REST, Routes } = require("discord.js");
const config = require("../src/config");
const { initDataStore, loadData } = require("../src/data");
const { closePool } = require("../src/database");
const { ringRoleName } = require("../src/ring-role-presentation");

async function main() {
  await initDataStore({ ensureSchema: false });
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const roles = await rest.get(Routes.guildRoles(config.discord.guildId));
  const apply = process.argv.includes("--apply");
  const summary = [];
  const data = loadData();
  const seasonFour = process.argv.includes("--s4");
  const guild = await rest.get(Routes.guild(config.discord.guildId));
  const supportsGradients = guild?.features?.includes("ENHANCED_ROLE_COLORS");
  const records = seasonFour
    ? data.teams.filter((team) => data.seasonTeams.some((entry) =>
      entry.season_id === "s4" && entry.status === "active" && entry.team_id === team.id))
      .map((team) => ({ role_id: team.discord_role_id, hex_color: team.hex_color, name: team.name }))
    : data.oceRings;

  for (const ring of records) {
    const role = roles.find((candidate) => candidate.id === String(ring.role_id));
    if (!role) {
      summary.push({ role_id: ring.role_id, missing: true });
      continue;
    }
    const body = {};
    const name = ringRoleName(role.name, guild);
    if (!seasonFour && name !== role.name) body.name = name;
    // S4 saved team colours are authoritative, including gradient primaries.
    const enhanced = role.colors?.secondary_color != null || role.colors?.tertiary_color != null;
    const storedColor = /^#[0-9a-f]{6}$/i.test(ring.hex_color || "")
      ? parseInt(ring.hex_color.slice(1), 16) : null;
    if ((seasonFour || !enhanced) && storedColor !== null && storedColor !== 0 &&
        (role.color !== storedColor || (seasonFour && enhanced && !supportsGradients))) {
      body.colors = seasonFour ? {
        primary_color: storedColor,
        secondary_color: !supportsGradients || role.colors?.tertiary_color != null
          ? null : role.colors?.secondary_color ?? null,
        tertiary_color: null
      } : { primary_color: storedColor };
    }
    if (apply && Object.keys(body).length) {
      await rest.patch(Routes.guildRole(config.discord.guildId, role.id), {
        body, reason: seasonFour ? "Sync recorded Season IV team colours"
          : "Sync ring trophies to role icon availability and restore recorded ring colours"
      });
    }
    summary.push({ role_id: role.id, name: role.name, colors: role.colors,
      icon: role.icon, unicode_emoji: role.unicode_emoji,
      recorded_color: ring.hex_color, changes: body });
  }
  const verified = apply ? await rest.get(Routes.guildRoles(config.discord.guildId)) : [];
  for (const entry of summary) {
    if (!apply || entry.missing) continue;
    const role = verified.find((candidate) => candidate.id === entry.role_id);
    if (!role || role.icon !== entry.icon || role.unicode_emoji !== entry.unicode_emoji ||
        (!entry.changes.colors && JSON.stringify(role.colors) !== JSON.stringify(entry.colors)) ||
        (entry.changes.name && role.name !== entry.changes.name) ||
        (entry.changes.colors && role.color !== entry.changes.colors.primary_color) ||
        (seasonFour && entry.changes.colors &&
          (role.colors?.secondary_color !== entry.changes.colors.secondary_color ||
           role.colors?.tertiary_color !== entry.changes.colors.tertiary_color))) {
      throw new Error(`Ring role verification failed: ${entry.role_id}`);
    }
  }
  console.log(JSON.stringify({ mode: apply ? "applied and verified" : "dry-run", roles: summary }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => closePool());
