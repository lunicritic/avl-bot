const fs = require("fs/promises");
const path = require("path");

const DOCUMENTS = ["season", "matches", "teams", "season_teams", "roster_memberships", "people", "results", "state"];
const pick = (value, fields) => Object.fromEntries(fields.map((key) => [key, value?.[key] ?? null]));
const lower = (value) => String(value ?? "").trim().toLowerCase();

// One database statement gives a consistent, fresh snapshot. Do not boot data.js:
// its runtime reconciliation and persistence belong to the bot's writer process.
async function readGfxDocuments({ documentsDir, readDocuments } = {}) {
  if (documentsDir) {
    const entries = await Promise.all(DOCUMENTS.map(async (name) => [
      name, JSON.parse(await fs.readFile(path.join(documentsDir, `${name}.json`), "utf8"))
    ]));
    return Object.fromEntries(entries);
  }
  const reader = readDocuments || require("../database").readDocuments;
  const documents = await reader(DOCUMENTS);
  for (const name of DOCUMENTS) {
    if (!documents.has(name)) throw new Error(`Missing league document: ${name}. GFX never substitutes seed data for production.`);
  }
  return Object.fromEntries(documents);
}

function resolveUnique(records, query, fields, label) {
  const needle = lower(typeof query === "object" ? query?.id : query);
  if (!needle) throw new Error(`${label} is required.`);
  const exact = records.filter((record) => lower(record.id) === needle);
  const matches = exact.length ? exact : records.filter((record) => fields.some((field) =>
    (Array.isArray(record[field]) ? record[field] : [record[field]]).some((value) => value != null && lower(value) === needle)
  ));
  if (matches.length !== 1) throw new Error(`${label} ${needle}: ${matches.length ? "ambiguous; use its AVL id" : "not found"}.`);
  return matches[0];
}

function playerView(person) {
  return pick(person, ["id", "discord_id", "display_name", "roblox_user_id", "roblox_username", "roblox_display_name", "roblox_profile_url", "roblox_bust_url", "roblox_synced_at"]);
}

function resolvePlayer(data, query) {
  return playerView(resolveUnique(data.people, query,
    ["discord_id", "roblox_user_id", "roblox_username", "display_name"], "Player"));
}

function matchView(match, results) {
  const result = results.find((item) => item.match_id === match.id);
  return {
    ...pick(match, ["id", "reference_id", "season_id", "stage_type", "round_number", "match_number", "series_type", "team_a_id", "team_b_id", "status", "start_timestamp", "subtitle", "is_bye"]),
    winner_team_id: result?.winner_undecided ? null : (result?.winner_team_id || match.winner_team_id || null),
    result: result ? pick(result, ["sets", "team_a_sets", "team_b_sets", "winner_undecided", "description", "wmvp_user_id", "lmvp_user_id", "vod_url", "stats_url"]) : null
  };
}

function getGfxContext(data, matchId) {
  const match = resolveUnique(data.matches, matchId, ["reference_id", "aliases"], "Match");
  const warnings = [];
  const currentSeason = match.season_id === data.season.id;
  if (!currentSeason) warnings.push("Historical season: current season settings are excluded; roster history may be incomplete.");
  const completedAt = match.start_timestamp ? Number(match.start_timestamp) * 1000 : Date.parse(match.completed_at);
  const historical = match.status === "completed" && Number.isFinite(completedAt);
  const members = data.roster_memberships.filter((member) => member.season_id === match.season_id && (
    historical
      ? member.joined_at && Date.parse(member.joined_at) <= completedAt && (!member.left_at || Date.parse(member.left_at) > completedAt)
      : member.status === "active"
  ));
  const teams = [match.team_a_id, match.team_b_id].map((teamId, index) => {
    if (!teamId) return null;
    const live = data.teams.find((team) => team.id === teamId);
    if (!live) { warnings.push(`Unresolved team ${teamId}.`); return { id: teamId, unresolved: true }; }
    const snapshot = match.status === "completed" ? match.team_branding?.[index ? "team_b" : "team_a"] : null;
    const team = { ...live, ...snapshot };
    const enrollment = data.season_teams.find((item) => item.season_id === match.season_id && item.team_id === teamId);
    const roster = members.filter((member) => member.team_id === teamId).sort((a, b) => Number(a.roster_slot) - Number(b.roster_slot))
      .map((member) => ({ ...playerView(data.people.find((person) => person.id === member.person_id)),
        id: member.person_id, role: member.role, roster_slot: member.roster_slot }));
    if (!roster.length) warnings.push(`No ${historical ? "dated historical" : "active"} roster records for ${teamId}.`);
    const captain = roster.find((person) => person.role === "captain") || (!historical && data.people.find((person) => person.id === enrollment?.captain_person_id));
    return {
      ...pick(team, ["id", "name", "emoji", "icon_url", "logo_url", "hex_color", "brick_hex", "icon_archive_channel_id", "icon_archive_message_id", "icon_archive_attachment_id"]),
      branding_source: snapshot ? "completed_match_snapshot" : "current_team",
      colour_source: snapshot?.hex_color ? "completed_match_snapshot" : "current_team",
      enrollment: pick(enrollment, ["status", "initial_seed", "playoff_seed", "eliminated_at"]),
      captain: captain ? playerView(captain) : null,
      vice_captains: roster.filter((person) => person.role === "vice_captain"),
      roster
    };
  });
  const seasonMatches = data.matches.filter((item) => item.season_id === match.season_id);
  const history = data.matches.filter((item) => item.id !== match.id && item.status === "completed" &&
    match.team_a_id && match.team_b_id && [item.team_a_id, item.team_b_id].includes(match.team_a_id) &&
    [item.team_a_id, item.team_b_id].includes(match.team_b_id))
    .sort((a, b) => (b.start_timestamp || 0) - (a.start_timestamp || 0));
  // Editorial records, not an invented official ranking/tiebreaker algorithm.
  const records = teams.filter(Boolean).map((team) => {
    const played = seasonMatches.filter((item) => !item.is_bye && item.status === "completed" && [item.team_a_id, item.team_b_id].includes(team.id))
      .map((item) => matchView(item, data.results)).filter((item) => item.winner_team_id);
    return { team_id: team.id, wins: played.filter((item) => item.winner_team_id === team.id).length,
      losses: played.filter((item) => item.winner_team_id !== team.id).length, official_rank: null };
  });
  const referencePosts = (data.state.posts || []).filter((post) => post.match_id === match.id && post.pickem_gfx?.url);
  return {
    schema_version: 1, fetched_at: new Date().toISOString(), league: data.season.league_name || "AVL",
    season: currentSeason ? pick(data.season, ["id", "season_number", "season_roman", "theme", "status", "stage_statuses", "playoff_format", "timezone"])
      : { id: match.season_id },
    match: matchView(match, data.results), teams,
    roster_basis: historical ? "membership_intervals_at_match_start" : "current_active_memberships",
    standings: { basis: "derived_completed_non_bye_match_records; not official standings", records },
    progression: seasonMatches.filter((item) => [item.team_a_id, item.team_b_id].some((id) => id && [match.team_a_id, match.team_b_id].includes(id)))
      .map((item) => ({ ...matchView(item, data.results), ...pick(item, ["team_a_source", "team_b_source", "playoff_sheet_home_rank", "playoff_sheet_away_rank"]) })),
    h2h: { total: history.length, recent: history.slice(0, 12).map((item) => matchView(item, data.results)) },
    references: referencePosts.map((post) => pick(post.pickem_gfx, ["url", "filename", "credit", "alt_text"])),
    warnings
  };
}

module.exports = { getGfxContext, playerView, readGfxDocuments, resolvePlayer, resolveUnique };
