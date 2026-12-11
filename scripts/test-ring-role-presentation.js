const assert = require("assert/strict");
const { ringRoleName, syncRingRoleNames } = require("../src/ring-role-presentation");
const { ROLE_ID, MIGRATION_ID, applyRemoveSampleorbitRing,
  removeSampleorbitRingAccess } = require("../src/remove-sampleorbit-ring");

async function main() {
  const boosted = { features: ["ROLE_ICONS"], premium_subscription_count: 5 };
  const insufficient = { features: [], premium_subscription_count: 2 };
  assert.equal(ringRoleName("DemoClub31 (S2)", insufficient), "🏆 DemoClub31 (S2)");
  assert.equal(ringRoleName("🏆️ 🏆 DemoClub31 (S2)", insufficient), "🏆 DemoClub31 (S2)");
  assert.equal(ringRoleName("🏆 DemoClub31 (S2)", boosted), "DemoClub31 (S2)");
  assert.equal(ringRoleName("DemoClub31 (S2)", { features: [], premium_subscription_count: 5 }),
    "🏆 DemoClub31 (S2)", "boosts without activation still require trophy text");
  const roles = [{ id: "ring", name: "DemoClub31 (S2)", unicode_emoji: "🏆", color: 123 },
    { id: "other", name: "Other" }];
  let guild = insufficient;
  const patches = [];
  const rest = {
    get: async (route) => route.endsWith("/roles") ? roles : guild,
    patch: async (route, { body }) => {
      patches.push(body);
      Object.assign(roles.find((role) => route.endsWith(`/${role.id}`)), body);
    }
  };
  const rings = [{ role_id: "ring" }, { role_id: "missing" }, { role_id: "ring" }];
  await syncRingRoleNames(rest, "guild", rings);
  await syncRingRoleNames(rest, "guild", rings);
  assert.deepEqual(patches, [{ name: "🏆 DemoClub31 (S2)" }]);
  guild = boosted;
  await syncRingRoleNames(rest, "guild", rings);
  assert.equal(roles[0].name, "DemoClub31 (S2)");
  guild = insufficient;
  await syncRingRoleNames(rest, "guild", rings);
  assert.equal(roles[0].name, "🏆 DemoClub31 (S2)");
  assert.equal(roles[0].unicode_emoji, "🏆");
  assert.equal(roles[0].color, 123);
  assert.equal(roles[1].name, "Other");
  const repaired = [];
  const partialFailure = {
    get: async route => route.endsWith("/roles")
      ? [{ id: "locked", name: "First" }, { id: "editable", name: "Second" }] : insufficient,
    patch: async route => {
      if (route.endsWith("/locked")) throw new Error("Missing permissions");
      repaired.push(route);
    }
  };
  await assert.rejects(syncRingRoleNames(partialFailure, "guild",
    [{ role_id: "locked" }, { role_id: "editable" }]), /locked: Missing permissions/);
  assert.equal(repaired.length, 1, "an uneditable ring must not starve the remaining roles");
  const original = { state: {}, oce_rings: [
    { role_id: ROLE_ID, name: "Sampleorbit", season: "AVL S5" },
    { role_id: "historical", name: "Sampleorbit", season: "AVL S3" },
    { role_id: "other-s5", name: "Other", season: "AVL S5" }
  ], teams: [{ name: "Sampleorbit" }] };
  let documents = structuredClone(original);
  let flushes = 0;
  const audits = [];
  const options = {
    loadDataStoreDocuments: () => structuredClone(documents),
    validateDocument: () => {},
    saveDataStoreDocuments: (changed) => Object.assign(documents, changed),
    queueDataStoreAuditEvent: (...args) => audits.push(args),
    flushDataStore: async () => { flushes++; }
  };
  assert.equal((await applyRemoveSampleorbitRing(options)).removed, 1);
  assert.deepEqual(documents.oce_rings, original.oce_rings.slice(1));
  assert.deepEqual(documents.teams, original.teams);
  assert(documents.state.applied_operational_migrations.includes(MIGRATION_ID));
  assert.deepEqual(audits[0][2].removed_rings, [original.oce_rings[0]]);
  assert.equal((await applyRemoveSampleorbitRing(options)).applied, false);
  assert.equal(flushes, 1);
  const overwrites = new Map([[ROLE_ID, {}], ["other", {}]]);
  let deletes = 0;
  const fakeGuild = { channels: { fetch: async () => ({ permissionOverwrites: {
    cache: overwrites, delete: async (id) => { overwrites.delete(id); deletes++; }
  } }) } };
  await removeSampleorbitRingAccess(fakeGuild, "voice");
  await removeSampleorbitRingAccess(fakeGuild, "voice");
  assert.equal(deletes, 1);
  assert(overwrites.has("other"));
  console.log("Ring trophy transitions, narrow migration, and ring access cleanup passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
