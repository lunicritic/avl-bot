const path = require("path");

function numberFromEnv(name, fallback, options = {}) {
  const raw = process.env[name];
  const value = raw === undefined || raw === null || raw === "" ? fallback : Number(raw);
  const min = Number(options.min ?? 0);

  if (!Number.isFinite(value) || value < min) {
    return fallback;
  }

  return value;
}

function listFromEnv(name, fallback = []) {
  const raw = process.env[name];
  const values = String(raw || "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);

  return values.length > 0 ? values : fallback;
}

function booleanFromEnv(name, fallback = false) {
  const raw = process.env[name];
  if (raw === undefined || raw === null || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(raw).trim().toLowerCase());
}

module.exports = {
  rootDir: path.join(__dirname, ".."),
  dataDir: path.join(__dirname, "..", "data"),
  seedDataDir: path.join(__dirname, "..", "seeds", "league-documents"),
  discord: {
    token: process.env.DISCORD_TOKEN || null,
    applicationId: process.env.DISCORD_APPLICATION_ID || null,
    guildId: process.env.DISCORD_GUILD_ID || null
  },
  pickups: {
    categoryId: process.env.PICKUPS_CATEGORY_ID || null,
    neatQueueBotId: process.env.NEATQUEUE_BOT_ID || null,
    hostRoleId: process.env.PICKUPS_HOST_ROLE_ID || null
  },
  webhooks: {
    matchups: process.env.LEAGUE_MATCHUPS_WEBHOOK_URL || null,
    updates: process.env.MATCH_UPDATES_WEBHOOK_URL || null,
    results: process.env.MATCH_RESULTS_WEBHOOK_URL || null,
    vods: process.env.LEAGUE_VODS_WEBHOOK_URL || null,
    stats: process.env.LEAGUE_STATS_WEBHOOK_URL || null,
    reminders: process.env.MATCH_REMINDERS_WEBHOOK_URL || null,
    pickems: process.env.PICKEMS_WEBHOOK_URL || null,
    formatting: process.env.FORMATTING_WEBHOOK_URL || null,
    reschedules: process.env.RESCHEDULES_WEBHOOK_URL || null,
    transactions: process.env.TRANSACTIONS_WEBHOOK_URL || null,
    customTransactions: process.env.CUSTOM_TRANSACTIONS_WEBHOOK_URL || null,
    descriptions: process.env.DESCRIPTIONS_WEBHOOK_URL || null,
    announcements: process.env.ANNOUNCEMENTS_WEBHOOK_URL || null,
    teamIcons: process.env.TEAM_ICONS_WEBHOOK_URL || null,
    pickemGfxArchive: process.env.PICKEMS_GFX_ARCHIVE_WEBHOOK_URL || null,
    matchLinks: process.env.MATCH_LINKS_WEBHOOK_URL || null,
    matchLinks2: process.env.MATCH_LINKS_2_WEBHOOK_URL || null,
    matchLinks3: process.env.MATCH_LINKS_3_WEBHOOK_URL || null
  },
  channels: {
    applicationUpdates: process.env.APPLICATION_UPDATES_CHANNEL_ID || null,
    allMembers: process.env.ALL_MEMBERS_CHANNEL_ID || null,
    teamIcons: process.env.TEAM_ICONS_CHANNEL_ID || null,
    matchups: process.env.LEAGUE_MATCHUPS_CHANNEL_ID || null,
    updates: process.env.MATCH_UPDATES_CHANNEL_ID || null,
    results: process.env.MATCH_RESULTS_CHANNEL_ID || null,
    vods: process.env.LEAGUE_VODS_CHANNEL_ID || null,
    stats: process.env.LEAGUE_STATS_CHANNEL_ID || null,
    pickemGfxArchive: process.env.PICKEMS_GFX_ARCHIVE_CHANNEL_ID || null,
    reminders: process.env.MATCH_REMINDERS_CHANNEL_ID || null,
    pickems: process.env.PICKEMS_CHANNEL_ID || null,
    formatting: process.env.FORMATTING_CHANNEL_ID || null,
    reschedules: process.env.RESCHEDULES_CHANNEL_ID || null,
    transactions: process.env.TRANSACTIONS_CHANNEL_ID || null,
    customTransactions: process.env.CUSTOM_TRANSACTIONS_CHANNEL_ID || null,
    captainApplications: process.env.CAPTAIN_APPLICATIONS_CHANNEL_ID || null,
    season5Applications: process.env.SEASON5_APPLICATIONS_CHANNEL_ID || null,
    descriptions: process.env.DESCRIPTIONS_CHANNEL_ID || null,
    ringCheck: process.env.RING_CHECK_CHANNEL_ID || null,
    announcements: process.env.ANNOUNCEMENTS_CHANNEL_ID || null,
    resultBuilder: process.env.RESULT_BUILDER_CHANNEL_ID || null,
    matchLinks: process.env.MATCH_LINKS_CHANNEL_ID || null,
    staffChat: process.env.STAFF_CHAT_CHANNEL_ID || null,
    controlPanel: process.env.CONTROL_PANEL_CHANNEL_ID || null,
    boosts: process.env.BOOSTS_CHANNEL_ID || null,
    resultBuilder2: process.env.RESULT_BUILDER_2_CHANNEL_ID || null,
    matchLinks2: process.env.MATCH_LINKS_2_CHANNEL_ID || null,
    resultBuilder3: process.env.RESULT_BUILDER_3_CHANNEL_ID || null,
    matchLinks3: process.env.MATCH_LINKS_3_CHANNEL_ID || null,
    botCommands: process.env.BOT_COMMANDS_CHANNEL_ID || null,
    resultBuilderAssets: process.env.RESULT_BUILDER_ASSETS_CHANNEL_ID || null
  },
  roles: {
    commissioner: process.env.COMMISSIONER_ROLE_ID || null,
    eventManager: process.env.EVENT_MANAGER_ROLE_ID || null,
    moderator: process.env.MODERATOR_ROLE_ID || null,
    council: process.env.COUNCIL_ROLE_ID || null,
    referee: process.env.REFEREE_ROLE_ID || null,
    media: process.env.MEDIA_ROLE_ID || null,
    captain: process.env.CAPTAIN_ROLE_ID || null,
    viceCaptain: process.env.VICE_CAPTAIN_ROLE_ID || null,
    bloxlinkVerified: process.env.BLOXLINK_VERIFIED_ROLE_ID || null,
    dcVerified: process.env.DC_VERIFIED_ROLE_ID || null,
    bloxlinkUnverified:
      process.env.BLOXLINK_UNVERIFIED_ROLE_ID || null,
    dcUnverified:
      process.env.DC_UNVERIFIED_ROLE_ID || null,
    rosterLocked: process.env.ROSTER_LOCKED_ROLE_ID || null,
    teamSlotTemplate: process.env.TEAM_SLOT_TEMPLATE_ROLE_ID || null
  },
  applications: {
    categoryId: process.env.APPLICATION_CATEGORY_ID || null,
    season5BannerPath: process.env.S5_APPLICATION_BANNER_PATH
      ? path.resolve(path.join(__dirname, ".."), process.env.S5_APPLICATION_BANNER_PATH)
      : path.join(__dirname, "..", "assets", "season-v", "AVL_S5_BANNER.png"),
    teamRoleDividerId: process.env.S5_TEAM_ROLE_DIVIDER_ID || null,
    bannerPath:
      process.env.APPLICATION_BANNER_PATH
        ? path.resolve(path.join(__dirname, ".."), process.env.APPLICATION_BANNER_PATH)
        : path.join(__dirname, "..", "assets", "season-iv", "AVL_S4_BANNER.png"),
    exampleIconPath:
      process.env.APPLICATION_EXAMPLE_ICON_PATH
        ? path.resolve(path.join(__dirname, ".."), process.env.APPLICATION_EXAMPLE_ICON_PATH)
        : path.join(__dirname, "..", "assets", "season-iv", "sample-club.png"),
    supportRoleIds: (
      process.env.APPLICATION_SUPPORT_ROLE_IDS ||
      process.env.COUNCIL_ROLE_ID ||
      ""
    )
      .split(",")
      .map((roleId) => roleId.trim())
      .filter(Boolean)
  },
  teamSlots: {
    rolePrefix: process.env.TEAM_SLOT_ROLE_PREFIX || "Slot_S4"
  },
  bloxlink: {
    apiKey: process.env.BLOXLINK_API_KEY || null,
    guildId: process.env.BLOXLINK_GUILD_ID || process.env.DISCORD_GUILD_ID || null
  },
  ringCheck: {
    voiceChannelId: process.env.RING_VOICE_CHANNEL_ID || null,
    channelIds: listFromEnv("RING_CHECK_CHANNEL_IDS", [
      process.env.RING_CHECK_CHANNEL_ID || null,
      process.env.FORMATTING_CHANNEL_ID || null
    ]),
    authorIconPath: process.env.RING_CHECK_AUTHOR_ICON_PATH
      ? path.resolve(path.join(__dirname, ".."), process.env.RING_CHECK_AUTHOR_ICON_PATH)
      : path.join(__dirname, "..", "assets", "ring-check", "4.2_OCE.png"),
    authorIconUrl: process.env.RING_CHECK_AUTHOR_ICON_URL || null
  },
  automaticMessageReactions: {
    channelIds: listFromEnv("AUTOMATIC_REACTION_CHANNEL_IDS", [])
  },
  googleSheets: {
    clientEmail: process.env.GOOGLE_SHEETS_CLIENT_EMAIL || null,
    privateKey: process.env.GOOGLE_SHEETS_PRIVATE_KEY || null,
    season4SpreadsheetId: process.env.AVL_S4_SPREADSHEET_ID || null,
    season5SpreadsheetId: process.env.AVL_S5_SPREADSHEET_ID || null,
    layoutTeamsTabName: process.env.AVL_S4_LAYOUT_TEAMS_TAB_NAME || "TEAMS"
  },
  resultBuilder: {
    enabledMatchIds: listFromEnv("RESULT_BUILDER_MATCH_IDS", []),
    secondaryMatchIds: listFromEnv("RESULT_BUILDER_2_MATCH_IDS", []),
    slots: [
      {
        key: "slot1",
        officialsChannelKind: "resultBuilder",
        matchLinksChannelKind: "matchLinks",
        matchLinksWebhookKind: "matchLinks"
      },
      {
        key: "slot2",
        officialsChannelKind: "resultBuilder2",
        matchLinksChannelKind: "matchLinks2",
        matchLinksWebhookKind: "matchLinks2"
      },
      {
        key: "slot3",
        officialsChannelKind: "resultBuilder3",
        matchLinksChannelKind: "matchLinks3",
        matchLinksWebhookKind: "matchLinks3"
      }
    ],
    settingsAssetPath: path.join(
      __dirname,
      "..",
      "assets",
      "result-builder",
      "recorder-settings-reference.png"
    )
  },
  resultBuilderSimulation: {
    enabled: booleanFromEnv("RESULT_BUILDER_SIMULATION_ENABLED", false),
    runId: process.env.RESULT_BUILDER_SIMULATION_RUN_ID || "global-live-embed-editor-v9",
    matchId: process.env.RESULT_BUILDER_SIMULATION_MATCH_ID || "s4-p-r3-m6",
    controllerUserId: process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID || null,
    officialsChannelId: process.env.RESULT_BUILDER_SIMULATION_OFFICIALS_CHANNEL_ID || null,
    matchLinksChannelId: process.env.RESULT_BUILDER_SIMULATION_MATCH_LINKS_CHANNEL_ID || null
  },
  roundReleaseReminder: {
    userId: process.env.ROUND_RELEASE_REMINDER_USER_ID || null,
    intervalMs: numberFromEnv("ROUND_RELEASE_REMINDER_INTERVAL_MS", 60 * 60 * 1000, {
      min: 60 * 1000
    })
  },
  reminderPollMs: numberFromEnv("REMINDER_POLL_MS", 60000, { min: 15000 })
};
