const SEASON_FOUR_ARCHIVE_MIGRATION_ID = "2026-09-27-archive-s4-roles-except-sampleblue-v1";
const SAMPLEBLUE_TEAM_ID = "team_s4_demo_18";
const SEASON_FOUR_FULL_ARCHIVE_MIGRATION_ID = "2026-10-01-archive-all-s4-rosters-v1";

function isSeasonFourRosterArchive(season) {
  return season?.id === "s4" && Boolean(season.roster_archive?.archived_at);
}

function planSeasonFourFullArchive(documents, now = new Date().toISOString()) {
  if (documents.season?.id !== "s4") throw new Error("Season IV must be selected.");
  const next = JSON.parse(JSON.stringify(documents));
  if (next.state?.applied_operational_migrations?.includes(SEASON_FOUR_FULL_ARCHIVE_MIGRATION_ID)) {
    return { documents: next };
  }
  for (const team of next.season_teams) {
    if (team.season_id !== "s4") continue;
    team.captain_person_id = null;
    team.vice_captain_person_ids = [];
    team.vice_captain_person_id = null;
    team.captain_slot_text = "";
    team.captain_snakeable = false;
    if (team.status === "active") team.status = "archived";
    team.archived_at ||= now;
    team.updated_at = now;
  }
  for (const membership of next.roster_memberships) {
    if (membership.season_id !== "s4") continue;
    if (["captain", "vice_captain"].includes(membership.role)) {
      membership.archived_role ||= membership.role;
      membership.role = "player";
    }
    if (membership.status === "active") membership.status = "archived";
    membership.archived_at ||= now;
    membership.updated_at = now;
  }
  next.season.roster_archive = { archived_at: now };
  next.season.role_archive = { archived_at: now, preserved_team_id: null };
  next.season.spreadsheet_sync_enabled = false;
  next.state.transactions_open = false;
  next.state.applied_operational_migrations = [...new Set([
    ...(next.state.applied_operational_migrations || []), SEASON_FOUR_FULL_ARCHIVE_MIGRATION_ID
  ])];
  return { documents: next };
}

function isSeasonFourRoleArchive(data, seasonId = data?.season?.id) {
  return seasonId === "s4" &&
    data?.season?.id === seasonId &&
    Boolean(data.season.role_archive?.archived_at);
}

function planSeasonFourRoleArchive(documents, now = new Date().toISOString()) {
  if (documents.season?.id !== "s4") {
    throw new Error("Season IV must be active to archive its roles.");
  }

  const next = JSON.parse(JSON.stringify(documents));
  const activeTeams = next.season_teams.filter((team) =>
    team.season_id === "s4" && team.status === "active"
  );
  const sampleblue = activeTeams.find((team) => team.team_id === SAMPLEBLUE_TEAM_ID);
  const sampleblueTeam = next.teams.find((team) => team.id === SAMPLEBLUE_TEAM_ID);

  if (!sampleblue || sampleblueTeam?.name !== "Sampleblue") {
    throw new Error("The active Season IV Sampleblue team could not be verified.");
  }

  const archivedTeamIds = new Set(activeTeams
    .filter((team) => team.team_id !== SAMPLEBLUE_TEAM_ID)
    .map((team) => team.team_id));

  for (const team of next.season_teams) {
    if (!archivedTeamIds.has(team.team_id) || team.season_id !== "s4" || team.status !== "active") {
      continue;
    }

    team.captain_person_id = null;
    team.vice_captain_person_ids = [];
    team.updated_at = now;
  }

  let clearedLeadershipMemberships = 0;
  for (const membership of next.roster_memberships) {
    if (membership.season_id !== "s4" || membership.status !== "active" ||
        !archivedTeamIds.has(membership.team_id) ||
        !["captain", "vice_captain"].includes(membership.role)) {
      continue;
    }

    membership.role = "player";
    membership.updated_at = now;
    clearedLeadershipMemberships += 1;
  }

  next.season.role_archive = {
    archived_at: now,
    preserved_team_id: SAMPLEBLUE_TEAM_ID
  };
  next.state.applied_operational_migrations = [
    ...(next.state.applied_operational_migrations || []),
    SEASON_FOUR_ARCHIVE_MIGRATION_ID
  ];

  return {
    documents: next,
    archivedTeamIds: [...archivedTeamIds],
    clearedLeadershipMemberships
  };
}

module.exports = {
  SEASON_FOUR_FULL_ARCHIVE_MIGRATION_ID,
  isSeasonFourRosterArchive,
  planSeasonFourFullArchive,
  SAMPLEBLUE_TEAM_ID,
  SEASON_FOUR_ARCHIVE_MIGRATION_ID,
  isSeasonFourRoleArchive,
  planSeasonFourRoleArchive
};
