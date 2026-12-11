const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/live-state.js (read-only operator report from configured league documents)"); process.exit(0); }
require("dotenv").config();

const { closePool } = require("../src/database");
const { initDataStore, loadData } = require("../src/data");

function formatBrisbaneTime(timestamp) {
  if (!timestamp) {
    return null;
  }

  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    dateStyle: "full",
    timeStyle: "short"
  }).format(new Date(timestamp * 1000));
}

function teamNameById(data) {
  return new Map(data.teams.map((team) => [team.id, team.name]));
}

function formatTeams(match, teams) {
  return [teams.get(match.team_a_id) || match.team_a_id, teams.get(match.team_b_id) || match.team_b_id]
    .filter(Boolean)
    .join(" vs ");
}

async function main() {
  await initDataStore({ ensureSchema: false });

  const data = loadData();
  const activeMatches = data.matches.filter(
    (match) => match.season_id === data.season.id
  );
  const teams = teamNameById(data);
  const results = new Set(data.results.map((result) => result.match_id));
  const scheduled = activeMatches.filter((match) => match.status === "scheduled");
  const completed = activeMatches.filter((match) => match.status === "completed");
  const matchupPosts = new Set(
    data.state.posts
      .filter((post) => post.kind === "matchup" && post.match_id)
      .map((post) => post.match_id)
  );
  const activeMatchIds = new Set(activeMatches.map((match) => match.id));

  const summary = {
    backend: process.env.DATA_BACKEND || "json",
    season: {
      league_name: data.season.league_name,
      season_number: data.season.season_number,
      status: data.season.status,
      stage_statuses: data.season.stage_statuses,
      spreadsheet_sync_enabled: data.season.spreadsheet_sync_enabled,
      playoff_format: data.season.playoff_format,
      timezone: data.season.timezone,
      commenced_rounds: (data.state.commenced_rounds || []).filter(
        (round) => round.season_id === data.season.id
      )
    },
    counts: {
      season_teams: data.seasonTeams.filter(
        (seasonTeam) => seasonTeam.season_id === data.season.id
      ).length,
      active_season_teams: data.seasonTeams.filter(
        (seasonTeam) =>
          seasonTeam.season_id === data.season.id &&
          seasonTeam.status === "active"
      ).length,
      active_roster_memberships: data.rosterMemberships.filter(
        (membership) =>
          membership.season_id === data.season.id &&
          membership.status === "active"
      ).length,
      transactions: data.transactions.filter(
        (transaction) => transaction.season_id === data.season.id
      ).length,
      team_ignores: data.teamIgnores.filter(
        (ignore) => ignore.season_id === data.season.id
      ).length,
      matches: activeMatches.length,
      results: data.results.filter((result) => activeMatchIds.has(result.match_id)).length,
      tracked_posts: data.state.posts.filter(
        (post) =>
          post.season_id === data.season.id ||
          (post.match_id && activeMatchIds.has(post.match_id))
      ).length
    },
    latest_completed: completed.slice(-5).map((match) => ({
      ref: match.reference_id,
      stage: match.stage_type,
      round: match.round_number,
      teams: formatTeams(match, teams),
      winner: teams.get(match.winner_team_id) || match.winner_team_id || null,
      has_result: results.has(match.id)
    })),
    upcoming: scheduled.map((match) => ({
      ref: match.reference_id,
      stage: match.stage_type,
      round: match.round_number,
      teams: formatTeams(match, teams),
      start: formatBrisbaneTime(match.start_timestamp),
      matchup_posted: matchupPosts.has(match.id)
    })),
    playoff_auto_jobs: data.state.playoff_auto.jobs.filter(
      (job) => job.season_id === data.season.id
    )
  };

  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((error) => {
    console.error("Failed to read live bot state.");
    adminLogger.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
