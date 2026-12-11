const { S5_COMPETITION } = require("./season-five-competition");
const { SPREADSHEET_URL } = require("./season-five");
const { SEASON_FIVE_THEME } = require("./season-five-application-messages");

function planSeasonFiveTransition(documents, now = new Date().toISOString()) {
  if (documents.season?.id === "s5") return { changed: false, documents };
  const hasSeasonFourRecords = ["season_teams", "roster_memberships", "matches"]
    .some((name) => (documents[name] || []).some((entry) => entry.season_id === "s4"));
  if (documents.season?.id !== "s4" ||
      (hasSeasonFourRecords && !documents.season.roster_archive?.archived_at)) {
    throw new Error("Season IV rosters must be fully archived before Season V can begin.");
  }
  const next = JSON.parse(JSON.stringify(documents));
  const previous = next.season;
  next.season = {
    id: "s5", league_name: "AVL", season_number: 5, season_roman: "V",
    theme: SEASON_FIVE_THEME, status: "registration", ...S5_COMPETITION,
    playoff_format: "Double Elimination",
    stage_statuses: { registration: "active", qualifiers: "not_started", playoffs: "not_started" },
    timezone: "Australia/Brisbane", default_timezone_label: "GMT+10",
    bot_presence: { status: "idle", activity_type: "COMPETING", activity_text: "AVL Season V" },
    spreadsheet_sync_enabled: true, spreadsheet_url: SPREADSHEET_URL,
    transaction_spreadsheet_url: SPREADSHEET_URL,
    public_post_gap_ms: previous.public_post_gap_ms || 480000,
    banner_image: { path: "assets/season-v/AVL_S5_BANNER.png" },
    round_header_images: {
      qualifiers: {
        "1": { path: "assets/season-v/AVL_S5_Q_R1.png" },
        "2": { path: "assets/season-v/AVL_S5_Q_R2.png" },
        "3": { path: "assets/season-v/AVL_S5_Q_R3.png" }
      },
      playoffs: {
        "1": { path: "assets/season-v/AVL_S5_P_R1.png" },
        "2": { path: "assets/season-v/AVL_S5_P_R2.png" },
        "3": { path: "assets/season-v/AVL_S5_P_R3.png" },
        bracket_reset: { path: "assets/season-v/AVL_S5_P_BR.png" }
      },
      grand_finals: {
        "1": { path: "assets/season-v/AVL_S5_P_GF.png" },
        "2": { path: "assets/season-v/AVL_S5_P_BR.png" },
        bracket_reset: { path: "assets/season-v/AVL_S5_P_BR.png" }
      }
    },
    matchups_channel_id: previous.matchups_channel_id,
    updates_channel_id: previous.updates_channel_id,
    started_at: now
  };
  next.state = {
    ...next.state,
    archived_seasons: { ...(next.state.archived_seasons || {}), s4: previous },
    archived_application_panel_s4: next.state.application_panel || null,
    application_panel: null, application_enabled: true,
    transactions_open: true, transactions_permanently_closed: false,
    transaction_window_team_ids: [], transaction_window_source_team_ids: [],
    transaction_window_team_names: [], scoped_transaction_window_open_pending: false,
    scoped_transaction_window_requested_at: null, season_messages_frozen: false
  };
  if (Array.isArray(next.people)) {
    const { seasonConsentUpdates } = require('./player-status');
    const updates = new Map(seasonConsentUpdates({ season: next.season, people: next.people,
      transactions: next.transactions }).map(p => [p.id, p]));
    next.people = next.people.map(p => ({ ...p, ...updates.get(p.id) }));
  }
  return { changed: true, documents: next };
}

module.exports = { planSeasonFiveTransition };
