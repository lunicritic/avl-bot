const MAX_SEASON_TEAMS = 8;
const MAX_ROSTER_SIZE = 13;
const ROSTER_PRESENT_TEXT_COLOR = "#E5EDFF";
const ROSTER_ABSENT_TEXT_COLOR = "#FFFF00";
const { isSeasonFourRoleArchive } = require("./season-four-archive");

function sheetText(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value);
}

function teamBrickSheetText(team) {
  return sheetText(
    team?.brick_color ??
      team?.brick ??
      team?.brick_name ??
      team?.brick_color_name ??
      team?.brick_hex
  );
}

function normaliseSpreadsheetTextColor(value) {
  const normalised = String(value || "").trim().toUpperCase();

  if (normalised === "#FFFFFF" || normalised === "WHITE") {
    return "#FFFFFF";
  }

  if (normalised === "#000000" || normalised === "BLACK") {
    return "#000000";
  }

  return null;
}

function buildCurrentSeasonTeamHeaderSlots(data, seasonId = data?.season?.id) {
  const teamsById = new Map((data?.teams || []).map((team) => [team.id, team]));
  const recordsBySlot = new Map();

  for (const seasonTeam of data?.seasonTeams || []) {
    if (seasonTeam.season_id !== seasonId || seasonTeam.status !== "active") {
      continue;
    }

    const slot = Number(seasonTeam.slot_number || seasonTeam.initial_seed);
    const team = teamsById.get(seasonTeam.team_id);

    if (!team || !Number.isInteger(slot) || slot < 1 || slot > MAX_SEASON_TEAMS) {
      continue;
    }

    if (recordsBySlot.has(slot)) {
      throw new Error(`Multiple active teams are assigned to Season IV slot ${slot}.`);
    }

    recordsBySlot.set(slot, team);
  }

  return Array.from({ length: MAX_SEASON_TEAMS }, (_, index) => {
    const slot = index + 1;
    const team = recordsBySlot.get(slot);

    if (!team) {
      return {
        slot,
        teamName: "",
        teamText: "",
        hexColor: "#FFFFFF",
        textColorHex: null
      };
    }

    const brick = teamBrickSheetText(team);

    return {
      slot,
      teamName: sheetText(team.name),
      teamText: `${sheetText(team.name)}${brick ? ` | ${brick}` : ""}`,
      hexColor: team.hex_color || team.hex || "#FFFFFF",
      textColorHex: normaliseSpreadsheetTextColor(team.spreadsheet_text_color)
    };
  });
}

function rosterSortValue(membership) {
  const slot = Number(membership?.roster_slot);

  if (Number.isInteger(slot) && slot > 0) {
    return slot;
  }

  if (membership?.role === "captain") {
    return 1;
  }

  if (membership?.role === "vice_captain") {
    return 2;
  }

  return MAX_ROSTER_SIZE + 1;
}

function rosterPlayerSheetText(data, membership) {
  const person = membership?.person_id
    ? (data?.people || []).find((item) => item.id === membership.person_id)
    : null;

  return sheetText(
    person?.roblox_username ||
      person?.display_name ||
      person?.discord_id ||
      membership?.person_id
  );
}

function buildCurrentSeasonTeamRosterSlots(data, seasonId = data?.season?.id) {
  const activeTeamsBySlot = new Map();

  for (const seasonTeam of data?.seasonTeams || []) {
    if (seasonTeam.season_id !== seasonId || seasonTeam.status !== "active") {
      continue;
    }

    const slot = Number(seasonTeam.slot_number || seasonTeam.initial_seed);

    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_SEASON_TEAMS) {
      continue;
    }

    if (activeTeamsBySlot.has(slot)) {
      throw new Error(`Multiple active teams are assigned to Season IV slot ${slot}.`);
    }

    activeTeamsBySlot.set(slot, seasonTeam);
  }

  return Array.from({ length: MAX_SEASON_TEAMS }, (_, index) => {
    const slot = index + 1;
    const seasonTeam = activeTeamsBySlot.get(slot);
    const teamId = seasonTeam?.team_id;
    const roster = (data?.rosterMemberships || [])
      .filter((membership) =>
        membership.season_id === seasonId &&
        membership.team_id === teamId &&
        membership.status === "active"
      )
      .sort((left, right) => {
        const slotDifference = rosterSortValue(left) - rosterSortValue(right);
        return slotDifference || String(left.person_id).localeCompare(String(right.person_id));
      });
    const rosterBySlot = new Map(
      roster.map((membership) => [rosterSortValue(membership), membership])
    );

    return {
      slot,
      rosterValues: Array.from({ length: MAX_ROSTER_SIZE }, (_, rosterIndex) => {
        const rosterSlot = rosterIndex + 1;
        const membership = rosterBySlot.get(rosterSlot);

        if (membership) {
          return rosterPlayerSheetText(data, membership);
        }

        return rosterSlot === 1
          ? sheetText(seasonTeam?.captain_slot_text)
          : "";
      })
    };
  });
}

function buildRosterAvailabilityColorSlots(
  data,
  presentDiscordUserIds,
  seasonId = data?.season?.id
) {
  const presentIds = presentDiscordUserIds instanceof Set
    ? presentDiscordUserIds
    : new Set(presentDiscordUserIds || []);
  const activeTeamsBySlot = new Map();

  for (const seasonTeam of data?.seasonTeams || []) {
    if (seasonTeam.season_id !== seasonId || seasonTeam.status !== "active") {
      continue;
    }

    const slot = Number(seasonTeam.slot_number || seasonTeam.initial_seed);

    if (Number.isInteger(slot) && slot >= 1 && slot <= MAX_SEASON_TEAMS) {
      activeTeamsBySlot.set(slot, seasonTeam.team_id);
    }
  }

  return Array.from({ length: MAX_SEASON_TEAMS }, (_, index) => {
    const slot = index + 1;
    const teamId = activeTeamsBySlot.get(slot);
    const rosterTextColors = Array(MAX_ROSTER_SIZE).fill(null);

    if (isSeasonFourRoleArchive(data, seasonId)) {
      return { slot, rosterTextColors: rosterTextColors.fill(ROSTER_PRESENT_TEXT_COLOR) };
    }

    for (const membership of data?.rosterMemberships || []) {
      if (
        membership.season_id !== seasonId ||
        membership.team_id !== teamId ||
        membership.status !== "active"
      ) {
        continue;
      }

      const rosterSlot = Number(membership.roster_slot);

      if (!Number.isInteger(rosterSlot) || rosterSlot < 1 || rosterSlot > MAX_ROSTER_SIZE) {
        continue;
      }

      const person = (data?.people || []).find(
        (candidate) => candidate.id === membership.person_id
      );
      rosterTextColors[rosterSlot - 1] = person?.discord_id && presentIds.has(person.discord_id)
        ? ROSTER_PRESENT_TEXT_COLOR
        : ROSTER_ABSENT_TEXT_COLOR;
    }

    return { slot, rosterTextColors };
  });
}

module.exports = {
  buildRosterAvailabilityColorSlots,
  buildCurrentSeasonTeamRosterSlots,
  MAX_SEASON_TEAMS,
  MAX_ROSTER_SIZE,
  ROSTER_ABSENT_TEXT_COLOR,
  ROSTER_PRESENT_TEXT_COLOR,
  buildCurrentSeasonTeamHeaderSlots,
  normaliseSpreadsheetTextColor,
  rosterPlayerSheetText,
  rosterSortValue,
  teamBrickSheetText
};
