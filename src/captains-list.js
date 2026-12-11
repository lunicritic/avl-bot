const { escapeMarkdown } = require("discord.js");

function captainsListPayload(data) {
  const seasonId = data.season.id;
  const entries = data.seasonTeams.filter((entry) => entry.season_id === seasonId && entry.status === "active" &&
    (seasonId !== "s5" || entry.registration_status === "enrolled"))
    .sort((a, b) => Number(a.teams_slot_number || a.slot_number) - Number(b.teams_slot_number || b.slot_number));
  if (!entries.length) return null;
  const lines = entries.map((entry) => {
    const team = data.teams.find((candidate) => candidate.id === entry.team_id);
    if (!team) throw new Error(`Team record is missing for ${entry.team_id}.`);
    const captain = data.people.find((person) => person.id === entry.captain_person_id);
    const leader = captain?.discord_id ? `<@${captain.discord_id}>` : "Captain not assigned";
    return `${team.emoji ? `${team.emoji} ` : ""}**${escapeMarkdown(team.name)}** led by ${leader}`;
  });
  return { content: lines.join("\n"), allowedMentions: { parse: [] } };
}

module.exports = { captainsListPayload };
