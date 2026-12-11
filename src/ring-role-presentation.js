const { Routes } = require("discord.js");

function ringRoleName(name, guild) {
  const plain = name.replace(/^(?:🏆\uFE0F?\s*)+/, "");
  // Discord's capability flag includes whether the role-icon perk is enabled.
  return guild.features?.includes("ROLE_ICONS") ? plain : `🏆 ${plain}`;
}

async function syncRingRoleNames(rest, guildId, rings) {
  const guild = await rest.get(Routes.guild(guildId));
  const roles = await rest.get(Routes.guildRoles(guildId));
  const changed = [];
  const failures = [];
  for (const roleId of new Set(rings.map((ring) => String(ring.role_id)))) {
    const role = roles.find((candidate) => candidate.id === roleId);
    if (!role) continue; // Deleted historical roles must never be recreated.
    const name = ringRoleName(role.name, guild);
    if (role.name === name) continue;
    try {
      if (name.length > 100) throw new Error("Name exceeds Discord's limit");
      await rest.patch(Routes.guildRole(guildId, roleId), {
        body: { name }, reason: "Match ring trophy names to role icon availability"
      });
      changed.push({ role_id: roleId, name });
    } catch (error) {
      failures.push(`${roleId}: ${error.message}`);
    }
  }
  if (failures.length) throw new Error(`Ring role names will retry: ${failures.join(", ")}`);
  return changed;
}

module.exports = { ringRoleName, syncRingRoleNames };
