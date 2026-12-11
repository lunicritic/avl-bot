const { Routes } = require("discord.js");
const { createKeyedMutex } = require("./keyed-mutex");

function colours(role) {
  return {
    primary_color: role.colors?.primary_color ?? role.colors?.primaryColor ?? role.color ?? 0,
    secondary_color: role.colors?.secondary_color ?? role.colors?.secondaryColor ?? null,
    tertiary_color: role.colors?.tertiary_color ?? role.colors?.tertiaryColor ?? null
  };
}

function enhanced(value) {
  return value.secondary_color !== null || value.tertiary_color !== null;
}

function recordedColour(data, roleId) {
  const record = [...(data.teams || []), ...(data.oceRings || [])].find((entry) =>
    String(entry.discord_role_id || entry.role_id) === roleId && /^#[0-9a-f]{6}$/i.test(entry.hex_color || ""));
  return record ? parseInt(record.hex_color.slice(1), 16) : null;
}

// The existing state document is persisted to PostgreSQL (or the JSON backend).
// Never replace a solid backup with Discord's enhanced-style fallback on expiry.
function createRoleColourRecovery({ rest, guildId, loadData, loadState, saveState, flushDataStore }) {
  const mutex = createKeyedMutex();

  async function remember(role, available, previous = null) {
    if (role.managed || role.id === guildId) return null;
    const state = loadState();
    const backups = state.role_colour_backups || {};
    const existing = backups[role.id];
    const current = colours(role);
    const before = previous && colours(previous);
    const savedColour = recordedColour(loadData(), role.id);
    const record = existing ? { ...existing } : {
      original_primary_color: savedColour ??
        (before && !enhanced(before) ? before.primary_color : current.primary_color),
      source: savedColour !== null ? "league_record" :
        (before && !enhanced(before)) || !enhanced(current) ? "solid_role" : "enhanced_primary",
      enhanced_colors: null
    };
    // Deliberate solid edits become the new baseline once recovery is complete.
    // Enhanced -> solid may be Discord expiring the perk; preserve the backup.
    if (existing && (available || !existing.restoration_pending) && !enhanced(current) && before && !enhanced(before) &&
        before.primary_color !== current.primary_color) {
      record.original_primary_color = current.primary_color;
      record.source = "solid_role";
    }
    if (enhanced(current)) {
      if (before && !enhanced(before) && record.source !== "league_record") {
        record.original_primary_color = before.primary_color;
        record.source = "solid_role";
      }
      record.enhanced_colors = current;
      record.restoration_pending = true;
    }
    record.observed_colors = current;
    if (JSON.stringify(record) !== JSON.stringify(existing)) {
      saveState({ ...state, role_colour_backups: { ...backups, [role.id]: record } });
      await flushDataStore(); // Backup must be durable before changing Discord.
    }
    return record;
  }

  return {
    observe: (previous, role) => mutex.run(guildId, () =>
      remember(role, role.guild.features.includes("ENHANCED_ROLE_COLORS"), previous)),
    reconcile: () => mutex.run(guildId, async () => {
      const guild = await rest.get(Routes.guild(guildId));
      const available = guild.features.includes("ENHANCED_ROLE_COLORS");
      const roles = await rest.get(Routes.guildRoles(guildId));
      const failures = [];
      for (const role of roles) {
        const backup = await remember(role, available);
        if (!backup || available) continue;
        const target = { primary_color: backup.original_primary_color, secondary_color: null, tertiary_color: null };
        try {
          if (JSON.stringify(colours(role)) !== JSON.stringify(target)) {
            // A prior flush may have failed after updating the in-memory state.
            // Reconfirm durability even when remember() found no new changes.
            await flushDataStore();
            await rest.patch(Routes.guildRole(guildId, role.id), {
              body: { colors: target }, reason: "Restore saved original solid role colour after enhanced colours expire"
            });
          }
          if (backup.restoration_pending) {
            const state = loadState();
            saveState({ ...state, role_colour_backups: { ...state.role_colour_backups,
              [role.id]: { ...backup, restoration_pending: false, observed_colors: target } } });
            await flushDataStore();
          }
        } catch (error) {
          failures.push(`${role.id}: ${error.message}`);
        }
      }
      if (failures.length) throw new Error(`Role colours will retry: ${failures.join(", ")}`);
    })
  };
}

module.exports = { createRoleColourRecovery };
