const { isSeasonFourRoleArchive } = require("./season-four-archive");

function currentMembership(data, seasonId, personId) {
  return (data.rosterMemberships || []).find((membership) =>
    membership.season_id === seasonId &&
    membership.person_id === personId &&
    membership.status === "active"
  ) || null;
}

function activeSeasonTeam(data, seasonId, teamId) {
  return (data.seasonTeams || []).find((seasonTeam) =>
    seasonTeam.season_id === seasonId &&
    seasonTeam.team_id === teamId &&
    seasonTeam.status === "active"
  ) || null;
}

function desiredRoleProjection(data, seasonId, personId, options = {}) {
  const person = (data.people || []).find((candidate) => candidate.id === personId) || null;
  const membership = currentMembership(data, seasonId, personId);
  const seasonTeam = membership
    ? activeSeasonTeam(data, seasonId, membership.team_id)
    : null;
  const team = seasonTeam
    ? (data.teams || []).find((candidate) => candidate.id === seasonTeam.team_id) || null
    : null;
  const desiredRoleIds = [];
  // A registered championship role is earned by the final archived roster.
  // Keep that entitlement independent of the currently selected season.
  for (const archived of data.rosterMemberships || []) {
    if (archived.person_id !== personId || archived.status !== "archived") continue;
    const archivedTeam = (data.seasonTeams || []).find((entry) =>
      entry.season_id === archived.season_id && entry.team_id === archived.team_id &&
      entry.status === "archived");
    if (!archivedTeam) continue;
    const teamRoleId = (data.teams || []).find((entry) => entry.id === archived.team_id)?.discord_role_id;
    const ring = (data.oceRings || []).find((entry) =>
      String(entry.role_id) === String(teamRoleId) &&
      String(entry.season).match(/\bS(\d+)$/i)?.[1] === String(archived.season_id).replace(/^s/i, ""));
    if (ring) desiredRoleIds.push(String(ring.role_id));
  }

  const archivedOtherTeam = isSeasonFourRoleArchive(data, seasonId) &&
    team?.id !== data.season.role_archive.preserved_team_id;

  if (membership && seasonTeam && team && !archivedOtherTeam) {
    const expectedTeamRoleId = seasonId === "s5"
      ? team.discord_role_id
      : options.slotRoleIds?.get(Number(seasonTeam.slot_number));

    if (!expectedTeamRoleId || team.discord_role_id !== expectedTeamRoleId) {
      throw new Error(
        `Team ${team.id} does not match its configured ${seasonId === "s5" ? "Season V application" : "Season IV slot"} role.`
      );
    }

    desiredRoleIds.push(expectedTeamRoleId);

    if (
      membership.role === "captain" &&
      seasonTeam.captain_person_id === personId &&
      options.captainRoleId
    ) {
      desiredRoleIds.push(options.captainRoleId);
    }

    if (
      membership.role === "vice_captain" &&
      (seasonTeam.vice_captain_person_ids || []).includes(personId) &&
      options.viceCaptainRoleId
    ) {
      desiredRoleIds.push(options.viceCaptainRoleId);
    }

  }

  return {
    desiredRoleIds: [...new Set(desiredRoleIds)],
    discordUserId: person?.discord_id || null,
    membership,
    person,
    seasonTeam,
    team
  };
}

function desiredPlayerRefreshRoleProjection(data, seasonId, personId, options = {}) {
  const projection = desiredRoleProjection(data, seasonId, personId, options);
  const rosterLocked = projection.membership
    ? (
        typeof options.isRosterLocked === "function"
          ? options.isRosterLocked(projection.membership)
          : projection.membership.roster_lock_source === "teams_sheet"
      )
    : false;

  return {
    ...projection,
    desiredRoleIds: [
      ...new Set([
        ...projection.desiredRoleIds,
        ...(rosterLocked && options.rosterLockedRoleId
          ? [options.rosterLockedRoleId]
          : [])
      ])
    ],
    rosterLocked
  };
}

function timestampValue(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function roleProjectionVersion(data, seasonId, personId) {
  const projection = desiredRoleProjection(data, seasonId, personId, {
    slotRoleIds: new Map(
      (data.seasonTeams || [])
        .filter((seasonTeam) => seasonTeam.season_id === seasonId)
        .map((seasonTeam) => [
          Number(seasonTeam.slot_number),
          (data.teams || []).find((team) => team.id === seasonTeam.team_id)?.discord_role_id
        ])
    )
  });
  const relatedMemberships = (data.rosterMemberships || []).filter((membership) =>
    membership.season_id === seasonId && membership.person_id === personId
  );
  const relatedTeamIds = new Set(relatedMemberships.map((membership) => membership.team_id));
  const relatedSeasonTeams = (data.seasonTeams || []).filter((seasonTeam) =>
    seasonTeam.season_id === seasonId && relatedTeamIds.has(seasonTeam.team_id)
  );
  const relatedTeams = (data.teams || []).filter((team) => relatedTeamIds.has(team.id));
  const timestamps = [
    projection.person,
    ...relatedMemberships,
    ...relatedSeasonTeams,
    ...relatedTeams
  ].flatMap((record) => [
    timestampValue(record?.updated_at),
    timestampValue(record?.created_at),
    timestampValue(record?.joined_at),
    timestampValue(record?.left_at)
  ]);

  return new Date(Math.max(0, ...timestamps));
}

function roleProjectionRevision(data, seasonId, personId) {
  const memberships = (data.rosterMemberships || [])
    .filter((membership) =>
      membership.season_id === seasonId && membership.person_id === personId
    )
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const teamIds = new Set(memberships.map((membership) => membership.team_id));
  const seasonTeams = (data.seasonTeams || [])
    .filter((seasonTeam) =>
      seasonTeam.season_id === seasonId && teamIds.has(seasonTeam.team_id)
    )
    .sort((left, right) => String(left.team_id).localeCompare(String(right.team_id)));
  const teams = (data.teams || [])
    .filter((team) => teamIds.has(team.id))
    .sort((left, right) => String(left.id).localeCompare(String(right.id)));
  const person = (data.people || []).find((candidate) => candidate.id === personId) || null;
  const payload = JSON.stringify({
    memberships,
    person,
    seasonTeams,
    teams,
    ringRoles: data.oceRings || [],
    roleArchive: data.season?.role_archive || null
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 20);
}

function collectPersonReferences(value, result = new Set(), parentKey = "") {
  if (Array.isArray(value)) {
    if (parentKey === "person_ids" || parentKey.endsWith("_person_ids")) {
      for (const personId of value) {
        if (typeof personId === "string" && personId) {
          result.add(personId);
        }
      }
      return result;
    }

    for (const item of value) {
      collectPersonReferences(item, result, parentKey);
    }
    return result;
  }

  if (!value || typeof value !== "object") {
    return result;
  }

  for (const [key, item] of Object.entries(value)) {
    if ((key === "person_id" || key.endsWith("_person_id")) && typeof item === "string" && item) {
      result.add(item);
    } else {
      collectPersonReferences(item, result, key);
    }
  }

  return result;
}

function affectedPersonIdsForTransaction(data, transaction) {
  const result = collectPersonReferences(transaction);
  const teamIds = new Set([
    transaction.team_id,
    transaction.from_team_id,
    transaction.to_team_id,
    transaction.previous_team_id
  ].filter(Boolean));

  for (const membership of data.rosterMemberships || []) {
    if (
      membership.season_id === transaction.season_id &&
      teamIds.has(membership.team_id)
    ) {
      result.add(membership.person_id);
    }
  }

  return [...result];
}

module.exports = {
  affectedPersonIdsForTransaction,
  desiredPlayerRefreshRoleProjection,
  desiredRoleProjection,
  roleProjectionRevision,
  roleProjectionVersion
};
const { createHash } = require("crypto");
