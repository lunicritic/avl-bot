// Season-scoped consent and factual Discord eligibility shared by sheets and
// official match commands. Historical self-removal timestamps remain intact.
const COLORS = Object.freeze({ normal: '#FFFFFF', absent: '#FFFF00', suspended: '#FF0000', background: '#1E1E1E', locked: '#453C1F' });
function requiresRosterConsent(data, person) {
  if (!person) return false;
  const seasonId = data.season?.id;
  if (person.roster_consent_season_id === seasonId) return person.requires_roster_add_consent === true;
  if ((data.transactions || []).some(t => t.season_id === seasonId && t.person_id === person.id &&
      t.action === 'self_remove' && t.status === 'approved')) return true;
  const opening = Date.parse(data.season?.started_at);
  return person.requires_roster_add_consent === true && Number.isFinite(opening) &&
    Date.parse(person.last_self_removed_at) >= opening;
}
function seasonConsentUpdates(data) {
  return (data.people || []).filter(p => p.roster_consent_season_id !== data.season?.id)
    .map(p => ({ id: p.id, requires_roster_add_consent: requiresRosterConsent(data, p), roster_consent_season_id: data.season.id }));
}
function hasStatusRole(member, name, configuredId) {
  return [...(member?.roles?.cache?.values?.() || [])].some(role =>
    (configuredId && role.id === configuredId) || role.name?.trim().toLowerCase() === name.toLowerCase());
}
function isSuspended(data, person, member) {
  return member ? hasStatusRole(member, 'Suspended', process.env.SUSPENDED_ROLE_ID) :
    (data.state?.suspended_discord_ids || []).includes(person?.discord_id);
}
function isRosterLocked(data, membership, member) {
  if (!membership) return false;
  const person = (data.people || []).find(p => p.id === membership.person_id);
  return (member ? hasStatusRole(member, 'Roster Locked', process.env.ROSTER_LOCKED_ROLE_ID) :
    (data.state?.roster_locked_discord_ids || []).includes(person?.discord_id)) ||
    ['teams_sheet', 'match_deadline'].includes(membership.roster_lock_source) ||
    (data.state?.match_deadline_team_locks || []).some(lock => lock.season_id === membership.season_id && lock.team_id === membership.team_id) ||
    (data.rosterMemberships || []).some(m => m.season_id === membership.season_id && m.team_id === membership.team_id && m.status === 'active' && m.roster_lock_source === 'match_deadline');
}
function playerSheetStyle(data, membership, person, member) {
  return { textColor: !membership ? COLORS.normal : !member ? COLORS.absent : isSuspended(data, person, member) ? COLORS.suspended : COLORS.normal,
    backgroundColor: isRosterLocked(data, membership, member) ? COLORS.locked : COLORS.background };
}
function discordStatusSnapshot(members) {
  const values = [...members.values()];
  return { suspended_discord_ids: values.filter(m => hasStatusRole(m, 'Suspended', process.env.SUSPENDED_ROLE_ID)).map(m => m.id).sort(),
    roster_locked_discord_ids: values.filter(m => hasStatusRole(m, 'Roster Locked', process.env.ROSTER_LOCKED_ROLE_ID)).map(m => m.id).sort() };
}
module.exports = { COLORS, requiresRosterConsent, seasonConsentUpdates, hasStatusRole, isSuspended, isRosterLocked, playerSheetStyle, discordStatusSnapshot };
