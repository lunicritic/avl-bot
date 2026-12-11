const MIGRATION_ID = "2026-10-09-recover-confirmed-s5-disband-v1";
const TRANSACTION_ID = "txn_mv0piuxf_8b1ff945";
const TEAM_ID = "team_s5_sampleclub_united";
const REQUESTER_ID = "10000320369529050";

// The production log confirms this specific request deleted its role at
// 08:32 on October 9, then rolled back on Discord errors 10062 and 10008.
// The captain explicitly requested recovery. A missing role alone is never
// treated as consent to disband another team or another pending request.
function planConfirmedS5DisbandRecovery(documents, now = new Date().toISOString()) {
  const unchanged = { applied: false, migrationId: MIGRATION_ID, documents };
  if (documents.season?.id !== "s5" ||
      documents.state?.applied_operational_migrations?.includes(MIGRATION_ID)) return unchanged;
  const transaction = documents.transactions?.find((entry) => entry.id === TRANSACTION_ID);
  const team = documents.teams?.find((entry) => entry.id === TEAM_ID);
  const seasonTeam = documents.season_teams?.find((entry) => entry.season_id === "s5" && entry.team_id === TEAM_ID);
  const captain = documents.people?.find((entry) => entry.id === seasonTeam?.captain_person_id);
  const membership = documents.roster_memberships?.find((entry) => entry.id === transaction?.requester_membership_id);
  if (!transaction || transaction.season_id !== "s5" || transaction.team_id !== TEAM_ID ||
      transaction.type !== "team_disbanded" || transaction.action !== "disband" ||
      transaction.status !== "pending_confirmation" || transaction.requested_by_user_id !== REQUESTER_ID ||
      !team || seasonTeam?.status !== "active" || captain?.discord_id !== REQUESTER_ID ||
      membership?.status !== "active" || membership.season_id !== "s5" ||
      membership.team_id !== TEAM_ID || membership.person_id !== captain.id) return unchanged;

  const next = structuredClone(documents);
  const roster = next.roster_memberships.filter((entry) => entry.season_id === "s5" && entry.team_id === TEAM_ID && entry.status === "active");
  for (const entry of roster) Object.assign(entry, { status: "disbanded", left_at: now, updated_at: now });
  Object.assign(next.season_teams.find((entry) => entry.id === seasonTeam.id), {
    status: "disbanded", captain_person_id: null, vice_captain_person_ids: [],
    disbanded_at: now, withdrawal_reason: transaction.reason || null, updated_at: now
  });
  Object.assign(next.teams.find((entry) => entry.id === TEAM_ID), { status: "former", disbanded_at: now, updated_at: now });
  const accepted = next.transactions.find((entry) => entry.id === TRANSACTION_ID);
  Object.assign(accepted, { status: "approved", roster_count: 0, responded_at: now, effective_at: now, updated_at: now, recovered_at: now });
  if (!accepted.transaction_log_deliveries?.length) {
    const snapshot = structuredClone(accepted);
    delete snapshot.transaction_log_deliveries;
    accepted.transaction_log_deliveries = [{
      id: `log_disband_recovery_${TRANSACTION_ID}`, sequence: 1, status: "pending",
      requested_at: now, kind: "customTransactions", options: { custom: true, title: "Team Disbanded" },
      transaction_snapshot: snapshot
    }];
  }
  next.state = { ...next.state, applied_operational_migrations: [
    ...(next.state?.applied_operational_migrations || []), MIGRATION_ID
  ] };
  return { applied: true, migrationId: MIGRATION_ID, documents: next, teamId: TEAM_ID,
    transactionId: TRANSACTION_ID, actorId: REQUESTER_ID, closedMemberships: roster.length };
}

async function applyConfirmedS5DisbandRecovery(options) {
  const plan = planConfirmedS5DisbandRecovery(options.loadDataStoreDocuments());
  if (!plan.applied) return { applied: false, migrationId: MIGRATION_ID };
  const changed = Object.fromEntries(["teams", "season_teams", "roster_memberships", "transactions", "state"]
    .map((name) => [name, plan.documents[name]]));
  for (const [name, value] of Object.entries(changed)) options.validateDocument(name, value);
  options.saveDataStoreDocuments(changed);
  options.queueDataStoreAuditEvent("operational_migration.applied", plan.actorId, {
    migration_id: MIGRATION_ID, team_id: plan.teamId, transaction_id: plan.transactionId,
    closed_memberships: plan.closedMemberships
  });
  await options.flushDataStore();
  return { applied: true, migrationId: MIGRATION_ID, teamId: plan.teamId, closedMemberships: plan.closedMemberships };
}

module.exports = { MIGRATION_ID, TRANSACTION_ID, TEAM_ID, REQUESTER_ID, planConfirmedS5DisbandRecovery, applyConfirmedS5DisbandRecovery };
