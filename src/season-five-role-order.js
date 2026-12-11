function activeTeamRoles(data, roles) {
  const active = new Set(data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active")
    .map((entry) => entry.team_id));
  return [...new Set(data.teams.filter((team) => active.has(team.id)).map((team) => team.discord_role_id))]
    .map((id) => roles.get(id)).filter(Boolean);
}

function newTeamRolePosition(data, roles, divider) {
  return Math.min(divider.position - 1,
    ...activeTeamRoles(data, roles).filter((role) => role.position < divider.position).map((role) => role.position - 1));
}

function teamRoleOrderPlan(data, roles, divider) {
  if (data.season.id !== "s5") return [];
  const teams = activeTeamRoles(data, roles);
  if (teams.some((role) => role.managed || role.position >= divider.position)) {
    throw new Error("Season V team roles must be unmanaged and below the Teams divider before ordering.");
  }
  // Enrolled teams follow TEAMS slots; applicants follow in application order.
  // Reuse only existing team positions so staff/divider roles are untouched.
  const slots = new Map(data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active")
    .map((entry) => [data.teams.find((team) => team.id === entry.team_id)?.discord_role_id,
      entry.registration_status === "enrolled" && entry.teams_slot_number
        ? Number(entry.teams_slot_number) : 100 + Number(entry.slot_number || 0)]));
  const positions = teams.map((role) => role.position).sort((a, b) => b - a);
  teams.sort((a, b) => (slots.get(a.id) - slots.get(b.id)) ||
    (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0));
  if (teams.every((role, index) => role.position === positions[index])) return [];
  return teams.map((role, index) => ({ role: role.id, position: positions[index] }));
}

module.exports = { newTeamRolePosition, teamRoleOrderPlan };
