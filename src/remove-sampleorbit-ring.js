const MIGRATION_ID = "2026-11-13-remove-sampleorbit-s5-ring-v1";
const ROLE_ID = "10000718890679909";

async function applyRemoveSampleorbitRing(options) {
  const documents = options.loadDataStoreDocuments();
  const applied = documents.state?.applied_operational_migrations || [];
  if (applied.includes(MIGRATION_ID)) return { applied: false, migrationId: MIGRATION_ID };
  const removed = (documents.oce_rings || []).filter((ring) =>
    String(ring.role_id) === ROLE_ID && ring.season === "AVL S5");
  const changed = {
    oce_rings: (documents.oce_rings || []).filter((ring) => !removed.includes(ring)),
    state: { ...documents.state, applied_operational_migrations: [...applied, MIGRATION_ID] }
  };
  for (const [name, value] of Object.entries(changed)) options.validateDocument(name, value);
  options.saveDataStoreDocuments(changed);
  options.queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: MIGRATION_ID, role_id: ROLE_ID, removed_rings: removed
  });
  await options.flushDataStore();
  return { applied: true, migrationId: MIGRATION_ID, removed: removed.length };
}

async function removeSampleorbitRingAccess(guild, channelId) {
  const channel = await guild.channels.fetch(channelId);
  if (channel?.permissionOverwrites.cache.has(ROLE_ID)) {
    await channel.permissionOverwrites.delete(ROLE_ID, "Remove Sampleorbit S5 ring status");
  }
}

module.exports = { MIGRATION_ID, ROLE_ID, applyRemoveSampleorbitRing, removeSampleorbitRingAccess };
