const assert = require("assert/strict");
const { Routes } = require("discord.js");
const { createRoleColourRecovery } = require("../src/role-colour-recovery");

const solid = (primary_color) => ({ primary_color, secondary_color: null, tertiary_color: null });
const clone = (value) => JSON.parse(JSON.stringify(value));

async function main() {
  let available = true;
  let state = {};
  let durable = {};
  let failSave = false;
  const failures = new Set();
  const patches = [];
  const roles = [
    { id: "plain", color: 0x123456, colors: solid(0x123456) },
    { id: "team", color: 0xffaaaa, colors: { ...solid(0xffaaaa), secondary_color: 0xffffff } },
    { id: "zero", color: 0, colors: solid(0) },
    { id: "managed", managed: true, color: 0x123456 },
    { id: "guild", color: 0 }
  ];
  const rest = {
    async get(route) {
      return route === Routes.guild("guild") ? { features: available ? ["ENHANCED_ROLE_COLORS"] : [] } : clone(roles);
    },
    async patch(route, { body }) {
      const role = roles.find((entry) => route === Routes.guildRole("guild", entry.id));
      assert(durable.role_colour_backups[role.id], "backup is durable before Discord is edited");
      if (failures.has(role.id)) throw new Error("Missing permissions");
      patches.push({ id: role.id, body });
      role.colors = clone(body.colors);
      role.color = body.colors.primary_color;
    }
  };
  const options = {
    rest, guildId: "guild",
    loadData: () => ({ teams: [{ discord_role_id: "team", hex_color: "#0066FF" }] }),
    loadState: () => clone(state),
    saveState: (value) => { state = clone(value); },
    flushDataStore: async () => {
      if (failSave) throw new Error("Database unavailable");
      durable = clone(state);
    }
  };
  let recovery = createRoleColourRecovery(options);
  await recovery.reconcile();
  assert.equal(patches.length, 0, "active boosted colours remain intact");
  assert.equal(durable.role_colour_backups.team.original_primary_color, 0x0066ff);
  assert.equal(durable.role_colour_backups.managed, undefined);
  assert.equal(durable.role_colour_backups.guild, undefined);

  const previous = clone(roles[0]);
  roles[0].colors = { ...solid(0xffaacc), secondary_color: 0xeeeeff, tertiary_color: 0xffffff };
  roles[0].color = 0xffaacc;
  await recovery.observe(previous, { ...roles[0], guild: { features: ["ENHANCED_ROLE_COLORS"] } });
  assert.equal(durable.role_colour_backups.plain.original_primary_color, 0x123456);
  assert.equal(durable.role_colour_backups.plain.enhanced_colors.tertiary_color, 0xffffff);

  // Restart with database state, after Discord has already dropped the perk and
  // stripped the enhanced fields. The pastel primary must not become the backup.
  state = clone(durable);
  recovery = createRoleColourRecovery(options);
  available = false;
  const enhancedBefore = clone(roles[0]);
  roles[0].colors = solid(0xffaacc);
  await recovery.observe(enhancedBefore, { ...roles[0], guild: { features: [] } });
  failures.add("plain");
  await assert.rejects(recovery.reconcile(), /Role colours will retry.*plain/);
  assert.equal(roles[1].color, 0x0066ff, "one failure does not block other roles");
  assert.equal(durable.role_colour_backups.plain.original_primary_color, 0x123456);
  failures.clear();
  await recovery.reconcile();
  assert.deepEqual(roles[0].colors, solid(0x123456));
  assert.deepEqual(roles[1].colors, solid(0x0066ff));
  const count = patches.length;
  await recovery.reconcile();
  assert.equal(patches.length, count, "repeated recovery is idempotent");
  assert.equal(durable.role_colour_backups.plain.enhanced_colors.tertiary_color, 0xffffff, "retain enhanced backup after expiry");

  // An intentional solid edit after restoration remains possible.
  const restored = clone(roles[0]);
  roles[0].colors = solid(0xabcdef);
  roles[0].color = 0xabcdef;
  await recovery.observe(restored, { ...roles[0], guild: { features: [] } });
  await recovery.reconcile();
  assert.equal(durable.role_colour_backups.plain.original_primary_color, 0xabcdef);
  assert.equal(roles[0].color, 0xabcdef);

  // The entire enhancement/expiry cycle can happen while the bot is offline.
  roles[0].colors = solid(0xffeeee);
  roles[0].color = 0xffeeee;
  state = clone(durable);
  recovery = createRoleColourRecovery(options);
  await recovery.reconcile();
  assert.equal(roles[0].color, 0xabcdef, "startup restores a known baseline even if all boost events were missed");

  // A role with no colour must restore zero, too.
  available = true;
  const zero = clone(roles[2]);
  roles[2].colors = { ...solid(0xaabbcc), secondary_color: 0x112233 };
  roles[2].color = 0xaabbcc;
  await recovery.observe(zero, { ...roles[2], guild: { features: ["ENHANCED_ROLE_COLORS"] } });
  available = false;
  await recovery.reconcile();
  assert.deepEqual(roles[2].colors, solid(0));

  roles.push({ id: "new", color: 0xffaabb, colors: { ...solid(0xffaabb), secondary_color: 0xffffff } });
  failSave = true;
  const beforeFailure = patches.length;
  await assert.rejects(recovery.reconcile(), /Database unavailable/);
  assert.equal(patches.length, beforeFailure, "failed backup must prevent mutation");
  await assert.rejects(recovery.reconcile(), /Role colours will retry.*Database unavailable/);
  assert.equal(patches.length, beforeFailure, "unchanged in-memory backup still needs a successful flush");
  failSave = false;
  await recovery.reconcile();
  assert.equal(durable.role_colour_backups.new.source, "enhanced_primary", "unrecoverable historical originals are labelled honestly");
  assert.deepEqual(roles.at(-1).colors, solid(0xffaabb));
  console.log("Role colour backup, expiry restoration, restart and retry tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
