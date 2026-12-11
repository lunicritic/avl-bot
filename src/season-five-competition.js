const S5_SWISS_ROUNDS = 4;
const S5_PLAYOFF_PLACES = 6;
const S5_COMPETITION = {
  qualifiers_format: "Swiss",
  qualifiers_rounds: S5_SWISS_ROUNDS,
  playoff_qualifiers: S5_PLAYOFF_PLACES
};

function swissComplete(data) {
  const matches = (data.matches || []).filter(m => m.season_id === "s5" && m.stage_type === "qualifiers");
  for (let round = 1; round <= S5_SWISS_ROUNDS; round++) {
    const fixtures = matches.filter(m => Number(m.round_number) === round && !m.is_bye && m.status !== "bye");
    if (!fixtures.length || fixtures.some(m => m.status !== "completed")) return false;
  }
  return true;
}

function seasonFiveRoundReleaseError(data, stage, round, matches) {
  if (data.season?.id !== "s5") return null;
  if (stage === "qualifiers") {
    return Number.isInteger(round) && round >= 1 && round <= S5_SWISS_ROUNDS
      ? null : "Season V has four Swiss qualifier rounds.";
  }
  if (!["playoffs", "grand_finals"].includes(stage)) return null;
  if (!swissComplete(data)) return "Complete all four Swiss qualifier rounds before commencing the playoffs.";
  const seeds = (data.seasonTeams || []).filter(team => team.season_id === "s5" &&
    team.registration_status === "enrolled" && team.status === "active" &&
    Number.isInteger(Number(team.playoff_seed)) && Number(team.playoff_seed) >= 1 &&
    Number(team.playoff_seed) <= S5_PLAYOFF_PLACES);
  const teamIds = new Set(seeds.map(team => team.team_id));
  if (teamIds.size !== S5_PLAYOFF_PLACES || seeds.length !== S5_PLAYOFF_PLACES ||
      new Set(seeds.map(team => Number(team.playoff_seed))).size !== S5_PLAYOFF_PLACES) {
    return "Record the six playoff seeds from the official final standings before commencing the playoffs.";
  }
  if (matches.some(m => [m.team_a_id, m.team_b_id].filter(Boolean).some(id => !teamIds.has(id)))) {
    return "A scheduled playoff team is outside the confirmed top six. Check the bracket against the final standings.";
  }
  return null;
}

module.exports = { S5_COMPETITION, seasonFiveRoundReleaseError, swissComplete };
