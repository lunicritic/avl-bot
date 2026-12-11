const renderers = require("./renderers");
const { createHash } = require("crypto");

function rendererSamples() {
  const entries = [];
  const sampleTime = 1900000000;
  const teamA = { id: "review-a", name: "Alpha", emoji: "🟦", discord_role_id: "10000850356195420" };
  const teamB = { id: "review-b", name: "Bravo", emoji: "🟥", discord_role_id: "10000128923946573" };
  const match = { id: "review-match", reference_id: "S5-Q-R1-M1", season_id: "s5", stage_type: "qualifiers", round_number: 1,
    match_number: 1, series_type: "BO3", team_a_id: teamA.id, team_b_id: teamB.id, start_timestamp: sampleTime, status: "scheduled" };
  const data = { season: { id: "s5", league_name: "AVL", season_roman: "V", timezone: "Australia/Brisbane", spreadsheet_url: "https://example.com/spreadsheet" },
    teams: [teamA, teamB], matches: [match], assignments: [], results: [], seasonTeams: [], people: [], rosterMemberships: [], state: { posts: [] } };
  const result = { winner_team_id: teamA.id, loser_team_id: teamB.id, team_a_sets: 2, team_b_sets: 0,
    sets: [{ team_a_score: 25, team_b_score: 20 }, { team_a_score: 25, team_b_score: 18 }], staff: {},
    vod_url: "https://www.youtube.com/watch?v=sample", stats_url: "https://example.com/stats" };
  const request = { id: "review-request", requester_user_id: "10000330552157042", requester_team_id: teamA.id,
    opposing_team_id: teamB.id, old_timestamp: sampleTime, new_timestamp: sampleTime + 3600, status: "pending" };
  const add = (name, variant, args) => {
    const content = renderers[name](...args);
    if (!content) return;
    entries.push({ id: createHash("sha256").update(`renderer:${name}:${variant}`).digest("hex").slice(0, 16),
      label: `${name} · ${variant}`, source: "src/renderers.js", payload: { content } });
  };
  for (const [variant, changes] of Object.entries({ scheduled: {}, pending: { team_b_id: null, pending_team_b_label: "Winner of Match 2" }, bye: { team_b_id: null, is_bye: true },
    playoffs: { stage_type: "playoffs", subtitle: "Semi Finals", series_type: "BO5" }, grand_finals: { stage_type: "grand_finals", series_type: "BO5" } })) {
    const current = { ...match, ...changes };
    for (const name of ["renderMatchCard", "renderRoundIntro", "renderRoundAnnouncement", "renderRoundFooter", "renderOneHourReminder"]) {
      add(name, variant, [data, current, name === "renderRoundIntro" ? [current] : { leadMinutes: 60 }]);
    }
  }
  for (const name of ["renderPickemAnnouncement", "renderPickemCloseNotice"]) add(name, "scheduled", name === "renderPickemCloseNotice" ? [match] : [data, match]);
  const poll = require("./bot").pickemPollPayload(data, match, sampleTime, new Date((sampleTime - 3600) * 1000));
  entries.push({ id: "sample-native-pickem-poll", label: "Native pick'em poll · question and answer preview", source: "src/bot.js:pickemPollPayload",
    payload: { embeds: [{ title: poll.question.text, description: poll.answers.map((answer) => `${answer.emoji?.name || ""} ${answer.text}`).join("\n"),
      footer: { text: `Single choice · ${poll.duration} hour` } }],
    files: [{ attachment: Buffer.from(JSON.stringify(poll, null, 2)), name: "native-pickem-poll.json" }] } });
  for (const variant of ["normal", "undecided", "forfeit", "staff-assigned"]) {
    add("renderResultPost", variant, [data, match, { ...result, winner_undecided: variant === "undecided", forfeit: variant === "forfeit",
      staff: variant === "staff-assigned" ? { main_referee: "10000194216401156", side_referees: ["10000638720795122"], recorder: "10000973575541464", streamer: "10000821476204636" } : {} }]);
  }
  for (const name of ["renderLeagueVodPost", "renderLeagueStatsPost"]) add(name, "attached", [data, match, result]);
  add("renderUpdatePost", "rescheduled", [data, match, { action_lines: ["Match has been rescheduled."], note_lines: [] }]);
  add("renderDailyReminderHeader", "daily", [new Date(sampleTime * 1000), data.season]);
  for (const status of ["pending", "accepted", "denied", "revoked", "expired", "cancelled"]) add("renderRescheduleRequest", status, [data, match, { ...request, status }]);
  for (const name of ["renderSeasonFourPlayoffRoundOneAnnouncement", "renderSeasonFourQualifierRoundOneAnnouncement"]) add(name, "archived-season", []);
  const description = require("./youtube-description").renderYouTubeDescriptionMessage(data, match, result);
  entries.push({ id: "sample-youtube-description", label: "YouTube description · message and text attachment", source: "src/youtube-description.js",
    payload: { content: description.content, files: [{ attachment: Buffer.from(description.text), name: description.filename }] } });
  const setup = require("./match-setup-script").matchSetupCommandLines({ name: "Alpha", brick_color: 23 }, { name: "Bravo", brick_color: 21 },
    { brickColor: 333 }, ["SampleReferee"], ["SampleAlpha"], ["SampleBravo"]);
  entries.push({ id: "sample-match-setup-commands", label: "Automatic match setup · command blocks", source: "src/match-setup-script.js",
    payload: { content: setup.map((line) => `\`\`\`\n${line}\n\`\`\``).join("\n") } });
  return entries;
}

module.exports = { rendererSamples };
