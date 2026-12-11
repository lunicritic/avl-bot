function verifiedLegacyMain(data, match, result, assignedMain) {
  if (!result || !assignedMain || result.staff?.main_referee !== assignedMain ||
      result.last_edited_by_user_id !== assignedMain || result.council_edit_lock) return null;
  const submitted = Date.parse(result.submitted_at);
  const updated = Date.parse(result.updated_at);
  const completed = Date.parse(match.completed_at);
  if (![submitted, updated, completed].every(Number.isFinite) || updated < submitted || completed < submitted) return null;
  const builder = (data.state?.result_builders || []).find(b => b.match_id === match.id);
  const closed = Date.parse(builder?.completed_at);
  // Builder finalization records the played assignment and then closes. A later score
  // edit advances both result.updated_at and match.completed_at past that boundary.
  if (!builder?.completed_outside_builder && builder?.officials?.main_referee === assignedMain &&
      Number.isFinite(closed) && completed <= closed && updated <= closed) return assignedMain;
  if (updated !== submitted) return null;
  const snapshotTime = post => Date.parse(post.updated_at || post.published_at || post.created_at);
  const snapshots = (data.state?.posts || []).filter(post => post.match_id === match.id &&
    Array.isArray(post.assignment_snapshot) && snapshotTime(post) < submitted)
    .sort((left, right) => snapshotTime(right) - snapshotTime(left));
  const assignment = snapshots[0]?.assignment_snapshot.find(item => item.role_type === "main_referee");
  const id = assignment?.discord_user_id ||
    (data.people || []).find(person => assignment?.person_id && person.id === assignment.person_id)?.discord_id;
  return id === assignedMain ? assignedMain : null;
}

function mayScoreMatch({ actorId, assignedMain, council, existingResult, legacyMain }) {
  if (!actorId) return false;
  if (council) return true;
  if (existingResult?.council_edit_lock) return false;
  // Credits are presentation fields. The appointment registry controls access on each action.
  if (existingResult && !Object.hasOwn(existingResult, "scoring_main_referee_id") && !legacyMain) return false;
  return Boolean(assignedMain && actorId === assignedMain);
}

function resultAuthorityFields(assignedMain, existingResult, actorId, council, now = new Date().toISOString()) {
  const fields = {
    scoring_main_referee_id: existingResult && Object.hasOwn(existingResult, "scoring_main_referee_id")
      ? existingResult.scoring_main_referee_id : assignedMain || null
  };
  if (existingResult && council) fields.council_edit_lock = existingResult.council_edit_lock || { user_id: actorId, edited_at: now };
  return fields;
}

module.exports = { mayScoreMatch, resultAuthorityFields, verifiedLegacyMain };
