const { logger: console, safeErrorMessage } = require("./safe-logger");
const { callerCanAccess } = require("./channel-permissions");
const { isTrollMember, memberRings, ringPayloads, trollDescription } = require('./troll-ring-history');
const {
  ActionRowBuilder,
  ActivityType,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  Client,
  EmbedBuilder,
  GatewayIntentBits,
  MessageFlags,
  Partials,
  PermissionFlagsBits,
  REST,
  Routes,
  SlashCommandBuilder,
  WebhookClient
} = require("discord.js");
const { createGuildBloxlinkResolver, nicknameUsername, robloxAccountByUsername } = require("./bloxlink-account");
const { createHash, randomUUID } = require("crypto");
const fs = require("fs");
const path = require("path");

const config = require("./config");
const channelHeaders = require("./channel-headers");
const applicationModal = require('./season-five-application-modal');
const { createChannelIntroductionReview } = require('./channel-introduction-review');
const playerStatus = require('./player-status');
const { createDiscordAssistant } = require("./discord-ai");
const { CHANNEL_ID: AI_CHANNEL_ID } = require("./ai-contract");
const { protectedSelfServiceChannelIds } = require("./self-service-roles");
const { createRepository } = require("./ai-repository");
const { createInference } = require("./ai-inference");
const { createAgentTools } = require('./ai-agent-tools');
const { createSheetsReader, createWebSearch } = require('./ai-integrations');
const { createGfxTools, TOOL_CATALOG: GFX_TOOL_CATALOG } = require('./gfx');
const { captainsListPayload } = require("./captains-list");
const { seasonFiveWebhookPayload, syncSeasonFiveWebhooks, WEBHOOK_NAME, AVATAR_PATH } = require("./webhook-branding");
const { PANEL_CONTENT: S5_PANEL_CONTENT, WELCOME_CONTENT: S5_WELCOME_CONTENT, applicationMembership, applicationMessage, submittedApplicationMessage } = require("./season-five-application-messages");
const { transactionTeamReference, historicalTransactionRoleNames, rewriteTransactionEmbeds, writableEmbed } = require("./transaction-team-names");
const { nameReviewPayload } = require("./season-five-name-review");
const { transactionPromptPayload, transactionWindowExpiry } = require("./transaction-prompt-presentation");
const { reconcileTransactionHelper } = require("./transaction-helper");
const { reconcileTeamBranding, cleanupTeamEmojis } = require("./season-five-branding");
const { commandEvent, recordCommandUsage } = require("./command-usage");
const { buildFormatCatalog } = require("./format-catalog");
const { FLAG_DIRECTORY, teamsDivider } = require("./country-flags");
const { countryProfiles, roleLocation: countryRoleLocation } = require("./player-country");
const { newTeamRolePosition, teamRoleOrderPlan } = require("./season-five-role-order");
const { createMemberCountWorker } = require("./member-count-channel");
const {
  SPREADSHEET_URL: S5_SPREADSHEET_URL,
  seasonFiveTeamSheet,
  availableS5Slot,
  availableS5TeamsSlot,
  normaliseS5Hex,
  s5BrickInUse,
  s5TeamEligible,
  syncSeasonFiveTeamApplications,
  syncSeasonFiveTeamsPage
} = require("./season-five");
const { planSeasonFiveTransition } = require("./season-five-transition");
const { reconcileBoostRecord } = require("./boost-history");
const { createRoleColourRecovery } = require("./role-colour-recovery");
const {
  addAutomaticMessageReactions
} = require("./automatic-message-reactions");
const {
  assignmentDiscordId,
  addRosterMembership,
  applyRosterMembershipChanges,
  appendTransaction,
  clearAllAssignmentsForMatch,
  clearAssignment,
  clearDailyReminderSent,
  clearReminderSent,
  closeRosterMembership,
  configureRosterMembershipMutationPolicy,
  findMatchByReference,
  flushDataStore,
  getAssignment,
  getAssignmentsForMatch,
  getActiveRosterForTeam,
  getActiveRosterMembership,
  getCaptainIdsForTeam,
  getCaptainRoleForTeamUser,
  getResultForMatch,
  getRescheduleRequestById,
  getCurrentSeasonTeam,
  getTeamById,
  getTrackedPost,
  getTrackedPosts,
  getWebhookCooldown,
  hasDailyReminderBeenSent,
  hasReminderBeenSent,
  loadData,
  loadRosterAccessData,
  loadRosterRequest,
  loadTeamRoleIds,
  loadMemberRingRoles,
  loadApplicationChannelIds,
  loadDataStoreDocuments,
  loadState,
  markDailyReminderSent,
  mutateState,
  normaliseId,
  queueDataStoreAfterCommit,
  queueDataStoreAuditEvent,
  recordReminderSent,
  refreshAllDataStoreDocuments,
  runDataStoreUnitOfWork,
  saveDataStoreDocuments,
  saveSeason,
  saveState,
  setWebhookCooldown,
  upsertAssignment,
  upsertMatch,
  upsertRescheduleRequest,
  upsertResult,
  upsertSeasonTeam,
  upsertStatePost,
  upsertTeam,
  upsertTeamIgnore,
  updatePerson,
  updateRosterMembership,
  updateSeasonTeam,
  updateTransaction,
  updateMatch
} = require("./data");
const {
  acquireRuntimeLock,
  getBrickColor,
  isPostgresBackendEnabled,
  searchBrickColors
} = require("./database");
const {
  cancelJob,
  claimDueJobs,
  completeJob,
  ensureScheduledJob,
  restoreCancelledJob,
  retryJobAfter,
  upsertScheduledJob
} = require("./job-store");
const { isDeepStrictEqual } = require("node:util");
const { publicRead } = require("./ai-network");
const { createPollingWorker } = require("./polling-worker");
const { ringRoleName, syncRingRoleNames } = require("./ring-role-presentation");
const { removeSampleorbitRingAccess } = require("./remove-sampleorbit-ring");
const { createSeasonFiveSheetSync } = require("./season-five-sheet-sync");
const { createSeasonFiveLaunch, launchPanel, launchAllowed, findLaunchMessage, LAUNCH_BUTTON } = require("./season-five-launch");
const {
  parsePickupsTeams,
  buildPickupsTeamCommand,
  refreshPickupsAccounts,
  renderPickupsVoteSetup,
  renderPickupsTeamCommand,
  isPickupsCaptainVote
} = require("./pickups-team-command");
const { createKeyedMutex } = require("./keyed-mutex");
const { createTransactionGate } = require("./transaction-gate");
const {
  affectedPersonIdsForTransaction,
  desiredPlayerRefreshRoleProjection,
  desiredRoleProjection,
  roleProjectionRevision,
  roleProjectionVersion
} = require("./role-reconciliation");
const {
  configuredRoleError,
  findRoleIdCollisions,
  roleMutationError
} = require("./role-policy");
const {
  areTransactionsOpen,
  areTransactionsOpenForTeams,
  closeScopedTransactionsForTeams,
  isCouncilAdministrativeTransactionBypass,
  isTransactionConfirmation,
  isTransactionMutationCommand,
  isTransactionWindowCommand,
  scopedTransactionSourceTeamIds,
  scopedTransactionTeamIds
} = require("./transaction-policy");
const {
  isPlayoffTransactionPhase,
  reconcileSeasonDocument,
  seasonPhaseFromStatus,
  seasonStatusForMatch,
  transactionsAllowedAfterRoundCommencement
} = require("./season-lifecycle");
const {
  TRANSACTION_PROMPT_KINDS,
  isOpenTransactionPromptDelivery,
  messageHasTransactionPrompt,
  transactionPromptJobId
} = require("./transaction-prompt");
const {
  TRANSACTION_LOG_RECOVERY_WINDOW_MS,
  deliverTransactionLogMessage,
  findMatchingTransactionLogMessage,
  firstOpenTransactionLogDelivery,
  nextTransactionLogDeliverySequence,
  transactionLogJobId
} = require("./transaction-log");
const {
  QUALIFIER_TRANSACTION_LOCK_JOB_TYPE,
  qualifierTransactionLockMessageContent,
  qualifierTransactionLockSchedule
} = require("./transaction-lock-jobs");
const {
  RESULT_BUILDER_COMMENCE_JOB_TYPE,
  RESULT_BUILDER_HIDE_DELAY_MS,
  RESULT_BUILDER_HIDE_JOB_TYPE,
  RESULT_BUILDER_LINK_JOB_TYPE,
  RESULT_BUILDER_LINK_REMINDER_MS,
  RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE,
  RESULT_BUILDER_START_JOB_TYPE,
  activeResultBuilders,
  builderSetWins,
  parseBuilderSetScore,
  resultBuilderForMatch,
  resultBuilderJobId,
  resultBuilderRoute,
  resultBuilderSchedule,
  resultBuilderWinnerDecided,
  upsertResultBuilderRecord
} = require("./result-builder");
const {
  RESULT_BUILDER_EMBED_EDIT_FIELDS,
  RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS,
  RESULT_BUILDER_SIMULATION_VERSION,
  applyEditableResultBuilderEmbed,
  editableResultBuilderEmbed,
  isActiveResultBuilderSimulation,
  nextSimulationSetScore,
  parseResultBuilderSimulationCustomId,
  resultBuilderSimulation,
  resultBuilderSimulationCustomId,
  resolveResultBuilderEmbedTemplate,
  upsertResultBuilderSimulation,
  validateResultBuilderEmbedEdit,
  validateResultBuilderEmbedValue
} = require("./result-builder-simulation");
const {
  MATCH_SETUP_COMMANDS_URL,
  chooseRefereeBrickColor,
  matchSetupCommandLines,
  parseHexRgb,
  teamColourSwatch
} = require("./match-setup-script");
const {
  isRescheduleCutoffReached,
  rescheduleCutoffDate
} = require("./scheduling-policy");
const { rescheduleDeadlineForMatch } = require("./reschedule-policy");
const {
  POSITION_CHOICES,
  POSITION_LABELS,
  SPACER_MESSAGE,
  formatGlobalDate,
  formatGlobalTime,
  formatStageLabel,
  mentionUser,
  mentionRole,
  normalisePosition,
  renderDailyReminderHeader,
  renderLeagueStatsPost,
  renderLeagueVodPost,
  renderMatchCard,
  renderOneHourReminder,
  renderPickemAnnouncement,
  renderPickemCloseNotice,
  renderSeasonFourPlayoffRoundOneAnnouncement,
  renderRescheduleRequest,
  renderResultPost,
  resultAllowedMentions,
  renderRoundFooter,
  renderRoundIntro,
  renderUpdatePost
} = require("./renderers");
const {
  compareDisplayOrder,
  completeRoundReleaseReminder,
  getDuePlayoffAutoJobs,
  markPlayoffAutoJob,
  retireAutomatedPlayoffPublicationJobs,
  schedulePlayoffAutoAfterResult,
  syncPlayoffBracket
} = require("./playoffs");
const {
  buildSeasonFourQualifierRoundImport,
  isSeasonFourQualifierMatch,
  QUALIFIER_SCHEDULE_RESCHEDULED_FIELD
} = require("./qualifiers");
const {
  buildSeasonFourPlayoffRoundImport,
  isSeasonFourPlayoffMatch,
  PLAYOFF_SCHEDULE_RESCHEDULED_FIELD
} = require("./playoff-format");
const {
  readSeasonFourPlayoffRound,
  readSeasonFourQualifierRound,
  readSeasonFourRosterLockCells,
  syncSeasonRosterTextColors,
  syncSeasonTeamHeaders,
  syncSeasonRosterValues,
  writeSeasonFourQualifierMatches,
  writeSeasonFourPlayoffMatches
} = require("./sheets");
const {
  buildRosterAvailabilityColorSlots,
  buildCurrentSeasonTeamRosterSlots,
  buildCurrentSeasonTeamHeaderSlots
} = require("./team-sheet-projection");
const {
  QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD,
  createQualifierSheetSyncService
} = require("./qualifier-sheet-sync");
const {
  PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD,
  createPlayoffSheetSyncService
} = require("./playoff-sheet-sync");
const {
  createMessageAttachmentSignature,
  createMessagePayloadSignature
} = require("./message-signature");
const {
  archiveTeamIconAttachment,
  canonicalDiscordAttachmentUrl,
  originalAttachmentUrl,
  resolveArchivedTeamIconUrl,
  fetchFreshArchiveMessage
} = require("./team-icon-archive");
const {
  renderYouTubeDescriptionMessage
} = require("./youtube-description");
const { createMemberRoles } = require("./member-roles");
const { createGiveaways, giveawayCommand, JOIN_PREFIX } = require("./giveaways");

async function saveCommunityState(update) {
  await transactionGate.runQueued(async () => {
    saveState(update(loadState()));
    await flushDataStore();
  });
}

const memberRoles = createMemberRoles({
  excluded: [config.roles.moderator, config.roles.eventManager],
  getProtectedRoleIds: () => new Set([
    ...Object.values(config.roles), ...applicationSupportRoleIds(), config.pickups.hostRoleId,
    ...SEASON_IV_SLOT_ROLE_IDS.values(), ...loadTeamRoleIds()
  ].filter(Boolean)),
  getProtectedChannelIds: () => protectedSelfServiceChannelIds(config, AI_CHANNEL_ID, loadApplicationChannelIds()),
  guildId: config.discord.guildId,
  getRings: loadMemberRingRoles,
  fetchMembers: client => fetchConfiguredGuildMembers(client),
  read: () => loadState().avl_member_roles || {},
  write: update => saveCommunityState(state => ({ ...state, avl_member_roles: update(state.avl_member_roles || {}) }))
});
const giveaways = createGiveaways({
  guildId: config.discord.guildId,
  read: () => loadState().avl_giveaways || {},
  write: (id, record) => saveCommunityState(state => ({ ...state, avl_giveaways: { ...state.avl_giveaways, [id]: record } }))
});

const webhookClients = new Map();
const webhookSendMutex = createKeyedMutex();
const discordRoleSyncMutex = createKeyedMutex();
const rosterAvailabilitySyncMutex = createKeyedMutex();
const captainStateSyncMutex = createKeyedMutex();
const guildMemberFetchMutex = createKeyedMutex();
const resultBuilderMutex = createKeyedMutex();
const { mayScoreMatch, resultAuthorityFields, verifiedLegacyMain } = require("./match-authority");
const { createPanelAccess, publishPanelWebhook, managedPanelIds, hasManagedPanelAccess, assertPanelOverwrites } = require("./result-builder-access");
const panelAccess = createPanelAccess({
  read: id => resultBuilderForMatch(loadState(), id) || {},
  save: async (id, fields) => { updateResultBuilder(id, fields); await flushDataStore(); },
  guildId: config.discord.guildId,
  verifyGrant: (matchId, channel, kind, id, type) => {
    const expectedId = kind === 'officials' ? resultBuilderOfficialsChannelId(matchId) : resultBuilderMatchLinksChannelId(matchId);
    const audience = assertPrivateResultPanel(channel, matchId, expectedId);
    if (!audience.has(id) || (kind === 'officials' && type !== 1)) throw Error('The target no longer belongs to this match audience.');
  },
  verifyRevoke: (matchId, channel, kind, id) => {
    for (const other of loadState().result_builders || []) {
      if (other.match_id === matchId) continue;
      const route = resultBuilderRoute(config.resultBuilder, other.match_id, other.slot_index);
      const otherChannel = kind === 'officials' ? other.builder_channel_id || config.channels[route.officialsChannelKind]
        : other.match_link_channel_id || config.channels[route.matchLinksChannelKind];
      if (Object.values(other.panel_access || {}).some(entry => entry.channel_id === channel.id && entry.id === id) ||
          (otherChannel === channel.id && managedPanelIds(other, kind, channel.id).has(id))) {
        throw Error('Two match records claim this room overwrite. Review ownership before removing it.');
      }
    }
  }
});
const resultBuilderReconcileRetryAfter = new Map();
const pickupsQueueMutex = createKeyedMutex();
const roundReleaseReminderMutex = createKeyedMutex();
const transactionGate = createTransactionGate();
async function currentAiActorAuthorized(actorId, toolName) {
  if (!actorId) return false;
  const members = activeClient?.guilds.cache.get(config.discord.guildId)?.members;
  if (!members) return false;
  let member = members.cache.get(actorId);
  if (!member) {
    try { member = await members.fetch(actorId); }
    catch (error) { if (error.code === 10007) return false; throw error; }
  }
  if (["discord_send", "discord_message_update", "discord_channel_edit"].includes(toolName)) {
    return isCouncilMember({ member });
  }
  return isCommissionerOrCouncil({ member });
}
let aiInferencePromise;
async function answerAvlMessages(messages, signal, context = {}) {
  signal = AbortSignal.any([signal, AbortSignal.timeout(15 * 60 * 1000)].filter(Boolean));
  aiInferencePromise ||= createRepository().then(repository => {
    const connection = { url: process.env.AVL_AI_GATEWAY_URL, token: process.env.AVL_AI_TOKEN };
    let formatPromise;
    const registry = createAgentTools({ repository, getClient: () => activeClient, guildId: config.discord.guildId, authorizeActor: currentAiActorAuthorized,
      loadData, loadState, saveState, flushDataStore, serializeState: task => transactionGate.runQueued(task),
      formats: () => formatPromise ||= buildFormatCatalog().catch(error => { formatPromise = null; throw error; }),
      bloxlink: config.bloxlink.apiKey ? async id => { const robloxId = await getBloxlinkRobloxId(id); return { discordId: id, robloxId, profile: robloxId ? await getRobloxUserInfo(robloxId) : null }; } : null,
      sheets: createSheetsReader(config.googleSheets), webSearch: createWebSearch(connection),
      gfxCatalog: GFX_TOOL_CATALOG,
      gfxTools: createGfxTools({ read: async () => {
        const d = loadData(); return { ...d, season_teams: d.seasonTeams, roster_memberships: d.rosterMemberships, oce_rings: d.oceRings };
      } }),
      auditRead: async ({ offset = 0, query = '' }) => {
        if (!isPostgresBackendEnabled()) return { items: [], note: 'Database audit history requires PostgreSQL.' };
        const result = await require('./database').query('SELECT id, event_type, actor_id, payload, created_at FROM league_audit_log WHERE event_type ILIKE $1 ORDER BY id DESC LIMIT 25 OFFSET $2', ['%' + query + '%', offset]);
        return { items: result.rows, nextOffset: result.rows.length === 25 ? offset + 25 : null };
      }
    });
    return { answer: createInference({ ...connection, repository }), registry };
  }).catch(error => { aiInferencePromise = null; throw error; });
  const { answer, registry } = await aiInferencePromise;
  return answer(messages, signal, context.actorId ? registry.session({ ...context, signal }) : undefined);
}
const channelIntroductionReview = createChannelIntroductionReview({
  guildId: config.discord.guildId,
  reviewerRoleId: config.roles.commissioner || config.roles.council,
  ownerIds: (process.env.AVL_AI_USER_IDS || '').split(',').map(id => id.trim()).filter(Boolean),
  authorize: isCommissionerOrCouncil,
  loadState, saveJob: saveChannelHeaderJob, answer: answerAvlMessages, pickups: config.pickups
});
const discordAssistant = createDiscordAssistant({
  authorizeActor: currentAiActorAuthorized,
  guildId: config.discord.guildId,
  authorize: isCommissionerOrCouncil,
  enabled: !!process.env.AVL_AI_GATEWAY_URL && !!process.env.AVL_AI_TOKEN,
  loadState, saveState, flushDataStore,
  serializeState: task => transactionGate.runQueued(task),
  runtimeInfo: async () => {
    const info = await createGfxTools({ run: (executable, args) => require('./gfx/io').runProcess(executable, args, { timeoutMs: 10000 }) }).doctor();
    return { blender: info.blender, pillow: info.pillow, githubConfigured: !!process.env.AVL_AI_GITHUB_TOKEN, railwayApiConfigured: !!process.env.AVL_AI_RAILWAY_TOKEN };
  },
  answer: answerAvlMessages
});
const applicationMutationLocks = new Set();
const TEAM_EMOJI_REFRESH_POST_KINDS = new Set([
  "matchup",
  "result",
  "vod",
  "stats",
  "update",
  "reminder_day_match",
  "reminder_one_hour",
  "pickem_announcement",
  "reschedule_request"
]);
const CUSTOM_UPDATE_SAMPLEBLUE_CHANNEL_KINDS = Object.freeze([
  "matchups",
  "updates",
  "results",
  "vods",
  "stats",
  "reminders",
  "pickems",
  "reschedules"
]);
const SAMPLEBLUE_LEGACY_EMOJI_REPAIR_MIGRATION_ID =
  "2026-08-21-sampleblue-legacy-emoji-message-repair-v1";
const SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_REPAIR_MIGRATION_ID =
  "2026-08-23-samplecity-democlub14-result-builder-repair-v1";
const LEAGUE_MESSAGE_FORMAT_MIGRATION_ID =
  "2026-08-28-matchup-format-and-match-vod-v1";
const SEASON_FOUR_PLAYOFF_ROUND_ONE_COMMENCE_MIGRATION_ID =
  "2026-08-28-season-four-playoff-round-one-commence-v1";
const SEASON_FOUR_PLAYOFF_ROUND_TWO_MATCHUP_RELEASE_MIGRATION_ID =
  "2026-09-03-season-four-playoff-round-two-header-repost-v2";
const SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_REPOST_MIGRATION_ID =
  "2026-09-09-season-four-playoff-round-three-pickem-repost-v1";
const SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_MATCH_ID = "s4-p-r3-m6";
const SEASON_FOUR_PLAYOFF_ROUND_THREE_OLD_PICKEM_MESSAGE_IDS = new Set([
  "10000296783107009",
  "10001057600651971",
  "10000072790040574"
]);
const LEAGUE_MESSAGE_FORMAT_POST_KINDS = new Set([
  "matchup",
  "result"
]);
const SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID = "s4-q-r3-m2";
const PICKEM_GFX_CREDIT_USER_ID = process.env.PICKEM_GFX_CREDIT_USER_ID || null;
const resolveVerifiedBloxlinkAccount = createGuildBloxlinkResolver(config.bloxlink.apiKey);
let activeClient = null;
let activeBackgroundWorkers = [];
let memberCountWorker = null;
let ringRoleWorker = null;
let roleColourWorker = null;
let roleColourRecovery = null;
let activeEventTasks = 0;
let activeStartupTask = null;
let acceptingClientEvents = false;
let shuttingDown = false;
let updateQueueTimer = null;
let updateQueueRunning = false;
let resultQueueTimer = null;
let resultQueueRunning = false;
let vodQueueTimer = null;
let vodQueueRunning = false;
let statsQueueTimer = null;
let statsQueueRunning = false;
let pickemQueueTimer = null;
let pickemQueueRunning = false;
let cachedGuildMembers = null;
let cachedGuildMembersAt = 0;
const UPDATE_POST_GAP_MS = 8 * 60 * 1000;
const PICKEM_POST_GAP_MS = 8 * 60 * 1000;
const CAPTAIN_STATE_RECONCILE_POLL_MS = 5 * 60 * 1000;
const PICKUPS_QUEUE_DISCOVERY_POLL_MS = 60 * 1000;
const GUILD_MEMBER_CACHE_TTL_MS = 60 * 1000;
const PICKEM_CLOSE_JOB_TYPE = "pickem.close";
const PICKEM_REMINDER_JOB_TYPE = "pickem.reminder";
const PICKEM_CLOSE_POLL_MS = 1000;
const PICKEM_CLOSE_RETRY_MS = 1000;
const DEFAULT_JOB_RETRY_MS = 30000;
const PICKEM_REMINDER_SPECS = [
  { leadMinutes: 60, label: "1 hour" },
  { leadMinutes: 10, label: "10 minutes" }
];
const TRANSACTION_EXPIRE_JOB_TYPE = "transaction.expire";
const TRANSACTION_EXPIRE_POLL_MS = 5000;
const TRANSACTION_LOG_JOB_TYPE = "transaction.log";
const TRANSACTION_LOG_POLL_MS = 1000;
const TRANSACTION_PROMPT_JOB_TYPE = "transaction.prompt";
const TRANSACTION_PROMPT_POLL_MS = 1000;
const DISCORD_ROLE_SYNC_JOB_TYPE = "discord.role.sync";
const DISCORD_ROLE_SYNC_POLL_MS = 1000;
const DISCORD_ROLE_DISCOVERY_POLL_MS = 60000;
const DISCORD_ROLE_PERMISSION_RETRY_MS = 5 * 60 * 1000;
const QUALIFIER_SHEET_SYNC_POLL_MS = 5000;
const PLAYOFF_SHEET_SYNC_POLL_MS = 5000;
const TRANSACTION_OPEN_JOB_TYPE = "transactions.open";
const QUALIFIER_TRANSACTION_LOCK_POLL_MS = 1000;
const RESULT_BUILDER_JOB_POLL_MS = 1000;
const ROUND_HEADER_CHANNELS = [
  "pickems",
  "updates",
  "reminders",
  "results",
  "transactions",
  "reschedules"
];
const RESCHEDULE_PUBLISH_JOB_TYPE = "reschedule.publish";
const RESCHEDULE_EXPIRE_JOB_TYPE = "reschedule.expire";
const APPLICATION_DELETE_JOB_TYPE = "application.delete";
const SHORT_JOB_POLL_MS = 1000;
const TRANSACTION_BUSINESS_DOCUMENT_NAMES = [
  "people",
  "teams",
  "matches",
  "season_teams",
  "roster_memberships",
  "transactions",
  "team_ignores"
];
const qualifierSheetSyncService = createQualifierSheetSyncService({
  loadData,
  updateMatch,
  flushDataStore,
  writeQualifierRows: writeSeasonFourQualifierMatches,
  ensureScheduledJob,
  claimDueJobs,
  completeJob,
  retryJobAfter,
  useDatabaseClock: isPostgresBackendEnabled()
});
const playoffSheetSyncService = createPlayoffSheetSyncService({
  loadData,
  updateMatch,
  flushDataStore,
  writePlayoffRows: writeSeasonFourPlayoffMatches,
  ensureScheduledJob,
  claimDueJobs,
  completeJob,
  retryJobAfter,
  useDatabaseClock: isPostgresBackendEnabled()
});
const NETWORK_REQUEST_TIMEOUT_MS = 15000;
const BO3_MATCHUP_UPDATE_LINE = "Matchup has been updated to **BO3** (Best-of-3)";
const APPLICATION_OPEN_CUSTOM_ID = "app:open";
const APPLICATION_CANCEL_CUSTOM_ID = "app:cancel";
const S5_APPLICATION_PREFIX = "s5app:";
const s5ApplicationMutex = createKeyedMutex();
const boostHistoryMutex = createKeyedMutex();
const APPLICATION_CHANNEL_TOPIC_PREFIX = "AVL S4 application owner:";
const APPLICATION_LOG_DEFAULT_LIMIT = 10;
const APPLICATION_LOG_MAX_LIMIT = 25;
const RING_CHECK_TRIGGER = "ring check";
const RING_CHECK_AUTHOR_NAME = "\u{1F3C6} 4.2 OCE SEASON XVIII";
const RING_CHECK_AUTHOR_EMOJI_NAMES = ["4.2_OCE", "4_2_OCE", "42_OCE"];
const RING_TROPHY = "\u{1F3C6}";
const RING_CHECK_FALLBACK_COLOR = "#393A41";
const ACTIVITY_TYPE_CHOICES = [
  ["Playing", "PLAYING"],
  ["Watching", "WATCHING"],
  ["Listening", "LISTENING"],
  ["Competing", "COMPETING"]
];

const ACTIVITY_TYPE_MAP = {
  PLAYING: ActivityType.Playing,
  WATCHING: ActivityType.Watching,
  LISTENING: ActivityType.Listening,
  COMPETING: ActivityType.Competing
};

const PRESENCE_STATUS_CHOICES = [
  ["Online", "online"],
  ["Idle", "idle"],
  ["Do Not Disturb", "dnd"],
  ["Invisible", "invisible"]
];
const TEAM_TEXT_COLOR_CHOICES = [
  { name: "White", value: "#FFFFFF" },
  { name: "Black", value: "#000000" }
];

const MAX_SEASON_TEAMS = 8;
const MAX_ROSTER_SIZE = 13;
const TEAM_NAME_MIN_LENGTH = 1;
const TEAM_NAME_MAX_LENGTH = 20;
const TEAM_SLOT_ROLE_PREFIX = config.teamSlots.rolePrefix || "Slot_S4";
const ROSTER_LOCKED_ROLE_ID = config.roles.rosterLocked;
const { seasonFiveRoundReleaseError } = require("./season-five-competition");
const ROLE_MEMBER_FETCH_TIMEOUT_MS = 10000;
const SEASON_IV_SLOT_ROLE_IDS = new Map(Array.from({ length: 8 }, (_, i) => [i + 1, process.env["S4_SLOT_" + (i + 1) + "_ROLE_ID"] || null]));

function assertDistinctConfiguredRoles() {
  const configuredRoles = [
    ...Object.entries(config.roles).map(([name, roleId]) => [`roles.${name}`, roleId]),
    ...[...SEASON_IV_SLOT_ROLE_IDS].map(([slot, roleId]) => [`teamSlots.${slot}`, roleId])
  ];
  const collisions = findRoleIdCollisions(configuredRoles);

  if (collisions.length > 0) {
    throw new Error(
      `Discord role configuration reuses role IDs: ${collisions
        .map(({ roleId, names }) => `${roleId} (${names.join(", ")})`)
        .join("; ")}.`
    );
  }
}

async function assertGuildRoleConfiguration(client) {
  if (!config.discord.guildId) {
    throw new Error("DISCORD_GUILD_ID is required.");
  }

  const guild = await client.guilds.fetch(config.discord.guildId);
  await guild.roles.fetch();
  const requiredRoleEntries = [
    ["Council", config.roles.council, false],
    ["Referee", config.roles.referee, false],
    ["Media", config.roles.media, false],
    ["Bloxlink Verified", config.roles.bloxlinkVerified, false],
    ["Discord Verified", config.roles.dcVerified, false],
    ["Captain", config.roles.captain, true],
    ["Vice Captain", config.roles.viceCaptain, true],
    ["Roster Locked", config.roles.rosterLocked, true],
    ...(loadData().season.id === "s4" ? [["Team Slot Template", config.roles.teamSlotTemplate, true]] : []),
    ...(loadData().season.id === "s4" ? [...SEASON_IV_SLOT_ROLE_IDS] : []).map(([slot, roleId]) => [
      `Team Slot ${slot}`,
      roleId,
      true
    ])
  ];

  for (const [label, roleId, mutable] of requiredRoleEntries) {
    const error = mutable
      ? await roleMutationError(guild, roleId)
      : await configuredRoleError(guild, roleId, { allowManaged: true });

    if (error) {
      throw new Error(`${label} role configuration is invalid: ${error}`);
    }
  }

  for (const roleId of applicationSupportRoleIds()) {
    const error = await configuredRoleError(guild, roleId, { allowManaged: true });

    if (error) {
      throw new Error(`Application support role configuration is invalid: ${error}`);
    }
  }

  return guild;
}

function assertSeasonTeamRoleMapping(data, seasonTeam, team) {
  const slotNumber = Number(seasonTeam?.slot_number);
  if (data.season.id === "s5") {
    if (seasonTeam?.season_id !== "s5" || !Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > 18 ||
        !team?.discord_role_id || [...SEASON_IV_SLOT_ROLE_IDS.values()].includes(team.discord_role_id)) {
      throw new Error(`Team ${team?.name || team?.id || "unknown"} must use a Season V application role.`);
    }
    return team.discord_role_id;
  }
  const expectedRoleId = SEASON_IV_SLOT_ROLE_IDS.get(slotNumber);

  if (!expectedRoleId || team?.discord_role_id !== expectedRoleId) {
    throw new Error(
      `Team ${team?.name || team?.id || "unknown"} must use the configured role for Season IV slot ${slotNumber || "unknown"}.`
    );
  }

  return expectedRoleId;
}

function assertActiveSeasonTeamRoleMappings(data = loadData()) {
  const seenRoleIds = new Set();
  const seenSlots = new Set();

  for (const { seasonTeam, team } of activeSeasonTeamRecords(
    data,
    currentSeasonId(data)
  )) {
    const roleId = assertSeasonTeamRoleMapping(data, seasonTeam, team);
    const slotNumber = Number(seasonTeam.slot_number);

    if (seenRoleIds.has(roleId) || seenSlots.has(slotNumber)) {
      throw new Error(
        `Active team role mapping is duplicated at slot ${slotNumber}.`
      );
    }

    seenRoleIds.add(roleId);
    seenSlots.add(slotNumber);
  }
}
const TRANSACTION_OPTION_LIMIT = 12;
const FORCE_ROSTER_MAX_SLOT = 12;
const FORCE_ROSTER_REMOVE_LIMIT = 3;
const SEASON_IV_TEAMS_SPREADSHEET_URL =
  process.env.S4_TEAMS_URL || null;
const ROBLOX_USERNAME_PATTERN = /^[A-Za-z0-9_]{3,20}$/;
const HEX_COLOR_PATTERN = /^#?[0-9A-Fa-f]{6}$/;
const BULK_ADD_OPTION_NAMES = Array.from({ length: TRANSACTION_OPTION_LIMIT }, (_, index) =>
  index === 0 ? "add" : `add${index + 1}`
);
const BULK_REMOVE_OPTION_NAMES = Array.from({ length: TRANSACTION_OPTION_LIMIT }, (_, index) =>
  index === 0 ? "remove" : `remove${index + 1}`
);
const ROSTER_SLOT_LABELS = new Map([
  [1, "C."],
  [2, "Vice Captain"]
]);
const TRANSACTION_REQUEST_TTL_MS = 24 * 60 * 60 * 1000;
const DISCORD_MESSAGE_CONTENT_LIMIT = 2000;

function buildEvilPingMessages(userIds, maxLength = DISCORD_MESSAGE_CONTENT_LIMIT) {
  const prefix = "-# ||";
  const suffix = "||";
  const messages = [];
  let mentions = "";

  for (const userId of userIds) {
    const mention = `<@${userId}>`;

    if (`${prefix}${mention}${suffix}`.length > maxLength) {
      throw new Error(`Discord user ID ${userId} cannot fit in an evil ping message.`);
    }

    if (`${prefix}${mentions}${mention}${suffix}`.length > maxLength) {
      messages.push(`${prefix}${mentions}${suffix}`);
      mentions = mention;
    } else {
      mentions += mention;
    }
  }

  if (mentions) {
    messages.push(`${prefix}${mentions}${suffix}`);
  }

  return messages;
}

function createCommands() {
  const addTeamOption = (builder, description = "Team.", required = true) =>
    builder.addStringOption((option) =>
      option
        .setName("team")
        .setDescription(description)
        .setRequired(required)
        .setAutocomplete(true)
    );
  const addBrickOption = (builder, required = true) =>
    builder.addStringOption((option) =>
      option
        .setName("brick")
        .setDescription("Roblox BrickColor name or number.")
        .setRequired(required)
        .setAutocomplete(true)
    );
  const addBulkTransactionOptions = (builder) => {
    for (const optionName of BULK_ADD_OPTION_NAMES) {
      builder.addUserOption((option) =>
        option
          .setName(optionName)
          .setDescription("Player to add to your team.")
      );
    }

    for (const optionName of BULK_REMOVE_OPTION_NAMES) {
      builder.addUserOption((option) =>
        option
          .setName(optionName)
          .setDescription("Player to remove from your team.")
      );
    }

    return builder;
  };
  const addRosterSlotUserOptions = (builder) => {
    builder.addUserOption((option) =>
      option
        .setName("vc")
        .setDescription("Optional Vice Captain slot user.")
    );

    for (let slot = 3; slot <= MAX_ROSTER_SIZE; slot += 1) {
      builder.addUserOption((option) =>
        option
          .setName(String(slot))
          .setDescription(`Optional roster slot ${slot} user.`)
      );
    }

    return builder;
  };
  const addForceRosterOptions = (builder) => {
    builder
      .addUserOption((option) =>
        option
          .setName("c")
          .setDescription("Optional Captain slot user.")
      )
      .addUserOption((option) =>
        option
          .setName("vc")
          .setDescription("Optional Vice Captain slot user.")
      );

    for (let slot = 3; slot <= FORCE_ROSTER_MAX_SLOT; slot += 1) {
      builder.addUserOption((option) =>
        option
          .setName(String(slot))
          .setDescription(`Optional roster slot ${slot} user.`)
      );
    }

    for (let index = 1; index <= FORCE_ROSTER_REMOVE_LIMIT; index += 1) {
      builder.addUserOption((option) =>
        option
          .setName(`rmv${index}`)
          .setDescription(`Optional player to remove, ${index}/${FORCE_ROSTER_REMOVE_LIMIT}.`)
      );
    }

    return builder;
  };
  const addClaimPositionOption = (builder, name, description, required = false) =>
    builder.addStringOption((option) =>
      option
        .setName(name)
        .setDescription(description)
        .setRequired(required)
        .addChoices(
          ...POSITION_CHOICES.map(([choiceName, value]) => ({
            name: choiceName,
            value
          }))
        )
    );

  const commenceCommand = (name) =>
    new SlashCommandBuilder()
      .setName(name)
      .setDescription("COUNCIL ONLY: Post or update the AVL matchup block and its header.")
      .addStringOption((option) =>
        option
          .setName("stage")
          .setDescription("The stage to post.")
          .setRequired(true)
          .addChoices(
            { name: "Qualifiers", value: "qualifiers" },
            { name: "Playoffs", value: "playoffs" }
          )
      )
      .addIntegerOption((option) =>
        option
          .setName("round")
          .setDescription("Round number inside the selected stage.")
          .setRequired(true)
      )
      .addIntegerOption((option) =>
        option
          .setName("match_number")
          .setDescription("Optional match number to post only one matchup.")
      );

  return [
    giveawayCommand(),
    commenceCommand("commence"),
    commenceCommand("avlcommence"),
    new SlashCommandBuilder()
      .setName("preview")
      .setDescription("COUNCIL ONLY: Preview an AVL matchup round in #formatting.")
      .addStringOption((option) =>
        option
          .setName("stage")
          .setDescription("The stage to preview.")
          .setRequired(true)
          .addChoices(
            { name: "Qualifiers", value: "qualifiers" },
            { name: "Playoffs", value: "playoffs" }
          )
      )
      .addIntegerOption((option) =>
        option
          .setName("round")
          .setDescription("Round number inside the selected stage.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("previewtransactions")
      .setDescription("COUNCIL ONLY: Preview every transaction format in #formatting."),
    new SlashCommandBuilder()
      .setName("evilping")
      .setDescription("COUNCIL ONLY: List a role's members in #formatting without pinging them.")
      .addRoleOption((option) =>
        option
          .setName("role")
          .setDescription("Role whose members should be listed.")
          .setRequired(true)
      ),
    addClaimPositionOption(
      addClaimPositionOption(
        addClaimPositionOption(
          addClaimPositionOption(
            new SlashCommandBuilder()
              .setName("claim")
              .setDescription("Claim a referee or media role for a posted match.")
              .addStringOption((option) =>
                option
                  .setName("id")
                  .setDescription("Match ID, for example S3-Q-R2-M1.")
                  .setRequired(true)
                  .setAutocomplete(true)
              ),
            "position",
            "The primary staffing position to claim.",
            true
          ),
          "position_2",
          "Optional second staffing position to claim."
        ),
        "position_3",
        "Optional third staffing position to claim."
      ),
      "position_4",
      "Optional fourth staffing position to claim."
    ),
    new SlashCommandBuilder()
      .setName("unclaim")
      .setDescription("Withdraw from a claimed referee or media role.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID, for example S3-Q-R2-M1.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("position")
          .setDescription("The staffing position to withdraw from.")
          .setRequired(true)
          .addChoices(
            ...POSITION_CHOICES.map(([name, value]) => ({
              name,
              value
            }))
          )
      ),
    new SlashCommandBuilder()
      .setName("setlink")
      .setDescription("REFEREE: Set the private-server link for the active result builder.")
      .addStringOption((option) =>
        option
          .setName("link")
          .setDescription("Roblox private-server share link.")
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("owner")
          .setDescription("Optional private-server owner when the server is not yours.")
      ),
    new SlashCommandBuilder()
      .setName("resultofficials")
      .setDescription("REFEREE: Edit officials for the active result builder.")
      .addUserOption((option) =>
        option.setName("main_referee").setDescription("Updated Main Referee.")
      )
      .addUserOption((option) =>
        option.setName("side_referee").setDescription("Updated Side Referee.")
      )
      .addUserOption((option) =>
        option.setName("recorder").setDescription("Updated Recorder.")
      )
      .addUserOption((option) =>
        option.setName("streamer").setDescription("Updated Streamer.")
      ),
    new SlashCommandBuilder()
      .setName("resultmvps")
      .setDescription("REFEREE: Optionally set up to two MVPs per team.")
      .addUserOption((option) =>
        option.setName("wmvp").setDescription("Optional winning MVP.")
      )
      .addUserOption((option) =>
        option.setName("lmvp").setDescription("Optional losing MVP.")
      )
      .addUserOption((option) =>
        option.setName("wmvp_2").setDescription("Optional second winning MVP.")
      )
      .addUserOption((option) =>
        option.setName("lmvp_2").setDescription("Optional second losing MVP.")
      ),
    new SlashCommandBuilder()
      .setName("results")
      .setDescription("Submit an AVL match result.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID, for example S3-Q-R2-M1.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("quote")
          .setDescription("Match quote.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("set_1")
          .setDescription("Set 1 score in team A - team B format, e.g. 25-21.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("set_2")
          .setDescription("Set 2 score in team A - team B format, e.g. 19-25.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("main_referee")
          .setDescription("Main referee mention or Discord ID.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("wmvp")
          .setDescription("Winning match MVP mention or Discord ID.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("lmvp")
          .setDescription("Losing match MVP mention or Discord ID.")
          .setRequired(true)
      )
      .addUserOption((option) =>
        option
          .setName("quoter")
          .setDescription("Optional person who said the quote.")
      )
      .addStringOption((option) =>
        option
          .setName("wmvp_2")
          .setDescription("Optional second WMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("lmvp_2")
          .setDescription("Optional second LMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("set_3")
          .setDescription("Optional Set 3 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_4")
          .setDescription("Optional Set 4 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_5")
          .setDescription("Optional Set 5 score.")
      )
      .addStringOption((option) =>
        option
          .setName("side_referee")
          .setDescription("Optional side referee as a mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("recorder")
          .setDescription("Optional recorder mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("streamer")
          .setDescription("Optional streamer mention or Discord ID.")
      ),
    new SlashCommandBuilder()
      .setName("resultsedit")
      .setDescription("Edit a previously submitted AVL match result.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID, for example S3-Q-R2-M1.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("quote")
          .setDescription("Updated match quote.")
      )
      .addUserOption((option) =>
        option
          .setName("quoter")
          .setDescription("Updated person who said the quote.")
      )
      .addStringOption((option) =>
        option
          .setName("set_1")
          .setDescription("Optional replacement Set 1 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_2")
          .setDescription("Optional replacement Set 2 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_3")
          .setDescription("Optional replacement Set 3 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_4")
          .setDescription("Optional replacement Set 4 score.")
      )
      .addStringOption((option) =>
        option
          .setName("set_5")
          .setDescription("Optional replacement Set 5 score.")
      )
      .addStringOption((option) =>
        option
          .setName("wmvp")
          .setDescription("Updated WMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("wmvp_2")
          .setDescription("Updated second WMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("lmvp")
          .setDescription("Updated LMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("lmvp_2")
          .setDescription("Updated second LMVP mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("main_referee")
          .setDescription("Updated main referee mention or Discord ID.")
      )
      .addStringOption((option) =>
        option
          .setName("side_referee")
          .setDescription("Updated side referee, or 'none' to clear.")
      )
      .addStringOption((option) =>
        option
          .setName("recorder")
          .setDescription("Updated recorder mention or Discord ID, or 'none'.")
      )
      .addStringOption((option) =>
        option
          .setName("streamer")
          .setDescription("Updated streamer mention or Discord ID, or 'none'.")
      ),
    new SlashCommandBuilder()
      .setName("vod")
      .setDescription("COUNCIL ONLY: Attach a match VOD and publish it in #league-vods.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addUserOption((option) =>
        option
          .setName("recorder")
          .setDescription("Recorder credited for the VOD.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("link")
          .setDescription("YouTube VOD link.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("stats")
      .setDescription("COUNCIL ONLY: Attach a match statistics spreadsheet.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addUserOption((option) =>
        option
          .setName("stat_tracker")
          .setDescription("Stat tracker credited for the spreadsheet.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("link")
          .setDescription("Google Sheets statistics link.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("customupdate")
      .setDescription("COUNCIL ONLY: Refresh Sampleblue emojis in tracked league posts."),
    new SlashCommandBuilder()
      .setName("pickemsview")
      .setDescription("View the recorded pick'em votes for a match.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID.")
          .setRequired(true)
          .setAutocomplete(true)
      ),
    new SlashCommandBuilder()
      .setName("pickemsgfx")
      .setDescription("COUNCIL ONLY: Add or replace a match's pick'em graphic.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addAttachmentOption((option) =>
        option
          .setName("gfx")
          .setDescription("Image attached to the pick'em announcement.")
      )
      .addUserOption((option) =>
        option
          .setName("credit")
          .setDescription("Optional GFX creator credited beneath the announcement.")
      )
      .addStringOption((option) =>
        option
          .setName("alt")
          .setDescription("Optional accessible alt text for the image.")
          .setMaxLength(1024)
      ),
    new SlashCommandBuilder()
      .setName("reschedule")
      .setDescription("Submit a match reschedule request for captain approval.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID, for example S3-Q-R2-M1.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("date")
          .setDescription("New date in DD/MM/YYYY format.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("time")
          .setDescription("New time in h:mm AM/PM format.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("forcesched")
      .setDescription("COUNCIL ONLY: Force-set a match schedule without reschedule limits.")
      .addStringOption((option) =>
        option
          .setName("id")
          .setDescription("Match ID, for example S3-Q-R2-M1.")
          .setRequired(true)
          .setAutocomplete(true)
      )
      .addStringOption((option) =>
        option
          .setName("date")
          .setDescription("New date in DD/MM/YYYY format.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("time")
          .setDescription("New time in h:mm AM/PM format.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("avlcaptains")
      .setDescription("List the enrolled teams and their Captains in #formatting."),
    new SlashCommandBuilder()
      .setName("avlbooststatus")
      .setDescription("COUNCIL ONLY: Enable or disable Discord role icon updates.")
      .addStringOption((option) =>
        option
          .setName("status")
          .setDescription("Whether the server has enough boosts for role icons.")
          .setRequired(true)
          .addChoices(
            { name: "Enabled", value: "enabled" },
            { name: "Disabled", value: "disabled" }
          )
      ),
    new SlashCommandBuilder()
      .setName("transactions")
      .setDescription("COUNCIL ONLY: Open or close all AVL transactions.")
      .addStringOption((option) =>
        option
          .setName("status")
          .setDescription("Whether people can make transactions.")
          .setRequired(true)
          .addChoices(
            { name: "Open", value: "open" },
            { name: "Closed", value: "closed" }
          )
      ),
    new SlashCommandBuilder()
      .setName("ringrole")
      .setDescription("COUNCIL ONLY: Register a team role as an AVL ring winner.")
      .addRoleOption((option) =>
        option
          .setName("team")
          .setDescription("Team role to add to ring check.")
          .setRequired(true)
      ),
    addBrickOption(
      new SlashCommandBuilder()
        .setName("cteam")
        .setDescription("COUNCIL ONLY: Create and enroll a Season IV team.")
        .addStringOption((option) =>
          option
            .setName("name")
            .setDescription("Team name.")
            .setRequired(true)
            .setMinLength(TEAM_NAME_MIN_LENGTH)
            .setMaxLength(TEAM_NAME_MAX_LENGTH)
        )
    )
      .addUserOption((option) =>
        option
          .setName("captain")
          .setDescription("Team captain.")
          .setRequired(true)
      )
      .addAttachmentOption((option) =>
        option
          .setName("icon")
          .setDescription("Team icon used for transaction embeds and team thumbnails.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("hex")
          .setDescription("Optional team hex colour. Defaults to the BrickColor hex.")
      )
      .addIntegerOption((option) =>
        option
          .setName("slot")
          .setDescription("Optional Season IV slot number.")
          .setMinValue(1)
          .setMaxValue(MAX_SEASON_TEAMS)
      )
      .addStringOption((option) =>
        option
          .setName("textcolor")
          .setDescription("Optional spreadsheet header text colour.")
          .addChoices(...TEAM_TEXT_COLOR_CHOICES)
      ),
    addBrickOption(
      new SlashCommandBuilder()
        .setName("avlteamedit")
        .setDescription("COUNCIL ONLY: Edit a Season IV team.")
        .addStringOption((option) =>
          option
            .setName("team")
            .setDescription("Team to update.")
            .setRequired(true)
            .setAutocomplete(true)
        )
        .addStringOption((option) =>
          option
            .setName("name")
            .setDescription("Optional new team name.")
            .setMinLength(TEAM_NAME_MIN_LENGTH)
            .setMaxLength(TEAM_NAME_MAX_LENGTH)
        ),
      false
    )
      .addStringOption((option) =>
        option
          .setName("hex")
          .setDescription("Optional new team hex colour.")
      )
      .addAttachmentOption((option) =>
        option
          .setName("icon")
          .setDescription("Optional new team icon.")
      )
      .addStringOption((option) =>
        option
          .setName("emoji")
          .setDescription("Optional server emoji mention, name, or ID.")
      )
      .addIntegerOption((option) =>
        option
          .setName("slot")
          .setDescription("Optional Season IV slot number.")
          .setMinValue(1)
          .setMaxValue(MAX_SEASON_TEAMS)
      )
      .addStringOption((option) =>
        option
          .setName("textcolor")
          .setDescription("Optional spreadsheet header text colour.")
          .addChoices(...TEAM_TEXT_COLOR_CHOICES)
      ),
    addForceRosterOptions(
      addTeamOption(
        new SlashCommandBuilder()
          .setName("avlforceroster")
          .setDescription("COUNCIL ONLY: Force roster positions and hierarchy."),
        "Team whose roster will be overridden."
      )
    ),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlforceadd")
        .setDescription("COUNCIL ONLY: Force-add a player to a Season IV roster."),
      "Team receiving the player."
    )
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player to add.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("reason")
          .setDescription("Optional transaction reason.")
          .setMaxLength(500)
      ),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlforceremove")
        .setDescription("COUNCIL ONLY: Force-remove a player from a Season IV roster."),
      "Team removing the player."
    )
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player to remove.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("reason")
          .setDescription("Optional transaction reason.")
          .setMaxLength(500)
      ),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlrosterunlock")
        .setDescription("COUNCIL ONLY: Unlock a team's match-deadline roster lock."),
      "Team whose match-deadline roster lock will be removed."
    ),
    new SlashCommandBuilder()
      .setName("rosterlockrefresh")
      .setDescription("COUNCIL ONLY: Synchronize roster locks from TEAMS sheet highlights."),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avldisbandteam")
        .setDescription("COUNCIL ONLY: Disband a current Season IV team."),
      "Team to disband."
    ).addStringOption((option) =>
      option
        .setName("reason")
        .setDescription("Optional disband reason.")
        .setMaxLength(500)
    ),
    new SlashCommandBuilder()
      .setName("avlsnake")
      .setDescription("Captain or Vice Captain: Ask a rostered player to leave their team and join yours.")
      .addUserOption((option) => option.setName("player").setDescription("Player to invite.").setRequired(true)),
    new SlashCommandBuilder()
      .setName("avladd")
      .setDescription("Captain or Vice Captain: Add an unrostered player to your team.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player to add.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("avlremove")
      .setDescription("Captain or Vice Captain: Remove a player from your Season IV roster.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player to remove.")
          .setRequired(true)
      ),
    addRosterSlotUserOptions(
      new SlashCommandBuilder()
        .setName("avlroster")
        .setDescription("Captain or Vice Captain: Reorder your Season IV roster slots.")
    ),
    new SlashCommandBuilder()
      .setName("avlviceadd")
      .setDescription("Captain or Vice Captain: Set a Vice Captain for your team.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player to make Vice Captain.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("avlrviceremove")
      .setDescription("Captain or Vice Captain: Remove a Vice Captain from your team.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Vice Captain to demote.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("avlcaptaintransfer")
      .setDescription("CAPTAIN ONLY: Transfer captaincy to a rostered player.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Rostered player to receive captaincy.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("makemevice")
          .setDescription("Select True to become Vice Captain after the transfer.")
          .addChoices({ name: "True", value: "true" })
      ),
    new SlashCommandBuilder()
      .setName("avldisband")
      .setDescription("CAPTAIN ONLY: Disband your current Season IV team.")
      .addStringOption((option) =>
        option
          .setName("reason")
          .setDescription("Optional disband reason.")
          .setMaxLength(500)
      ),
    new SlashCommandBuilder()
      .setName("avlupdate")
      .setDescription("PLAYER: Update your Roblox username from your Bloxlink verified account."),
    new SlashCommandBuilder()
      .setName("avlplayerupdate")
      .setDescription("COUNCIL ONLY: Refresh a player's AVL identity and status.")
      .addUserOption((option) =>
        option
          .setName("player")
          .setDescription("Player whose Bloxlink, roles, team, and spreadsheet status will refresh.")
          .setRequired(true)
      ),
    new SlashCommandBuilder()
      .setName("avlrosterslot")
      .setDescription("PLAYER: Move yourself to an open roster slot.")
      .addIntegerOption((option) =>
        option
          .setName("number")
          .setDescription("Open roster slot number.")
          .setRequired(true)
          .setMinValue(3)
          .setMaxValue(MAX_ROSTER_SIZE)
      ),
    new SlashCommandBuilder()
      .setName("avlselfremove")
      .setDescription("PLAYER: Remove yourself from your Season IV team."),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlblock")
        .setDescription("PLAYER: Block a team from transacting you."),
      "Block this team from adding you or sending transfer requests to you."
    ),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlunblock")
        .setDescription("PLAYER: Allow a team to transact you again."),
      "Allow this team to add you or send transfer requests to you again."
    ),
    new SlashCommandBuilder()
      .setName("avlteamlist")
      .setDescription("List current Season IV teams."),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlrosterview")
        .setDescription("View a Season IV roster."),
      "Team to inspect. Defaults to your current team.",
      false
    ),
    addTeamOption(
      new SlashCommandBuilder()
        .setName("avlteamview")
        .setDescription("View a Season IV team."),
      "Team to inspect. Defaults to your current team.",
      false
    ),
    new SlashCommandBuilder()
      .setName("sendapp")
      .setDescription("COUNCIL ONLY: Send the Season IV captain application panel."),
    new SlashCommandBuilder()
      .setName("setapp")
      .setDescription("COUNCIL ONLY: Enable or disable Season IV application tickets.")
      .addStringOption((option) =>
        option
          .setName("status")
          .setDescription("Whether the Apply button should be enabled.")
          .setRequired(true)
          .addChoices(
            { name: "On", value: "on" },
            { name: "Off", value: "off" }
          )
      ),
    new SlashCommandBuilder()
      .setName("s4applogs")
      .setDescription("COUNCIL ONLY: View Season IV application button logs.")
      .addStringOption((option) =>
        option
          .setName("status")
          .setDescription("Which application logs to show.")
          .addChoices(
            { name: "All", value: "all" },
            { name: "Open", value: "open" },
            { name: "Closed", value: "closed" }
          )
      )
      .addUserOption((option) =>
        option
          .setName("user")
          .setDescription("Only show logs for this applicant.")
      )
      .addIntegerOption((option) =>
        option
          .setName("limit")
          .setDescription(`Number of logs to show, up to ${APPLICATION_LOG_MAX_LIMIT}.`)
          .setMinValue(1)
          .setMaxValue(APPLICATION_LOG_MAX_LIMIT)
      ),
    new SlashCommandBuilder()
      .setName("setstatus")
      .setDescription("COUNCIL ONLY: Update the bot's Discord presence.")
      .addStringOption((option) =>
        option
          .setName("text")
          .setDescription("Activity text, for example AVL Season III.")
          .setRequired(true)
      )
      .addStringOption((option) =>
        option
          .setName("type")
          .setDescription("How the activity should appear.")
          .setRequired(false)
          .addChoices(
            ...ACTIVITY_TYPE_CHOICES.map(([name, value]) => ({
              name,
              value
            }))
          )
      )
      .addStringOption((option) =>
        option
          .setName("status")
          .setDescription("Online indicator for the bot.")
          .setRequired(false)
          .addChoices(
            ...PRESENCE_STATUS_CHOICES.map(([name, value]) => ({
              name,
              value
            }))
          )
      )
  ];
}

function getWebhookUrl(kind) {
  const url = config.webhooks[kind];

  if (!url) {
    throw new Error(`Missing webhook URL for ${kind}.`);
  }

  return url;
}

function getWebhookClient(kind) {
  if (!webhookClients.has(kind)) {
    webhookClients.set(
      kind,
      new WebhookClient(
        { url: getWebhookUrl(kind) },
        { rest: { timeout: NETWORK_REQUEST_TIMEOUT_MS } }
      )
    );
  }

  return webhookClients.get(kind);
}

function channelIdForKind(kind) {
  return config.channels[kind] || null;
}

function getRequiredChannelId(kind) {
  const channelId = channelIdForKind(kind);

  if (!channelId) {
    throw new Error(`Missing channel ID for ${kind}.`);
  }

  return channelId;
}

function allowedMentions() {
  return {
    parse: ["users", "roles"]
  };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withNetworkTimeout(promise, label, timeoutMs = NETWORK_REQUEST_TIMEOUT_MS) {
  let timer = null;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error(`${label} timed out after ${timeoutMs}ms.`)),
      timeoutMs
    );
    timer.unref?.();
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function fetchWithNetworkTimeout(resource, options = {}) {
  return fetch(resource, {
    ...options,
    signal: AbortSignal.timeout(NETWORK_REQUEST_TIMEOUT_MS)
  });
}

function createPayload(content, extra = {}) {
  return {
    content: content ?? "",
    allowedMentions: allowedMentions(),
    ...extra
  };
}

async function ensureEphemeralDeferred(interaction) {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }
}

function payloadAfterInitialReply(payload) {
  if (!payload || typeof payload === "string") {
    return payload;
  }

  const { flags: _flags, ...editablePayload } = payload;
  return editablePayload;
}

function adaptQueuedInteraction(interaction) {
  if (!interaction.deferred || interaction.queuedReplyAdapted) {
    return interaction;
  }

  const editReply = interaction.editReply.bind(interaction);
  const deleteReply = interaction.deleteReply?.bind(interaction);
  const sourceMessageEdit = interaction.message?.edit?.bind(interaction.message);

  Object.defineProperties(interaction, {
    queuedReplyAdapted: {
      configurable: true,
      value: true
    },
    deferReply: {
      configurable: true,
      value: async () => null
    },
    reply: {
      configurable: true,
      value: (payload) => editReply(payloadAfterInitialReply(payload))
    },
    update: {
      configurable: true,
      value: async (payload) => {
        if (interaction.queuedSourceUpdate) {
          return editReply(payloadAfterInitialReply(payload));
        }
        if (!sourceMessageEdit) {
          return editReply(payloadAfterInitialReply(payload));
        }

        const updated = await sourceMessageEdit(payloadAfterInitialReply(payload));
        await deleteReply?.().catch(() => null);
        return updated;
      }
    }
  });

  return interaction;
}

async function acknowledgeConfirmationButton(interaction) {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate();
    interaction.queuedSourceUpdate = true;
  }
  return adaptQueuedInteraction(interaction);
}

async function updateConfirmationAfterCommit(interaction, payload) {
  const respond = async () => {
    try {
      await interaction.update(payload);
    } catch (error) {
      // The roster mutation is committed. An expired/deleted Discord message
      // must not roll back a disband whose role has already been removed.
      console.error(`Could not update the committed confirmation ${interaction.customId}`, error);
    }
  };
  if (!queueDataStoreAfterCommit(respond)) await respond();
}

async function fetchBotChannel(kind, clientOverride = null) {
  const client = clientOverride || activeClient;

  if (!client) {
    throw new Error("Discord client is not ready.");
  }

  const channel = await client.channels.fetch(getRequiredChannelId(kind));

  if (!channel?.isTextBased?.()) {
    throw new Error(`Configured channel for ${kind} is not text-based.`);
  }

  return channel;
}

async function waitForWebhookCooldown(kind, throttleMs) {
  if (!throttleMs) {
    return;
  }

  const state = loadData().state;
  const nextAllowedAt = getWebhookCooldown(state, kind);
  const waitMs = nextAllowedAt - Date.now();

  if (waitMs > 0) {
    await sleep(waitMs);
  }
}

async function sendWebhookMessage(kind, payload, options = {}) {
  const throttleMs = Number(options.throttleMs || 0);

  return webhookSendMutex.run(kind, async () => {
    if (throttleMs > 0) {
      await waitForWebhookCooldown(kind, throttleMs);
    }

    const webhook = getWebhookClient(kind);
    const message = await webhook.send(loadData().season.id === "s5"
      ? seasonFiveWebhookPayload(payload)
      : payload);

    if (throttleMs > 0) {
      setWebhookCooldown(kind, Date.now() + throttleMs);
    }

    return message;
  });
}

async function editWebhookMessage(kind, messageId, payload) {
  const webhook = getWebhookClient(kind);
  return webhook.editMessage(messageId, payload);
}

async function deleteWebhookMessage(kind, messageId) {
  const webhook = getWebhookClient(kind);
  return webhook.deleteMessage(messageId);
}

async function sendBotChannelMessage(kind, payload, clientOverride = null) {
  const channel = await fetchBotChannel(kind, clientOverride);
  return channel.send(payload);
}

async function editBotChannelMessage(channelId, messageId, payload, clientOverride = null) {
  const client = clientOverride || activeClient;

  if (!client) {
    throw new Error("Discord client is not ready.");
  }

  const channel = await client.channels.fetch(channelId);

  if (!channel?.isTextBased?.()) {
    throw new Error(`Configured channel ${channelId} is not text-based.`);
  }

  return channel.messages.edit(messageId, payload);
}

async function fetchTextChannelById(channelId, label = "channel", clientOverride = null) {
  const client = clientOverride || activeClient;

  if (!client) {
    throw new Error("Discord client is not ready.");
  }

  if (!channelId) {
    throw new Error(`Missing ${label} channel ID.`);
  }

  const channel = await client.channels.fetch(channelId);

  if (!channel?.isTextBased?.()) {
    throw new Error(`Configured ${label} channel ${channelId} is not text-based.`);
  }

  return channel;
}

async function sendBotChannelMessageById(channelId, payload, label = "channel", clientOverride = null) {
  const channel = await fetchTextChannelById(channelId, label, clientOverride);
  return channel.send(payload);
}

function buildWebhookRecord({ kind, matchId = null, webhookKind, message, extra = {} }) {
  return {
    kind,
    match_id: matchId,
    webhook_kind: webhookKind,
    message_id: message.id,
    channel_id: message.channelId || channelIdForKind(webhookKind),
    guild_id: message.guildId || config.discord.guildId || null,
    ...extra
  };
}

function buildJumpLink(postRecord) {
  if (!postRecord?.guild_id || !postRecord?.channel_id || !postRecord?.message_id) {
    return null;
  }

  return `https://discord.com/channels/${postRecord.guild_id}/${postRecord.channel_id}/${postRecord.message_id}`;
}

function cloneAssignmentSnapshot(snapshot) {
  return Array.isArray(snapshot)
    ? snapshot.map((assignment) => ({ ...assignment }))
    : [];
}

function getAssignmentSnapshot(data, matchId) {
  return cloneAssignmentSnapshot(getAssignmentsForMatch(data, matchId));
}

function dataWithAssignmentSnapshot(data, matchId, assignmentSnapshot = null) {
  if (!Array.isArray(assignmentSnapshot)) {
    return data;
  }

  return {
    ...data,
    assignments: [
      ...data.assignments.filter((assignment) => assignment.match_id !== matchId),
      ...cloneAssignmentSnapshot(assignmentSnapshot)
    ]
  };
}

const POSITION_LABEL_TO_KEY = Object.fromEntries(
  Object.entries(POSITION_LABELS).map(([key, label]) => [label, key])
);

function blankAssignmentState(matchId) {
  return Object.fromEntries(
    POSITION_CHOICES.map(([, position]) => [
      position,
      {
        match_id: matchId,
        role_type: position,
        person_id: null,
        discord_user_id: null,
        display_name: null,
        claimed_at: null,
        updated_at: null
      }
    ])
  );
}

function snapshotFromAssignmentState(assignmentState) {
  return POSITION_CHOICES.map(([, position]) => ({
    ...assignmentState[position]
  }));
}

function applyUpdateActionLineToAssignmentState(assignmentState, actionLine, createdAt = null) {
  const claimMatch = /^<@(\d+)>\s+claims this match as\s+(.+)$/.exec(String(actionLine || "").trim());

  if (claimMatch) {
    const position = POSITION_LABEL_TO_KEY[claimMatch[2].trim()];

    if (position && assignmentState[position]) {
      assignmentState[position] = {
        ...assignmentState[position],
        discord_user_id: claimMatch[1],
        claimed_at: createdAt,
        updated_at: createdAt
      };
    }

    return;
  }

  const withdrawMatch = /^<@(\d+)>\s+withdraws from this match for\s+(.+)$/.exec(
    String(actionLine || "").trim()
  );

  if (withdrawMatch) {
    const position = POSITION_LABEL_TO_KEY[withdrawMatch[2].trim()];

    if (position && assignmentState[position]) {
      assignmentState[position] = {
        ...assignmentState[position],
        person_id: null,
        discord_user_id: null,
        display_name: null,
        claimed_at: null,
        updated_at: createdAt
      };
    }

    return;
  }

  const removedMatch = /^<@(\d+)>\s+has been removed from\s+(.+?)(?: by default)?$/.exec(
    String(actionLine || "").trim()
  );

  if (removedMatch) {
    const position = POSITION_LABEL_TO_KEY[removedMatch[2].trim()];

    if (position && assignmentState[position]) {
      assignmentState[position] = {
        ...assignmentState[position],
        person_id: null,
        discord_user_id: null,
        display_name: null,
        claimed_at: null,
        updated_at: createdAt
      };
    }
  }
}

function hydrateHistoricalAssignmentSnapshots() {
  const state = loadState();
  let changed = false;
  const assignmentStateByMatch = new Map();
  const sortedPosts = [...state.posts].sort((left, right) => {
    return Date.parse(left.created_at || 0) - Date.parse(right.created_at || 0);
  });

  for (const post of sortedPosts) {
    if (post.kind !== "update" || !post.match_id || Array.isArray(post.assignment_snapshot)) {
      continue;
    }

    const assignmentState =
      assignmentStateByMatch.get(post.match_id) || blankAssignmentState(post.match_id);

    for (const actionLine of post.action_lines || []) {
      applyUpdateActionLineToAssignmentState(assignmentState, actionLine, post.created_at || null);
    }

    post.assignment_snapshot = snapshotFromAssignmentState(assignmentState);
    assignmentStateByMatch.set(post.match_id, assignmentState);
    changed = true;
  }

  if (changed) {
    saveState(state);
  }

  return changed;
}

function getRoleIds(interaction) {
  const userId = interaction.user?.id || interaction.author?.id;
  const current = userId && interaction.guild?.members?.cache?.get(userId);
  const roles = (current || interaction.member)?.roles;

  if (!roles) {
    return [];
  }

  if (Array.isArray(roles)) {
    return roles;
  }

  if (roles.cache) {
    return [...roles.cache.keys()];
  }

  return [];
}

function hasRole(interaction, roleId) {
  return Boolean(roleId && getRoleIds(interaction).includes(roleId));
}

function hasAnyRole(interaction, roleIds) {
  return roleIds.some((roleId) => hasRole(interaction, roleId));
}

function isCouncilOrAdmin(interaction) {
  return (
    Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) ||
    hasRole(interaction, config.roles.council)
  );
}

function isCouncilMember(interaction) {
  return hasRole(interaction, config.roles.council);
}

function isCommissionerOrCouncil(interaction) {
  return hasRole(interaction, config.roles.commissioner) || isCouncilMember(interaction);
}

const COUNCIL_MAINTENANCE_COMMANDS = new Set([
  "avlbooststatus", "avlcaptains", "avlcommence", "avldisbandteam", "avlforceadd",
  "avlforceremove", "avlforceroster", "avlplayerupdate", "avlrosterunlock", "avlteamedit",
  "commence", "cteam", "customupdate", "evilping", "forcesched", "pickemsgfx", "preview",
  "previewtransactions", "ringrole", "rosterlockrefresh", "s4applogs", "sendapp", "setapp",
  "setstatus", "stats", "transactions", "vod"
]);

async function rejectUnauthorizedCommand(interaction) {
  if (!COUNCIL_MAINTENANCE_COMMANDS.has(interaction.commandName) || isCouncilMember(interaction)) return false;
  if (interaction.isAutocomplete()) await interaction.respond([]);
  else await interaction.reply({ content: "Only Council can use this league management command.", flags: MessageFlags.Ephemeral });
  return true;
}

function areRoleIconsEnabled(state = loadState()) {
  return Boolean(state?.role_icons_enabled);
}

function roleIconStatusLabel(state = loadState()) {
  return areRoleIconsEnabled(state) ? "Enabled" : "Disabled";
}

function hasRefereeRole(interaction) {
  return hasRole(interaction, config.roles.referee);
}

function hasMediaRole(interaction) {
  return hasRole(interaction, config.roles.media);
}

function applicationSupportRoleIds() {
  return [...new Set([
    ...config.applications.supportRoleIds,
    config.roles.council
  ].filter(Boolean))];
}

function isApplicationStaff(interaction) {
  return (
    isCouncilOrAdmin(interaction) ||
    hasAnyRole(interaction, applicationSupportRoleIds())
  );
}

function applicationChannelTopic(userId) {
  return `${loadData().season.id === "s5" ? "AVL S5 application owner:" : APPLICATION_CHANNEL_TOPIC_PREFIX} ${userId}`;
}

function applicationOwnerIdFromTopic(topic) {
  const match = /^AVL S[45] application owner: (\d+)$/.exec(String(topic || "").trim());
  return match ? match[1] : null;
}

function s5Application(channelId) {
  return loadState().s5_applications.find((entry) => entry.channel_id === channelId) || null;
}

function updateS5Application(channelId, fields) {
  const state = loadState();
  const applications = state.s5_applications.map((entry) => entry.channel_id === channelId
    ? { ...entry, ...fields, updated_at: new Date().toISOString() } : entry);
  saveState({ ...state, s5_applications: applications });
  return applications.find((entry) => entry.channel_id === channelId);
}

function s5AppButton(id, label, style = ButtonStyle.Secondary) {
  return new ButtonBuilder().setCustomId(`${S5_APPLICATION_PREFIX}${id}`).setLabel(label).setStyle(style);
}

async function s5ApplicationPayload(application, options = {}) {
  const iconUrl = application.icon_archive_message_id
    ? await resolveArchivedTeamIconUrl(application, activeClient, { preserveQuery: true, requireArchive: true }) : application.icon_url;
  const payload = await applicationMessage(application, { theme: loadData().season.theme, iconUrl, ...options });
  if (!options.recordedStep) {
    const buttons = application.step === 1 ? [] : [s5AppButton("back", "Go Back")];
    if (application.step === 3) buttons.push(s5AppButton("skip", "Skip"));
    if (application.step === 5) buttons.unshift(s5AppButton("submit", "Submit", ButtonStyle.Success));
    if (buttons.length) payload.components.push(new ActionRowBuilder().addComponents(...buttons));
  }
  return payload;
}

async function sendS5ApplicationStep(channel, application) {
  const payload = await s5ApplicationPayload(application);
  const message = application.step === 1
    ? await sendS5ApplicationWebhook(channel, payload) : await channel.send(payload);
  updateS5Application(channel.id, { prompt_message_id: message.id, prompt_step: application.step });
  await flushDataStore();
}

async function recordS5ApplicationStep(channel, previous, updated, skipped = false) {
  await sendS5ApplicationWebhook(channel, await s5ApplicationPayload(updated, { recordedStep: previous.step, skipped }));
}

async function sendS5ApplicationWebhook(channel, payload) {
  const webhook = await getS5Webhook(channel);
  return webhook.send({ ...payload, username: WEBHOOK_NAME, withComponents: true });
}

async function getS5Webhook(channel) {
  const hooks = await channel.fetchWebhooks();
  const webhook = hooks.find((hook) => hook.owner?.id === channel.client.user.id && hook.name === WEBHOOK_NAME)
    || await channel.createWebhook({ name: WEBHOOK_NAME, avatar: AVATAR_PATH, reason: "Season V application messages" });
  return webhook;
}

function assertS5ApplicantAvailable(userId, member) {
  const data = loadData();
  if (applicationMembership(data, userId)) throw new Error("You are already a captain or player on an existing team. Leave your current team before applying again.");
  if (data.season.id !== 's5' || loadState().application_enabled === false) throw Error('Season V applications are currently closed.');
  assertAvlTransactionsOpen(data);
  if (scopedTransactionTeamIds(data.state).length) throw Error('New teams cannot register during a team-specific transaction window.');
  const person = data.people.find(candidate => candidate.discord_id === userId);
  if (playerStatus.hasStatusRole(member, 'Roster Locked', ROSTER_LOCKED_ROLE_ID) ||
      data.state?.roster_locked_discord_ids?.includes(userId) || (person && findRosterLockForPerson(data, 's5', person.id))) {
    throw Error('You are roster locked and cannot apply to form a team.');
  }
  if (playerStatus.isSuspended(data, person || { discord_id: userId }, member)) throw Error('Suspended players cannot apply to form a team.');
  availableS5Slot(data);
}

async function validateS5Applicant(interaction, force = false) {
  assertS5ApplicantAvailable(interaction.user.id, interaction.member);
  const member = await validateBloxlinkVerified(interaction, interaction.user, force);
  assertS5ApplicantAvailable(interaction.user.id, member);
}

async function prepareS5ApplicationIcon(attachment) {
  const maxBytes = 10 * 1024 * 1024;
  if (!String(attachment?.contentType || '').startsWith('image/') || attachment.size > maxBytes) {
    throw Error('Upload a team icon image no larger than 10 MB.');
  }
  const buffer = await withNetworkTimeout(fetchAttachmentBuffer(attachment, {
    maxBytes, signal: AbortSignal.timeout(20_000)
  }), 'Team icon download', 20_000);
  await require('sharp')(buffer, { limitInputPixels: 24_000_000 }).metadata();
  return buffer;
}

async function archiveS5ApplicationIcon(team, attachment, client, buffer) {
  return withNetworkTimeout(archiveTeamIconAttachment({ team, attachment, client, channelId: config.channels.teamIcons,
    webhook: config.webhooks.teamIcons ? getWebhookClient('teamIcons') : null, fetchBuffer: async () => buffer
  }), 'Team icon archive', 30_000);
}

async function syncS5TeamBranding(guild, teamId = null) {
  if (loadData().season.id !== "s5") return [];
  return s5ApplicationMutex.run("branding", async () => {
    const warnings = [];
    const data = loadData();
    try {
      const roles = await guild.roles.fetch();
      const divider = teamsDivider(roles, config.applications.teamRoleDividerId);
      if (!divider) throw new Error("The Teams role divider is missing.");
      const positions = teamRoleOrderPlan(loadData(), roles, divider);
      if (positions.length) await guild.roles.setPositions(positions);
    } catch (error) { warnings.push(`Team role ordering will retry: ${error.message}`); }
    for (const entry of data.seasonTeams.filter((row) => row.season_id === "s5" && row.status === "active" && (!teamId || row.team_id === teamId))) {
      const team = getTeamById(loadData(), entry.team_id);
      if (!team) continue;
      try {
        warnings.push(...await reconcileTeamBranding({ team, guild, data: loadData(),
          resolveIcon: (value) => resolveArchivedTeamIconUrl(value, guild.client, { preserveQuery: true, requireArchive: true }),
          fetchBuffer: fetchUrlBuffer,
          save: async (fields) => { upsertTeam(team.id, fields); await flushDataStore(); },
          refresh: () => refreshTrackedMessagesForTeamAfterCommit(team.id)
        }));
      } catch (error) { warnings.push(`Team branding for ${team.name} will retry: ${error.message}`); }
    }
    for (const team of loadData().teams.filter((entry) => entry.season_id === "s5" && (entry.status === "former" || entry.retired_emoji_ids?.length))) {
      try {
        await cleanupTeamEmojis({ team, guild, data: loadData(), save: async (fields) => { upsertTeam(team.id, fields); await flushDataStore(); } });
      } catch (error) { warnings.push(`Emoji cleanup will retry: ${error.message}`); }
    }
    return warnings;
  });
}

async function sendS5Banner(channel) {
  if (fs.existsSync(config.applications.season5BannerPath)) {
    await channel.send({ files: [{ attachment: config.applications.season5BannerPath, name: "AVL_S5_BANNER.png" }] });
  }
}

async function sendS5ApplicationPanel(channel, publish = null) {
  const state = loadState();
  if (state.application_panel) await editApplicationPanel(state.application_panel, false).catch((error) => {
    if (!isUnknownDiscordResource(error)) throw error;
  });
  let messageId;
  const payload = { content: S5_PANEL_CONTENT,
    components: [new ActionRowBuilder().addComponents(s5AppButton("modal:open", "Apply", ButtonStyle.Success)
      .setDisabled(state.application_enabled === false))] };
  if (publish) {
    await publish(channel, "application-banner", { files: [{ attachment: config.applications.season5BannerPath,
      name: "AVL_S5_LAUNCH_BANNER.png" }] }, await getS5Webhook(channel));
    messageId = await publish(channel, "application-message", payload);
    // A retry may have disabled this same recovered panel above.
    await (await channel.messages.fetch(messageId)).edit(payload);
  } else {
    await sendS5Banner(channel);
    messageId = (await sendBotChannelMessage("season5Applications", payload)).id;
  }
  saveState({ ...loadState(), s5_application_next_number: 1, application_panel: {
    season_id: "s5", workflow: 'modal', guildId: channel.guildId || config.discord.guildId,
    channelId: channel.id, messageId, updated_at: new Date().toISOString()
  } });
  await flushDataStore();
}

function s5LaunchService() {
  return createSeasonFiveLaunch({ loadState, saveState, flushDataStore,
    fetchChannel: async (id) => {
      const channel = await activeClient.channels.fetch(id);
      if (!channel || channel.guildId !== config.discord.guildId) throw new Error(`Season V launch channel ${id} is unavailable.`);
      return channel;
    },
    getWebhook: getS5Webhook, sendApplicationPanel: sendS5ApplicationPanel,
    bannerPath: config.applications.season5BannerPath, applicationChannelId: config.channels.season5Applications });
}

async function syncS5LaunchControl(guild) {
  if (loadData().season.id !== "s5") return;
  const state = loadState().s5_launch || {};
  const channel = await fetchTextChannelById(config.channels.controlPanel, "Season V launch control");
  let message = state.control_message_id ? await channel.messages.fetch(state.control_message_id).catch((error) => {
    if (!isUnknownDiscordResource(error)) throw error;
    return null;
  }) : null;
  if (!message) message = await findLaunchMessage(channel, 0, (candidate) =>
    candidate.author?.id === guild.client.user.id && !candidate.webhookId &&
    candidate.components.some((row) => row.components?.some((button) => button.customId === LAUNCH_BUTTON)));
  const payload = launchPanel(state);
  const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  if (message && state.control_fingerprint === fingerprint && state.control_message_id === message.id) return;
  message = message ? await message.edit(payload) : await channel.send(payload);
  saveState({ ...loadState(), s5_launch: { ...loadState().s5_launch,
    control_message_id: message.id, control_fingerprint: fingerprint } });
  await flushDataStore();
}

async function handleS5LaunchButton(interaction) {
  if (!launchAllowed(interaction, config.roles.council)) {
    await interaction.editReply("Only Council can commence Season V registration."); return;
  }
  if (loadData().season.id !== "s5") { await interaction.editReply("Season V is not active."); return; }
  if (loadState().s5_launch?.completed_at) { await interaction.editReply("Season V has already launched."); return; }
  saveState({ ...loadState(), s5_launch: { ...loadState().s5_launch, status: "running",
    requested_at: loadState().s5_launch?.requested_at || new Date().toISOString(),
    requested_by: loadState().s5_launch?.requested_by || interaction.user.id } });
  await flushDataStore();
  await interaction.editReply("Launching Season V registration. Progress is saved after every step.");
  try {
    await syncS5LaunchControl(interaction.guild);
    await s5LaunchService().run(interaction.guild, interaction.user.id);
    await interaction.editReply("Season V registration launched: server branding, banners, applications and announcement are ready.");
  } finally {
    await syncS5LaunchControl(interaction.guild);
  }
}

async function reconcileS5TeamButtons() {
  if (loadData().season.id !== "s5") return;
  const data = loadData();
  const reviews = loadState().s5_name_reviews || [];
  const stale = (review) => {
    const seasonTeam = data.seasonTeams.find((entry) => entry.season_id === "s5" && entry.team_id === review.team_id);
    const team = data.teams.find((entry) => entry.id === review.team_id);
    return !seasonTeam || seasonTeam.status !== "active" || !team || team.name !== review.name;
  };
  if (reviews.some((review) => review.status === "pending" && stale(review))) {
    saveState({ ...loadState(), s5_name_reviews: reviews.map((review) => review.status === "pending" && stale(review)
      ? { ...review, status: "cancelled", closed_at: new Date().toISOString(), presentation_version: null } : review) });
    await flushDataStore();
  }
  async function disable(channel, id) {
    if (!id) return;
    const message = await channel.messages.fetch(id).catch((error) => {
      if (!isUnknownDiscordResource(error)) throw error;
      return null;
    });
    if (message?.components?.length) await message.edit({ components: message.components.map((row) => {
      const raw = row.toJSON ? row.toJSON() : row;
      return { ...raw, components: raw.components.map((button) => button.type === 2 ? { ...button, disabled: true } : button) };
    }) });
  }
  for (const review of loadState().s5_name_reviews || []) {
    if (review.buttons_disabled || !stale(review)) continue;
    if (review.message_id) await disable(await fetchTextChannelById(config.channels.controlPanel, "Season V reviews"), review.message_id);
    saveState({ ...loadState(), s5_name_reviews: loadState().s5_name_reviews.map((entry) => entry.id === review.id
      ? { ...entry, buttons_disabled: true } : entry) });
    await flushDataStore();
  }
  for (const team of loadData().seasonTeams.filter((entry) => entry.season_id === "s5" &&
    entry.status !== "active" && entry.eligibility_message_id && !entry.eligibility_buttons_disabled)) {
    await disable(await fetchBotChannel("customTransactions"), team.eligibility_message_id);
    updateSeasonTeam("s5", team.team_id, { eligibility_buttons_disabled: true });
    await flushDataStore();
  }
}

async function openS5Application(interaction) {
  if (loadState().application_enabled === false) {
    await interaction.reply({ content: "Season V applications are closed.", flags: MessageFlags.Ephemeral });
    return;
  }
  await ensureEphemeralDeferred(interaction);
  await validateS5Applicant(interaction);
  await fetchGuildChannels(interaction.guild);
  const existing = loadState().s5_applications.find((entry) => entry.owner_id === interaction.user.id &&
    (entry.status === "open" || interaction.guild.channels.cache.has(entry.channel_id)));
  if (existing) {
    const channel = await interaction.guild.channels.fetch(existing.channel_id).catch((error) => {
      if (!isUnknownDiscordResource(error)) throw error;
      return null;
    });
    if (channel) {
      if (existing.status === "open" && !existing.prompt_message_id) await sendS5ApplicationStep(channel, existing);
      await interaction.editReply(`Your application is already open: <#${channel.id}>`);
      return;
    }
    updateS5Application(existing.channel_id, { status: "closed", closed_at: new Date().toISOString() });
  }
  // Recover a channel created just before a process interruption, before its
  // application record was saved. Never create a second ticket for that owner.
  const orphan = interaction.guild.channels.cache.find((channel) =>
    channel.topic === `AVL S5 application owner: ${interaction.user.id}`);
  if (orphan) {
    const recovered = { channel_id: orphan.id, owner_id: interaction.user.id, guild_id: interaction.guildId,
      number: Number(orphan.name.replace("s5-app-", "")) || 0, status: "open", step: 1,
      opened_at: orphan.createdAt?.toISOString() || new Date().toISOString() };
    saveState({ ...loadState(), s5_applications: [...loadState().s5_applications, recovered] });
    await flushDataStore();
    await sendS5ApplicationStep(orphan, recovered);
    await interaction.editReply(`Your application is already open: <#${orphan.id}>`);
    return;
  }
  const state = loadState();
  let number = state.s5_application_next_number;
  while (interaction.guild.channels.cache.some((channel) => channel.name === `s5-app-${number}`)) number += 1;
  const me = interaction.guild.members.me || await interaction.guild.members.fetchMe();
  const permissionOverwrites = [
    { id: interaction.guild.roles.everyone.id, deny: [PermissionFlagsBits.ViewChannel] },
    { id: interaction.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.AttachFiles, PermissionFlagsBits.EmbedLinks] },
    { id: me.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageChannels, PermissionFlagsBits.ManageWebhooks] },
    ...applicationSupportRoleIds().map((id) => ({ id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.ReadMessageHistory] }))
  ];
  const channel = await interaction.guild.channels.create({
    name: `s5-app-${number}`, type: ChannelType.GuildText, parent: config.applications.categoryId,
    topic: applicationChannelTopic(interaction.user.id), permissionOverwrites,
    reason: `Season V application opened by ${interaction.user.tag}`
  });
  const application = { channel_id: channel.id, owner_id: interaction.user.id, guild_id: interaction.guildId, number, status: "open", step: 1, opened_at: new Date().toISOString() };
  saveState({ ...loadState(), s5_application_next_number: number + 1, s5_applications: [...loadState().s5_applications, application] });
  await flushDataStore();
  await sendS5Banner(channel);
  await channel.send({ content: S5_WELCOME_CONTENT, components: [new ActionRowBuilder().addComponents(s5AppButton("close", "Close Application"))] });
  await sendS5ApplicationStep(channel, application);
  await interaction.editReply(`Opened your application: <#${channel.id}>`);
}

async function handleS5ApplicationMessage(message) {
  if (message.author.bot || loadData().season.id !== "s5") return;
  const application = s5Application(message.channelId);
  if (!application || application.status !== "open" || application.owner_id !== message.author.id) return;
  if (application.step === 4) {
    const attachment = message.attachments.find(item => String(item.contentType || '').startsWith('image/'));
    if (!attachment) return;
    await s5ApplicationMutex.run(`upload:${message.channelId}`, async () => {
      const applicant = { user: message.author, guild: message.guild, member: message.member };
      const stillCurrent = () => {
        const ticket = s5Application(message.channelId);
        return ticket?.status === 'open' && ticket.step === 4 && ticket.name === application.name &&
          ticket.owner_id === message.author.id;
      };
      try {
        if (!stillCurrent()) return;
        await validateS5Applicant(applicant);
        const buffer = await prepareS5ApplicationIcon(attachment);
        if (!stillCurrent()) return;
        await validateS5Applicant(applicant);
        const archived = await archiveS5ApplicationIcon({ id: `s5_application_${message.channelId}`, name: application.name },
          attachment, message.client, buffer);
        await transactionGate.runQueued(async () => {
          if (!stillCurrent()) return;
          await validateS5Applicant(applicant);
          const updated = updateS5Application(message.channelId, { ...archived, step: 5 });
          await flushDataStore();
          await recordS5ApplicationStep(message.channel, application, updated);
          await sendS5ApplicationStep(message.channel, updated);
        });
      } catch (error) {
        await message.channel.send({ content: error.message, allowedMentions: { parse: [] } });
      }
    });
    return;
  }
  await transactionGate.runQueued(() => s5ApplicationMutex.run(message.channelId, async () => {
    const current = s5Application(message.channelId);
    if (!current || current.status !== "open") return;
    try {
      let fields = {};
      if (current.step === 1) {
        const name = normaliseTeamName(message.content);
        assertUniqueActiveTeamName(loadData(), "s5", name);
        fields = { name, step: 2 };
      } else if (current.step === 2) {
        const brick = await resolveBrickColor(message.content);
        if (s5BrickInUse(loadData(), brick)) throw new Error("That BrickColor is already used by a Season V team.");
        fields = { brick_color: brick.brickColor || null, brick_name: brick.name || message.content.trim(), brick_hex: brick.hex || null, step: 3 };
      } else if (current.step === 3) {
        fields = { hex_color: normaliseS5Hex(message.content), step: 4 };
      } else return;
      const updated = updateS5Application(message.channelId, fields);
      await flushDataStore();
      await recordS5ApplicationStep(message.channel, current, updated);
      await sendS5ApplicationStep(message.channel, updated);
    } catch (error) {
      await message.channel.send({ content: `<@${application.owner_id}>`, embeds: [new EmbedBuilder().setColor(0xf13a68).setDescription(`❌ ${error.message}`)], allowedMentions: { users: [application.owner_id] } });
      await sendS5ApplicationStep(message.channel, s5Application(message.channelId) || current);
    }
  }));
}

function applicationApplyRow(disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(APPLICATION_OPEN_CUSTOM_ID)
      .setLabel("Apply")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled)
  );
}

function applicationCancelRow() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(APPLICATION_CANCEL_CUSTOM_ID)
      .setLabel("Close Application")
      .setStyle(ButtonStyle.Secondary)
  );
}

function applicationPanelContent() {
  return [
    "# Season IV Captain Applications",
    "Team applications will be assorted using tickets.",
    "",
    "When submitting your team application, you must include your:",
    "- Team Name",
    "- Brickcolor",
    "- Team Icon",
    "- HEX Code (optional)",
    "",
    "Once you have submitted these, your team will be enrolled in the [AVL Season IV Spreadsheet](<https://example.invalid/league/resource-1>) and you can begin transacting players.",
    "",
    "Sign up for AVL S4 now! :trophy:",
    "-# \u200e \u200e "
  ].join("\n");
}

function applicationInstructionsContent(userId) {
  return [
    "## Welcome to Season IV Captain Applications!",
    `<@${userId}>`,
    "",
    "This ticket is to enrol your team into AVL Season IV. Please note that this is an OCE league, and that as Captain, you agree to follow league rules and guidelines.",
    "",
    "When you're ready, please send your:",
    "- Team Name",
    "- BrickColor",
    "- Team Icon",
    "- HEX Code  (optional)",
    "",
    "Example Submission:",
    "",
    "Example Badge",
    "1012",
    "#2154B9"
  ].join("\n");
}

function applicationApplyComponents(enabled) {
  return [applicationApplyRow(!enabled)];
}

function applicationPanelMessageId(panel) {
  return panel?.messageId || panel?.message_id || null;
}

function applicationNumberFromChannelName(channelName) {
  const match = /^s4-application-(\d+)$/.exec(String(channelName || ""));
  return match ? Number(match[1]) : null;
}

function applicationLogStatus(log) {
  return log?.status === "closed" ? "closed" : "open";
}

function applicationLogTimestamp(value, style = "f") {
  const parsed = Date.parse(value || "");

  if (!Number.isFinite(parsed)) {
    return "Unknown";
  }

  return `<t:${Math.floor(parsed / 1000)}:${style}>`;
}

function applicationChannelLink(log) {
  if (!log?.guild_id || !log?.channel_id) {
    return log?.channel_name ? `#${log.channel_name}` : "Unknown";
  }

  return `<#${log.channel_id}>`;
}

function applicationLogSortValue(log) {
  return Date.parse(log?.opened_at || log?.closed_at || 0) || 0;
}

function createApplicationOpenLog(interaction, applicationChannel, openedAt) {
  const panel = loadState().application_panel || {};

  return {
    id: randomUUID(),
    season: 4,
    source: "apply_button",
    status: "open",
    application_number: applicationNumberFromChannelName(applicationChannel.name),
    applicant_user_id: interaction.user.id,
    applicant_tag: interaction.user.tag,
    opened_at: openedAt,
    opened_by_user_id: interaction.user.id,
    opened_by_tag: interaction.user.tag,
    guild_id: applicationChannel.guildId || interaction.guildId || config.discord.guildId || null,
    channel_id: applicationChannel.id,
    channel_name: applicationChannel.name,
    panel_channel_id: interaction.channelId || panel.channelId || panel.channel_id || null,
    panel_message_id: interaction.message?.id || applicationPanelMessageId(panel),
    created_reason: `Season IV application opened by ${interaction.user.tag}`
  };
}

function saveApplicationOpenLog(log) {
  const state = loadState();
  const logs = Array.isArray(state.application_logs) ? state.application_logs : [];
  const existingIndex = logs.findIndex((entry) => entry.channel_id === log.channel_id);
  const nextLogs = [...logs];

  if (existingIndex >= 0) {
    nextLogs[existingIndex] = {
      ...nextLogs[existingIndex],
      ...log,
      status: applicationLogStatus(nextLogs[existingIndex])
    };
  } else {
    nextLogs.push(log);
  }

  saveState({
    ...state,
    application_logs: nextLogs
  });
}

function saveApplicationCloseLog(details, closedAt = new Date().toISOString()) {
  if (String(details.channel_name || "").startsWith("s5-app-")) return;
  const channelId = details.channel_id || null;
  const closeDetails = {
    status: "closed",
    closed_at: closedAt,
    closed_by_user_id: details.closed_by_user_id,
    closed_by_tag: details.closed_by_tag,
    close_source: "close_application_button",
    close_reason: `Application closed by ${details.closed_by_tag}`
  };

  mutateState((state) => {
    const logs = Array.isArray(state.application_logs) ? state.application_logs : [];
    const existingIndex = logs.findIndex((entry) => entry.channel_id === channelId);
    const nextLogs = [...logs];

    if (existingIndex >= 0) {
      nextLogs[existingIndex] = {
        ...nextLogs[existingIndex],
        ...closeDetails
      };
    } else {
      nextLogs.push({
        id: randomUUID(),
        season: details.season || 4,
        source: "unknown_existing_channel",
        application_number: applicationNumberFromChannelName(details.channel_name),
        applicant_user_id: details.owner_id,
        applicant_tag: null,
        opened_at: details.opened_at || null,
        opened_by_user_id: details.owner_id,
        opened_by_tag: null,
        guild_id: details.guild_id || config.discord.guildId || null,
        channel_id: channelId,
        channel_name: details.channel_name || null,
        ...closeDetails
      });
    }

    return {
      ...state,
      application_logs: nextLogs
    };
  });
}

async function backfillOpenApplicationLogs(guild) {
  if (!guild || !config.applications.categoryId) {
    return 0;
  }

  await fetchGuildChannels(guild);

  const state = loadState();
  const logs = Array.isArray(state.application_logs) ? state.application_logs : [];
  const loggedChannelIds = new Set(logs.map((log) => log.channel_id).filter(Boolean));
  const additions = [];

  for (const channel of guild.channels.cache.values()) {
    if (
      channel.type !== ChannelType.GuildText ||
      channel.parentId !== config.applications.categoryId ||
      !String(channel.name || "").startsWith("s4-application-") ||
      loggedChannelIds.has(channel.id)
    ) {
      continue;
    }

    const ownerId = applicationOwnerIdFromTopic(channel.topic);

    if (!ownerId) {
      continue;
    }

    additions.push({
      id: randomUUID(),
      season: 4,
      source: "existing_application_channel",
      status: "open",
      application_number: applicationNumberFromChannelName(channel.name),
      applicant_user_id: ownerId,
      applicant_tag: null,
      opened_at: channel.createdAt?.toISOString?.() || null,
      opened_by_user_id: ownerId,
      opened_by_tag: null,
      guild_id: channel.guildId || guild.id || config.discord.guildId || null,
      channel_id: channel.id,
      channel_name: channel.name,
      panel_channel_id: null,
      panel_message_id: null,
      created_reason: "Backfilled from an existing Season IV application channel"
    });
  }

  if (additions.length > 0) {
    saveState({
      ...state,
      application_logs: [...logs, ...additions]
    });
  }

  return additions.length;
}

function formatApplicationLogLine(log) {
  const status = applicationLogStatus(log) === "closed" ? "Closed" : "Open";
  const number = log.application_number ? `#${log.application_number}` : "#?";
  const applicant = log.applicant_user_id
    ? `<@${log.applicant_user_id}> (${log.applicant_user_id})`
    : "Unknown applicant";
  const opened = applicationLogTimestamp(log.opened_at, "f");
  const channel = applicationChannelLink(log);
  const source = log.source === "apply_button" ? "Apply button" : "Backfill";
  const details = [
    `**${number}** ${status} - ${applicant}`,
    `Channel: ${channel}`,
    `Opened: ${opened}`,
    `Source: ${source}`
  ];

  if (log.opened_by_tag) {
    details.push(`Opened by: ${log.opened_by_tag}`);
  }

  if (applicationLogStatus(log) === "closed") {
    details.push(`Closed: ${applicationLogTimestamp(log.closed_at, "f")}`);

    if (log.closed_by_tag) {
      details.push(`Closed by: ${log.closed_by_tag}`);
    }
  }

  return details.join("\n");
}

function buildApplicationLogsReport(logs, options = {}) {
  const statusFilter = options.status || "all";
  const userId = options.userId || null;
  const limit = Math.min(
    Math.max(Number(options.limit) || APPLICATION_LOG_DEFAULT_LIMIT, 1),
    APPLICATION_LOG_MAX_LIMIT
  );
  const allLogs = [...logs].sort((left, right) => applicationLogSortValue(right) - applicationLogSortValue(left));
  const filtered = allLogs.filter((log) => {
    if (statusFilter !== "all" && applicationLogStatus(log) !== statusFilter) {
      return false;
    }

    return !userId || log.applicant_user_id === userId;
  });
  const total = logs.length;
  const open = logs.filter((log) => applicationLogStatus(log) === "open").length;
  const closed = logs.filter((log) => applicationLogStatus(log) === "closed").length;
  const shown = filtered.slice(0, limit);
  const header = [
    "# Season IV Application Logs",
    `Total: **${total}** | Open: **${open}** | Closed: **${closed}**`,
    `Filter: **${statusFilter}**${userId ? ` | User: <@${userId}>` : ""} | Showing: **${shown.length}/${filtered.length}**`
  ].join("\n");

  if (shown.length === 0) {
    return `${header}\n\nNo matching application logs found.`;
  }

  const lines = [];
  let content = `${header}\n\n`;

  for (const log of shown) {
    const nextLine = formatApplicationLogLine(log);
    const nextContent = `${content}${lines.length > 0 ? "\n\n" : ""}${nextLine}`;

    if (nextContent.length > 1900) {
      break;
    }

    lines.push(nextLine);
    content = nextContent;
  }

  return `${header}\n\n${lines.join("\n\n")}`;
}

async function editApplicationPanel(panel, enabled) {
  const messageId = applicationPanelMessageId(panel);

  if (!messageId) {
    throw new Error("No application panel message is stored.");
  }

  await editBotChannelMessage(panel.channelId || panel.channel_id || config.channels.captainApplications, messageId, {
    components: panel.season_id === "s5"
      ? [new ActionRowBuilder().addComponents(s5AppButton(panel.workflow === 'modal' ? "modal:open" : "open", "Apply", ButtonStyle.Success).setDisabled(!enabled))]
      : applicationApplyComponents(enabled)
  });
}

async function handleSendAppCommand(interaction) {
  if (!isCouncilOrAdmin(interaction)) {
    await interaction.reply({
      content: "Only Council can send the application panel.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const state = loadState();
  const enabled = state.application_enabled !== false;

  if (state.application_panel) {
    await editApplicationPanel(state.application_panel, false).catch(() => null);
  }

  if (loadData().season.id === "s5") {
    await sendS5ApplicationPanel(await fetchTextChannelById(config.channels.season5Applications, "Season V applications"));
    await interaction.editReply(`Sent the Season V application panel. Applications are ${enabled ? "On" : "Off"}.`);
    return;
  }

  if (fs.existsSync(config.applications.bannerPath)) {
    await sendBotChannelMessage("captainApplications", {
      files: [
        {
          attachment: config.applications.bannerPath,
          name: path.basename(config.applications.bannerPath)
        }
      ]
    });
  } else {
    await sendBotChannelMessage("captainApplications", {
      content: "S4 Banner"
    });
  }

  const panelMessage = await sendBotChannelMessage("captainApplications", {
    content: applicationPanelContent(),
    components: applicationApplyComponents(enabled)
  });

  saveState({
    ...loadState(),
    application_panel: {
      guildId: panelMessage.guildId || config.discord.guildId || null,
      channelId: panelMessage.channelId || config.channels.captainApplications || null,
      messageId: panelMessage.id,
      message_kind: "bot",
      updated_at: new Date().toISOString(),
      updated_by_user_id: interaction.user.id
    }
  });

  await interaction.editReply(`Sent the Season IV application panel. Applications are ${enabled ? "On" : "Off"}.`);
}

async function handleSetAppCommand(interaction) {
  if (!isCouncilOrAdmin(interaction)) {
    await interaction.reply({
      content: "Only Council can update application status.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const enabled = interaction.options.getString("status") === "on";
  const state = loadState();

  saveState({
    ...state,
    application_enabled: enabled
  });

  if (!state.application_panel) {
    await interaction.editReply(`Applications are now ${enabled ? "On" : "Off"}. Run /sendapp to post the application panel.`);
    return;
  }

  if (state.application_panel.season_id === "s5") {
    await editBotChannelMessage(state.application_panel.channelId, state.application_panel.messageId, {
      components: [new ActionRowBuilder().addComponents(s5AppButton(state.application_panel.workflow === 'modal' ? "modal:open" : "open", "Apply", ButtonStyle.Success).setDisabled(!enabled))]
    });
    await interaction.editReply(`Applications are now ${enabled ? "On" : "Off"}.`);
    return;
  }

  await editApplicationPanel(state.application_panel, enabled);
  await interaction.editReply(`Applications are now ${enabled ? "On" : "Off"}.`);
}

async function handleS4AppLogsCommand(interaction) {
  if (!isCouncilOrAdmin(interaction)) {
    await interaction.reply({
      content: "Only Council can view application logs.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const backfilled = interaction.inGuild()
    ? await backfillOpenApplicationLogs(interaction.guild)
    : 0;
  const state = loadState();
  const content = buildApplicationLogsReport(state.application_logs, {
    status: interaction.options.getString("status") || "all",
    userId: interaction.options.getUser("user")?.id || null,
    limit: interaction.options.getInteger("limit") || APPLICATION_LOG_DEFAULT_LIMIT
  });

  await interaction.editReply({
    content: backfilled > 0
      ? `${content}\n\nBackfilled ${backfilled} currently open application channel${backfilled === 1 ? "" : "s"}.`
      : content,
    allowedMentions: { users: [] }
  });
}

async function fetchGuildChannels(guild) {
  await guild.channels.fetch();
}

function findOpenApplicationChannel(guild, userId) {
  const topic = applicationChannelTopic(userId);

  return guild.channels.cache.find((channel) =>
    channel.type === ChannelType.GuildText &&
    channel.topic === topic &&
    channel.parentId === config.applications.categoryId
  ) || null;
}

function nextApplicationChannelName(guild, state) {
  let number = state.application_next_number || 1;

  while (guild.channels.cache.some((channel) => channel.name === `s4-application-${number}`)) {
    number += 1;
  }

  return {
    name: `s4-application-${number}`,
    nextNumber: number + 1
  };
}

async function handleApplicationOpenButton(interaction) {
  if (!interaction.inGuild()) {
    await interaction.reply({
      content: "Applications can only be opened inside the server.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (loadData().season.id === "s5") {
    await interaction.reply({ content: "This Season IV application panel is closed. Use the Season V Apply button.", flags: MessageFlags.Ephemeral });
    return;
  }

  if (loadState().application_enabled === false) {
    await interaction.reply({
      content: "Season IV captain applications are currently closed.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);
  await fetchGuildChannels(interaction.guild);

  const existing = findOpenApplicationChannel(interaction.guild, interaction.user.id);

  if (existing) {
    await interaction.editReply(`You already have an open application: <#${existing.id}>`);
    return;
  }

  const me = interaction.guild.members.me ||
    await interaction.guild.members.fetchMe().catch(() => null);

  if (!me?.permissions?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.editReply("I need the Manage Channels permission before I can create applications.");
    return;
  }

  const state = loadState();
  const channelName = nextApplicationChannelName(interaction.guild, state);
  const staffRoleIds = applicationSupportRoleIds();
  const permissionOverwrites = [
    {
      id: interaction.guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel]
    },
    {
      id: interaction.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.EmbedLinks
      ]
    },
    {
      id: me.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels
      ]
    },
    ...staffRoleIds.map((roleId) => ({
      id: roleId,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels
      ]
    }))
  ];

  const applicationChannel = await interaction.guild.channels.create({
    name: channelName.name,
    type: ChannelType.GuildText,
    parent: config.applications.categoryId,
    topic: applicationChannelTopic(interaction.user.id),
    reason: `Season IV application opened by ${interaction.user.tag}`,
    permissionOverwrites
  });
  const openedAt = new Date().toISOString();

  saveState({
    ...loadState(),
    application_next_number: channelName.nextNumber
  });
  saveApplicationOpenLog(createApplicationOpenLog(interaction, applicationChannel, openedAt));

  if (fs.existsSync(config.applications.bannerPath)) {
    await applicationChannel.send({
      files: [
        {
          attachment: config.applications.bannerPath,
          name: path.basename(config.applications.bannerPath)
        }
      ]
    });
  } else {
    await applicationChannel.send("S4 Banner");
  }

  const instructionPayload = {
    content: applicationInstructionsContent(interaction.user.id),
    components: [applicationCancelRow()],
    allowedMentions: { users: [interaction.user.id], roles: [] }
  };

  if (fs.existsSync(config.applications.exampleIconPath)) {
    instructionPayload.files = [
      {
        attachment: config.applications.exampleIconPath,
        name: path.basename(config.applications.exampleIconPath)
      }
    ];
  }

  await applicationChannel.send(instructionPayload);

  await interaction.editReply(`Opened your application: <#${applicationChannel.id}>`);
}

async function handleApplicationCancelButton(interaction) {
  if (!interaction.inGuild() || interaction.channel?.type !== ChannelType.GuildText) {
    await interaction.reply({
      content: "This button can only be used inside an application channel.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const ownerId = applicationOwnerIdFromTopic(interaction.channel.topic);
  const canCancel = ownerId === interaction.user.id || isApplicationStaff(interaction);

  if (!ownerId || !canCancel) {
    await interaction.reply({
      content: "Only the applicant or staff can cancel this application.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (interaction.channel.topic.startsWith("AVL S5")) {
    updateS5Application(interaction.channelId, { status: "closed", closed_at: new Date().toISOString() });
  }

  const dueAt = new Date(Date.now() + 5000);
  await upsertScheduledJob({
    id: `application.delete:${interaction.channel.id}`,
    type: APPLICATION_DELETE_JOB_TYPE,
    dueAt,
    payload: {
      channel_id: interaction.channel.id,
      channel_name: interaction.channel.name || null,
      guild_id: interaction.guildId || config.discord.guildId || null,
      owner_id: ownerId,
      opened_at: interaction.channel.createdAt?.toISOString?.() || null,
      closed_by_user_id: interaction.user.id,
      closed_by_tag: interaction.user.tag
    }
  });
  await interaction.reply("Closing this application in 5 seconds.");
}

async function s5NameReviewMessage(review, notify = false) {
  const data = loadData();
  const team = getTeamById(data, review.team_id);
  const seasonTeam = data.seasonTeams.find((entry) => entry.season_id === "s5" && entry.team_id === review.team_id);
  if (!team || !seasonTeam) return null;
  if (!review.captain_id || (review.reviewed_by && (!review.reviewed_by_display || !review.reviewed_at))) {
    const reviewer = review.reviewed_by ? await activeClient.users.fetch(review.reviewed_by).catch(() => null) : null;
    const message = review.message_id ? await (await fetchTextChannelById(config.channels.controlPanel, "Season V reviews")).messages.fetch(review.message_id).catch(() => null) : null;
    const repaired = message?.embeds?.[0]?.footer?.text?.match(/^(Approved|Denied) by /);
    review = { ...review, captain_id: review.captain_id || /\*\*Captain:\*\* <@(\d+)>/.exec(message?.embeds?.[0]?.description || "")?.[1],
      reviewed_by_display: review.reviewed_by_display || reviewer?.globalName || reviewer?.username || review.reviewed_by,
      reviewed_at: review.reviewed_at || (repaired ? message.embeds[0].timestamp : message?.editedAt?.toISOString()) || null };
    saveState({ ...loadState(), s5_name_reviews: loadState().s5_name_reviews.map((entry) => entry.id === review.id ? review : entry) });
    await flushDataStore();
  }
  const captain = data.people.find((person) => person.id === (review.captain_person_id || seasonTeam.captain_person_id));
  const iconUrl = await resolveArchivedTeamIconUrl(team, activeClient, { preserveQuery: true, requireArchive: true }).catch(() => null);
  return nameReviewPayload({ review, team, seasonTeam, captainId: review.captain_id || captain?.discord_id || "10000320369529050",
    moderatorRoleId: config.roles.moderator, iconUrl, notify });
}

async function notifyS5NameReview(team, seasonTeam, captainId, previousName = null) {
  const review = { id: randomUUID(), team_id: team.id, season_id: "s5", name: team.name,
    captain_id: captainId, previous_name: previousName, status: "pending", created_at: new Date().toISOString() };
  saveState({ ...loadState(), s5_name_reviews: [...loadState().s5_name_reviews, review] });
  await flushDataStore();
  await reconcilePendingS5NameReviews(review.id);
}

async function reconcilePendingS5NameReviews(reviewId = null) {
  if (loadData().season.id !== "s5") return;
  await reconcileS5TeamButtons();
  const channel = await fetchTextChannelById(config.channels.controlPanel, "Season V control panel");
  const reviews = loadState().s5_name_reviews.filter((review) => (review.message_id || review.status === "pending") && (!reviewId || review.id === reviewId)
    && !(review.presentation_version === 2 && review.message_id)).slice(0, 5);
  for (const review of reviews) {
    if (review.presentation_version === 2 && review.message_id) continue;
    if (!review.message_id && review.status !== "pending") continue;
    const payload = await s5NameReviewMessage(review, !review.message_id);
    if (!payload) continue;
    let message = review.message_id ? await channel.messages.fetch(review.message_id).catch((error) => {
      if (!isUnknownDiscordResource(error)) throw error; return null;
    }) : null;
    if (!message && review.status !== "pending") continue;
    if (!message) {
      // Recover a send accepted by Discord before its database acknowledgement.
      const recent = await channel.messages.fetch({ limit: 100 });
      message = [...recent.values()].find((item) => item.components.some((row) => row.components.some((button) => button.customId === `s5app:validate:${review.id}`)));
    }
    message = message ? await message.edit({ ...payload, allowedMentions: { parse: [] } }) : await channel.send(payload);
    saveState({ ...loadState(), s5_name_reviews: loadState().s5_name_reviews.map((entry) => entry.id === review.id
      ? { ...entry, message_id: message.id, presentation_version: 2 } : entry) });
    await flushDataStore();
  }
}

async function reconcileS5Eligibility(guild) {
  const data = loadData();
  if (data.season.id !== "s5") return;
  for (const seasonTeam of data.seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active")) {
    if (seasonTeam.registration_status === "enrolled" && seasonTeam.entered_at) continue;
    const team = getTeamById(data, seasonTeam.team_id);
    if (!team) continue;
    const legacyEnrollment = seasonTeam.registration_status === "enrolled" && !seasonTeam.entered_at;
    const validated = seasonTeam.name_status === "green" || (legacyEnrollment && seasonTeam.name_status === "blue");
    const rosterSize = getActiveRosterForTeam(data, "s5", team.id).length;
    const qualified = (legacyEnrollment && validated && rosterSize >= 6) ||
      s5TeamEligible(data, seasonTeam);
    if (!qualified) {
      if (seasonTeam.registration_status === "eligible" || legacyEnrollment) {
        if (seasonTeam.eligibility_message_id) {
          const message = await fetchS5EligibilityMessage(seasonTeam.eligibility_message_id);
          if (message) await message.edit({ components: [] });
        }
        updateSeasonTeam("s5", team.id, { registration_status: "temp", name_status: validated ? "green" : seasonTeam.name_status,
          eligibility_message_id: null, teams_slot_number: null, teams_approved_name: null });
        if (legacyEnrollment) {
          const role = team.discord_role_id && await guild?.roles.fetch(team.discord_role_id).catch(() => null);
          if (role && !role.name.endsWith(" (TEMP)")) await role.setName(`${team.name} (TEMP)`, "Season V team awaits eligibility");
        }
      }
      continue;
    }
    if (seasonTeam.registration_status !== "eligible") {
      updateSeasonTeam("s5", team.id, { registration_status: "eligible", name_status: "green", eligible_at: new Date().toISOString() });
      const role = team.discord_role_id && await guild?.roles.fetch(team.discord_role_id).catch(() => null);
      if (role && !role.name.endsWith(" (TEMP)")) await role.setName(`${team.name} (TEMP)`, "Season V team awaits captain entry");
    }
    const captain = data.people.find((person) => person.id === seasonTeam.captain_person_id);
    if (!captain?.discord_id) continue;
    try {
      const current = loadData().seasonTeams.find((entry) => entry.season_id === "s5" && entry.team_id === team.id);
      const existing = current.eligibility_message_id ? await fetchS5EligibilityMessage(current.eligibility_message_id) : null;
      const payload = {
        content: mentionUser(captain.discord_id),
        embeds: [new EmbedBuilder().setColor(0x38db9e).setTitle("AVL Season V Eligibility")
          .setDescription(`**<@&${team.discord_role_id}>** is now eligible to enrol in AVL Season V, with **${rosterSize}/12 roster players** and the team name **approved** by council. When you're ready, press the button below to officially enroll in **AVL Season V**.\n\n[AVL Season V Spreadsheet > Team Applications](<${S5_SPREADSHEET_URL}>)`)],
        components: [new ActionRowBuilder().addComponents(s5AppButton(`enter:${team.id}`, "Enter Season V", ButtonStyle.Success))],
        allowedMentions: { parse: [], users: existing && current.eligibility_captain_id === captain.discord_id ? [] : [captain.discord_id] }
      };
      const fingerprint = createHash("sha256").update(JSON.stringify({ content: payload.content,
        embeds: payload.embeds, components: payload.components })).digest("hex");
      if (existing && current.eligibility_message_fingerprint === fingerprint) continue;
      const message = existing ? await existing.edit(payload) : await sendBotChannelMessage("customTransactions", {
        ...payload, nonce: createHash("sha256").update(`${team.id}:${current.eligible_at}`).digest("hex").slice(0, 24), enforceNonce: true
      });
      updateSeasonTeam("s5", team.id, { eligibility_message_id: message.id, eligibility_captain_id: captain.discord_id,
        eligibility_message_fingerprint: fingerprint });
    } catch (error) {
      console.error(`Could not post Season V eligibility for ${team.name}`, error);
    }
  }
  await flushDataStore();
}

async function fetchS5EligibilityMessage(messageId) {
  const channel = await fetchBotChannel("customTransactions");
  return channel.messages.fetch(messageId).catch((error) => {
    if (!isUnknownDiscordResource(error)) throw error;
    return null;
  });
}

let s5SheetSyncService;
function getS5SheetSyncService() {
  if (!s5SheetSyncService) s5SheetSyncService = createSeasonFiveSheetSync({
    loadData, loadState, saveState, flushDataStore, ensureScheduledJob, claimDueJobs, completeJob, retryJobAfter,
    serializeState: (task) => transactionGate.runQueued(task),
    useDatabaseClock: isPostgresBackendEnabled(), writeSheets: async () => {
      const guild = activeClient?.guilds.cache.get(config.discord.guildId);
      if (!guild) throw new Error("The Season V guild is unavailable.");
      const imageUrls = [];
      const recordImage = async (promise) => {
        const url = await promise;
        if (url) imageUrls.push(url);
        return url;
      };
      const options = {
        resolveFlagImage: (fileName) => recordImage(archiveS5FlagImage(guild, fileName)),
        resolveTeamIcon: (team) => {
          // Older applications could omit the icon. Publish the roster with an empty icon cell.
          if (!team.icon_archive_message_id && !(team.icon_url || team.logo_url || team.thumbnail_url)) return null;
          return recordImage(resolveArchivedTeamIconUrl(team, activeClient, {
            preserveQuery: true, requireArchive: Boolean(team.icon_archive_message_id)
          }));
        }
      };
      await syncSeasonFiveTeamApplications(loadData(), guild, options);
      await syncSeasonFiveTeamsPage(loadData(), guild, options);
      // The sheet hydration fetched current roster members. Persist their flags
      // before finishing, including members added since the bulk reconciliation.
      await persistDiscordCountryProfiles(guild.members.cache);
      return { imageUrls };
    }
  });
  return s5SheetSyncService;
}

async function syncS5ApplicationsWarning() {
  // Source changes are durable before acknowledging. The recovery worker detects
  // their revision, queues/retries Sheets, and never holds up the command queue.
  await flushDataStore();
  return "";
}

async function archiveS5FlagImage(guild, fileName) {
  return s5ApplicationMutex.run(`flag:${fileName}`, async () => {
    const filePath = path.join(FLAG_DIRECTORY, fileName);
    if (!fs.existsSync(filePath)) throw new Error(`Missing Season V flag asset: ${fileName}`);
    const sourceHash = createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
    const previous = loadState().s5_flag_images?.[fileName];
    const channel = await guild.channels.fetch(config.channels.teamIcons);
    if (!channel?.messages?.fetch || !channel?.send) throw new Error("Team icon archive channel is unavailable for flag images.");
    let message = previous?.source_hash === sourceHash && previous.message_id
      ? await fetchFreshArchiveMessage(channel, previous.message_id).catch((error) => {
        if (Number(error.code) === 10008) return null;
        throw error;
      })
      : null;
    if (!message) message = await channel.send({
      content: `Season V flag image: ${fileName}`,
      files: [{ attachment: filePath, name: fileName }],
      allowedMentions: { parse: [] }
    });
    const url = message.attachments.first()?.url;
    if (!url) throw new Error(`Could not archive Season V flag image: ${fileName}`);
    if (previous?.message_id !== message.id || previous?.source_hash !== sourceHash) {
      await transactionGate.runQueued(async () => {
        saveState({ ...loadState(), s5_flag_images: {
          ...(loadState().s5_flag_images || {}),
          [fileName]: { channel_id: channel.id, message_id: message.id, source_hash: sourceHash }
        } });
        await flushDataStore();
      });
    }
    return url;
  });
}

async function completeS5ApplicationSubmission(application, channel) {
  if (application.source === 'modal') return publishS5ModalNotification(application);
  // The persisted deadline is reused on retries and after restarts.
  await ensureScheduledJob({
    id: `application.delete:${application.channel_id}`, type: APPLICATION_DELETE_JOB_TYPE,
    dueAt: new Date(application.closes_at), payload: {
      channel_id: application.channel_id, guild_id: application.guild_id, owner_id: application.owner_id,
      channel_name: channel?.name || `s5-app-${application.number}`, opened_at: application.opened_at,
      closed_by_tag: "AVL after application submission", season: 5
    }
  });
  if (channel && !application.submission_message_id) {
    const message = await channel.send(submittedApplicationMessage(application));
    updateS5Application(application.channel_id, { submission_message_id: message.id });
    await flushDataStore();
  }
  if (channel && application.prompt_message_id && !application.submission_controls_disabled) {
    const prompt = await channel.messages.fetch(application.prompt_message_id).catch(() => null);
    if (prompt) {
      await prompt.edit({ components: prompt.components.filter((component) => component.type !== 1) });
      updateS5Application(application.channel_id, { submission_controls_disabled: true });
      await flushDataStore();
    }
  }
}

async function reconcileS5SubmittedApplications() {
  for (const application of loadState().s5_applications.filter(entry => entry.source === 'modal' &&
    ['submitted', 'rejected', 'preview_submitted', 'preview_rejected'].includes(entry.status) && !entry.notification_message_id)) {
    try { await publishS5ModalNotification(application); }
    catch (error) { console.warn(`Application notification will retry`, error); }
  }
  for (const application of loadState().s5_applications.filter((entry) => entry.status === "submitted" && entry.closes_at)) {
    try {
      const needsMessage = !application.submission_message_id ||
        (application.prompt_message_id && !application.submission_controls_disabled);
      const channel = needsMessage ? await activeClient.channels.fetch(application.channel_id).catch((error) => {
        if (!isUnknownDiscordResource(error)) throw error;
        return null;
      }) : null;
      await completeS5ApplicationSubmission(application, channel);
    } catch (error) {
      console.warn(`Could not recover submitted application ${application.channel_id}`, error);
    }
  }
}

async function submitS5Application(interaction, application) {
  if (loadData().season.id !== "s5") throw new Error("Season V is not active.");
  if (application.step !== 5 || !application.icon_archive_message_id) throw new Error("Complete every application step before submitting.");
  const data = loadData();
  await validateS5Applicant(interaction);
  if (!application.name || [...application.name].length > 20) throw new Error("Team names must be between 1 and 20 characters.");
  assertUniqueActiveTeamName(data, "s5", application.name);
  if (s5BrickInUse(data, application.brick_color || application.brick_name)) throw new Error("That BrickColor has been claimed by another Season V team.");
  const warnings = [];
  const person = ensurePersonForUser(data, interaction.user, displayNameFromUser(interaction.user));
  if (getActiveRosterMembership(loadData(), "s5", person.id)) throw new Error("You are already rostered on a Season V team.");
  const slot = availableS5Slot(loadData());
  const guild = interaction.guild;
  const divider = teamsDivider(await guild.roles.fetch(), config.applications.teamRoleDividerId);
  if (!divider || divider.position < 2) throw new Error("The ---teams--- role divider was not found or cannot have roles below it.");
  await validateS5Applicant(interaction, true);
  const role = await guild.roles.create({
    name: `${application.name} (TEMP)`, color: application.hex_color, hoist: true,
    reason: `Season V application ${application.number}`
  });
  try {
    const currentRoles = await guild.roles.fetch();
    const currentDivider = teamsDivider(currentRoles, config.applications.teamRoleDividerId);
    if (!currentDivider) throw new Error("The Teams role divider is missing.");
    const position = newTeamRolePosition(loadData(), currentRoles, currentDivider);
    if (position < 1) throw new Error("There is no room below the existing Season V team roles.");
    await role.setPosition(position, "Place the newest Season V team below the older teams");
    const placedRoles = await guild.roles.fetch();
    const placedDivider = teamsDivider(placedRoles, config.applications.teamRoleDividerId);
    if (!placedDivider || placedRoles.get(role.id)?.position !== position || position >= placedDivider.position) {
      throw new Error("The new team role did not land below the older teams and Teams divider.");
    }
    await validateS5Applicant(interaction);
  } catch (error) {
    await role.delete("Season V application role placement failed").catch(() => null);
    throw error;
  }
  const teamId = uniqueSeasonTeamId(loadData(), "s5", application.name);
  const iconFields = Object.fromEntries(Object.entries(application).filter(([key]) => key.startsWith("icon_")));
  const team = upsertTeam(teamId, {
    season_id: "s5", created_for_season_id: "s5", status: "active",
    name: application.name, brick_color: application.brick_color,
    brick_name: application.brick_name, brick_hex: application.brick_hex,
    hex_color: application.hex_color, discord_role_id: role.id, ...iconFields
  });
  const seasonTeam = upsertSeasonTeam("s5", team.id, {
    status: "active", registration_status: "temp", name_status: "yellow",
    slot_number: slot, captain_person_id: person.id, vice_captain_person_ids: [],
    enrolled_at: new Date().toISOString()
  });
  addRosterMembership({ id: newRecordId("membership"), season_id: "s5", team_id: team.id,
    person_id: person.id, role: "captain", roster_slot: 1 });
  updateS5Application(application.channel_id, { status: "submitted", submitted_at: new Date().toISOString(),
    closes_at: application.source === 'modal' ? null : new Date(Date.now() + 5 * 60 * 1000).toISOString(), team_id: team.id });
  await flushDataStore();
  await completeS5ApplicationSubmission(s5Application(application.channel_id), interaction.channel)
    .catch((error) => warnings.push(`Submission confirmation will retry: ${error.message}`));
  const roleWarning = await tryAddMemberRole(interaction, interaction.user.id, role.id);
  if (roleWarning) warnings.push(roleWarning);
  await syncLeadershipRolesForUser(interaction, interaction.user.id, "captain", warnings, "Season V team application");
  warnings.push(...await syncS5TeamBranding(guild, team.id));
  appendTransaction({
    id: newRecordId("txn"), season_id: "s5", type: "team_enrollment", team_id: team.id,
    person_id: person.id, roster_slot: 1, roster_count: 1,
    brick_color: team.brick_color, brick_name: team.brick_name, hex_color: team.hex_color,
    ...transactionActor(interaction)
  });
  await flushDataStore();
  const sheetWarning = await syncS5ApplicationsWarning();
  await notifyS5NameReview(team, seasonTeam, interaction.user.id);
  if (application.source !== 'modal') await interaction.editReply(`Submitted <@&${role.id}> to Season V application slot ${slot}. This application closes in five minutes.${sheetWarning}${warnings.length ? `\n${warnings.join("\n")}` : ""}`);
}

async function publishS5ModalNotification(application) {
  if (application.notification_message_id) return;
  const channel = await fetchTextChannelById(config.channels.applicationUpdates, 'application-updates');
  const recent = await channel.messages.fetch({ limit: 100 });
  let message = recent.find(item => item.author.id === activeClient.user.id && String(item.nonce) === application.number);
  if (!message) message = await channel.send(applicationModal.notification(application));
  updateS5Application(application.channel_id, { notification_message_id: message.id });
  await flushDataStore();
}

async function openS5ApplicationModal(interaction) {
  try {
    const preview = applicationModal.previewMembership(loadData(), interaction.user.id);
    if (loadData().season.id !== 's5' || (!preview && loadState().application_enabled === false)) throw Error('Season V applications are currently closed.');
    if (!preview) assertS5ApplicantAvailable(interaction.user.id, interaction.member);
    await interaction.showModal(applicationModal.applicationModal());
  } catch (error) {
    if (!interaction.replied) await interaction.reply({ content: error.message, flags: MessageFlags.Ephemeral });
  }
}

async function submitS5ApplicationModal(interaction) {
  await ensureEphemeralDeferred(interaction);
  await s5ApplicationMutex.run(`modal-applicant:${interaction.user.id}`, async () => {
    const id = `modal:${interaction.id}`;
    let application = s5Application(id);
    if (!application) {
      const preview = await transactionGate.runQueued(async () => {
        await refreshAllDataStoreDocuments();
        return applicationModal.previewMembership(loadData(), interaction.user.id);
      });
      if (loadData().season.id !== 's5' || (!preview && (loadState().application_enabled === false ||
          applicationMembership(loadData(), interaction.user.id)))) {
        const reason = applicationMembership(loadData(), interaction.user.id)
          ? 'You are already a captain or player on an existing team.' : 'Season V applications are currently closed.';
        await interaction.editReply({ embeds: [new EmbedBuilder().setColor(0xF13A68).setTitle('Application unavailable').setDescription(reason)] });
        return;
      }
      const fields = { name: interaction.fields.getTextInputValue('name'), brick: interaction.fields.getTextInputValue('brick'),
        hex: interaction.fields.getTextInputValue('hex'), icon: interaction.fields.getUploadedFiles('icon', false)?.first() };
      const { values, errors } = await applicationModal.validateModal(fields, { resolveBrick: resolveBrickColor,
        uniqueName: name => assertUniqueActiveTeamName(loadData(), 's5', name, preview?.team_id),
        brickInUse: brick => s5BrickInUse(loadData(), brick, preview?.team_id) });
      application = { channel_id: id, source: 'modal', number: interaction.id,
        guild_id: interaction.guildId, owner_id: interaction.user.id, owner_tag: interaction.user.tag,
        opened_at: new Date().toISOString(), name: String(fields.name).slice(0, 100), brick_color: String(fields.brick).slice(0, 100),
        hex_color: String(fields.hex).slice(0, 100), ...values, validation_errors: errors, step: 5,
        preview: Boolean(preview), status: preview ? 'preview_rejected' : 'rejected' };
      try {
        if (!preview) await validateS5Applicant(interaction, true);
        if (!Object.keys(errors).length) {
          let buffer;
          try { buffer = await prepareS5ApplicationIcon(fields.icon); }
          catch { errors.icon = 'The image could not be processed. Upload a valid image no larger than 10 MB.'; }
          if (buffer && preview) {
            application.icon_url = fields.icon.url;
            application.status = 'preview_submitted';
          } else if (buffer) {
            await validateS5Applicant(interaction);
            try {
              Object.assign(application, await archiveS5ApplicationIcon({ id: `s5_modal_${interaction.id}`, name: values.name },
                fields.icon, interaction.client, buffer));
            } catch { errors.icon = 'The image could not be archived. Please try again.'; }
          }
        }
      } catch (error) { errors.application = error.message; }

      await transactionGate.runQueued(async () => {
        await refreshAllDataStoreDocuments();
        if (s5Application(id)) return;
        saveState({ ...loadState(), s5_applications: [...loadState().s5_applications, application] });
        if (!preview && !Object.keys(errors).length) {
          try { await submitS5Application(interaction, application); }
          catch (error) {
            if (s5Application(id)?.status !== 'submitted') updateS5Application(id, { validation_errors: { ...errors, application: error.message } });
          }
        }
        await flushDataStore();
      });
    }
    application = s5Application(id);
    await publishS5ModalNotification(application).catch(error => console.warn('Application notification will retry', error));
    const payload = applicationModal.notification(application);
    delete payload.nonce;
    delete payload.enforceNonce;
    await interaction.editReply(payload);
  });
}

function s5ApplicationButtonActorError(interaction) {
  const action = interaction.customId.slice(S5_APPLICATION_PREFIX.length);
  if (action === 'launch') return launchAllowed(interaction, config.roles.council) ? null : 'Only Council can commence Season V registration.';
  if (action.startsWith('validate:') || action.startsWith('deny:')) {
    return isCouncilOrAdmin(interaction) || hasRole(interaction, config.roles.moderator) ? null : 'Only Council or Moderators can review team names.';
  }
  if (action.startsWith('enter:')) {
    const data = loadRosterAccessData();
    const team = data.seasonTeams.find(entry => entry.season_id === 's5' && entry.team_id === action.slice(6) && entry.status === 'active');
    return team && data.people.some(person => person.id === team.captain_person_id && person.discord_id === interaction.user.id)
      ? null : 'Only the current team Captain can enter Season V.';
  }
  if (!['back', 'skip', 'submit', 'close'].includes(action)) return 'This application control is unavailable.';
  const ticket = s5Application(interaction.channelId);
  if (!ticket || !(ticket.status === 'open' || (action === 'close' && ticket.status === 'submitted'))) return 'This application is no longer open.';
  return ticket.owner_id === interaction.user.id || (action === 'close' && isApplicationStaff(interaction))
    ? null : 'Only the applicant can use this button.';
}

async function handleS5ApplicationButton(interaction) {
  if ([applicationModal.OPEN_ID, `${S5_APPLICATION_PREFIX}open`].includes(interaction.customId)) return openS5ApplicationModal(interaction);
  const actorError = s5ApplicationButtonActorError(interaction);
  if (actorError) return interaction.reply({ content: actorError, flags: MessageFlags.Ephemeral });
  await ensureEphemeralDeferred(interaction);
  await transactionGate.runQueued(async () => {
    try {
      await refreshAllDataStoreDocuments();
      await dispatchS5ApplicationButton(adaptQueuedInteraction(interaction));
    } catch (error) {
      console.error(`Season V application action failed`, error);
      await interaction.editReply(error.message).catch(() => null);
    } finally {
      await flushDataStore();
    }
  });
}

async function dispatchS5ApplicationButton(interaction) {
  const action = interaction.customId.slice(S5_APPLICATION_PREFIX.length);
  if (action === "launch") return handleS5LaunchButton(interaction);
  if (action === "open") return handleSerializedApplicationButton(interaction, openS5Application);
  if (action.startsWith("enter:")) {
    await ensureEphemeralDeferred(interaction);
    const teamId = action.slice("enter:".length);
    await s5ApplicationMutex.run("enter", async () => {
      const data = loadData();
      const seasonTeam = data.seasonTeams.find((entry) => entry.season_id === "s5" && entry.team_id === teamId && entry.status === "active");
      const team = seasonTeam && getTeamById(data, teamId);
      const captain = data.people.find((person) => person.id === seasonTeam?.captain_person_id);
      if (!team || data.season.id !== "s5" || seasonTeam.registration_status !== "eligible") {
        await interaction.editReply("This team is no longer awaiting Season V entry."); return;
      }
      if (captain?.discord_id !== interaction.user.id) {
        await interaction.editReply("Only the current team Captain can enter Season V."); return;
      }
      if (!s5TeamEligible(data, seasonTeam)) {
        await interaction.editReply("The team needs a validated name and at least six players before entering."); return;
      }
      const teamsSlot = availableS5TeamsSlot(data);
      const role = team.discord_role_id && await interaction.guild.roles.fetch(team.discord_role_id).catch(() => null);
      if (!role) throw new Error("The team's temporary Discord role is missing.");
      await role.setName(team.name, "Captain entered AVL Season V");
      updateSeasonTeam("s5", teamId, { registration_status: "enrolled", name_status: "blue",
        teams_slot_number: teamsSlot, teams_approved_name: team.name, entered_at: new Date().toISOString() });
      await flushDataStore();
      const warning = await syncS5ApplicationsWarning();
      await interaction.message.edit({ components: [] }).catch(() => null);
      await interaction.editReply(`**${team.name}** has entered AVL Season V in TEAMS slot ${teamsSlot}.${warning}`);
    });
    return;
  }
  if (action.startsWith("validate:") || action.startsWith("deny:")) {
    if (!isCouncilOrAdmin(interaction) && !hasRole(interaction, config.roles.moderator)) {
      await interaction.editReply("Only Council or Moderators can review team names.");
      return;
    }
    await ensureEphemeralDeferred(interaction);
    const [decision, reviewId] = action.split(":");
    const state = loadState();
    const review = state.s5_name_reviews.find((entry) => entry.id === reviewId && entry.status === "pending");
    if (!review) { await interaction.editReply("This review is already complete."); return; }
    const data = loadData();
    const team = getTeamById(data, review.team_id);
    const seasonTeam = data.seasonTeams.find((entry) => entry.season_id === "s5" && entry.team_id === review.team_id);
    if (!team || !seasonTeam || seasonTeam.status !== "active" || team.name !== review.name) {
      await reconcileS5TeamButtons();
      await interaction.editReply("This review is no longer active; the team disbanded or its name changed."); return;
    }
    if (decision === "deny" && review.previous_name) {
      upsertTeam(team.id, { name: review.previous_name });
      const role = team.discord_role_id && await interaction.guild.roles.fetch(team.discord_role_id).catch(() => null);
      if (role) await role.setName(`${review.previous_name}${seasonTeam.registration_status !== "enrolled" ? " (TEMP)" : ""}`);
    }
    updateSeasonTeam("s5", team.id, {
      name_status: decision === "validate" ? seasonTeam.registration_status === "enrolled" ? "blue" : "green"
        : seasonTeam.registration_status === "enrolled" ? "blue" : "red",
      ...(decision === "validate" && seasonTeam.registration_status === "enrolled" ? { teams_approved_name: team.name } : {})
    });
    saveState({ ...loadState(), s5_name_reviews: loadState().s5_name_reviews.map((entry) => entry.id === reviewId ? { ...entry, status: decision, reviewed_by: interaction.user.id, reviewed_by_display: userDisplayName(interaction), reviewed_at: new Date().toISOString(), presentation_version: null } : entry) });
    await flushDataStore();
    const warning = await syncS5ApplicationsWarning();
    const decidedReview = loadState().s5_name_reviews.find((entry) => entry.id === reviewId);
    await interaction.message.edit(await s5NameReviewMessage(decidedReview));
    await interaction.editReply(`Team name ${decision === "validate" ? "validated" : "denied"}.${warning}`);
    return;
  }
  const application = s5Application(interaction.channelId);
  if (!application || (application.status !== "open" && !(action === "close" && application.status === "submitted"))) {
    await interaction.reply({ content: "This application is no longer open.", flags: MessageFlags.Ephemeral }); return;
  }
  if (application.owner_id !== interaction.user.id && !(action === "close" && isApplicationStaff(interaction))) {
    await interaction.reply({ content: "Only the applicant can use this button.", flags: MessageFlags.Ephemeral }); return;
  }
  await ensureEphemeralDeferred(interaction);
  await s5ApplicationMutex.run(interaction.channelId, async () => {
    const current = s5Application(interaction.channelId);
    if (action === "close" && current && ["open", "submitted"].includes(current.status)) {
      return handleApplicationCancelButton(adaptQueuedInteraction(interaction));
    }
    if (!current || current.status !== "open") throw new Error("This application is no longer open.");
    if (action === "back") {
      if (current.step <= 1) throw new Error("You are already at the first step.");
      const updated = updateS5Application(interaction.channelId, { step: current.step - 1 });
      await sendS5ApplicationStep(interaction.channel, updated);
      await interaction.editReply(`Returned to step ${updated.step}.`);
    } else if (action === "skip") {
      if (current.step !== 3) throw new Error("Skip is only available for the hex step.");
      if (!current.brick_hex) throw new Error("This BrickColor has no stored hex; enter a hex colour instead.");
      const updated = updateS5Application(interaction.channelId, { hex_color: normaliseS5Hex(current.brick_hex), step: 4 });
      await recordS5ApplicationStep(interaction.channel, current, updated, true);
      await sendS5ApplicationStep(interaction.channel, updated);
      await interaction.editReply("Using the BrickColor hex.");
    } else if (action === "submit") await s5ApplicationMutex.run("submit", () => submitS5Application(interaction, current));
  });
}

async function reconcileMemberBoost(member) {
  if (!member || member.user?.bot || member.guild?.id !== config.discord.guildId) return;
  await boostHistoryMutex.run("boosts", async () => {
    const state = loadState();
    const previous = state.boost_history[member.id] || { periods: [], last_reported_weeks: 0 };
    const premiumSince = member.premiumSince || (member.premiumSinceTimestamp ? new Date(member.premiumSinceTimestamp) : null);
    if (!premiumSince && previous.periods.length === 0) return;
    const result = reconcileBoostRecord(previous, premiumSince);
    const weeksChanged = result.weeks > Number(previous.last_reported_weeks || 0);
    if (!result.event && !weeksChanged) return;
    const channel = await fetchTextChannelById(config.channels.boosts, "boost history");
    await channel.send({
      embeds: [new EmbedBuilder().setColor(result.event === "ended" ? 0xfbb304 : 0x38db9e)
        .setTitle(result.event === "started" ? "Server boost started" : result.event === "ended" ? "Server boost ended" : "Boost milestone")
        .setDescription(`<@${member.id}> has boosted AVL for **${result.weeks} total week${result.weeks === 1 ? "" : "s"}** across ${result.record.periods.length} known boost period${result.record.periods.length === 1 ? "" : "s"}.`)],
      allowedMentions: { parse: [] }
    });
    mutateState(latest => ({ ...latest, boost_history: {
      ...latest.boost_history,
      [member.id]: { ...result.record, last_reported_weeks: result.weeks }
    } }));
    await flushDataStore();
  });
}

async function reconcileCurrentBoosts(guild) {
  const members = await fetchConfiguredGuildMembers();
  for (const member of members.values()) {
    if (member.premiumSince) await reconcileMemberBoost(member);
  }
  const currentIds = new Set(members.filter((member) => member.premiumSince).map((member) => member.id));
  for (const userId of Object.keys(loadState().boost_history)) {
    if (currentIds.has(userId)) continue;
    const member = members.get(userId);
    if (member) await reconcileMemberBoost(member);
  }
}

async function syncControlTransactionStatus() {
  const state = loadState();
  const seasonId = loadData().season.id;
  const status = state.transactions_open ? "open" : "closed";
  if (state.control_transaction_status?.season_id === seasonId &&
      state.control_transaction_status?.status === status) return;
  const channel = await fetchTextChannelById(config.channels.controlPanel, "control panel");
  const payload = { embeds: [new EmbedBuilder()
    .setColor(status === "open" ? 0x38db9e : 0xf13a68)
    .setTitle("Transaction status")
    .setDescription(`**Season:** ${seasonId.toUpperCase()}\n**Transactions:** ${status.toUpperCase()}\n**Updated:** <t:${Math.floor(Date.now() / 1000)}:f>`)] };
  const existing = state.control_transaction_status?.message_id &&
    await channel.messages.fetch(state.control_transaction_status.message_id).catch(() => null);
  const message = existing ? await existing.edit(payload) : await channel.send(payload);
  saveState({ ...loadState(), control_transaction_status: { season_id: seasonId, status, message_id: message.id } });
  await flushDataStore();
}

function isUserOnMatchTeams(data, match, interaction) {
  const person = getPersonByDiscordId(data, interaction.user.id);
  const membership = person
    ? getActiveRosterMembership(data, currentSeasonId(data), person.id)
    : null;

  return Boolean(
    membership &&
    [match.team_a_id, match.team_b_id].includes(membership.team_id)
  );
}

function canClaimPosition(interaction, position) {
  if (isCouncilOrAdmin(interaction)) {
    return true;
  }

  if (position === "main_referee" || position === "side_referee") {
    return hasRefereeRole(interaction);
  }

  if (position === "recorder" || position === "streamer") {
    return hasMediaRole(interaction);
  }

  return false;
}

function matchScoreAuthority(source, data, match, existingResult = null) {
  const actorId = source.user?.id || source.author?.id;
  const council = isCouncilMember(source);
  const assignedMain = assignmentDiscordId(data, getAssignment(data, match.id, "main_referee")) || null;
  const legacyMain = existingResult && !Object.hasOwn(existingResult, "scoring_main_referee_id")
    ? verifiedLegacyMain(data, match, existingResult, assignedMain) : null;
  return { actorId, council, assignedMain, existingResult, legacyMain };
}


const CLAIM_OPTION_NAMES = ["position", "position_2", "position_3", "position_4"];

function getClaimPositionsFromInteraction(interaction) {
  return CLAIM_OPTION_NAMES
    .map((name) => interaction.options.getString(name))
    .filter(Boolean)
    .map((value) => normalisePosition(value))
    .filter(Boolean);
}

function getClaimedPositionsForUser(data, matchId, userId) {
  return POSITION_CHOICES.map(([, position]) => position).filter((position) => {
    const assignment = getAssignment(data, matchId, position);
    return assignmentDiscordId(data, assignment) === userId;
  });
}

function formatPositionList(positions) {
  const labels = positions.map((position) => POSITION_LABELS[position]);

  if (labels.length <= 1) {
    return labels[0] || "";
  }

  if (labels.length === 2) {
    return `${labels[0]} and ${labels[1]}`;
  }

  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

function validateClaimRoleSet(positions) {
  const uniquePositions = [...new Set(positions)];
  const hasSideReferee = uniquePositions.includes("side_referee");
  const hasMainReferee = uniquePositions.includes("main_referee");

  if (hasSideReferee && hasMainReferee) {
    return "Side Referee cannot be combined with Main Referee.";
  }

  return null;
}

function hasPostedMatchupScaffold(state, match) {
  return Boolean(
    getTrackedPost(state, "matchup", match.id) && hasTrackedRoundScaffold(state, match)
  );
}

function stageOrderValue(stageType) {
  const order = {
    qualifiers: 1,
    playoffs: 2,
    grand_finals: 3
  };

  return order[normaliseId(stageType)] ?? null;
}

function isLaterRound(candidate, match) {
  const candidateStageOrder = stageOrderValue(candidate.stage_type);
  const matchStageOrder = stageOrderValue(match.stage_type);

  // Exhibition and other auxiliary stages are not part of the competitive
  // round progression, so their commencement must not lock result edits.
  if (candidateStageOrder === null || matchStageOrder === null) {
    return false;
  }

  if (candidateStageOrder !== matchStageOrder) {
    return candidateStageOrder > matchStageOrder;
  }

  return (candidate.round_number || 0) > (match.round_number || 0);
}

function hasLaterRoundCommenced(state, match) {
  return (state.commenced_rounds || []).some(
    (entry) =>
      entry.season_id === match.season_id &&
      isLaterRound(entry, match)
  );
}

function defaultPresenceConfig(season = {}) {
  return {
    status: "online",
    activity_type: "WATCHING",
    activity_text: `${season.league_name || "AVL"} Season ${season.season_roman || season.season_number || ""}`.trim()
  };
}

function isByeMatch(match) {
  return Boolean(
    match?.is_bye ||
      match?.status === "bye" ||
      (!match?.team_b_id && !match?.pending_team_a_label && !match?.pending_team_b_label)
  );
}

function isAllStarsMatch(match) {
  const stage = normaliseId(match?.stage_type || match?.stage).replace(/[\s-]+/g, "_");
  return stage === "all_stars" || stage === "allstars";
}

function getPresenceConfig(season = {}) {
  const defaults = defaultPresenceConfig(season);
  const configured = season.bot_presence && typeof season.bot_presence === "object"
    ? season.bot_presence
    : {};

  return {
    status: PRESENCE_STATUS_CHOICES.some(([, value]) => value === configured.status)
      ? configured.status
      : defaults.status,
    activity_type: ACTIVITY_TYPE_MAP[configured.activity_type]
      ? configured.activity_type
      : defaults.activity_type,
    activity_text: String(configured.activity_text || defaults.activity_text).trim()
  };
}

function normalisePresenceType(value, fallback) {
  const normalised = String(value || "")
    .trim()
    .toUpperCase();

  if (!normalised) {
    return fallback;
  }

  const aliases = {
    PLAY: "PLAYING",
    PLAYING: "PLAYING",
    WATCH: "WATCHING",
    WATCHING: "WATCHING",
    LISTEN: "LISTENING",
    LISTENING: "LISTENING",
    COMPETE: "COMPETING",
    COMPETING: "COMPETING"
  };

  const resolved = aliases[normalised] || normalised;
  return ACTIVITY_TYPE_MAP[resolved] ? resolved : fallback;
}

function normalisePresenceStatus(value, fallback) {
  const normalised = String(value || "")
    .trim()
    .toLowerCase();
  return PRESENCE_STATUS_CHOICES.some(([, candidate]) => candidate === normalised)
    ? normalised
    : fallback;
}

function applyClientPresence(client, season = {}) {
  if (!client?.user) {
    return null;
  }

  const presence = getPresenceConfig(season);
  client.user.setPresence({
    status: presence.status,
    activities: presence.activity_text
      ? [
          {
            name: presence.activity_text,
            type: ACTIVITY_TYPE_MAP[presence.activity_type]
          }
        ]
      : []
  });
  return presence;
}

async function getMatchFromInteraction(interaction) {
  const requestedId = interaction.options.getString("id", true);
  let data = loadData();
  let match = findMatchByReference(data, requestedId);

  if (!match && data.season.id === "s4" && isCouncilMember(interaction)) {
    await ensureSeasonFourQualifierRoundAvailable(2);
    data = loadData();
    match = findMatchByReference(data, requestedId);
  }

  if (!match) {
    throw new Error("No match was found for that ID.");
  }

  return {
    data,
    match
  };
}

function setWinningScoreForMatch(match, setNumber) {
  return String(match?.series_type || "").toUpperCase() === "BO5" && setNumber === 5 ? 15 : 25;
}

function parseSetScore(rawValue, options = {}) {
  const match = /^(\d{1,3})\s*[-:]\s*(\d{1,3})$/.exec(String(rawValue || "").trim());

  if (!match) {
    throw new Error(`Invalid set score "${rawValue}". Use a format like 25-21.`);
  }

  const teamAScore = Number(match[1]);
  const teamBScore = Number(match[2]);

  if (teamAScore === teamBScore) {
    throw new Error(`Set score "${rawValue}" cannot be tied.`);
  }

  validateSetScore(teamAScore, teamBScore, rawValue, options.winningScore || 25);

  return {
    team_a_score: teamAScore,
    team_b_score: teamBScore
  };
}

function validateSetScore(teamAScore, teamBScore, rawValue, winningScore = 25) {
  const winnerScore = Math.max(teamAScore, teamBScore);
  const loserScore = Math.min(teamAScore, teamBScore);
  const margin = winnerScore - loserScore;

  if (loserScore < 0) {
    throw new Error(`Invalid set score "${rawValue}". Scores cannot be negative.`);
  }

  if (winnerScore < winningScore) {
    throw new Error(`Invalid set score "${rawValue}". A set winner must reach at least ${winningScore} points.`);
  }

  if (margin < 2) {
    throw new Error(`Invalid set score "${rawValue}". Sets must be won by at least 2 points.`);
  }

  if (winnerScore === winningScore && loserScore > winningScore - 2) {
    throw new Error(`Invalid set score "${rawValue}". A ${winningScore}-point set must be won by at least 2 points.`);
  }

  if (winnerScore > winningScore && loserScore !== winnerScore - 2) {
    throw new Error(`Invalid set score "${rawValue}". Extended sets must end with a 2-point margin.`);
  }
}

function maxSetsForSeries(seriesType) {
  const match = /^BO(\d+)$/i.exec(String(seriesType || "").trim());
  return match ? Number(match[1]) : 3;
}

function requiredWinsForSeries(seriesType) {
  return Math.floor(maxSetsForSeries(seriesType) / 2) + 1;
}

function parseSetScoresFromInteraction(interaction, options = {}) {
  const sets = [];
  let encounteredBlank = false;
  const maxSets = options.match ? maxSetsForSeries(options.match.series_type) : 5;

  for (let index = 1; index <= 5; index += 1) {
    const existingSet = options.existingSets?.[index - 1];
    const rawValue = interaction.options.getString(`set_${index}`) ||
      (existingSet ? `${existingSet.team_a_score}-${existingSet.team_b_score}` : null);

    if (!rawValue) {
      encounteredBlank = true;
      continue;
    }

    if (index > maxSets) {
      throw new Error(`${options.match.series_type} cannot include Set ${index}.`);
    }

    if (encounteredBlank) {
      throw new Error("Set scores must be entered in order without gaps.");
    }

    sets.push(parseSetScore(rawValue, {
      winningScore: setWinningScoreForMatch(options.match, index)
    }));
  }

  if (sets.length === 0 && !options.allowEmpty) {
    throw new Error("At least one set score is required.");
  }

  return sets;
}

function determineOutcome(match, sets) {
  const maxSets = maxSetsForSeries(match.series_type);
  const winsNeeded = requiredWinsForSeries(match.series_type);

  if (sets.length > maxSets) {
    throw new Error(`${match.series_type} cannot have more than ${maxSets} sets.`);
  }

  let teamASets = 0;
  let teamBSets = 0;

  for (let index = 0; index < sets.length; index += 1) {
    const setScore = sets[index];

    if (setScore.team_a_score > setScore.team_b_score) {
      teamASets += 1;
    } else {
      teamBSets += 1;
    }

    if ((teamASets === winsNeeded || teamBSets === winsNeeded) && index < sets.length - 1) {
      throw new Error(`${match.series_type} cannot include extra sets after a winner is decided.`);
    }
  }

  if (teamASets < winsNeeded && teamBSets < winsNeeded) {
    throw new Error(`${match.series_type} needs ${winsNeeded} set wins to decide a winner.`);
  }

  if (teamASets === teamBSets) {
    throw new Error("The submitted set scores do not produce a winner.");
  }

  return {
    team_a_sets: teamASets,
    team_b_sets: teamBSets,
    winner_team_id: teamASets > teamBSets ? match.team_a_id : match.team_b_id,
    loser_team_id: teamASets > teamBSets ? match.team_b_id : match.team_a_id
  };
}

function parseUserIdList(rawValue) {
  const value = String(rawValue || "").trim();

  if (!value || /^(none|n\/a|null|clear)$/i.test(value)) {
    return [];
  }

  const ids = new Set();
  const mentionMatches = value.match(/<@!?(\d+)>/g) || [];

  for (const mention of mentionMatches) {
    const idMatch = mention.match(/\d+/);

    if (idMatch) {
      ids.add(idMatch[0]);
    }
  }

  const tokenMatches = value.match(/\b\d{17,20}\b/g) || [];

  for (const token of tokenMatches) {
    ids.add(token);
  }

  return [...ids];
}

async function memberHasRole(interaction, userId, roleId) {
  if (!roleId || !interaction.guild) {
    return false;
  }

  try {
    const member = await interaction.guild.members.fetch(userId);
    return member.roles.cache.has(roleId);
  } catch {
    return false;
  }
}

function validateResultPeople(resultPayload) {
  if (resultPayload.staff.side_referees.length > 1) {
    throw new Error("You can list only one Side Referee.");
  }

  validateMvpSelections(resultPayload.wmvp_user_ids, "WMVP");
  validateMvpSelections(resultPayload.lmvp_user_ids, "LMVP");
}

function validateMvpSelections(userIds, label) {
  const ids = Array.isArray(userIds) ? userIds.filter(Boolean) : [];

  if (ids.length > 2) {
    throw new Error(`You can list up to two ${label}s.`);
  }

  if (new Set(ids).size !== ids.length) {
    throw new Error(`${label} entries must be unique.`);
  }
}

function displayNameFromUser(user, member = null) {
  const displayName =
    member?.displayName ||
    user?.globalName ||
    user?.username;
  const usernameMatch = /\(@([^)]+)\)\s*$/.exec(String(displayName || ""));

  if (usernameMatch) {
    return usernameMatch[1].trim() || user?.username || "AVL Staff";
  }

  return String(displayName || "").trim() || user?.username || "AVL Staff";
}

function userDisplayName(interaction) {
  return displayNameFromUser(interaction.user, interaction.member);
}

function getOptionUser(interaction, optionName) {
  try {
    return interaction.options.getUser(optionName);
  } catch {
    return null;
  }
}

function getOptionString(interaction, optionName) {
  try {
    return interaction.options.getString(optionName);
  } catch {
    return null;
  }
}

function getResultUserIdsOption(interaction, optionName) {
  const rawValue = getOptionString(interaction, optionName);

  if (rawValue !== null) {
    const ids = parseUserIdList(rawValue);

    if (ids.length > 1) {
      throw new Error(`${optionName} accepts only one user mention or Discord ID.`);
    }

    if (ids.length === 0 && !/^(none|n\/a|null|clear)$/i.test(String(rawValue).trim())) {
      throw new Error(`${optionName} must be a user mention or Discord ID.`);
    }

    return ids;
  }

  const user = getOptionUser(interaction, optionName);
  return user ? [user.id] : null;
}

function getResultUserIdOption(interaction, optionName, existingUserId = null) {
  const ids = getResultUserIdsOption(interaction, optionName);

  if (ids === null) {
    return existingUserId;
  }

  return ids[0] || null;
}

function optionUserDisplayName(interaction, optionName, user) {
  let member = null;

  try {
    member = interaction.options.getMember(optionName);
  } catch {
    member = null;
  }

  return displayNameFromUser(user, member);
}

function normaliseUserIds(ids) {
  return ids.filter(Boolean).map((id) => String(id));
}

function existingMvpIds(existingResult, pluralKey, singleKey) {
  const pluralIds = Array.isArray(existingResult?.[pluralKey])
    ? existingResult[pluralKey]
    : [];

  return normaliseUserIds(
    pluralIds.length > 0 ? pluralIds : [existingResult?.[singleKey]]
  );
}

function buildMvpIdsFromInteraction(
  interaction,
  primaryOption,
  secondaryOption,
  existingResult,
  pluralKey,
  singleKey
) {
  const primaryIds = getResultUserIdsOption(interaction, primaryOption);
  const secondaryIds = getResultUserIdsOption(interaction, secondaryOption);
  const existingIds = existingMvpIds(existingResult, pluralKey, singleKey);

  if (!existingResult) {
    return normaliseUserIds([primaryIds?.[0], secondaryIds?.[0]]);
  }

  if (primaryIds !== null) {
    return normaliseUserIds([primaryIds[0], secondaryIds?.[0]]);
  }

  if (secondaryIds !== null) {
    return normaliseUserIds([existingIds[0], secondaryIds[0]]);
  }

  return existingIds;
}

function buildResultPayloadFromInteraction(match, interaction, existingResult = null) {
  const providedSets = parseSetScoresFromInteraction(interaction, {
    match,
    existingSets: existingResult?.sets,
    allowEmpty: Boolean(existingResult)
  });
  const sets = providedSets.length > 0 ? providedSets : existingResult?.sets || [];

  if (sets.length === 0) {
    throw new Error("No set scores are available for this result.");
  }

  const outcome = determineOutcome(match, sets);
  const quote =
    getOptionString(interaction, "quote") ||
    getOptionString(interaction, "description") ||
    existingResult?.quote ||
    existingResult?.description ||
    null;
  const quoterUser = getOptionUser(interaction, "quoter");
  const sideRefereeIds = getResultUserIdsOption(interaction, "side_referee");
  const wmvpUserIds = buildMvpIdsFromInteraction(
    interaction,
    "wmvp",
    "wmvp_2",
    existingResult,
    "wmvp_user_ids",
    "wmvp_user_id"
  );
  const lmvpUserIds = buildMvpIdsFromInteraction(
    interaction,
    "lmvp",
    "lmvp_2",
    existingResult,
    "lmvp_user_ids",
    "lmvp_user_id"
  );

  if (!quote) {
    throw new Error("A quote is required.");
  }

  if (!existingResult && (wmvpUserIds.length === 0 || lmvpUserIds.length === 0)) {
    throw new Error("WMVP and LMVP are required.");
  }

  const submittedByUserId = existingResult
    ? quoterUser?.id || existingResult.submitted_by_user_id || null
    : quoterUser?.id || interaction.user.id;
  const submittedByDisplay = existingResult
    ? quoterUser
      ? optionUserDisplayName(interaction, "quoter", quoterUser)
      : existingResult.submitted_by_display || "AVL Staff"
    : quoterUser
      ? optionUserDisplayName(interaction, "quoter", quoterUser)
      : userDisplayName(interaction);

  const staff = {
    main_referee: getResultUserIdOption(
      interaction,
      "main_referee",
      existingResult?.staff?.main_referee || null
    ),
    side_referees:
      sideRefereeIds !== null
        ? sideRefereeIds
        : existingResult?.staff?.side_referees || [],
    recorder: getResultUserIdOption(
      interaction,
      "recorder",
      existingResult?.staff?.recorder || null
    ),
    streamer: getResultUserIdOption(
      interaction,
      "streamer",
      existingResult?.staff?.streamer || null
    )
  };

  if (!staff.main_referee) {
    throw new Error("A main referee is required.");
  }

  return {
    quote,
    submitted_at: existingResult?.submitted_at || new Date().toISOString(),
    submitted_by_user_id: submittedByUserId,
    submitted_by_display: submittedByDisplay,
    last_edited_by_user_id: interaction.user.id,
    sets,
    wmvp_user_ids: wmvpUserIds,
    lmvp_user_ids: lmvpUserIds,
    staff,
    ...outcome
  };
}

function validatedExternalUrl(rawValue, label, validator) {
  const value = String(rawValue || "").trim();
  let parsed;

  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid URL.`);
  }

  if (parsed.protocol !== "https:" || !validator(parsed)) {
    throw new Error(`${label} is not an accepted link.`);
  }

  return value;
}

function validatedYoutubeUrl(rawValue) {
  const value = validatedExternalUrl(rawValue, "VOD link", (url) => {
    const host = url.hostname.toLowerCase();
    return (
      host === "youtu.be" ||
      host === "youtube.com" ||
      host.endsWith(".youtube.com") ||
      host === "youtube-nocookie.com" ||
      host.endsWith(".youtube-nocookie.com")
    );
  });
  const url = new URL(value);

  if (url.hostname.toLowerCase() !== "youtu.be") {
    return value;
  }

  const videoId = url.pathname.split("/").filter(Boolean)[0];

  if (!videoId) {
    throw new Error("VOD link must identify a YouTube video.");
  }

  const canonical = new URL("https://www.youtube.com/watch");
  canonical.searchParams.set("v", videoId);
  return canonical.toString();
}

function validatedStatsUrl(rawValue) {
  return validatedExternalUrl(
    rawValue,
    "Stats link",
    (url) =>
      url.hostname.toLowerCase() === "docs.google.com" &&
      url.pathname.startsWith("/spreadsheets/")
  );
}

function buildAutocompleteChoices(options = {}) {
  return selectableMatchChoices(loadData(), options);
}

function selectableMatchChoices(data, options = {}) {
  return data.matches
    .filter(
      (match) =>
        match.season_id === data.season.id &&
        (options.includeAllStars === true || !isAllStarsMatch(match))
    )
    .map((match) => {
    const teamA = getTeamById(data, match.team_a_id);
    const teamB = getTeamById(data, match.team_b_id);
    const teamAName = teamA?.name || match.pending_team_a_label || null;
    const teamBName = teamB?.name || match.pending_team_b_label || null;

    return {
      name:
        teamAName && isByeMatch(match)
          ? `${match.reference_id || match.id} - ${teamAName} bye round`
          : teamAName && teamBName
          ? `${match.reference_id || match.id} - ${teamAName} vs ${teamBName}`
          : match.reference_id || match.id,
      value: match.reference_id || match.id
    };
  });
}

function buildTeamAutocompleteChoices() {
  const data = loadData();
  const seasonId = currentSeasonId(data);

  return activeSeasonTeamRecords(data, seasonId).map(({ team }) => ({
    name: team.name,
    value: team.id
  }));
}

async function buildBrickAutocompleteChoices(focused) {
  if (!isPostgresBackendEnabled()) {
    return [];
  }

  try {
    return (await searchBrickColors(focused))
      .slice(0, 25)
      .map((brickColor) => ({
        name: `${brickColor.name} (${brickColor.brickColor})`,
        value: String(brickColor.brickColor)
      }));
  } catch {
    return [];
  }
}

async function handleAvlCaptainsCommand(interaction) {
  await ensureEphemeralDeferred(interaction);
  if (!isCouncilMember(interaction)) {
    await interaction.editReply("Only Council can publish the captain list.");
    return;
  }
  const payload = captainsListPayload(loadData());
  if (!payload) {
    await interaction.editReply("There are no enrolled teams in the current season yet.");
    return;
  }
  const channel = await fetchBotChannel("formatting");
  if (!callerCanAccess(interaction, channel, true)) {
    await interaction.editReply("You need permission to post in the formatting channel to publish the captain list.");
    return;
  }
  const message = await channel.send(payload);
  await interaction.editReply(`Posted the team Captains in <#${message.channelId}>.`);
}

async function registerCommands(client) {
  const applicationId = config.discord.applicationId || client.application?.id;

  if (!applicationId) {
    throw new Error("Missing Discord application ID.");
  }

  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const body = createCommands().map((command) => command.toJSON());

  if (config.discord.guildId) {
    await rest.put(
      Routes.applicationGuildCommands(applicationId, config.discord.guildId),
      { body }
    );
    await rest.put(Routes.applicationCommands(applicationId), { body: [] });
    console.log(`Registered ${body.length} guild commands.`);
    return;
  }

  await rest.put(Routes.applicationCommands(applicationId), { body });
  console.log(`Registered ${body.length} global commands.`);
}

function findTrackedPostByKeys(state, uniqueKeys, record) {
  return (
    state.posts.find((post) => uniqueKeys.every((key) => post[key] === record[key])) || null
  );
}

async function upsertTrackedWebhookPost({
  kind,
  matchId = null,
  uniqueKeys = ["kind", "match_id"],
  webhookKind,
  content,
  extra = {},
  components,
  files,
  allowedMentions: messageAllowedMentions,
  verifyExisting = false,
  throttleMs = 0
}) {
  const data = loadData();
  const lookupRecord = {
    kind,
    match_id: matchId,
    ...extra
  };
  const existing = findTrackedPostByKeys(data.state, uniqueKeys, lookupRecord);
  const payloadSignature = createMessagePayloadSignature({ content, components, files });
  const attachmentSignature = createMessageAttachmentSignature(files);

  if (existing?.message_id) {
    if (existing.payload_signature === payloadSignature) {
      if (!verifyExisting) {
        return existing;
      }

      try {
        await getWebhookClient(existing.webhook_kind || webhookKind)
          .fetchMessage(existing.message_id);
        return existing;
      } catch (error) {
        const isUnknownMessage =
          error?.code === 10008 ||
          String(error?.message || "").toLowerCase().includes("unknown message");

        if (!isUnknownMessage) {
          throw error;
        }
      }
    }

    try {
      const attachmentsChanged = existing.attachment_signature !== attachmentSignature;
      const payload = createPayload(content, {
        components,
        ...(messageAllowedMentions ? { allowedMentions: messageAllowedMentions } : {}),
        ...(attachmentsChanged ? { attachments: [], files } : {})
      });
      const edited = await editWebhookMessage(
        existing.webhook_kind || webhookKind,
        existing.message_id,
        payload
      );
      const record = buildWebhookRecord({
        kind,
        matchId,
        webhookKind: existing.webhook_kind || webhookKind,
        message: edited,
        extra: {
          ...extra,
          attachment_signature: attachmentSignature,
          payload_signature: payloadSignature
        }
      });

      upsertStatePost(record, uniqueKeys);
      return record;
    } catch (error) {
      const isUnknownMessage =
        error?.code === 10008 ||
        String(error?.message || "").toLowerCase().includes("unknown message");

      if (!isUnknownMessage) {
        throw error;
      }
    }
  }

  const payload = createPayload(content, {
    components,
    files,
    ...(messageAllowedMentions ? { allowedMentions: messageAllowedMentions } : {})
  });
  const created = await sendWebhookMessage(webhookKind, payload, {
    throttleMs
  });
  const record = buildWebhookRecord({
    kind,
    matchId,
    webhookKind,
    message: created,
    extra: {
      ...extra,
      attachment_signature: attachmentSignature,
      payload_signature: payloadSignature
    }
  });

  upsertStatePost(record, uniqueKeys);
  return record;
}

async function upsertTrackedBotPost({
  kind,
  matchId = null,
  uniqueKeys = ["kind", "match_id", "webhook_kind"],
  channelKind,
  channelId = null,
  content,
  extra = {},
  components,
  files,
  flags,
  reply,
  allowedMentions: messageAllowedMentions
}) {
  const data = loadData();
  const lookupRecord = {
    kind,
    match_id: matchId,
    webhook_kind: null,
    ...extra
  };
  const existing = findTrackedPostByKeys(data.state, uniqueKeys, lookupRecord);
  const payloadSignature = createMessagePayloadSignature({ content, components, files });
  const attachmentSignature = createMessageAttachmentSignature(files);

  if (existing?.message_id && existing.channel_id) {
    if (existing.payload_signature === payloadSignature) {
      return existing;
    }

    try {
      const attachmentsChanged = existing.attachment_signature !== attachmentSignature;
      const payload = createPayload(content, {
        components,
        ...(flags ? { flags } : {}),
        ...(messageAllowedMentions ? { allowedMentions: messageAllowedMentions } : {}),
        ...(attachmentsChanged ? { attachments: [], files } : {})
      });

      if (flags === MessageFlags.IsComponentsV2) {
        payload.content = null;
        payload.embeds = [];
      }
      const edited = await editBotChannelMessage(existing.channel_id, existing.message_id, payload);
      const record = {
        kind,
        match_id: matchId,
        webhook_kind: null,
        message_id: edited.id,
        channel_id: edited.channelId || existing.channel_id,
        guild_id: edited.guildId || config.discord.guildId || null,
        attachment_signature: attachmentSignature,
        payload_signature: payloadSignature,
        ...extra
      };

      upsertStatePost(record, uniqueKeys);
      return record;
    } catch (error) {
      const isUnknownMessage =
        error?.code === 10008 ||
        String(error?.message || "").toLowerCase().includes("unknown message");

      if (!isUnknownMessage) {
        throw error;
      }
    }
  }

  const payload = createPayload(content, {
    components,
    files,
    ...(flags ? { flags } : {}),
    ...(reply ? { reply } : {}),
    ...(messageAllowedMentions ? { allowedMentions: messageAllowedMentions } : {})
  });

  if (flags === MessageFlags.IsComponentsV2) {
    payload.content = null;
    payload.embeds = [];
  }
  const created = channelId
    ? await sendBotChannelMessageById(channelId, payload, `${kind} channel`)
    : await sendBotChannelMessage(channelKind, payload);
  const record = {
    kind,
    match_id: matchId,
    webhook_kind: null,
    message_id: created.id,
    channel_id: created.channelId || channelId || channelIdForKind(channelKind),
    guild_id: created.guildId || config.discord.guildId || null,
    attachment_signature: attachmentSignature,
    payload_signature: payloadSignature,
    ...extra
  };

  upsertStatePost(record, uniqueKeys);
  return record;
}

async function postUntrackedMessage(kind, content, options = {}) {
  return sendWebhookMessage(
    kind,
    createPayload(content, {
      components: options.components,
      files: options.files
    }),
    {
      throttleMs: options.throttleMs || 0
    }
  );
}

async function postPreviewMessage(kind, content, options = {}) {
  return sendWebhookMessage(
    kind,
    createPayload(content, {
      files: options.files,
      poll: options.poll,
      allowedMentions: {
        parse: []
      }
    })
  );
}

const SEASON_IV_ASSET_PATHS = {
  banner: "assets/season-iv/AVL_S4_BANNER.png",
  icon: "assets/season-iv/AVLS4_ICON.png",
  roundHeaders: {
    qualifiers: {
      "1": "assets/season-iv/AVL_S4_Q_R1.png",
      "2": "assets/season-iv/AVL_S4_Q_R2.png",
      "3": "assets/season-iv/AVL_S4_Q_R3.png"
    },
    playoffs: {
      "1": "assets/season-iv/AVL_S4_P_R1.png",
      "2": "assets/season-iv/AVL_S4_P_R2.png",
      "3": "assets/season-iv/AVL_S4_P_R3.png",
      bracket_reset: "assets/season-iv/AVL_S4_P_BR.png"
    },
    grand_finals: {
      "1": "assets/season-iv/AVL_S4_P_GF.png",
      "2": "assets/season-iv/AVL_S4_P_BR.png",
      bracket_reset: "assets/season-iv/AVL_S4_P_BR.png"
    }
  }
};

function resolveAssetPath(relativePath) {
  if (!relativePath) {
    return null;
  }

  return path.isAbsolute(relativePath)
    ? relativePath
    : path.join(config.rootDir, relativePath);
}

function getRoundHeaderAsset(match, season) {
  const roundHeaders = season.round_header_images || {};
  const stageHeaders = roundHeaders[match.stage_type] || {};
  const roundKey = String(match.round_number || 1);
  const fallbackHeaderPath = season.id === "s4"
    ? SEASON_IV_ASSET_PATHS.roundHeaders?.[match.stage_type]?.[roundKey] || null
    : null;
  const header = stageHeaders[roundKey] || (fallbackHeaderPath ? { path: fallbackHeaderPath } : null);
  const relativePath = header?.path ? String(header.path).trim() :
    season.id === "s5" && match.stage_type === "qualifiers" && roundKey === "4" ? season.banner_image?.path : null;

  return resolveAssetPath(relativePath);
}

async function upsertRoundHeaderPost(channelKind, sampleMatch, options = {}) {
  const { season } = loadData();
  const assetPath = getRoundHeaderAsset(sampleMatch, season);

  if (!assetPath) {
    return null;
  }

  return upsertTrackedWebhookPost({
    kind: "round_header",
    uniqueKeys: ["kind", "season_id", "stage_type", "round_number", "webhook_kind"],
    webhookKind: channelKind,
    content: "",
    files: [assetPath],
    throttleMs: channelKind === "matchups"
      ? 0
      : options.throttleMs ?? season.public_post_gap_ms,
    extra: roundExtra(sampleMatch, {
      webhook_kind: channelKind
    })
  });
}

async function upsertRoundHeaders(sampleMatch, roundMatches = [], options = {}) {
  for (const configuredKind of ROUND_HEADER_CHANNELS) {
    const kind = configuredKind === "transactions" && transactionsPermanentlyClosed()
      ? "customTransactions"
      : configuredKind;
    await upsertRoundHeaderPost(kind, sampleMatch, options);

    if (configuredKind === "pickems") {
      scheduleRoundPickems(roundMatches.length > 0 ? roundMatches : [sampleMatch]);
    } else if (configuredKind === "transactions") {
      await openTransactionsAfterRoundHeader(sampleMatch);
    }
  }
}

function roundCommencementRecord(match) {
  return {
    season_id: match.season_id,
    stage_type: normaliseId(match.stage_type),
    round_number: Number(match.round_number)
  };
}

function isRoundCommenced(state, match) {
  const target = roundCommencementRecord(match);

  return (state?.commenced_rounds || []).some(
    (entry) =>
      entry.season_id === target.season_id &&
      normaliseId(entry.stage_type) === target.stage_type &&
      Number(entry.round_number) === target.round_number
  );
}

function markRoundCommenced(match, commencedAt = new Date().toISOString()) {
  const target = roundCommencementRecord(match);

  mutateState((state) => {
    if (isRoundCommenced(state, match)) {
      return state;
    }

    return {
      ...state,
      commenced_rounds: [
        ...(state.commenced_rounds || []),
        { ...target, commenced_at: commencedAt }
      ]
    };
  });
  completeRoundReleaseReminder(roundCommencementRecord(match));
}

async function migrateLegacyRoundCommencements() {
  const data = loadData();
  const legacyRounds = new Map();

  for (const post of data.state.posts || []) {
    if (
      post.kind !== "round_header" ||
      post.webhook_kind !== "matchups" ||
      !post.season_id ||
      !post.stage_type ||
      !Number.isInteger(Number(post.round_number))
    ) {
      continue;
    }

    const key = `${post.season_id}:${normaliseId(post.stage_type)}:${post.round_number}`;
    legacyRounds.set(key, {
      season_id: post.season_id,
      stage_type: normaliseId(post.stage_type),
      round_number: Number(post.round_number),
      commenced_at: post.updated_at || post.created_at || new Date().toISOString()
    });
  }

  const known = new Set(
    (data.state.commenced_rounds || []).map(
      (entry) => `${entry.season_id}:${normaliseId(entry.stage_type)}:${entry.round_number}`
    )
  );
  const additions = [...legacyRounds].filter(([key]) => !known.has(key)).map(([, entry]) => entry);

  if (additions.length > 0) {
    mutateState((state) => ({
      ...state,
      commenced_rounds: [...(state.commenced_rounds || []), ...additions]
    }));
    await flushDataStore();
  }
}

function roundMutationMode(state, match, councilAuthorized) {
  if (isRoundCommenced(state, match)) {
    return "public";
  }

  return councilAuthorized ? "silent" : "denied";
}

function silentlyPreparingRound(state, match, interaction) {
  return roundMutationMode(state, match, isCouncilOrAdmin(interaction)) === "silent";
}

function pickemPollEmoji(team) {
  const customEmoji = /^<a?:([^:]+):(\d+)>$/.exec(String(team?.emoji || "").trim());

  if (customEmoji) {
    return { name: customEmoji[1], id: customEmoji[2] };
  }

  return team?.emoji ? { name: team.emoji } : undefined;
}

function pickemPollPayload(data, match, deadlineTimestamp, now = new Date()) {
  const teamA = getTeamById(data, match.team_a_id);
  const teamB = getTeamById(data, match.team_b_id);

  if (!teamA || !teamB) {
    throw new Error(`Missing pick'em teams for ${match.id}.`);
  }

  const remainingHours = (deadlineTimestamp * 1000 - now.getTime()) / (60 * 60 * 1000);
  const duration = Math.min(32 * 24, Math.max(1, Math.ceil(remainingHours)));

  return {
    question: { text: "Who's winning?" },
    answers: [teamA, teamB].map((team) => ({
      text: team.name,
      emoji: pickemPollEmoji(team)
    })),
    duration,
    allowMultiselect: false
  };
}

function findPickemPoll(state, matchId) {
  return getTrackedPost(
    state,
    (post) =>
      post.kind === "pickem_poll" &&
      post.match_id === matchId
  );
}

function pickemReleaseSchedule(matches, now = new Date()) {
  const firstReleaseAt = now.getTime() + PICKEM_POST_GAP_MS;

  return matches.map((match, index) => ({
    match,
    scheduledAt: new Date(firstReleaseAt + index * PICKEM_POST_GAP_MS)
  }));
}

function scheduleRoundPickems(matches, now = new Date()) {
  const data = loadData();
  const state = loadState();
  const eligibleMatches = matches
    .filter(
      (match) =>
        match.season_id === data.season.id &&
        !isByeMatch(match) &&
        match.team_a_id &&
        match.team_b_id &&
        match.start_timestamp &&
        match.status !== "completed" &&
        match.start_timestamp * 1000 > now.getTime()
    )
    .sort(compareDisplayOrder);
  // This queue is paced only from its own round header. Webhook cooldowns and
  // unrelated background jobs must not move Pick'em release times.
  let changed = false;

  for (const { match, scheduledAt } of pickemReleaseSchedule(eligibleMatches, now)) {
    ensureRescheduleDeadline(match);

    if (
      findPickemPoll(state, match.id) ||
      state.pending_pickems.some((entry) => entry.match_id === match.id)
    ) {
      continue;
    }

    state.pending_pickems.push({
      match_id: match.id,
      scheduled_at: scheduledAt.toISOString(),
      created_at: now.toISOString()
    });
    changed = true;
  }

  if (changed) {
    saveState(state);
    schedulePickemQueue();
  }

  return state.pending_pickems;
}

function scheduleReleasedPickems(now = new Date()) {
  const data = loadData();
  const releasedRoundKeys = new Set(
    data.state.posts
      .filter(
        (post) =>
          post.kind === "round_header" &&
          post.webhook_kind === "pickems" &&
          post.season_id === data.season.id
      )
      .map((post) => `${post.stage_type}:${post.round_number}`)
  );
  const matchesByRound = new Map();

  for (const match of data.matches) {
    const roundKey = `${match.stage_type}:${match.round_number}`;

    if (
      match.season_id !== data.season.id ||
      !releasedRoundKeys.has(roundKey) ||
      !getTrackedPost(data.state, "matchup", match.id)
    ) {
      continue;
    }

    if (!matchesByRound.has(roundKey)) {
      matchesByRound.set(roundKey, []);
    }

    matchesByRound.get(roundKey).push(match);
  }

  for (const matches of matchesByRound.values()) {
    scheduleRoundPickems(matches, now);
  }
}

async function upsertPickemScheduleMessages(match) {
  const data = loadData();
  const gfx = storedPickemGfx(data, match.id);
  const announcementPayload = pickemAnnouncementPayload(data, match, { gfx });

  if (gfx?.url || (gfx?.archive_channel_id && gfx?.archive_message_id)) {
    announcementPayload.files = [await resolvePickemGfxFile(gfx)];
  }
  const announcement = await upsertTrackedBotPost({
    kind: "pickem_announcement",
    matchId: match.id,
    channelKind: "pickems",
    content: announcementPayload.content,
    allowedMentions: announcementPayload.allowedMentions,
    ...(announcementPayload.files ? { files: announcementPayload.files } : {}),
    extra: {
      scheduled_start_timestamp: match.start_timestamp,
      ...(gfx ? { pickem_gfx: gfx } : {})
    }
  });
  const closeNotice = await upsertTrackedBotPost({
    kind: "pickem_close_notice",
    matchId: match.id,
    channelKind: "pickems",
    content: renderPickemCloseNotice(match),
    allowedMentions: { parse: [] },
    extra: {
      scheduled_start_timestamp: match.start_timestamp
    }
  });

  return { announcement, closeNotice };
}

function storedPickemGfx(data, matchId) {
  return getTrackedPost(data.state, "pickem_gfx_draft", matchId)?.pickem_gfx ||
    getTrackedPost(data.state, "pickem_announcement", matchId)?.pickem_gfx ||
    null;
}

function archivedPickemGfxAttachment(message, gfx) {
  const attachments = message?.attachments;
  const values = Array.isArray(attachments)
    ? attachments
    : [...(attachments?.values?.() || [])];

  if (gfx?.archive_attachment_id) {
    const exact =
      (typeof attachments?.get === "function" && attachments.get(gfx.archive_attachment_id)) ||
      values.find((attachment) => String(attachment.id) === String(gfx.archive_attachment_id));

    if (exact) {
      return exact;
    }
  }

  if (gfx?.filename) {
    const named = values.find((attachment) => attachment.name === gfx.filename);

    if (named) {
      return named;
    }
  }

  return values.find((attachment) => String(attachment.contentType || "").startsWith("image/")) ||
    values[0] ||
    null;
}

async function resolveArchivedPickemGfx(gfx, options = {}) {
  if (!gfx) {
    return null;
  }

  const client = options.client || activeClient;

  if (!gfx.archive_channel_id || !gfx.archive_message_id) {
    return gfx.url ? gfx : null;
  }

  if (!client) {
    throw new Error("Discord client is not ready to resolve the archived Pick'em GFX.");
  }

  const channel = await fetchTextChannelById(
    gfx.archive_channel_id,
    "Pick'em GFX archive channel",
    client
  );
  const message = await channel.messages.fetch(gfx.archive_message_id);
  const attachment = archivedPickemGfxAttachment(message, gfx);

  if (!attachment?.url) {
    throw new Error("The archived Pick'em GFX message no longer contains its image attachment.");
  }

  return {
    ...gfx,
    url: attachment.url,
    archive_url: attachment.url,
    filename: attachment.name || gfx.filename || "pickems-gfx",
    contentType: attachment.contentType || gfx.contentType || null,
    description: attachment.description || gfx.description || gfx.alt_text || null,
    archive_attachment_id: attachment.id || gfx.archive_attachment_id || null
  };
}

async function resolvePickemGfxFile(gfx, options = {}) {
  const resolved = await resolveArchivedPickemGfx(gfx, options);

  if (!resolved?.url) {
    return null;
  }

  const response = options.fetchFn
    ? await options.fetchFn(resolved.url)
    : await publicRead(resolved.url, { maxBytes: 25 * 1024 * 1024, accept: "image/*" })
      .then(({ body, headers }) => new Response(body, { headers }));
  const contentType = String(response?.headers?.get?.("content-type") || "").toLowerCase();

  if (!response?.ok) {
    throw new Error(
      `Could not fetch the archived Pick'em GFX (HTTP ${response?.status || "unknown"}).`
    );
  }

  if (!contentType.startsWith("image/")) {
    throw new Error(
      `The archived Pick'em GFX did not return an image (received ${contentType || "no content type"}).`
    );
  }

  const bytes = Buffer.from(await response.arrayBuffer());

  if (bytes.length === 0) {
    throw new Error("The archived Pick'em GFX returned an empty image response.");
  }

  return {
    attachment: bytes,
    name: resolved.filename || "pickems-gfx",
    description: resolved.alt_text || resolved.description || "Pick'em matchup graphic"
  };
}

function pickemAnnouncementPayload(data, match, options = {}) {
  const gfx = options.gfx === undefined ? storedPickemGfx(data, match.id) : options.gfx;
  const renderData = gfx ? dataWithPickemGfx(data, match.id, gfx) : data;

  return createPayload(renderPickemAnnouncement(renderData, match), {
    allowedMentions: options.allowedMentions || { parse: ["everyone"] },
    ...(gfx?.url ? { files: [pickemGfxFile(gfx, gfx.alt_text)] } : {})
  });
}

function savePickemVoteSnapshot(matchId, nextSnapshot) {
  const state = loadState();
  state.pickem_votes[matchId] = {
    ...(state.pickem_votes[matchId] || {}),
    ...nextSnapshot,
    updated_at: new Date().toISOString()
  };
  saveState(state);
  return state.pickem_votes[matchId];
}

async function postPickemBundle(entry) {
  const data = loadData();
  const match = data.matches.find(
    (item) => item.id === entry.match_id && item.season_id === data.season.id
  );

  if (
    !match ||
    isByeMatch(match) ||
    !match.team_a_id ||
    !match.team_b_id ||
    !match.start_timestamp ||
    match.start_timestamp * 1000 <= Date.now() ||
    match.status === "completed"
  ) {
    return null;
  }

  ensureRescheduleDeadline(match);
  const dataWithDeadline = loadData();
  const latestMatch = dataWithDeadline.matches.find((item) => item.id === match.id) || match;
  const pollCloseTimestamp = latestMatch.start_timestamp;
  // Native poll duration cannot be extended; the durable close job remains the exact authority.
  const nativePollSafetyTimestamp = nativePickemSafetyDeadline(latestMatch);
  const gfxDraft = storedPickemGfx(dataWithDeadline, match.id);
  const announcementPayload = pickemAnnouncementPayload(dataWithDeadline, latestMatch, {
    gfx: gfxDraft
  });

  if (gfxDraft?.url) {
    announcementPayload.files = [await resolvePickemGfxFile(gfxDraft)];
  }
  const announcement = await upsertTrackedBotPost({
    kind: "pickem_announcement",
    matchId: match.id,
    channelKind: "pickems",
    content: announcementPayload.content,
    allowedMentions: announcementPayload.allowedMentions,
    ...(announcementPayload.files ? { files: announcementPayload.files } : {}),
    extra: {
      scheduled_start_timestamp: latestMatch.start_timestamp,
      ...(gfxDraft ? { pickem_gfx: gfxDraft } : {})
    }
  });
  let pollPost = findPickemPoll(loadState(), match.id);

  if (!pollPost) {
    const message = await sendBotChannelMessage(
      "pickems",
      createPayload("", {
        poll: pickemPollPayload(
          dataWithDeadline,
          latestMatch,
          nativePollSafetyTimestamp
        ),
        allowedMentions: { parse: [] }
      })
    );
    const teams = [latestMatch.team_a_id, latestMatch.team_b_id];
    const answerTeamIds = {};

    [...(message.poll?.answers?.values?.() || [])].forEach((answer, index) => {
      answerTeamIds[String(answer.id)] = teams[index] || null;
    });

    pollPost = {
      kind: "pickem_poll",
      match_id: latestMatch.id,
      webhook_kind: null,
      message_id: message.id,
      channel_id: message.channelId || announcement.channel_id,
      guild_id: message.guildId || config.discord.guildId || null,
      answer_team_ids: answerTeamIds,
      deadline_timestamp: pollCloseTimestamp,
      native_safety_deadline_timestamp: nativePollSafetyTimestamp,
      scheduled_start_timestamp: latestMatch.start_timestamp,
      created_at: new Date().toISOString()
    };
    upsertStatePost(pollPost, ["kind", "match_id"]);
    savePickemVoteSnapshot(latestMatch.id, {
      poll_message_id: message.id,
      team_votes: {
        [latestMatch.team_a_id]: [],
        [latestMatch.team_b_id]: []
      }
    });
  }

  await schedulePickemCloseJob(latestMatch);
  await schedulePickemReminderJobs(latestMatch);

  const closeNotice = await upsertTrackedBotPost({
    kind: "pickem_close_notice",
    matchId: latestMatch.id,
    channelKind: "pickems",
    content: renderPickemCloseNotice(latestMatch),
    allowedMentions: { parse: [] },
    extra: {
      scheduled_start_timestamp: latestMatch.start_timestamp
    }
  });

  return { announcement, poll: pollPost, closeNotice };
}

function schedulePickemQueue(delayMs = null) {
  if (shuttingDown || pickemQueueTimer) {
    return;
  }

  const state = loadState();
  const earliestScheduledAt = Math.min(
    ...state.pending_pickems.map((entry) => Date.parse(entry.scheduled_at || ""))
  );

  if (!Number.isFinite(earliestScheduledAt)) {
    return;
  }

  const waitMs = delayMs === null
    ? Math.max(0, earliestScheduledAt - Date.now())
    : Math.max(0, delayMs);

  pickemQueueTimer = setTimeout(() => {
    pickemQueueTimer = null;
    processPickemQueue().catch((error) => {
      console.error("Pick'em queue failed.");
      console.error(error);
      schedulePickemQueue(30000);
    });
  }, waitMs);
}

async function processPickemQueue(now = new Date()) {
  if (pickemQueueRunning) {
    return null;
  }

  pickemQueueRunning = true;

  try {
    const state = loadState();

    const entry = [...state.pending_pickems]
      .filter((candidate) => Date.parse(candidate.scheduled_at) <= now.getTime())
      .sort((left, right) => Date.parse(left.scheduled_at) - Date.parse(right.scheduled_at))[0];

    if (!entry) {
      schedulePickemQueue();
      return null;
    }

    const result = await postPickemBundle(entry);
    mutateState((latestState) => ({
      ...latestState,
      pending_pickems: latestState.pending_pickems.filter(
        (candidate) =>
          candidate.match_id !== entry.match_id ||
          candidate.created_at !== entry.created_at
        )
    }));

    await flushDataStore();
    schedulePickemQueue(0);
    return result;
  } finally {
    pickemQueueRunning = false;
  }
}

async function fetchAllPollVoterIds(answer) {
  const voterIds = [];
  let after;

  while (true) {
    const voters = await answer.voters.fetch({ limit: 100, ...(after ? { after } : {}) });
    voterIds.push(...voters.keys());

    if (voters.size < 100) {
      break;
    }

    after = voters.lastKey();
  }

  return [...new Set(voterIds)];
}

async function snapshotPickemVotes(post) {
  if (!post?.message_id || !post.channel_id || !post.match_id) {
    return null;
  }

  const data = loadData();
  const match = data.matches.find((item) => item.id === post.match_id);
  const channel = await fetchTextChannelById(post.channel_id, "pick'em poll channel");
  const message = await channel.messages.fetch(post.message_id);

  if (!message.poll || !match) {
    return null;
  }

  await message.poll.fetch();
  const answers = [...message.poll.answers.values()];
  const answerTeamIds = { ...(post.answer_team_ids || {}) };

  if (Object.keys(answerTeamIds).length === 0) {
    const teamIds = [match.team_a_id, match.team_b_id];
    answers.forEach((answer, index) => {
      answerTeamIds[String(answer.id)] = teamIds[index] || null;
    });
    upsertStatePost({ ...post, answer_team_ids: answerTeamIds }, ["kind", "match_id"]);
  }

  const teamVotes = {};

  for (const answer of answers) {
    const teamId = answerTeamIds[String(answer.id)];

    if (teamId) {
      teamVotes[teamId] = await fetchAllPollVoterIds(answer);
    }
  }

  return savePickemVoteSnapshot(match.id, {
    poll_message_id: post.message_id,
    team_votes: teamVotes,
    results_finalized: message.poll.resultsFinalized
  });
}

async function handlePickemVoteChange(pollAnswer, userId, added) {
  const state = loadState();
  const messageId = pollAnswer?.poll?.messageId;
  const post = getTrackedPost(
    state,
    (candidate) =>
      candidate.kind === "pickem_poll" &&
      candidate.message_id === messageId
  );

  if (!post) {
    return;
  }

  const teamId = post.answer_team_ids?.[String(pollAnswer.id)];

  if (!teamId) {
    return;
  }

  const snapshot = state.pickem_votes[post.match_id] || {
    poll_message_id: post.message_id,
    team_votes: {}
  };
  const teamVotes = { ...(snapshot.team_votes || {}) };

  for (const existingTeamId of Object.keys(teamVotes)) {
    teamVotes[existingTeamId] = (teamVotes[existingTeamId] || []).filter(
      (existingUserId) => existingUserId !== userId
    );
  }

  if (added) {
    teamVotes[teamId] = [...new Set([...(teamVotes[teamId] || []), userId])];
  }

  state.pickem_votes[post.match_id] = {
    ...snapshot,
    poll_message_id: post.message_id,
    team_votes: teamVotes,
    updated_at: new Date().toISOString()
  };
  saveState(state);
  await flushDataStore();
}

async function endPickemPoll(post) {
  const channel = await fetchTextChannelById(post.channel_id, "pick'em poll channel");
  const message = await channel.messages.fetch(post.message_id);

  if (message.poll && !message.poll.resultsFinalized) {
    await message.poll.end();
  }
}

function transactionOpenJobId(match) {
  return `transactions.open:${match.season_id}:${match.stage_type}:${match.round_number}`;
}

function transactionsPermanentlyClosed(state = loadState()) {
  return state?.transactions_permanently_closed === true;
}

function permanentTransactionClosureCommences(match) {
  return match?.season_id === "s4" &&
    match?.stage_type === "playoffs" &&
    Number(match.round_number) === 3;
}

function transactionChannelKind(options = {}, state = loadState()) {
  return options.custom === true || transactionsPermanentlyClosed(state)
    ? "customTransactions"
    : "transactions";
}

async function openTransactionsAfterRoundHeader(match) {
  await cancelJob(transactionOpenJobId(match));

  if (transactionsPermanentlyClosed()) {
    return false;
  }

  if (permanentTransactionClosureCommences(match)) {
    await upsertTrackedBotPost({
      kind: "transactions_permanently_closed",
      uniqueKeys: ["kind"],
      channelKind: "transactions",
      content: TRANSACTIONS_PERMANENTLY_CLOSED_MESSAGE_CONTENT,
      allowedMentions: { parse: [] },
      extra: {
        stage_type: match.stage_type,
        round_number: match.round_number
      }
    });
    await flushDataStore();
    mutateState((state) => ({
      ...state,
      transactions_open: false,
      transactions_permanently_closed: true,
      transactions_open_at: null,
      transaction_window_team_ids: [],
      transaction_window_source_team_ids: [],
      transaction_window_team_names: [],
      scoped_transaction_window_open_pending: false
    }));
    queueDataStoreAuditEvent("transactions.permanently_closed", null, {
      closed_for_stage: match.stage_type,
      closed_for_round: match.round_number
    });
    await flushDataStore();
    return false;
  }

  if (!transactionsAllowedAfterRoundCommencement(match)) {
    await upsertTrackedBotPost({
      kind: "transactions_closed",
      uniqueKeys: ["kind", "stage_type", "round_number"],
      channelKind: "transactions",
      content: TRANSACTIONS_CLOSED_MESSAGE_CONTENT,
      allowedMentions: { parse: [] },
      extra: {
        stage_type: match.stage_type,
        round_number: match.round_number
      }
    });
    await flushDataStore();
    mutateState((state) => ({
      ...state,
      transactions_open: false,
      transactions_open_at: null,
      transaction_window_team_ids: [],
      transaction_window_source_team_ids: [],
      transaction_window_team_names: [],
      scoped_transaction_window_open_pending: false
    }));
    queueDataStoreAuditEvent("transactions.status_changed", null, {
      transactions_open: false,
      closed_for_stage: match.stage_type,
      closed_for_round: match.round_number
    });
    await flushDataStore();
    return false;
  }

  const guild = activeClient?.guilds?.cache?.get(config.discord.guildId) ||
    await activeClient?.guilds?.fetch(config.discord.guildId).catch(() => null);
  const clearsPriorRoundLocks =
    match.stage_type !== "playoffs" || Number(match.round_number) === 1;
  if (clearsPriorRoundLocks) {
    const unlockResult = await clearMatchDeadlineRosterLocks(
      { guild },
      {
        seasonId: match.season_id,
        reason: `${formatStageLabel(match)} commenced`
      }
    );
    for (const warning of unlockResult.warnings) {
      console.warn(`Round commencement roster unlock: ${warning}`);
    }
  }

  await upsertTrackedBotPost({
    kind: "transactions_open",
    uniqueKeys: ["kind", "stage_type", "round_number"],
    channelKind: "transactions",
    content: TRANSACTIONS_OPEN_MESSAGE_CONTENT,
    allowedMentions: { parse: [] },
    extra: {
      stage_type: match.stage_type,
      round_number: match.round_number
    }
  });
  // /avlcommence already owns the shared roster/transaction mutation gate.
  // The announcement is the opening boundary: never expose the transaction
  // window before Discord has accepted the bot-authored message.
  await flushDataStore();
  mutateState((state) => ({
    ...state,
    transactions_open: true,
    transactions_open_at: null,
    transaction_window_team_ids: [],
    transaction_window_source_team_ids: [],
    transaction_window_team_names: [],
    scoped_transaction_window_open_pending: false
  }));
  queueDataStoreAuditEvent("transactions.status_changed", null, {
    transactions_open: true,
    opened_after_stage: match.stage_type,
    opened_after_round: match.round_number
  });
  await flushDataStore();
  return true;
}

async function retireLegacyRoundPublicationJobs(match) {
  const prefix = `round.publication:`;
  const suffix = `:${match.season_id}:${match.stage_type}:${match.round_number}`;
  const jobIds = [
    ...ROUND_HEADER_CHANNELS.map((channelKind) => `${prefix}header:${channelKind}${suffix}`),
    `${prefix}matchups${suffix}`
  ];

  await Promise.all(jobIds.map((jobId) => cancelJob(jobId)));
}

function transactionOpeningAlreadyPublished(state, match) {
  return Boolean(findTrackedPostByKeys(
    state,
    ["kind", "stage_type", "round_number"],
    {
      kind: "transactions_open",
      stage_type: match.stage_type,
      round_number: match.round_number
    }
  ));
}

async function reconcileDuePickemCloseJobs(now = new Date()) {
  const data = loadData();
  const dueAt = now.getTime();

  for (const post of getTrackedPosts(
    data.state,
    (candidate) => candidate.kind === "pickem_poll" && candidate.match_id
  )) {
    const match = data.matches.find(
      (candidate) => candidate.id === post.match_id && candidate.season_id === data.season.id
    );

    if (
      match?.start_timestamp &&
      match.start_timestamp * 1000 <= dueAt &&
      post.ended_for_timestamp !== match.start_timestamp
    ) {
      await schedulePickemCloseJob(match);
    }
  }
}

async function processPickemPollClosures(now = new Date()) {
  // Rebuild a missing or cancelled close job at the deadline itself. The
  // slower discovery pass remains useful for advance scheduling, but cannot
  // make an otherwise valid poll stay open after its match starts.
  await reconcileDuePickemCloseJobs(now);

  const jobs = await claimDueJobs(
    PICKEM_CLOSE_JOB_TYPE,
    isPostgresBackendEnabled() ? { limit: 25 } : { now, limit: 25 }
  );

  const outcomes = await Promise.allSettled(jobs.map(async (job) => {
    try {
      const data = loadData();
      const matchId = job.payload.match_id;
      const match = data.matches.find(
        (item) => item.id === matchId && item.season_id === data.season.id
      );
      const post = findPickemPoll(data.state, matchId);

      if (!match?.start_timestamp || !post) {
        await completeClaimedJob(job);
        return;
      }

      if (job.payload.scheduled_start_timestamp !== match.start_timestamp) {
        await schedulePickemCloseJob(match);
        await completeClaimedJob(job);
        return;
      }

      if (post.ended_for_timestamp !== match.start_timestamp) {
        let canSnapshotVotes = true;

        try {
          await endPickemPoll(post);
        } catch (error) {
          const message = String(error?.message || "").toLowerCase();
          const ignorable =
            error?.code === 10008 ||
            error?.code === "PollAlreadyExpired" ||
            message.includes("already finalized") ||
            message.includes("already expired");

          if (!ignorable) {
            throw error;
          }

          canSnapshotVotes = Number(error?.code) !== 10008;
        }

        if (canSnapshotVotes) {
          await snapshotPickemVotes(post);
        }

        upsertStatePost(
          {
            ...post,
            ended_for_timestamp: match.start_timestamp,
            ended_at: new Date().toISOString()
          },
          ["kind", "match_id"]
        );
        await flushDataStore();
      }

      await completeClaimedJob(job);
    } catch (error) {
      console.error(`Pick'em close job ${job.id} failed.`);
      console.error(error);
      await retryClaimedJob(job, error, PICKEM_CLOSE_RETRY_MS);
    }
  }));

  for (const outcome of outcomes) {
    if (outcome.status === "rejected") {
      console.error("Pick'em close job could not persist its final state.");
      console.error(outcome.reason);
    }
  }
}

async function processPickemReminderJobs(now = new Date()) {
  const jobs = await claimDueJobs(
    PICKEM_REMINDER_JOB_TYPE,
    isPostgresBackendEnabled() ? { limit: 10 } : { now, limit: 10 }
  );

  await Promise.allSettled(jobs.map(async (job) => {
    try {
      const data = loadData();
      const match = data.matches.find(
        (item) => item.id === job.payload.match_id && item.season_id === data.season.id
      );
      const pollPost = match ? findPickemPoll(data.state, match.id) : null;

      if (!match?.start_timestamp || !pollPost || match.status === "completed") {
        await completeClaimedJob(job);
        return;
      }

      if (Number(job.payload.scheduled_start_timestamp) !== Number(match.start_timestamp)) {
        await completeClaimedJob(job);
        await schedulePickemReminderJobs(match, now);
        return;
      }

      if (pollPost.ended_for_timestamp === match.start_timestamp) {
        await completeClaimedJob(job);
        return;
      }

      const leadMinutes = Number(job.payload.lead_minutes);
      await upsertTrackedBotPost({
        kind: "pickem_poll_reminder",
        matchId: match.id,
        uniqueKeys: [
          "kind",
          "match_id",
          "reminder_lead_minutes",
          "scheduled_start_timestamp"
        ],
        channelKind: "pickems",
        channelId: pollPost.channel_id,
        content: pickemReminderMessage(leadMinutes),
        reply: pickemReminderReply(pollPost),
        allowedMentions: { parse: ["everyone"], repliedUser: false },
        extra: {
          reminder_lead_minutes: leadMinutes,
          scheduled_start_timestamp: Number(match.start_timestamp)
        }
      });
      await flushDataStore();
      await completeClaimedJob(job);
    } catch (error) {
      console.error(`Pick'em reminder job ${job.id} failed.`);
      console.error(error);
      await retryClaimedJob(job, error);
    }
  }));
}

async function refreshPickemSchedule(matchId) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);

  if (!match || !findPickemPoll(data.state, matchId)) {
    return null;
  }

  const messages = await upsertPickemScheduleMessages(match);
  const pollPost = findPickemPoll(loadState(), matchId);
  upsertStatePost(
    {
      ...pollPost,
      deadline_timestamp: match.start_timestamp,
      scheduled_start_timestamp: match.start_timestamp,
      updated_at: new Date().toISOString()
    },
    ["kind", "match_id"]
  );
  await schedulePickemCloseJob(match);
  await schedulePickemReminderJobs(match);
  return messages;
}

function roundExtra(match, extra = {}) {
  return {
    season_id: match.season_id,
    stage_type: match.stage_type,
    round_number: match.round_number,
    ...extra
  };
}

function getRoundMatches(stage, round, matchNumber = null) {
  const data = loadData();
  const requestedStage = normaliseId(stage);
  const internalStage =
    requestedStage === "playoffs" && round >= 4 ? "grand_finals" : requestedStage;
  const internalRound =
    requestedStage === "playoffs" && round >= 4 ? round - 3 : round;

  return data.matches.filter((match) => {
    if (match.season_id !== data.season.id) {
      return false;
    }

    if (normaliseId(match.stage_type) !== internalStage) {
      return false;
    }

    if ((match.round_number || 0) !== internalRound) {
      return false;
    }

    if (matchNumber && (match.match_number || 0) !== matchNumber) {
      return false;
    }

    return true;
  }).sort(compareDisplayOrder);
}

async function sendRoundPreview(matches) {
  const data = loadData();
  const sampleMatch = matches[0];
  const headerPath = getRoundHeaderAsset(sampleMatch, data.season);

  if (headerPath) {
    await postPreviewMessage("formatting", "", {
      files: [headerPath]
    });
  }

  await postPreviewMessage(
    "formatting",
    renderRoundIntro(data, sampleMatch, matches)
  );

  for (let index = 0; index < matches.length; index += 1) {
    await postPreviewMessage(
      "formatting",
      renderMatchCard(loadData(), matches[index], {
        plainTeamNames: loadData().state.season_messages_frozen
      })
    );

    if (index < matches.length - 1) {
      await postPreviewMessage("formatting", SPACER_MESSAGE);
    }
  }

  await postPreviewMessage("formatting", renderRoundFooter(loadData(), sampleMatch));
}

function pickemPreviewPayloads(data, matches, now = new Date()) {
  const previewMatches = matches.filter(
    (match) =>
      !isByeMatch(match) &&
      match.team_a_id &&
      match.team_b_id &&
      match.start_timestamp &&
      match.status !== "completed"
  );

  return previewMatches.flatMap((match) => {
    const gfx = storedPickemGfx(data, match.id);
    const payload = pickemAnnouncementPayload(data, match, {
      allowedMentions: { parse: [] },
      gfx
    });
    const nativePollSafetyTimestamp = nativePickemSafetyDeadline(match);
    return [{
      kind: "pickem_announcement",
      matchId: match.id,
      content: payload.content,
      files: payload.files || [],
      gfx
    }, {
      kind: "pickem_poll",
      matchId: match.id,
      content: "",
      files: [],
      poll: pickemPollPayload(data, match, nativePollSafetyTimestamp, now)
    }, {
      kind: "pickem_close_notice",
      matchId: match.id,
      content: renderPickemCloseNotice(match),
      files: []
    }];
  });
}

async function sendRoundPickemPreview(matches, options = {}) {
  const previews = pickemPreviewPayloads(
    options.data || loadData(),
    matches,
    options.now || new Date()
  );
  const send = options.send || ((payload) => sendBotChannelMessage("formatting", payload, options.client));
  const resolveFile = options.resolveFile || resolvePickemGfxFile;

  for (const preview of previews) {
    const files = preview.gfx?.url
      ? [await resolveFile(preview.gfx, options)]
      : preview.files;
    await send(createPayload(preview.content, {
      ...(files.length > 0 ? { files } : {}),
      ...(preview.poll ? { poll: preview.poll } : {}),
      allowedMentions: { parse: [] }
    }));
  }
}

function hasTrackedRoundScaffold(state, match) {
  const header = getTrackedPost(
    state,
    (post) =>
      post.kind === "round_header" &&
      post.webhook_kind === "matchups" &&
      post.season_id === match.season_id &&
      post.stage_type === match.stage_type &&
      post.round_number === match.round_number
  );
  const intro = getTrackedPost(
    state,
    (post) =>
      post.kind === "round_intro" &&
      post.season_id === match.season_id &&
      post.stage_type === match.stage_type &&
      post.round_number === match.round_number
  );
  const footer = getTrackedPost(
    state,
    (post) =>
      post.kind === "round_footer" &&
      post.season_id === match.season_id &&
      post.stage_type === match.stage_type &&
      post.round_number === match.round_number
  );

  return Boolean(header && intro && footer);
}

function getRoundTrackedPosts(state, matches) {
  const matchIds = new Set(matches.map((match) => match.id));
  const sampleMatch = matches[0];

  return getTrackedPosts(
    state,
    (post) =>
      (post.kind === "matchup" && matchIds.has(post.match_id)) ||
      ((post.kind === "round_intro" ||
        (post.kind === "round_header" && post.webhook_kind === "matchups") ||
        post.kind === "round_spacer" ||
        post.kind === "round_footer") &&
        post.season_id === sampleMatch.season_id &&
        post.stage_type === sampleMatch.stage_type &&
        post.round_number === sampleMatch.round_number)
  );
}

async function upsertRoundIntroPost(sampleMatch, matches = [], options = {}) {
  const data = loadData();

  return upsertTrackedWebhookPost({
    kind: "round_intro",
    uniqueKeys: ["kind", "season_id", "stage_type", "round_number"],
    webhookKind: "matchups",
    content: renderRoundIntro(data, sampleMatch, matches),
    throttleMs: 0,
    extra: roundExtra(sampleMatch)
  });
}

async function upsertRoundSpacerPost(sampleMatch, spacerIndex, options = {}) {
  const data = loadData();

  return upsertTrackedWebhookPost({
    kind: "round_spacer",
    uniqueKeys: ["kind", "season_id", "stage_type", "round_number", "spacer_index"],
    webhookKind: "matchups",
    content: SPACER_MESSAGE,
    throttleMs: 0,
    extra: roundExtra(sampleMatch, {
      spacer_index: spacerIndex
    })
  });
}

async function upsertRoundFooterPost(sampleMatch, options = {}) {
  const data = loadData();

  return upsertTrackedWebhookPost({
    kind: "round_footer",
    uniqueKeys: ["kind", "season_id", "stage_type", "round_number"],
    webhookKind: "matchups",
    content: renderRoundFooter(data, sampleMatch),
    throttleMs: 0,
    extra: roundExtra(sampleMatch)
  });
}

async function rebuildRoundMatchupBlock(matches, options = {}) {
  const sampleMatch = matches[0];
  const state = loadState();
  const stalePosts = getRoundTrackedPosts(state, matches);

  for (const post of stalePosts) {
    if (!post.message_id) {
      continue;
    }

    try {
      await deleteWebhookMessage(post.webhook_kind || "matchups", post.message_id);
    } catch (error) {
      const isUnknownMessage =
        error?.code === 10008 ||
        String(error?.message || "").toLowerCase().includes("unknown message");

      if (!isUnknownMessage) {
        throw error;
      }
    }
  }

  const staleMessageIds = new Set(
    stalePosts.map((post) => post.message_id).filter(Boolean)
  );
  mutateState((latestState) => ({
    ...latestState,
    posts: latestState.posts.filter(
      (post) => !staleMessageIds.has(post.message_id)
    )
  }));

  await upsertRoundHeaderPost("matchups", sampleMatch, options);
  await upsertRoundIntroPost(sampleMatch, matches, options);

  for (let index = 0; index < matches.length; index += 1) {
    await upsertMatchupPost(matches[index].id, { allowUncommenced: true, ...options });

    if (index < matches.length - 1) {
      await upsertRoundSpacerPost(sampleMatch, index + 1, options);
    }
  }

  await upsertRoundFooterPost(sampleMatch, options);
}

async function upsertMatchupPost(matchId, options = {}) {
  const data = loadData();
  const match = data.matches.find(
    (item) => item.id === matchId && item.season_id === data.season.id
  );

  if (!match) {
    throw new Error(`Missing match ${matchId}`);
  }

  if (!options.allowUncommenced && !isRoundCommenced(data.state, match)) {
    return null;
  }

  const existing = getTrackedPost(data.state, "matchup", matchId);

  if (existing && existing.webhook_kind === null) {
    return upsertTrackedBotPost({
      kind: "matchup",
      matchId,
      channelKind: "matchups",
      content: renderMatchCard(data, match, {
        plainTeamNames: data.state.season_messages_frozen
      })
    });
  }

  return upsertTrackedWebhookPost({
    kind: "matchup",
    matchId,
    webhookKind: "matchups",
    content: renderMatchCard(data, match, {
      plainTeamNames: data.state.season_messages_frozen
    }),
    throttleMs: 0
  });
}

async function upsertResultPost(matchId) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);
  const result = getResultForMatch(data, matchId);

  if (!match || !result) {
    return null;
  }

  return upsertTrackedWebhookPost({
    kind: "result",
    matchId,
    webhookKind: "results",
    throttleMs: data.season.public_post_gap_ms,
    allowedMentions: resultAllowedMentions(data, match, result),
    content: renderResultPost(data, match, result, {
      plainTeamNames: data.state.season_messages_frozen
    })
  });
}

async function upsertDescriptionPost(matchId) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);
  const result = getResultForMatch(data, matchId);

  if (!match || !result) {
    return null;
  }

  const rendered = renderYouTubeDescriptionMessage(data, match, result);
  const expectedChannelId = getRequiredChannelId("descriptions");
  const post = await upsertTrackedWebhookPost({
    kind: "description",
    matchId,
    webhookKind: "descriptions",
    content: rendered.content,
    files: [{
      attachment: Buffer.from(rendered.text, "utf8"),
      name: rendered.filename,
      description: `YouTube description for ${match.reference_id}`
    }],
    allowedMentions: {
      parse: [],
      users: [rendered.recipientUserId]
    }
  });

  if (post.channel_id && String(post.channel_id) !== String(expectedChannelId)) {
    throw new Error("The descriptions webhook posted to an unexpected channel.");
  }

  return post;
}

function pickemCloseJobId(matchId, startTimestamp) {
  return `pickem.close:${matchId}:${startTimestamp}`;
}

async function schedulePickemCloseJob(match) {
  if (!match?.id || !match?.start_timestamp) {
    return null;
  }

  const job = await ensureScheduledJob({
    id: pickemCloseJobId(match.id, match.start_timestamp),
    type: PICKEM_CLOSE_JOB_TYPE,
    dueAt: new Date(match.start_timestamp * 1000),
    payload: {
      match_id: match.id,
      scheduled_start_timestamp: match.start_timestamp
    }
  });

  return job?.status === "cancelled"
    ? restoreCancelledJob(job.id)
    : job;
}

async function reconcilePickemCloseJobs() {
  const data = loadData();

  for (const post of getTrackedPosts(
    data.state,
    (candidate) => candidate.kind === "pickem_poll" && candidate.match_id
  )) {
    const match = data.matches.find(
      (candidate) => candidate.id === post.match_id && candidate.season_id === data.season.id
    );

    if (
      match?.start_timestamp &&
      post.ended_for_timestamp !== match.start_timestamp
    ) {
      await schedulePickemCloseJob(match);
    }
  }
}

function pickemReminderMessage(leadMinutes) {
  const spec = PICKEM_REMINDER_SPECS.find(
    (candidate) => candidate.leadMinutes === Number(leadMinutes)
  );

  if (!spec) {
    throw new Error(`Unsupported Pick'em reminder lead time: ${leadMinutes}.`);
  }

  return `||@everyone||\n\n## Poll closes in **${spec.label}**!\nVote now!`;
}

function pickemReminderReply(pollPost) {
  const messageReference = String(pollPost?.message_id || "").trim();

  if (!messageReference) {
    throw new Error("A tracked Pick'em poll message is required for its reminder reply.");
  }

  return {
    messageReference,
    failIfNotExists: true
  };
}

function pickemReminderSchedule(match, now = new Date()) {
  if (!match?.id || !match?.start_timestamp) {
    return [];
  }

  return PICKEM_REMINDER_SPECS.map((spec) => ({
    ...spec,
    dueAt: new Date(
      Number(match.start_timestamp) * 1000 - spec.leadMinutes * 60 * 1000
    )
  })).filter((entry) => entry.dueAt.getTime() > now.getTime());
}

function pickemReminderJobId(matchId, leadMinutes) {
  return `pickem.reminder:${matchId}:${leadMinutes}`;
}

async function schedulePickemReminderJobs(match, now = new Date()) {
  if (!match?.id || !match?.start_timestamp) {
    return [];
  }

  const schedule = pickemReminderSchedule(match, now);
  const scheduledLeads = new Set(schedule.map((entry) => entry.leadMinutes));

  for (const spec of PICKEM_REMINDER_SPECS) {
    if (!scheduledLeads.has(spec.leadMinutes)) {
      await cancelJob(pickemReminderJobId(match.id, spec.leadMinutes));
    }
  }

  return Promise.all(schedule.map((entry) => upsertScheduledJob({
    id: pickemReminderJobId(match.id, entry.leadMinutes),
    type: PICKEM_REMINDER_JOB_TYPE,
    dueAt: entry.dueAt,
    payload: {
      match_id: match.id,
      scheduled_start_timestamp: Number(match.start_timestamp),
      lead_minutes: entry.leadMinutes
    }
  })));
}

async function reconcilePickemReminderJobs() {
  const data = loadData();

  for (const post of getTrackedPosts(
    data.state,
    (candidate) => candidate.kind === "pickem_poll" && candidate.match_id
  )) {
    const match = data.matches.find(
      (candidate) => candidate.id === post.match_id && candidate.season_id === data.season.id
    );

    if (
      match?.start_timestamp &&
      match.status !== "completed" &&
      post.ended_for_timestamp !== match.start_timestamp
    ) {
      await schedulePickemReminderJobs(match);
    }
  }
}

function currentPublicationMatch(data, matchId) {
  return data.matches.find(match => match.id === matchId &&
    match.season_id === data.season.id && !match.historical_only);
}

function publicationLinkMatches(content, expected, kind) {
  function identity(raw) {
    try {
      const url = new URL(raw);
      if (url.protocol !== "https:" || url.username || url.password) return raw;
      if (kind === "vod") {
        const id = url.hostname === "youtu.be" ? url.pathname.slice(1) :
          (["www.youtube.com", "youtube.com", "m.youtube.com"].includes(url.hostname) &&
            url.pathname === "/watch" ? url.searchParams.get("v") : null);
        if (id && /^[A-Za-z0-9_-]{11}$/.test(id)) return "video:" + id;
      }
      return url.href;
    } catch { return raw; }
  }
  return (String(content).match(/https:\/\/[^\s<>]+/g) || []).some(link => identity(link) === identity(expected));
}

const LEAGUE_PUBLICATION_QUEUES = {
  result: {
    stateKey: "pending_results",
    webhookKind: "results",
    publish: upsertResultPost
  },
  vod: {
    stateKey: "pending_vods",
    webhookKind: "vods",
    publish: upsertLeagueVodPost
  },
  stats: {
    stateKey: "pending_stats",
    webhookKind: "stats",
    publish: upsertLeagueStatsPost
  }
};

function publicationQueue(kind) {
  const queue = LEAGUE_PUBLICATION_QUEUES[kind];

  if (!queue) {
    throw new Error(`Unknown league publication queue: ${kind}.`);
  }

  return queue;
}

function pendingPublicationScheduledAt(kind, state, entry) {
  const queue = publicationQueue(kind);
  const entries = state[queue.stateKey] || [];
  const index = Math.max(0, entries.indexOf(entry));
  const gapMs = Number(loadData().season.public_post_gap_ms || 0);

  return Math.max(Date.now(), getWebhookCooldown(state, queue.webhookKind)) + index * gapMs;
}

function enqueueLeaguePublication(kind, matchId, recovery = false) {
  const queue = publicationQueue(kind);
  const state = loadState();
  const entries = state[queue.stateKey] || [];
  let entry = entries.find((candidate) => candidate.match_id === matchId);

  if (!entry) {
    const now = new Date().toISOString();
    entry = {
      match_id: matchId,
      recovery,
      created_at: now,
      updated_at: now
    };
    entries.push(entry);
    state[queue.stateKey] = entries;
    saveState(state);
  }

  scheduleLeaguePublicationQueue(kind);
  return {
    ...entry,
    delivery: "queued",
    scheduled_at: pendingPublicationScheduledAt(kind, state, entry)
  };
}

function publicationQueueRuntime(kind) {
  if (kind === "result") {
    return {
      get timer() { return resultQueueTimer; },
      set timer(value) { resultQueueTimer = value; },
      get running() { return resultQueueRunning; },
      set running(value) { resultQueueRunning = value; }
    };
  }

  if (kind === "vod") {
    return {
      get timer() { return vodQueueTimer; },
      set timer(value) { vodQueueTimer = value; },
      get running() { return vodQueueRunning; },
      set running(value) { vodQueueRunning = value; }
    };
  }

  return {
    get timer() { return statsQueueTimer; },
    set timer(value) { statsQueueTimer = value; },
    get running() { return statsQueueRunning; },
    set running(value) { statsQueueRunning = value; }
  };
}

function scheduleLeaguePublicationQueue(kind, delayMs = 0) {
  const runtime = publicationQueueRuntime(kind);

  if (shuttingDown || runtime.timer) {
    return;
  }

  runtime.timer = setTimeout(() => {
    runtime.timer = null;
    processLeaguePublicationQueue(kind).catch((error) => {
      console.error(`${kind} publication queue failed.`);
      console.error(error);
      scheduleLeaguePublicationQueue(kind, 30000);
    });
  }, Math.max(0, delayMs));
}

async function processLeaguePublicationQueue(kind) {
  const queue = publicationQueue(kind);
  const runtime = publicationQueueRuntime(kind);

  if (runtime.running) {
    return;
  }

  runtime.running = true;

  try {
    while (true) {
      const state = loadState();
      const entries = state[queue.stateKey] || [];

      if (entries.length === 0) {
        return;
      }

      const waitMs = getWebhookCooldown(state, queue.webhookKind) - Date.now();

      if (waitMs > 0) {
        scheduleLeaguePublicationQueue(kind, waitMs);
        return;
      }

      const [entry] = entries;
      if (currentPublicationMatch(loadData(), entry.match_id)) {
        // Legacy queue entries have no recorded notification intent.
        await queue.publish(entry.match_id, { recovery: entry.recovery !== false });
      }
      mutateState((latestState) => ({
        ...latestState,
        [queue.stateKey]: (latestState[queue.stateKey] || []).filter(
          (candidate) => candidate.match_id !== entry.match_id
        )
      }));
      await flushDataStore();
    }
  } finally {
    runtime.running = false;
  }
}

function enqueueResultPost(matchId) {
  return enqueueLeaguePublication("result", matchId);
}

function enqueueLeagueVodPost(matchId) {
  return enqueueLeaguePublication("vod", matchId);
}

function enqueueLeagueStatsPost(matchId) {
  return enqueueLeaguePublication("stats", matchId);
}

function scheduleResultQueue(delayMs = 0) {
  scheduleLeaguePublicationQueue("result", delayMs);
}

function scheduleVodQueue(delayMs = 0) {
  scheduleLeaguePublicationQueue("vod", delayMs);
}

function scheduleStatsQueue(delayMs = 0) {
  scheduleLeaguePublicationQueue("stats", delayMs);
}

function processResultQueue() {
  return processLeaguePublicationQueue("result");
}

async function upsertLeagueVodPost(matchId, { recovery = false } = {}) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);
  const result = getResultForMatch(data, matchId);

  if (!match || !result?.vod_url) {
    throw new Error(`Missing VOD data for ${matchId}.`);
  }

  return upsertTrackedWebhookPost({
    kind: "vod",
    matchId,
    webhookKind: "vods",
    throttleMs: data.season.public_post_gap_ms,
    allowedMentions: { parse: recovery ? [] : ["everyone", "users"] },
    verifyExisting: true,
    content: renderLeagueVodPost(data, match, result)
  });
}

async function upsertLeagueStatsPost(matchId, { recovery = false } = {}) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);
  const result = getResultForMatch(data, matchId);

  if (!match || !result?.stats_url) {
    throw new Error(`Missing statistics data for ${matchId}.`);
  }

  return upsertTrackedWebhookPost({
    kind: "stats",
    matchId,
    webhookKind: "stats",
    throttleMs: data.season.public_post_gap_ms,
    allowedMentions: { parse: recovery ? [] : ["everyone", "users"] },
    verifyExisting: true,
    content: renderLeagueStatsPost(data, match, result)
  });
}

async function reconcileTrackedLeaguePublications() {
  const data = loadData();
  const specs = [
    {
      kind: "vod",
      webhookKind: "vods",
      channelKind: "vods",
      urlField: "vod_url",
      render: renderLeagueVodPost
    },
    {
      kind: "stats",
      webhookKind: "stats",
      channelKind: "stats",
      urlField: "stats_url",
      render: renderLeagueStatsPost
    }
  ];

  for (const spec of specs) {
    const results = data.results.filter((result) => result[spec.urlField]);

    if (results.length === 0 || !config.webhooks[spec.webhookKind]) {
      continue;
    }

    const webhook = getWebhookClient(spec.webhookKind);
    let recentMessages = null;

    for (const result of results) {
      const match = currentPublicationMatch(data, result.match_id);
      const tracked = getTrackedPost(loadState(), spec.kind, result.match_id);

      if (!match) {
        continue;
      }

      if (tracked?.message_id) {
        try {
          await webhook.fetchMessage(tracked.message_id);
          continue;
        } catch (error) {
          const isUnknownMessage =
            error?.code === 10008 ||
            String(error?.message || "").toLowerCase().includes("unknown message");

          if (!isUnknownMessage) {
            console.warn(
              `Could not verify tracked ${spec.kind} post ${tracked.message_id}: ${error.message}`
            );
            continue;
          }
        }
      }

      if (recentMessages === null) {
        try {
          const channel = await fetchBotChannel(spec.channelKind);
          recentMessages = [...(await channel.messages.fetch({ limit: 100 })).values()];
        } catch (error) {
          console.warn(`Could not inspect recent #league-${spec.kind} messages`, error);
          break; // Without history we cannot distinguish a missing post from a duplicate.
        }
      }

      const recovered = recentMessages.find(
        (message) =>
          String(message.webhookId || "") === String(webhook.id || "") &&
          publicationLinkMatches(message.content, result[spec.urlField], spec.kind)
      );

      if (recovered) {
        const content = spec.render(data, match, result);
        upsertStatePost(buildWebhookRecord({
          kind: spec.kind,
          matchId: match.id,
          webhookKind: spec.webhookKind,
          message: recovered,
          extra: {
            attachment_signature: createMessageAttachmentSignature(),
            payload_signature: createMessagePayloadSignature({ content })
          }
        }), ["kind", "match_id"]);
      } else {
        enqueueLeaguePublication(spec.kind, match.id, true);
      }
    }
  }

  await flushDataStore();
}

function normaliseLines(lines) {
  return Array.isArray(lines) ? lines.filter(Boolean) : [];
}

function mergeActionLines(existingLines, nextLines) {
  return [...normaliseLines(existingLines), ...normaliseLines(nextLines)];
}

function mergeNoteLines(existingLines, nextLines) {
  const merged = [...normaliseLines(existingLines)];

  for (const line of normaliseLines(nextLines)) {
    if (!merged.includes(line)) {
      merged.push(line);
    }
  }

  return merged;
}

function renderUpdateContent(matchId, actionLines, noteLines, assignmentSnapshot = null) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);

  if (!match) {
    throw new Error(`Missing match ${matchId}`);
  }

  const renderData = dataWithAssignmentSnapshot(data, matchId, assignmentSnapshot);
  const matchupPost = getTrackedPost(data.state, "matchup", matchId);

  return renderUpdatePost(
    renderData,
    match,
    {
      action_lines: actionLines,
      note_lines: noteLines
    },
    {
      plainTeamNames: data.state.season_messages_frozen,
      matchupLink: buildJumpLink(matchupPost)
    }
  );
}

function findEditableUpdatePost(state, matchId) {
  const now = Date.now();

  return (
    [...state.posts]
      .filter(
        (post) =>
          post.kind === "update" &&
          post.match_id === matchId &&
          (post.published_at || post.created_at) &&
          now - Date.parse(post.published_at || post.created_at) < UPDATE_POST_GAP_MS
      )
      .sort(
        (left, right) =>
          Date.parse(right.published_at || right.created_at) -
          Date.parse(left.published_at || left.created_at)
      )[0] ||
    null
  );
}

async function editQueuedUpdatePost(post, actionLines, noteLines) {
  const data = loadData();
  const nextActionLines = mergeActionLines(post.action_lines, actionLines);
  const nextNoteLines = mergeNoteLines(post.note_lines, noteLines);
  const assignmentSnapshot = getAssignmentSnapshot(data, post.match_id);
  const nextPost = {
    ...post,
    action_lines: nextActionLines,
    note_lines: nextNoteLines,
    assignment_snapshot: assignmentSnapshot,
    updated_at: new Date().toISOString()
  };
  const content = renderUpdateContent(
    post.match_id,
    nextActionLines,
    nextNoteLines,
    assignmentSnapshot
  );

  await editWebhookMessage(
    post.webhook_kind || "updates",
    post.message_id,
    createPayload(content)
  );

  upsertStatePost(nextPost, ["kind", "match_id", "created_at"]);
  return {
    ...nextPost,
    delivery: "merged_posted",
    scheduled_at: Date.parse(post.published_at || post.created_at)
  };
}

function pendingUpdateScheduledAt(state, entry) {
  const index = Math.max(0, state.pending_updates.indexOf(entry));
  return Math.max(Date.now(), getWebhookCooldown(state, "updates")) + index * UPDATE_POST_GAP_MS;
}

function enqueuePendingUpdate(matchId, actionLines, noteLines) {
  const state = loadState();
  const pending = state.pending_updates.find((entry) => entry.match_id === matchId);
  const now = new Date().toISOString();

  if (pending) {
    pending.action_lines = mergeActionLines(pending.action_lines, actionLines);
    pending.note_lines = mergeNoteLines(pending.note_lines, noteLines);
    pending.updated_at = now;
  } else {
    state.pending_updates.push({
      match_id: matchId,
      action_lines: normaliseLines(actionLines),
      note_lines: normaliseLines(noteLines),
      created_at: now,
      updated_at: now
    });
  }

  saveState(state);
  scheduleUpdateQueue();
  const entry = pending || state.pending_updates[state.pending_updates.length - 1];
  return {
    ...entry,
    delivery: pending ? "merged_queued" : "queued",
    scheduled_at: pendingUpdateScheduledAt(state, entry)
  };
}

function scheduleUpdateQueue(delayMs = 0) {
  if (shuttingDown || updateQueueTimer) {
    return;
  }

  updateQueueTimer = setTimeout(() => {
    updateQueueTimer = null;
    processUpdateQueue().catch((error) => {
      console.error("Update queue failed.");
      console.error(error);
      scheduleUpdateQueue(30000);
    });
  }, Math.max(0, delayMs));
}

async function publishPendingUpdate(entry) {
  const data = loadData();
  const assignmentSnapshot = getAssignmentSnapshot(data, entry.match_id);
  const content = renderUpdateContent(
    entry.match_id,
    entry.action_lines,
    entry.note_lines,
    assignmentSnapshot
  );
  const message = await sendWebhookMessage("updates", createPayload(content));
  const publishedAt = new Date().toISOString();
  const record = buildWebhookRecord({
    kind: "update",
    matchId: entry.match_id,
    webhookKind: "updates",
    message,
    extra: {
      action_lines: normaliseLines(entry.action_lines),
      note_lines: normaliseLines(entry.note_lines),
      assignment_snapshot: assignmentSnapshot,
      created_at: entry.created_at,
      published_at: publishedAt,
      updated_at: publishedAt
    }
  });

  upsertStatePost(record, ["kind", "match_id", "created_at"]);
  setWebhookCooldown("updates", Date.now() + UPDATE_POST_GAP_MS);
  return record;
}

async function processUpdateQueue() {
  if (updateQueueRunning) {
    return;
  }

  updateQueueRunning = true;

  try {
    while (true) {
      const state = loadState();

      if (state.pending_updates.length === 0) {
        return;
      }

      const waitMs = getWebhookCooldown(state, "updates") - Date.now();

      if (waitMs > 0) {
        scheduleUpdateQueue(waitMs);
        return;
      }

      const [entry] = state.pending_updates;
      if (currentPublicationMatch(loadData(), entry.match_id)) await publishPendingUpdate(entry);
      const publishedActionLines = new Set(normaliseLines(entry.action_lines));
      const publishedNoteLines = new Set(normaliseLines(entry.note_lines));

      mutateState((latestState) => ({
        ...latestState,
        pending_updates: latestState.pending_updates.flatMap((candidate) => {
          if (
            candidate.match_id !== entry.match_id ||
            candidate.created_at !== entry.created_at
          ) {
            return [candidate];
          }

          if (candidate.updated_at === entry.updated_at) {
            return [];
          }

          const remainingActionLines = normaliseLines(candidate.action_lines).filter(
            (line) => !publishedActionLines.has(line)
          );
          const remainingNoteLines = normaliseLines(candidate.note_lines).filter(
            (line) => !publishedNoteLines.has(line)
          );

          if (remainingActionLines.length === 0 && remainingNoteLines.length === 0) {
            return [];
          }

          return [{
            ...candidate,
            action_lines: remainingActionLines,
            note_lines: remainingNoteLines
          }];
        })
      }));
      await flushDataStore();
    }
  } finally {
    updateQueueRunning = false;
  }
}

async function queueMatchUpdate(matchId, actionLines, noteLines = []) {
  const data = loadData();
  const match = data.matches.find(
    (item) => item.id === matchId && item.season_id === data.season.id
  );

  if (!match) {
    throw new Error(`Missing match ${matchId}`);
  }

  const editablePost = findEditableUpdatePost(loadState(), matchId);

  if (editablePost) {
    return editQueuedUpdatePost(editablePost, actionLines, noteLines);
  }

  return enqueuePendingUpdate(matchId, actionLines, noteLines);
}

async function postUpdate(matchId, actionLines, noteLines = []) {
  return queueMatchUpdate(matchId, actionLines, noteLines);
}

function confirmedUpdateReply(confirmation, delivery) {
  const scheduledAt = Number(delivery?.scheduled_at || Date.now());
  const timestamp = Math.ceil(scheduledAt / 1000);

  if (delivery?.delivery === "merged_posted") {
    return `Confirmed — ${confirmation}. This change was merged into the match's existing update message.`;
  }

  if (delivery?.delivery === "merged_queued") {
    return `Confirmed — ${confirmation}. This change was merged into the match's queued update, scheduled for <t:${timestamp}:F> (<t:${timestamp}:R>).`;
  }

  if (scheduledAt <= Date.now() + 5000) {
    return `Confirmed — ${confirmation}. The match update has been queued and will post shortly.`;
  }

  return `Confirmed — ${confirmation}. The match update has been queued for <t:${timestamp}:F> (<t:${timestamp}:R>).`;
}

function confirmedResultReply(matchReference, delivery) {
  const scheduledAt = Number(delivery?.scheduled_at || Date.now());
  const timestamp = Math.ceil(scheduledAt / 1000);

  if (scheduledAt <= Date.now() + 5000) {
    return `Confirmed — saved results for ${matchReference}. The #match-results post has been queued and will post shortly.`;
  }

  return `Confirmed — saved results for ${matchReference}. The #match-results post has been queued for <t:${timestamp}:F> (<t:${timestamp}:R>).`;
}

function confirmedLeaguePublicationReply(confirmation, delivery) {
  const scheduledAt = Number(delivery?.scheduled_at || Date.now());
  const timestamp = Math.ceil(scheduledAt / 1000);

  if (scheduledAt <= Date.now() + 5000) {
    return `Confirmed — ${confirmation}. It will publish shortly.`;
  }

  return `Confirmed — ${confirmation}. It is scheduled for <t:${timestamp}:F> (<t:${timestamp}:R>).`;
}

async function refreshTrackedGeneratedPlayoffMatchups() {
  const data = loadData();
  const state = loadState();
  const generatedMatches = data.matches.filter(
    (match) =>
      match.season_id === data.season.id &&
      match.auto_generated &&
      getTrackedPost(state, "matchup", match.id)
  );

  for (const match of generatedMatches) {
    await upsertMatchupPost(match.id);
  }
}

async function handlePlayoffProgression(matchId) {
  syncPlayoffBracket();
  reconcileSeasonLifecycleState();
  const data = loadData();
  const playoffMatches = data.matches.filter(
    (match) =>
      match.season_id === data.season.id &&
      ["playoffs", "grand_finals"].includes(match.stage_type)
  );
  const sheetsWarning = await syncQualifierSheetMatchesWarning(playoffMatches);

  if (sheetsWarning) {
    console.warn(sheetsWarning.trim());
  }

  await refreshTrackedGeneratedPlayoffMatchups();
  schedulePlayoffAutoAfterResult(matchId);
  await flushDataStore();
  await processPlayoffAutoJobs();
}

function isLosersRoundOneBo3Match(match) {
  return (
    match?.season_id !== "s5" && match?.stage_type === "playoffs" &&
    Number(match.round_number || 0) === 2 &&
    String(match.subtitle || "").toLowerCase() === "losers quarter-finals"
  );
}

async function refreshLeagueStateAndPosts(options = {}) {
  const before = loadData();
  const beforeById = new Map(before.matches.map((match) => [match.id, match]));
  const updatedBo3MatchIds = [];

  syncPlayoffBracket();

  for (const match of loadData().matches.filter(
    (item) => item.season_id === before.season.id && isLosersRoundOneBo3Match(item)
  )) {
    const beforeMatch = beforeById.get(match.id);
    const nextFields = {};

    if (String(match.series_type || "").toUpperCase() !== "BO3") {
      nextFields.series_type = "BO3";
    }

    if (match.show_bo5_notice !== false) {
      nextFields.show_bo5_notice = false;
    }

    if (Object.keys(nextFields).length > 0) {
      updateMatch(match.id, nextFields);
    }

    if (beforeMatch && String(beforeMatch.series_type || "").toUpperCase() !== "BO3") {
      updatedBo3MatchIds.push(match.id);
    }
  }

  for (const matchId of updatedBo3MatchIds) {
    await upsertMatchupPost(matchId);

    if (options.postUpdates) {
      await postUpdate(matchId, [BO3_MATCHUP_UPDATE_LINE]);
    }
  }

  return {
    bo3UpdatedMatchIds: [...new Set(updatedBo3MatchIds)]
  };
}

function currentDateKey(date, timeZone) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(date);
}

async function postDailyReminderBatch(matches, dateKey) {
  if (matches.length === 0) {
    return;
  }

  const data = loadData();
  const firstMatch = matches[0];
  const firstDate = new Date(firstMatch.start_timestamp * 1000);

  await upsertTrackedWebhookPost({
    kind: "reminder_day_header",
    uniqueKeys: ["kind", "date_key"],
    webhookKind: "reminders",
    content: renderDailyReminderHeader(firstDate, data.season),
    extra: { date_key: dateKey }
  });

  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const assignmentSnapshot = getAssignmentSnapshot(loadData(), match.id);

    await upsertTrackedWebhookPost({
      kind: "reminder_day_match",
      matchId: match.id,
      uniqueKeys: ["kind", "match_id", "date_key"],
      webhookKind: "reminders",
      content: renderMatchCard(loadData(), match, {
        plainTeamNames: loadData().state.season_messages_frozen
      }),
      extra: {
        date_key: dateKey,
        assignment_snapshot: assignmentSnapshot,
        created_at: new Date().toISOString()
      }
    });

    if (index < matches.length - 1) {
      await upsertTrackedWebhookPost({
        kind: "reminder_day_spacer",
        uniqueKeys: ["kind", "date_key", "spacer_index"],
        webhookKind: "reminders",
        content: SPACER_MESSAGE,
        extra: {
          date_key: dateKey,
          spacer_index: index + 1
        }
      });
    }
  }

  markDailyReminderSent(dateKey);
}

async function postOneHourReminder(matchId) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === matchId);

  if (!match) {
    throw new Error(`Missing match ${matchId}`);
  }

  const now = new Date();
  const leadMinutes = Math.max(1, Math.ceil((match.start_timestamp * 1000 - now.getTime()) / 60000));

  const record = await upsertTrackedWebhookPost({
    kind: "reminder_one_hour",
    matchId,
    uniqueKeys: ["kind", "match_id", "scheduled_start_timestamp"],
    webhookKind: "reminders",
    content: renderOneHourReminder(data, match, {
      plainTeamNames: data.state.season_messages_frozen,
      leadMinutes,
      now
    }),
    extra: {
      scheduled_start_timestamp: match.start_timestamp,
      assignment_snapshot: getAssignmentSnapshot(data, matchId),
      reminder_lead_minutes: leadMinutes,
      created_at: new Date().toISOString()
    }
  });

  recordReminderSent(matchId, "one_hour", {
    message_id: record.message_id,
    scheduled_start_timestamp: match.start_timestamp
  });

  if (getTrackedPost(loadState(), "matchup", matchId)) {
    await upsertMatchupPost(matchId);
  }

  return record;
}

function reminderDateKeyForTimestamp(timestampSeconds, season = loadData().season) {
  if (!timestampSeconds) {
    return null;
  }

  return currentDateKey(
    new Date(timestampSeconds * 1000),
    season.timezone || "Australia/Brisbane"
  );
}

function resetRemindersForRescheduledMatch(matchId, newTimestamp) {
  clearReminderSent(matchId, "one_hour");
  clearReminderSent(matchId, "match_started");

  const dateKey = reminderDateKeyForTimestamp(newTimestamp);

  if (dateKey) {
    clearDailyReminderSent(dateKey);
  }
}

function hasOneHourReminderBeenSentForSchedule(data, match) {
  const startMs = Number(match?.start_timestamp || 0) * 1000;

  if (!startMs) {
    return false;
  }

  const earliestValidSentAt = startMs - 61 * 60 * 1000;
  return data.state.sent_reminders.some((item) => {
    if (item.match_id !== match.id || item.reminder_type !== "one_hour") {
      return false;
    }

    if (Number(item.scheduled_start_timestamp || 0) === match.start_timestamp) {
      return true;
    }

    const sentAt = Date.parse(item.sent_at || "");
    return Number.isFinite(sentAt) && sentAt >= earliestValidSentAt && sentAt <= startMs;
  });
}

async function processResultBuilderMatchDayPrompts(matches) {
  for (const match of matches) {
    if (!resultBuilderOfficials(loadData(), match.id).main_referee) continue;
    try {
      await resultBuilderMutex.run("workflow", () => prepareResultBuilderForMatchDay(match.id));
    } catch (error) {
      console.warn(`Could not prepare a result-builder slot for ${match.reference_id}; it will retry with the reminder worker.`);
      console.warn(error);
    }
  }
}

async function processResultBuilderMatchLinkReminders(now = new Date()) {
  const data = loadData();
  for (const builder of activeResultBuilders(data.state)) {
    const match = currentPublicationMatch(data, builder.match_id);
    if (
      !match ||
      match.status !== "scheduled" ||
      builder.match_link ||
      !builder.match_link_prompt_message_id
    ) {
      continue;
    }

    const lastPromptAt = Date.parse(
      builder.match_link_reminded_at || builder.match_link_prompted_at || ""
    );
    if (!Number.isFinite(lastPromptAt) || now.getTime() - lastPromptAt < RESULT_BUILDER_LINK_REMINDER_MS) {
      continue;
    }

    const mainReferee = resultBuilderOfficials(loadData(), match.id).main_referee;
    if (!mainReferee) continue;
    const channel = await resultBuilderChannel(match.id);
    const reminder = await channel.send({
      content: `${mentionUser(mainReferee)}\n\nReminder to set the match link!`,
      reply: {
        messageReference: builder.match_link_prompt_message_id,
        failIfNotExists: false
      },
      allowedMentions: { parse: [], users: [mainReferee], roles: [] }
    });

    if (builder.match_link_reminder_message_id) {
      await channel.messages.delete(builder.match_link_reminder_message_id).catch((error) => {
        if (Number(error?.code) !== 10008) throw error;
      });
    }
    updateResultBuilder(match.id, {
      match_link_reminder_message_id: reminder.id,
      match_link_reminded_at: now.toISOString()
    });
  }
}

async function postDueReminders(now = new Date()) {
  const data = loadData();
  const timeZone = data.season.timezone || "Australia/Brisbane";
  const nowMs = now.getTime();
  const dateKey = currentDateKey(now, timeZone);
  const parts = localTimeParts(now, timeZone);
  const todaysMatches = sortByTimestamp(
    data.matches.filter(
      (match) =>
        match.season_id === data.season.id &&
        match.start_timestamp &&
        match.status !== "completed" &&
        match.start_timestamp * 1000 > nowMs &&
        isSameDateInTimeZone(now, new Date(match.start_timestamp * 1000), timeZone)
    )
  );
  const summary = {
    dailyReminderPosted: false,
    oneHourRemindersPosted: 0
  };

  if (
    (parts.hour > 7 || (parts.hour === 7 && parts.minute >= 0)) &&
    todaysMatches.length > 0 &&
    !hasDailyReminderBeenSent(data, dateKey)
  ) {
    await postDailyReminderBatch(todaysMatches, dateKey);
    summary.dailyReminderPosted = true;
  }

  if (parts.hour > 7 || (parts.hour === 7 && parts.minute >= 0)) {
    await processResultBuilderMatchDayPrompts(todaysMatches);
    await processResultBuilderMatchLinkReminders(now);
  }

  for (const match of data.matches.filter(
    (item) => item.season_id === data.season.id
  )) {
    if (!match.start_timestamp || match.status === "completed") {
      continue;
    }

    const startMs = match.start_timestamp * 1000;
    const msUntilStart = startMs - nowMs;

    if (
      msUntilStart <= 0 &&
      !hasReminderBeenSent(loadData(), match.id, "match_started") &&
      getTrackedPost(loadState(), "matchup", match.id)
    ) {
      await upsertMatchupPost(match.id);
      recordReminderSent(match.id, "match_started", {
        scheduled_start_timestamp: match.start_timestamp
      });
      continue;
    }

    if (
      msUntilStart <= 60 * 60 * 1000 &&
      msUntilStart > 0 &&
      !hasOneHourReminderBeenSentForSchedule(loadData(), match)
    ) {
      await postOneHourReminder(match.id);
      summary.oneHourRemindersPosted += 1;
    }
  }

  return summary;
}

function rescheduleButtons(requestId, disabled = false) {
  return [
    new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`reschedule:accept:${requestId}`)
        .setLabel("Accept")
        .setStyle(ButtonStyle.Success)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`reschedule:deny:${requestId}`)
        .setLabel("Deny")
        .setStyle(ButtonStyle.Danger)
        .setDisabled(disabled),
      new ButtonBuilder()
        .setCustomId(`reschedule:revoke:${requestId}`)
        .setLabel("Revoke")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(disabled)
    )
  ];
}

function brisbaneTimestamp(year, month, day, hour, minute = 0) {
  return Math.floor(Date.UTC(year, month - 1, day, hour - 10, minute) / 1000);
}

function followingThursdayDeadline(timestampSeconds) {
  const parts = localTimeParts(new Date(timestampSeconds * 1000), "Australia/Brisbane");
  const weekdayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    parts.weekday
  );
  let daysUntilThursday = (4 - weekdayIndex + 7) % 7;

  if (daysUntilThursday === 0) {
    daysUntilThursday = 7;
  }

  return brisbaneTimestamp(parts.year, parts.month, parts.day + daysUntilThursday, 21, 0);
}

function nativePickemSafetyDeadline(match) {
  if (!match?.start_timestamp) {
    return null;
  }

  // Discord only accepts a whole-hour native poll duration. Keep the native
  // poll alive through Thursday 9 PM following the match week, while the
  // durable close job ends it at the exact scheduled match timestamp.
  return Math.max(
    Number(match.start_timestamp),
    followingThursdayDeadline(Number(match.start_timestamp))
  );
}

function ensureRescheduleDeadline(match) {
  const deadline = rescheduleDeadlineForMatch(match);

  if (deadline && deadline !== match.reschedule_deadline_timestamp) {
    updateMatch(match.id, { reschedule_deadline_timestamp: deadline });
  }

  return deadline;
}

function rescheduleTimeError(
  timestampSeconds,
  nowSeconds = Math.floor(Date.now() / 1000),
  deadlineTimestamp = null
) {
  if (timestampSeconds <= nowSeconds) {
    return "You cannot reschedule a match to a time that has already passed.";
  }

  if (deadlineTimestamp && timestampSeconds > deadlineTimestamp) {
    return `Matches cannot be rescheduled past <t:${deadlineTimestamp}:F>.`;
  }

  return null;
}

function parseBrisbaneTimestamp(dateInput, timeInput) {
  const dateMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dateInput || "").trim());
  const timeMatch = /^(\d{1,2}):(\d{2})\s*([AaPp][Mm])$/.exec(String(timeInput || "").trim());

  if (!dateMatch) {
    throw new Error("Date must use DD/MM/YYYY format.");
  }

  if (!timeMatch) {
    throw new Error("Time must use h:mm AM/PM format.");
  }

  const day = Number(dateMatch[1]);
  const month = Number(dateMatch[2]);
  const year = Number(dateMatch[3]);
  let hour = Number(timeMatch[1]);
  const minute = Number(timeMatch[2]);
  const meridiem = timeMatch[3].toUpperCase();

  if (hour < 1 || hour > 12 || minute < 0 || minute > 59) {
    throw new Error("The provided time is invalid.");
  }

  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new Error("The provided date is invalid.");
  }

  if (meridiem === "AM" && hour === 12) {
    hour = 0;
  } else if (meridiem === "PM" && hour !== 12) {
    hour += 12;
  }

  const timestamp = brisbaneTimestamp(year, month, day, hour, minute);
  const parsed = localTimeParts(new Date(timestamp * 1000), "Australia/Brisbane");

  if (
    parsed.year !== year ||
    parsed.month !== month ||
    parsed.day !== day ||
    parsed.hour !== hour ||
    parsed.minute !== minute
  ) {
    throw new Error("The provided date is invalid.");
  }

  return timestamp;
}

function getOpposingTeamId(match, requesterTeamId) {
  if (isByeMatch(match)) {
    return null;
  }

  if (match.team_a_id === requesterTeamId) {
    return match.team_b_id;
  }

  if (match.team_b_id === requesterTeamId) {
    return match.team_a_id;
  }

  return null;
}

function canManageRescheduleAsTeam(data, request, userId, teamId) {
  const context = leadershipContextForUser(data, currentSeasonId(data), userId);
  return context?.team?.id === teamId;
}

function rescheduleResponderFields(data, request, interaction, teamId) {
  if (isCouncilOrAdmin(interaction)) {
    return {
      responded_by_user_id: interaction.user.id,
      responded_by_team_id: null,
      responded_by_role_label: "Council",
      responded_at: new Date().toISOString()
    };
  }

  return {
    responded_by_user_id: interaction.user.id,
    responded_by_team_id: teamId,
    responded_by_role_label: getCaptainRoleForTeamUser(data, teamId, interaction.user.id),
    responded_at: new Date().toISOString()
  };
}

function rescheduleButtonPermissionMessage(action) {
  if (action === "revoke") {
    return "### This button is not meant for you.\nOnly a listed Captain or Vice Captain of the requesting team is able to revoke this reschedule request.";
  }

  return "### This button is not meant for you.\nOnly a listed Captain or Vice Captain of the pending team is able to accept or deny this reschedule request.";
}

function findPendingRescheduleRequest(data, matchId) {
  return data.reschedules.find(
    (request) =>
      request.match_id === matchId &&
      request.status === "pending"
  ) || null;
}

async function disableRescheduleRequestMessage(postRecord, request) {
  const data = loadData();
  const match = data.matches.find((item) => item.id === request.match_id);

  if (!match || !postRecord?.message_id) {
    return;
  }

  const payload = createPayload(
    renderRescheduleRequest(data, match, request, {
      plainTeamNames: data.state.season_messages_frozen
    }),
    {
      components: rescheduleButtons(request.id, true)
    }
  );

  if (postRecord.webhook_kind) {
    await editWebhookMessage(postRecord.webhook_kind, postRecord.message_id, payload);
    return;
  }

  await editBotChannelMessage(postRecord.channel_id, postRecord.message_id, payload);
}

async function cancelPendingRescheduleRequestsForMatch(
  matchId,
  respondedByUserId,
  cancelledReason,
  excludedRequestId = null
) {
  const data = loadData();
  const pendingRequests = data.reschedules.filter(
    (request) =>
      request.match_id === matchId &&
      request.id !== excludedRequestId &&
      request.status === "pending"
  );

  for (const request of pendingRequests) {
    upsertRescheduleRequest(request.id, {
      status: "cancelled",
      responded_by_user_id: respondedByUserId,
      responded_at: new Date().toISOString(),
      cancelled_reason: cancelledReason
    });

    const trackedPost = getTrackedPost(
      loadData().state,
      (post) => post.kind === "reschedule_request" && post.request_id === request.id
    );

    if (trackedPost) {
      await disableRescheduleRequestMessage(
        trackedPost,
        getRescheduleRequestById(loadData(), request.id)
      );
    }
  }
}

async function cancelOtherPendingRescheduleRequests(matchId, acceptedRequestId, respondedByUserId) {
  await cancelPendingRescheduleRequestsForMatch(
    matchId,
    respondedByUserId,
    "Another reschedule request was accepted for this match.",
    acceptedRequestId
  );
}

function removedAssignmentLines(data, assignments) {
  const lines = [];

  for (const assignment of assignments) {
    const userId = assignmentDiscordId(data, assignment);

    if (!userId) {
      continue;
    }

    lines.push(`${mentionUser(userId)} has been removed from ${POSITION_LABELS[assignment.role_type]} by default`);
  }

  return lines;
}

function rescheduleRemovalNoteLines(removalLines) {
  if (removalLines.length === 0) {
    return [];
  }

  return [
    "-# All match personnel are removed by default when matches are rescheduled to prevent potential conflicts.",
    "-# Please claim this match using `/claim` as soon as possible if you'd like to reclaim it."
  ];
}

async function refreshTrackedMessages(predicate = null) {
  const data = loadData();
  const result = {
    matched: 0,
    updated: 0,
    failures: []
  };

  for (const post of data.state.posts) {
    if (predicate && !predicate(post)) {
      continue;
    }

    if (!post.message_id) {
      continue;
    }

    let mentions;
    const match = post.match_id ? currentPublicationMatch(data, post.match_id) : null;
    if (post.match_id && !match) continue;
    let content = null;
    let components = undefined;

    if (post.kind === "matchup" && match) {
      content = renderMatchCard(data, match, {
        plainTeamNames: data.state.season_messages_frozen
      });
    } else if (post.kind === "result" && match) {
      const result = getResultForMatch(data, match.id);

      if (result) {
        mentions = resultAllowedMentions(data, match, result);
        content = renderResultPost(data, match, result, {
          plainTeamNames: data.state.season_messages_frozen
        });
      }
    } else if (post.kind === "vod" && match) {
      const result = getResultForMatch(data, match.id);

      if (result?.vod_url) {
        content = renderLeagueVodPost(data, match, result);
      }
    } else if (post.kind === "stats" && match) {
      const result = getResultForMatch(data, match.id);

      if (result?.stats_url) {
        content = renderLeagueStatsPost(data, match, result);
      }
    } else if (post.kind === "update" && match) {
      const matchupPost = getTrackedPost(data.state, "matchup", match.id);
      const renderData = dataWithAssignmentSnapshot(data, match.id, post.assignment_snapshot);
      content = renderUpdatePost(
        renderData,
        match,
        {
          action_lines: post.action_lines || [],
          note_lines: post.note_lines || []
        },
        {
          plainTeamNames: data.state.season_messages_frozen,
          matchupLink: buildJumpLink(matchupPost)
        }
      );
    } else if (post.kind === "reminder_day_match" && match) {
      content = renderMatchCard(
        dataWithAssignmentSnapshot(data, match.id, post.assignment_snapshot),
        match,
        {
          plainTeamNames: data.state.season_messages_frozen
        }
      );
    } else if (post.kind === "reminder_one_hour" && match) {
      content = renderOneHourReminder(
        dataWithAssignmentSnapshot(data, match.id, post.assignment_snapshot),
        match,
        {
          plainTeamNames: data.state.season_messages_frozen,
          leadMinutes: post.reminder_lead_minutes
        }
      );
    } else if (post.kind === "pickem_announcement" && match) {
      content = renderPickemAnnouncement(data, match);
    } else if (post.kind === "pickem_close_notice" && match) {
      content = renderPickemCloseNotice(match);
    } else if (post.kind === "reschedule_request" && match) {
      const request = getRescheduleRequestById(data, post.request_id);

      if (request) {
        content = renderRescheduleRequest(data, match, request, {
          plainTeamNames: data.state.season_messages_frozen
        });
        components = rescheduleButtons(request.id, request.status !== "pending");
      }
    }

    if (!content) {
      continue;
    }

    result.matched += 1;

    try {
      const payload = createPayload(content, {
        components, ...(mentions ? { allowedMentions: mentions } : {})
      });

      if (post.webhook_kind) {
        await editWebhookMessage(post.webhook_kind, post.message_id, payload);
      } else {
        await editBotChannelMessage(post.channel_id, post.message_id, payload);
      }

      result.updated += 1;
    } catch (error) {
      console.warn(`Failed to refresh tracked message ${post.message_id}.`);
      console.warn(error);
      result.failures.push({
        kind: post.kind,
        matchId: post.match_id || null,
        messageId: post.message_id,
        code: Number(error?.code) || null,
        stale: isUnknownDiscordMessageError(error),
        message: String(error.message || error).slice(0, 180)
      });
    }
  }

  return result;
}

async function refreshAllTrackedMessages() {
  hydrateHistoricalAssignmentSnapshots();
  await refreshTrackedMessages();
}

async function importSeasonFourQualifierRound(roundNumber) {
  const sheetRows = await readSeasonFourQualifierRound(roundNumber);
  const imported = buildSeasonFourQualifierRoundImport(
    loadData(),
    roundNumber,
    sheetRows
  );

  for (const match of imported.matches) {
    upsertMatch(match.id, match);
  }

  for (const seed of imported.seedAssignments) {
    if (Number.isInteger(seed.initialSeed)) {
      updateSeasonTeam("s4", seed.teamId, {
        initial_seed: seed.initialSeed
      });
    }
  }

  await flushDataStore();
  return imported.matches;
}

async function importSeasonFourQualifierRoundOne() {
  return importSeasonFourQualifierRound(1);
}

async function importSeasonFourPlayoffRound(roundNumber) {
  const sheetRows = await readSeasonFourPlayoffRound(roundNumber);
  const imported = buildSeasonFourPlayoffRoundImport(
    loadData(),
    roundNumber,
    sheetRows
  );

  for (const match of imported.matches) {
    upsertMatch(match.id, match);
  }

  for (const seed of imported.seedAssignments) {
    updateSeasonTeam("s4", seed.teamId, {
      playoff_seed: seed.playoffSeed
    });
  }

  await flushDataStore();
  return imported.matches;
}

function normaliseRosterLockSheetName(value) {
  return String(value || "")
    .normalize("NFKC")
    .trim()
    .replace(/^@/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();
}

const ROSTER_LOCK_FIELD_NAMES = [
  "roster_lock_round",
  "roster_lock_stage",
  "roster_lock_start_round",
  "roster_lock_until_round",
  "roster_locked_team_id",
  "roster_locked_at",
  "roster_lock_source",
  "roster_lock_match_id"
];

function rosterLockFields(shouldLock, membership, now, source = "teams_sheet") {
  if (shouldLock && source === "match_deadline") {
    return {
      roster_lock_round: membership.roster_lock_round ?? null,
      roster_lock_stage: membership.roster_lock_stage ?? null,
      roster_lock_start_round: membership.roster_lock_start_round ?? null,
      roster_lock_until_round: membership.roster_lock_until_round ?? null,
      roster_locked_team_id: membership.team_id,
      roster_locked_at: membership.roster_locked_at || now,
      roster_lock_source: source,
      roster_lock_match_id: membership.roster_lock_match_id ?? null
    };
  }

  return {
    roster_lock_round: null,
    roster_lock_stage: null,
    roster_lock_start_round: null,
    roster_lock_until_round: null,
    roster_locked_team_id: shouldLock ? membership.team_id : null,
    roster_locked_at: shouldLock ? membership.roster_locked_at || now : null,
    roster_lock_source: shouldLock ? source : null,
    roster_lock_match_id: null
  };
}

function hasCurrentSeasonQualifierRound(data, roundNumber) {
  return data.matches.some(
    (match) =>
      match.season_id === data.season.id &&
      normaliseId(match.stage_type) === "qualifiers" &&
      Number(match.round_number) === Number(roundNumber)
  );
}

async function ensureSeasonFourQualifierRoundAvailable(roundNumber) {
  const data = loadData();

  if (data.season.id !== "s4" || hasCurrentSeasonQualifierRound(data, roundNumber)) {
    return data.matches;
  }

  return importSeasonFourQualifierRound(roundNumber);
}

async function reconcileSeasonFourQualifierRoundsFromSheet() {
  if (loadData().season.id !== "s4") {
    return { imported: 0, failures: [] };
  }

  let imported = 0;
  const failures = [];

  for (const roundNumber of [1, 2, 3]) {
    try {
      const matches = await importSeasonFourQualifierRound(roundNumber);
      imported += matches.length;
    } catch (error) {
      failures.push({ roundNumber, error });
    }
  }

  return { imported, failures };
}

async function reconcileSeasonFourPlayoffRoundOneFromSheet() {
  if (loadData().season.id !== "s4") {
    return { imported: 0, failure: null };
  }

  try {
    const matches = await importSeasonFourPlayoffRound(1);
    return { imported: matches.length, failure: null };
  } catch (error) {
    return { imported: 0, failure: error };
  }
}

function rosterLockFieldsChanged(membership, nextFields) {
  return ROSTER_LOCK_FIELD_NAMES.some(
    (field) => (membership[field] ?? null) !== (nextFields[field] ?? null)
  );
}

function rosterLockCellMatchesPerson(cellValue, person) {
  const actual = normaliseRosterLockSheetName(cellValue);

  return Boolean(actual) && [
    person?.roblox_username,
    person?.roblox_display_name,
    person?.display_name,
    person?.discord_id
  ]
    .map(normaliseRosterLockSheetName)
    .filter(Boolean)
    .includes(actual);
}

function planSpreadsheetRosterLockRefresh(data, cellsByTeamSlot, options = {}) {
  const seasonId = options.seasonId || currentSeasonId(data);
  const now = options.now || new Date().toISOString();
  const updatesById = new Map();
  const roleChanges = [];
  const warnings = [];
  const lockedMembershipIds = new Set();

  for (const cellGroup of cellsByTeamSlot || []) {
    const seasonTeam = data.seasonTeams.find(
      (item) =>
        item.season_id === seasonId &&
        item.status === "active" &&
        Number(item.slot_number) === Number(cellGroup.slot)
    );

    if (!seasonTeam) {
      continue;
    }

    const roster = getActiveRosterForTeam(data, seasonId, seasonTeam.team_id);

    for (const [index, cell] of (cellGroup.cells || []).entries()) {
      if (cell?.rosterLocked !== true) {
        continue;
      }

      const matches = roster.filter((membership) => rosterLockCellMatchesPerson(
        cell.value,
        data.people.find((person) => person.id === membership.person_id)
      ));

      if (matches.length !== 1) {
        warnings.push(
          `Could not resolve highlighted roster-lock cell at team slot ${cellGroup.slot}, player cell ${index + 1}: "${cell?.value || "blank"}".`
        );
        continue;
      }

      const membership = matches[0];
      if (
        membership.role === "captain" ||
        seasonTeam.captain_person_id === membership.person_id
      ) {
        warnings.push(
          `Ignored highlighted roster-lock cell at team slot ${cellGroup.slot}, player cell ${index + 1}: Captains are exempt from roster locking.`
        );
        continue;
      }

      lockedMembershipIds.add(membership.id);
    }
  }

  for (const membership of data.rosterMemberships || []) {
    if (membership.season_id !== seasonId) {
      continue;
    }

    const sheetLocked = lockedMembershipIds.has(membership.id);
    // Durable team-level match locks own the transaction boundary. Membership
    // lock fields and the Discord role remain spreadsheet-authoritative, so a
    // removed highlight is not silently reintroduced by a team deadline.
    const shouldPersistMembershipLock = membership.status === "active" && sheetLocked;
    const shouldHoldRole = shouldPersistMembershipLock;
    const nextFields = rosterLockFields(
      shouldPersistMembershipLock,
      membership,
      now,
      "teams_sheet"
    );

    if (rosterLockFieldsChanged(membership, nextFields)) {
      updatesById.set(membership.id, { id: membership.id, ...nextFields });
    }

    if (membership.status === "active") {
      roleChanges.push({
        membershipId: membership.id,
        person: data.people.find((person) => person.id === membership.person_id) || null,
        sheetLocked,
        shouldLock: shouldHoldRole
      });
    }
  }

  return {
    updates: [...updatesById.values()],
    roleChanges,
    warnings
  };
}

async function refreshRosterLocksFromSpreadsheet(interaction, data) {
  if (data.season.id === 's5') {
    // S4 cell highlights must never remove S5's explicitly assigned lock roles.
    const snapshot = playerStatus.discordStatusSnapshot(await fetchConfiguredGuildMembers());
    mutateState(state => ({ ...state, ...snapshot, s5_profile_revision: (state.s5_profile_revision || 0) + 1 }));
    await flushDataStore();
    return { locked: snapshot.roster_locked_discord_ids.length, warnings: [] };
  }
  const cellsByTeamSlot = await readSeasonFourRosterLockCells();
  const { updates, roleChanges, warnings } = planSpreadsheetRosterLockRefresh(
    data,
    cellsByTeamSlot
  );
  const teamLockBackfill = planMatchDeadlineTeamLockBackfill(data);

  if (updates.length > 0) {
    applyRosterMembershipChanges({ updates });
  }
  if (teamLockBackfill.length > 0) {
    mutateState((state) => ({
      ...state,
      match_deadline_team_locks: [
        ...(state.match_deadline_team_locks || []),
        ...teamLockBackfill
      ]
    }));
    queueDataStoreAuditEvent("transactions.match_team_locks_backfilled", null, {
      lock_count: teamLockBackfill.length,
      team_ids: teamLockBackfill.map((lock) => lock.team_id),
      match_ids: [...new Set(teamLockBackfill.map((lock) => lock.match_id))]
    });
  }
  if (updates.length > 0 || teamLockBackfill.length > 0) {
    await flushDataStore();
  }

  const expectedLockUserIds = new Set(
    roleChanges
      .filter(({ person, shouldLock }) => shouldLock && person?.discord_id)
      .map(({ person }) => person.discord_id)
  );

  for (const { person, shouldLock } of roleChanges) {
    // Removals are deliberately handled by the guild-role sweep below. This
    // avoids stale database identities (including users no longer in the
    // guild) obscuring an otherwise successful spreadsheet refresh.
    if (!shouldLock) {
      continue;
    }

    if (!person?.discord_id) {
      warnings.push("Could not assign a roster lock role because a locked player has no Discord ID.");
      continue;
    }

    const warning = await tryAddMemberRole(
      interaction,
      person.discord_id,
      ROSTER_LOCKED_ROLE_ID,
      `${seasonDisplayName(data)} Round II spreadsheet roster lock`,
      "roster locked role"
    );

    if (warning) {
      warnings.push(warning);
    }

  }

  const roleMemberResult = await fetchRoleMemberIds(interaction, ROSTER_LOCKED_ROLE_ID);
  if (roleMemberResult.warning) {
    warnings.push(roleMemberResult.warning);
  }
  if (roleMemberResult.userIds) {
    for (const userId of roleMemberResult.userIds) {
      if (expectedLockUserIds.has(userId)) {
        continue;
      }
      const warning = await tryRemoveMemberRole(
        interaction,
        userId,
        ROSTER_LOCKED_ROLE_ID,
        `${seasonDisplayName(data)} Round II spreadsheet roster unlock`,
        "roster locked role"
      );
      if (warning) {
        warnings.push(warning);
      }
    }
  }

  return { locked: roleChanges.filter((item) => item.shouldLock).length, warnings };
}

async function syncQualifierSheetMatchesWarning(matches, options = {}) {
  const matchIds = (matches || []).map((match) => match.id).filter(Boolean);
  const [qualifierError, playoffError] = await Promise.all([
    qualifierSheetSyncService.syncMatches(matchIds, options),
    playoffSheetSyncService.syncMatches(matchIds, options)
  ]);

  if (!qualifierError && !playoffError) {
    return "";
  }

  const warnings = [];

  if (qualifierError) {
    console.error("Google Sheets QUALIFIERS sync failed; its durable job will retry.");
    console.error(qualifierError);
    warnings.push(`QUALIFIERS: ${qualifierError.message}`);
  }

  if (playoffError) {
    console.error("Google Sheets PLAYOFFS sync failed; its durable job will retry.");
    console.error(playoffError);
    warnings.push(`PLAYOFFS: ${playoffError.message}`);
  }

  return `\nNote: Google Sheets sync failed and was queued for retry: ${warnings.join("; ")}`;
}

async function syncQualifierSheetMatchWarning(matchId, options = {}) {
  const match = loadData().matches.find((item) => item.id === matchId);
  return match ? syncQualifierSheetMatchesWarning([match], options) : "";
}

async function commenceRoundMatches(matches) {
  const data = loadData();
  markSeasonStageFromMatch(matches[0]);
  markRoundCommenced(matches[0]);
  await flushDataStore();
  const result = await commenceRoundMatchupBlock(matches, data, { throttleMs: 0 });
  await upsertRoundHeaders(matches[0], matches, { throttleMs: 0 });
  return result;
}

async function commenceRoundMatchupBlock(matches, initialData = loadData(), options = {}) {
  const data = initialData;
  markSeasonStageFromMatch(matches[0]);
  await upsertRoundHeaderPost("matchups", matches[0], options);

  const existingPosts = matches.filter((match) => getTrackedPost(data.state, "matchup", match.id));
  const scaffoldExists = hasTrackedRoundScaffold(data.state, matches[0]);

  if (!scaffoldExists || existingPosts.length !== matches.length) {
    await rebuildRoundMatchupBlock(matches, options);
    return `Rebuilt the ${formatStageLabel(matches[0])} matchup block.`;
  }

  await upsertRoundHeaderPost("matchups", matches[0], options);
  await upsertRoundIntroPost(matches[0], matches, options);

  for (let index = 0; index < matches.length; index += 1) {
    await upsertMatchupPost(matches[index].id, { allowUncommenced: true, ...options });

    if (index < matches.length - 1) {
      await upsertRoundSpacerPost(matches[0], index + 1, options);
    }
  }

  await upsertRoundFooterPost(matches[0], options);
  return `Refreshed the ${formatStageLabel(matches[0])} matchup block.`;
}

async function commenceRoundImmediately(matches) {
  markSeasonStageFromMatch(matches[0]);
  markRoundCommenced(matches[0]);
  // Persist the public commencement boundary before sending any public posts.
  await flushDataStore();

  const immediate = { throttleMs: 0 };
  await retireLegacyRoundPublicationJobs(matches[0]);
  const result = await commenceRoundMatchupBlock(matches, loadData(), immediate);
  await upsertRoundHeaders(matches[0], matches, immediate);
  await flushDataStore();
  return result;
}

async function handleCommence(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can commence matchup rounds.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const stage = interaction.options.getString("stage", true);
  const round = interaction.options.getInteger("round", true);
  const matchNumber = interaction.options.getInteger("match_number");
  await handleCommenceRound(interaction, stage, round, matchNumber);
}

async function handleCommenceRound(interaction, stage, round, matchNumber = null) {
  if (loadData().season.id === "s5" && normaliseId(stage) === "qualifiers" && round === 1) {
    const eligible = loadData().seasonTeams.filter((team) =>
      team.season_id === "s5" && team.status === "active" && team.registration_status === "enrolled").length;
    if (eligible < 6 || eligible > 8) {
      await interaction.editReply(`Season V needs 6–8 entered teams before commencing. Currently entered: ${eligible}.`);
      return false;
    }
  }

  if (
    loadData().season.id === "s4" &&
    normaliseId(stage) === "qualifiers" &&
    [1, 2, 3].includes(round)
  ) {
    await importSeasonFourQualifierRound(round);
  }

  if (
    loadData().season.id === "s4" &&
    normaliseId(stage) === "playoffs" &&
    [1, 2, 3, 4, 5].includes(round)
  ) {
    await importSeasonFourPlayoffRound(round);
  }

  const matches = getRoundMatches(stage, round, matchNumber);
  const formatError = seasonFiveRoundReleaseError(loadData(), normaliseId(stage), round, matches);
  if (formatError) {
    await interaction.editReply(formatError);
    return false;
  }

  if (matches.length === 0) {
    await interaction.editReply("No matches matched that stage and round.");
    return false;
  }

  const isSeasonFourQualifierFullRound =
    loadData().season.id === "s4" &&
    normaliseId(stage) === "qualifiers" &&
    !matchNumber;

  if (isSeasonFourQualifierFullRound && [2, 3].includes(round)) {
    if (
      round === 2 &&
      !transactionOpeningAlreadyPublished(loadState(), matches[0])
    ) {
      mutateState((state) => ({ ...state, transactions_open: false }));
      queueDataStoreAuditEvent("transactions.status_changed", interaction.user.id, {
        transactions_open: false,
        closed_for_stage: "qualifiers",
        closed_for_round: 2
      });
      await flushDataStore();
    }

    const result = await commenceRoundImmediately(matches);
    const sheetsWarning = await syncQualifierSheetMatchesWarning(matches);
    await interaction.editReply(
      `${result}${sheetsWarning}`
    );
    return true;
  }

  const sheetsWarning = await syncQualifierSheetMatchesWarning(matches);
  const result = await commenceRoundMatches(matches);
  await interaction.editReply(`${result}${sheetsWarning}`);
  return true;
}

async function handleRoundCommenceButton(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({ content: "Only Council can commence rounds.", flags: MessageFlags.Ephemeral });
    return;
  }
  const [, , seasonId, stage, roundText] = interaction.customId.split(":");
  const round = Number(roundText);
  if (seasonId !== loadData().season.id || !Number.isInteger(round) || round < 1) {
    await interaction.reply({ content: "This round control belongs to an archived season.", flags: MessageFlags.Ephemeral });
    return;
  }
  await ensureEphemeralDeferred(interaction);
  const matches = getRoundMatches(stage, round);
  if (!matches.length) { await interaction.editReply("No matches are prepared for this round yet."); return; }
  const commenced = await handleCommenceRound(interaction, stage, round);
  if (!commenced) return;
  await interaction.message.edit({ components: [] });
  await interaction.channel.send({
    embeds: [new EmbedBuilder().setColor(0x30a0fe).setTitle(`${stage} round ${round} commenced`)
      .setDescription([
        `**Matches:** ${matches.map((match) => `${match.team_a_id || "TBD"} vs ${match.team_b_id || "TBD"}`).join(" · ")}`,
        `**Transactions:** ${loadState().transactions_open ? "Open" : "Closed"}`,
        `**Commenced by:** <@${interaction.user.id}>`
      ].join("\n"))], allowedMentions: { parse: [] }
  });
}

async function handlePreview(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can preview matchup rounds.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const stage = interaction.options.getString("stage", true);


  const round = interaction.options.getInteger("round", true);
  let matches = getRoundMatches(stage, round);

  if (
    loadData().season.id === "s4" &&
    normaliseId(stage) === "qualifiers" &&
    [1, 2, 3].includes(round)
  ) {
    const previewRows = await readSeasonFourQualifierRound(round);
    const previewImport = buildSeasonFourQualifierRoundImport(
      loadData(),
      round,
      previewRows
    );
    matches = previewImport.matches;
  }

  if (
    loadData().season.id === "s4" &&
    normaliseId(stage) === "playoffs" &&
    [1, 2, 3, 4, 5].includes(round)
  ) {
    const previewRows = await readSeasonFourPlayoffRound(round);
    const previewImport = buildSeasonFourPlayoffRoundImport(
      loadData(),
      round,
      previewRows
    );
    matches = previewImport.matches;
  }

  if (matches.length === 0) {
    await interaction.editReply("No matches matched that stage and round.");
    return;
  }

  await sendRoundPreview(matches);
  await sendRoundPickemPreview(matches);

  await interaction.editReply(
    `Sent a ${formatStageLabel(matches[0])} preview to #formatting.`
  );
}

async function handleEvilPingCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can use evil ping.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  if (!interaction.guild) {
    await interaction.editReply("Evil ping can only be used in the AVL server.");
    return;
  }

  const selectedRole = interaction.options.getRole("role", true);
  await interaction.guild.members.fetch();
  const userIds = [...interaction.guild.members.cache.values()]
    .filter((member) => member.roles.cache.has(selectedRole.id))
    .map((member) => member.id)
    .sort();

  if (userIds.length === 0) {
    await interaction.editReply(`${selectedRole.name} has no members.`);
    return;
  }

  const messages = buildEvilPingMessages(userIds);

  for (const content of messages) {
    await sendBotChannelMessage("formatting", {
      content,
      allowedMentions: { parse: [] }
    });
  }

  const messageLabel = messages.length === 1 ? "message" : "messages";
  await interaction.editReply(
    `Sent ${userIds.length} non-pinging member mention${userIds.length === 1 ? "" : "s"} for ${selectedRole.name} to #formatting in ${messages.length} ${messageLabel}.`
  );
}

const RESULT_BUILDER_OFFICIAL_ROLES = [
  "main_referee",
  "side_referee",
  "recorder",
  "streamer"
];
const RESULT_BUILDER_COLORS = {
  primary: 0xffdbb7,
  success: 0xffdbb7,
  warning: 0xffdbb7,
  danger: 0xffdbb7
};
const resultBuilderEmbedTemplateKeys = new WeakMap();

function resultBuilderEmbed(title, description, options = {}) {
  const embed = new EmbedBuilder()
    .setColor(options.color || RESULT_BUILDER_COLORS.primary)
    .setTitle(title)
    .setDescription(description)
    .setTimestamp();

  if (options.fields?.length) {
    embed.addFields(options.fields);
  }

  if (options.footer) {
    embed.setFooter({ text: options.footer });
  }

  if (options.image) {
    embed.setImage(options.image);
  }

  resultBuilderEmbedTemplateKeys.set(embed, String(title));
  return embed;
}

function resultBuilderEmbedContext(match, startTimestamp = match?.start_timestamp) {
  const data = loadData();
  const teamA = match?.team_a_id ? resultBuilderTeam(data, match.team_a_id) : null;
  const teamB = match?.team_b_id ? resultBuilderTeam(data, match.team_b_id) : null;
  return {
    match_id: match?.id || null,
    team_a_name: teamA?.name || null,
    team_b_name: teamB?.name || null,
    start_timestamp: Number(startTimestamp || 0) || null
  };
}

async function resolveResultBuilderEmbedAssetReferences(value) {
  if (Array.isArray(value)) {
    return Promise.all(value.map((item) => resolveResultBuilderEmbedAssetReferences(item)));
  }
  if (value && typeof value === "object") {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [
      key,
      await resolveResultBuilderEmbedAssetReferences(item)
    ]));
    return Object.fromEntries(entries);
  }
  if (typeof value !== "string") return value;
  const reference = /^result-builder-asset:\/\/(\d+)\/(\d+)\/(\d+)$/.exec(value);
  if (!reference) return value;
  const channel = await resultBuilderSimulationChannel(reference[1]);
  const message = await channel.messages.fetch(reference[2]);
  const attachment = message.attachments?.get?.(reference[3]) ||
    [...(message.attachments?.values?.() || [])].find((item) => String(item.id) === reference[3]);
  if (!attachment?.url) throw new Error("A saved result-builder image is no longer available in #assets.");
  return attachment.url;
}

async function renderConfiguredResultBuilderEmbed(embed, context = {}, rehearsal = false) {
  const baseEmbed = typeof embed?.toJSON === "function" ? embed.toJSON() : structuredClone(embed || {});
  const templateKey = resultBuilderEmbedTemplateKeys.get(embed) || baseEmbed.title || "Untitled Embed";
  const state = loadState();
  const template = rehearsal && state.result_builder_simulation_templates?.[templateKey] ||
    state.result_builder_embed_templates?.[templateKey] || {};
  const renderedTemplate = await resolveResultBuilderEmbedAssetReferences(
    resolveResultBuilderEmbedTemplate(template, context)
  );
  return {
    base_embed: baseEmbed,
    embed: EmbedBuilder.from(applyEditableResultBuilderEmbed(baseEmbed, renderedTemplate)),
    template_key: templateKey
  };
}

function trackResultBuilderEmbedInstance(instance) {
  mutateState((state) => {
    const withoutMessage = (state.result_builder_embed_instances || []).filter((candidate) =>
      String(candidate.message_id) !== String(instance.message_id)
    );
    return {
      ...state,
      result_builder_embed_instances: [...withoutMessage, instance].slice(-1000)
    };
  });
}

function resultBuilderSettingsAsset(state = loadState()) {
  const asset = state.result_builder_settings_asset;
  return asset && typeof asset === "object" ? asset : null;
}

async function ensureResultBuilderSettingsAsset() {
  const channel = await fetchBotChannel("resultBuilderAssets");
  const existing = resultBuilderSettingsAsset();
  let message = null;

  if (existing?.message_id && String(existing.channel_id) === String(channel.id)) {
    message = await channel.messages.fetch(existing.message_id).catch((error) => {
      if (!isUnknownDiscordResource(error)) throw error;
      return null;
    });
  }

  if (!message) {
    message = await channel.send({
      content: [
        "## AVL Recorder Settings Reference",
        "Use this reference during the result-builder Recorder checks for graphics, effects, lighting, and hitfeed."
      ].join("\n"),
      files: [{
        attachment: config.resultBuilder.settingsAssetPath,
        name: "avl-recorder-settings-reference.png"
      }],
      allowedMentions: { parse: [] }
    });
  }

  const attachment = message.attachments.first();
  if (!attachment?.url) {
    throw new Error("The AVL Recorder settings reference message has no attachment URL.");
  }
  const asset = {
    channel_id: channel.id,
    message_id: message.id,
    message_url: message.url,
    attachment_url: attachment.url,
    updated_at: new Date().toISOString()
  };
  mutateState((state) => ({ ...state, result_builder_settings_asset: asset }));
  return asset;
}

function resultBuilderButtonRow(buttons) {
  return new ActionRowBuilder().addComponents(
    ...buttons.map((button) => {
      const component = new ButtonBuilder()
        .setLabel(button.label)
        .setStyle(button.style)
        .setDisabled(Boolean(button.disabled));
      return button.url
        ? component.setURL(button.url)
        : component.setCustomId(button.id);
    })
  );
}

function resultBuilderActionId(matchId, action) {
  return `result_builder:${action}:${matchId}`;
}

function resultBuilderOfficials(data, matchId) {
  return Object.fromEntries(RESULT_BUILDER_OFFICIAL_ROLES.map((roleType) => [
    roleType,
    assignmentDiscordId(data, getAssignment(data, matchId, roleType)) || null
  ]));
}

function resultBuilderOfficialIds(officials) {
  return [...new Set(
    RESULT_BUILDER_OFFICIAL_ROLES.map((roleType) => officials?.[roleType]).filter(Boolean)
  )];
}

function resultBuilderOfficialsDescription(officials) {
  return [
    `**Main Referee:** ${officials.main_referee ? mentionUser(officials.main_referee) : "N/A"}`,
    `**Side Referee:** ${officials.side_referee ? mentionUser(officials.side_referee) : "N/A"}`,
    `**Recorder:** ${officials.recorder ? mentionUser(officials.recorder) : "N/A"}`,
    `**Streamer:** ${officials.streamer ? mentionUser(officials.streamer) : "N/A"}`
  ].join("\n");
}

function updateResultBuilder(matchId, fields) {
  let updated = null;
  mutateState((state) => {
    const current = resultBuilderForMatch(state, matchId) || { match_id: matchId };
    updated = {
      ...current,
      ...fields,
      match_id: matchId,
      updated_at: new Date().toISOString()
    };
    return upsertResultBuilderRecord(state, updated);
  });
  return updated;
}

function resultBuilderRouteForMatch(matchId) {
  const builder = resultBuilderForMatch(loadState(), matchId);
  return resultBuilderRoute(config.resultBuilder, matchId, builder?.slot_index || null);
}

function resultBuilderSlotIndex(builder) {
  const slotIndex = Number(builder?.slot_index);
  if (Number.isInteger(slotIndex) && slotIndex > 0) return slotIndex;
  return resultBuilderRoute(config.resultBuilder, builder?.match_id).slotIndex;
}

function occupiedResultBuilderSlotIndexes(data, exceptMatchId = null) {
  return new Set(
    activeResultBuilders(data.state)
      .filter(builder => builder.match_id !== exceptMatchId)
      .map(resultBuilderSlotIndex)
      .concat((data.state.result_builders || []).filter(b => b.match_id !== exceptMatchId &&
        (b.slot_reserved || hasManagedPanelAccess(b))).map(resultBuilderSlotIndex))
  );
}

function ensureResultBuilderSlot(matchId) {
  const data = loadData();
  const existing = resultBuilderForMatch(data.state, matchId);
  if (existing?.panel_cleanup_pending) throw new Error("Match panel cleanup is pending.");
  const occupied = occupiedResultBuilderSlotIndexes(data, matchId);
  if (
    Number.isInteger(Number(existing?.slot_index)) &&
    Number(existing.slot_index) > 0 &&
    !occupied.has(Number(existing.slot_index)) &&
    existing.status !== "hidden"
  ) {
    return existing;
  }

  if (existing && hasManagedPanelAccess(existing)) {
    throw Error('This match still has grants in its old slot. Resolve that slot before moving the match.');
  }
  const slotIndex = config.resultBuilder.slots.findIndex((slot, index) =>
    !occupied.has(index + 1) &&
    config.channels[slot.officialsChannelKind] &&
    config.channels[slot.matchLinksChannelKind]
  ) + 1;

  if (slotIndex <= 0) {
    throw new Error("All three league match slots are currently occupied; this match will start automatically when the next slot is free.");
  }

  return updateResultBuilder(matchId, { slot_index: slotIndex, slot_reserved: true, status: "preparing_panel" });
}

function resultBuilderOfficialsChannelId(matchId) {
  const route = resultBuilderRouteForMatch(matchId);
  return config.channels[route.officialsChannelKind] || null;
}

function resultBuilderMatchLinksChannelId(matchId) {
  const route = resultBuilderRouteForMatch(matchId);
  return config.channels[route.matchLinksChannelKind] || null;
}

function matchLinkAudience(data, match, builder, options = {}) {
  const officials = resultBuilderOfficialIds(resultBuilderOfficials(data, match.id));
  const leadership = resultBuilderLeadershipIds(data, match);
  const teams = [match.team_a_id, match.team_b_id].map(id => getTeamById(data, id)?.discord_role_id).filter(Boolean);
  const level = Number(builder?.pending_captain_link_level || builder?.captain_link_level || 0);
  const hiddenAt = Date.parse(builder?.match_link_refresh_hidden_at);
  const refreshHidden = !builder?.match_link_refresh_releasing && Number.isFinite(hiddenAt) &&
    !(Date.parse(builder?.match_link_refresh_visible_at) >= hiddenAt);
  const roles = level === 0 && (!refreshHidden || options.reveal) ? teams : [];
  const members = new Set(officials);
  if (!refreshHidden || options.reveal) {
    for (const id of leadership.captainIds) members.add(id);
    if (level < 2) for (const id of leadership.viceCaptainIds) members.add(id);
  }
  return { roles, members: [...members], leadership, officials };
}

function assertPrivateResultPanel(channel, matchId, expectedId) {
  const used = config.resultBuilder.slots.flatMap(slot =>
    [config.channels[slot.officialsChannelKind], config.channels[slot.matchLinksChannelKind]]);
  if (!channel?.id || channel.id !== expectedId || channel.guildId !== config.discord.guildId ||
      !channel.permissionOverwrites || used.filter(id => id === channel.id).length !== 1 ||
      [config.resultBuilderSimulation.officialsChannelId, config.resultBuilderSimulation.matchLinksChannelId].includes(channel.id)) {
    throw new Error("The configured private match channel is unavailable, outside AVL, or shared by multiple panels.");
  }
  const everyone = channel.permissionsFor(channel.guild.roles.everyone);
  if (!everyone || everyone.has(PermissionFlagsBits.ViewChannel)) {
    throw new Error("The private match channel is visible to everyone or its permissions could not be verified.");
  }
  for (const roleId of [config.roles.referee, config.roles.eventManager].filter(Boolean)) {
    const role = channel.guild.roles.cache.get(roleId);
    if (!role || channel.permissionsFor(role)?.has(PermissionFlagsBits.ViewChannel) !== false) {
      throw new Error("The match room must not grant standing visibility to the Referee or Event Manager role.");
    }
  }
  const data = loadData();
  const builder = resultBuilderForMatch(data.state, matchId);
  const match = currentPublicationMatch(data, matchId);
  if (!match) throw Error('The private match panel does not belong to the active season.');
  if (occupiedResultBuilderSlotIndexes(data, matchId).has(resultBuilderSlotIndex(builder)) ||
      (data.state.result_builders || []).some(other => other.match_id !== matchId &&
        Object.values(other.panel_access || {}).some(entry => entry.channel_id === channel.id))) {
    throw new Error('A different match still owns this private room.');
  }
  const officialsRoom = channel.id === resultBuilderOfficialsChannelId(matchId);
  const kind = officialsRoom ? 'officials' : 'links';
  const recorded = officialsRoom ? builder?.builder_channel_id : builder?.match_link_channel_id;
  if ((recorded && recorded !== channel.id && managedPanelIds(builder, kind).size) ||
      Object.values(builder?.panel_access || {}).some(entry => entry.kind === kind && entry.channel_id !== channel.id)) {
    throw Error('A recorded access grant belongs to a different room. Complete cleanup before publishing.');
  }
  const officials = resultBuilderOfficials(data, matchId);
  const preflight = ['awaiting_preflight_link', 'preflight_confirmed', 'preparing_panel', 'awaiting_match_link', 'awaiting_setup_start'].includes(builder?.status);
  const allowed = new Set(officialsRoom && builder?.status === "preflight_hidden" ? [] :
    officialsRoom && preflight ? [officials.main_referee] : resultBuilderOfficialIds(officials));
  if (!officialsRoom) {
    const links = matchLinkAudience(data, match, builder);
    for (const id of [...links.roles, ...links.members]) allowed.add(id);
  }
  assertPanelOverwrites(channel, managedPanelIds(builder, kind, channel.id), allowed);
  return allowed;
}

async function resultBuilderChannel(matchId = null, { cleanup = false } = {}) {
  const route = resultBuilderRouteForMatch(matchId);
  const configured = await fetchBotChannel(route.officialsChannelKind);
  const channel = configured.guildId === config.discord.guildId && await configured.guild.channels.fetch(configured.id, { force: true });

  if (channel?.guildId !== config.discord.guildId || !channel?.permissionOverwrites) {
    throw new Error("The configured result-builder channel does not support permission overwrites.");
  }

  if (!cleanup) assertPrivateResultPanel(channel, matchId, resultBuilderOfficialsChannelId(matchId));
  return channel;
}

async function verifiedMatchWebhook(matchId, messageId, payload) {
  const route = resultBuilderRouteForMatch(matchId);
  const kind = route.matchLinksWebhookKind;
  const channel = await resultBuilderMatchLinkChannel(matchId);
  const hook = getWebhookClient(kind);
  return publishPanelWebhook({
    channel, guildId: config.discord.guildId, hookId: hook.id, existingId: messageId, payload,
    findHook: id => channel.client.fetchWebhook(id, hook.token),
    verifyAudience: () => resultBuilderMatchLinkChannel(matchId),
    createMarker: () => sendWebhookMessage(kind, { content: "Preparing the match link.", allowedMentions: { parse: [] } }),
    remember: async id => { updateResultBuilder(matchId, { match_link_message_id: id,
      match_link_transport: "webhook", match_link_channel_id: channel.id }); await flushDataStore(); },
    edit: (id, body) => editWebhookMessage(kind, id, body)
  });
}

async function sendResultBuilderMessage(matchId, embed, components = [], options = {}) {
  const channel = await resultBuilderChannel(matchId);
  const match = loadData().matches.find((candidate) => candidate.id === matchId);
  const context = resultBuilderEmbedContext(match);
  const rendered = await renderConfiguredResultBuilderEmbed(embed, context);
  if (options.thumbnail) {
    rendered.embed.setThumbnail(options.thumbnail);
    if (rendered.base_embed) rendered.base_embed.thumbnail = { url: options.thumbnail };
  }
  const verifiedChannel = await resultBuilderChannel(matchId);
  if (verifiedChannel.id !== channel.id) throw Error("The officials room changed during preparation.");
  const message = await verifiedChannel.send({
    content: options.content || undefined,
    embeds: [rendered.embed],
    components,
    files: options.files || [],
    allowedMentions: options.allowedMentions || { parse: [], users: [], roles: [] }
  });
  updateResultBuilder(matchId, {
    ...(options.trackAsLastMessage === false ? {} : { last_message_id: message.id }),
    builder_channel_id: channel.id
  });
  trackResultBuilderEmbedInstance({
    message_id: message.id,
    channel_id: channel.id,
    match_id: matchId,
    template_key: rendered.template_key,
    base_embed: rendered.base_embed,
    context,
    simulation: false,
    updated_at: new Date().toISOString()
  });
  return message;
}

function resultBuilderMatchSetupRoster(data, match, teamId) {
  const missing = [];
  const suspended = [];
  const usernames = getActiveRosterForTeam(data, match.season_id, teamId)
    .sort((left, right) => Number(left.roster_slot || 99) - Number(right.roster_slot || 99))
    .map((membership) => {
      const person = data.people.find((candidate) => candidate.id === membership.person_id);
      if (playerStatus.isSuspended(data, person)) {
        suspended.push(person?.roblox_username || person?.display_name || membership.person_id);
        return null;
      }
      if (!person?.roblox_username) {
        missing.push(person?.display_name || membership.person_id);
        return null;
      }
      return person.roblox_username;
    })
    .filter(Boolean);
  return { missing, usernames, suspended };
}

async function resultBuilderMatchSetup(data, match, officials = null) {
  if (activeClient) {
    // Refresh at command generation too: an old panel must not team a player
    // whose suspension changed since the panel was opened.
    const guild = activeClient.guilds.cache.get(config.discord.guildId) || await activeClient.guilds.fetch(config.discord.guildId);
    const rosterIds = new Set(data.rosterMemberships.filter(m => m.season_id === match.season_id &&
      [match.team_a_id, match.team_b_id].includes(m.team_id) && m.status === 'active')
      .map(m => data.people.find(p => p.id === m.person_id)?.discord_id).filter(Boolean));
    const suspendedIds = new Set(loadState().suspended_discord_ids || []);
    for (const id of rosterIds) {
      let member;
      try { member = await guild.members.fetch({ user: id, force: true }); }
      catch (error) { if (Number(error.code) !== 10007) throw error; }
      if (playerStatus.hasStatusRole(member, 'Suspended', process.env.SUSPENDED_ROLE_ID)) suspendedIds.add(id);
      else suspendedIds.delete(id);
    }
    mutateState(state => ({ ...state, suspended_discord_ids: [...suspendedIds].sort() }));
    data.state = { ...data.state, suspended_discord_ids: [...suspendedIds] };
  }
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  let teamABrick = null;
  let teamBBrick = null;
  let brickColors = [];
  if (isPostgresBackendEnabled()) {
    try {
      [teamABrick, teamBBrick, brickColors] = await Promise.all([
        getBrickColor(teamA.brick_color),
        getBrickColor(teamB.brick_color),
        searchBrickColors()
      ]);
    } catch (error) {
      console.warn(`Could not load BrickColor RGB values for ${match.reference_id}; using the referee fallback.`);
      console.warn(error);
    }
  }
  const teamAColor = teamABrick || {
    brickColor: Number(teamA.brick_color),
    name: teamA.brick_name,
    rgb: parseHexRgb(teamA.brick_hex || teamA.hex_color)
  };
  const teamBColor = teamBBrick || {
    brickColor: Number(teamB.brick_color),
    name: teamB.brick_name,
    rgb: parseHexRgb(teamB.brick_hex || teamB.hex_color)
  };
  if (!Number.isInteger(teamAColor.brickColor) || !Number.isInteger(teamBColor.brickColor)) {
    throw new Error(`${match.reference_id} requires numeric BrickColor IDs for both teams.`);
  }

  const refereeColor = chooseRefereeBrickColor(teamAColor, teamBColor, brickColors);
  const teamARoster = resultBuilderMatchSetupRoster(data, match, teamA.id);
  const teamBRoster = resultBuilderMatchSetupRoster(data, match, teamB.id);
  const allocation = officials || resultBuilderForMatch(data.state, match.id)?.officials || {};
  const officialPeople = resultBuilderOfficialIds(allocation).map((discordId) =>
    data.people.find((person) => String(person.discord_id || "") === String(discordId))
  );
  const warnings = [];
  for (const [team, roster] of [[teamA, teamARoster], [teamB, teamBRoster]]) {
    if (roster.suspended.length) warnings.push(`${team.name}: suspended player(s) ${roster.suspended.join(', ')} are excluded from team commands and must not play.`);
  }
  if (teamARoster.missing.length > 0) {
    warnings.push(`${teamA.name}: ${teamARoster.missing.length} player(s) lack a Roblox username and require manual placement.`);
  }
  if (teamBRoster.missing.length > 0) {
    warnings.push(`${teamB.name}: ${teamBRoster.missing.length} player(s) lack a Roblox username and require manual placement.`);
  }
  const missingOfficials = resultBuilderOfficialIds(allocation).filter((discordId) =>
    !officialPeople.find((person) => person?.discord_id === discordId)?.roblox_username
  );
  if (missingOfficials.length > 0) {
    warnings.push(`${missingOfficials.length} official(s) lack a Roblox username and require manual tadmin/team placement.`);
  }
  if (refereeColor.fallback) {
    warnings.push(`A safe fallback palette supplied the referee colour: ${refereeColor.name} (BrickColor ${refereeColor.brickColor}).`);
  }

  return { refereeColor, warnings };
}

async function replyResultBuilder(interaction, title, description, options = {}) {
  const payload = {
    embeds: [resultBuilderEmbed(title, description, options)],
    flags: MessageFlags.Ephemeral,
    allowedMentions: { parse: [], users: [], roles: [] }
  };

  if (interaction.deferred || interaction.replied) {
    delete payload.flags;
    return interaction.editReply(payload);
  }

  return interaction.reply(payload);
}

function resultBuilderTeam(data, teamId) {
  const team = getTeamById(data, teamId);
  if (!team) {
    throw new Error(`Missing result-builder team ${teamId}.`);
  }
  return team;
}

function resultBuilderLeadershipIds(data, match) {
  const result = { captainIds: [], viceCaptainIds: [] };

  for (const teamId of [match.team_a_id, match.team_b_id]) {
    const seasonTeam = data.seasonTeams.find((item) =>
      item.season_id === match.season_id && item.team_id === teamId && item.status === "active"
    );
    const captain = data.people.find((person) => person.id === seasonTeam?.captain_person_id);
    const viceCaptains = (seasonTeam?.vice_captain_person_ids || [])
      .map((personId) => data.people.find((person) => person.id === personId))
      .filter(Boolean);

    const activeLeader = (person, role, slot) => {
      const membership = person && getActiveRosterMembership(data, match.season_id, person.id);
      return membership?.team_id === teamId && membership.role === role && Number(membership.roster_slot) === slot;
    };
    if (captain?.discord_id && activeLeader(captain, 'captain', 1)) {
      result.captainIds.push(captain.discord_id);
    }
    result.viceCaptainIds.push(...viceCaptains.filter(person => activeLeader(person, "vice_captain", 2)).map(person => person.discord_id).filter(Boolean));
  }

  result.captainIds = [...new Set(result.captainIds)];
  result.viceCaptainIds = [...new Set(result.viceCaptainIds)];
  return result;
}

function resultBuilderLeadershipSummary(data, match) {
  const lines = ["**Timeouts & challenges**"];
  for (const teamId of [match.team_a_id, match.team_b_id]) {
    const team = resultBuilderTeam(data, teamId);
    const seasonTeam = data.seasonTeams.find((item) =>
      item.season_id === match.season_id && item.team_id === teamId && item.status === "active"
    );
    const captain = data.people.find((person) => person.id === seasonTeam?.captain_person_id);
    const viceCaptains = (seasonTeam?.vice_captain_person_ids || [])
      .map((personId) => data.people.find((person) => person.id === personId))
      .filter(Boolean);
    const identity = (person) => {
      if (!person) return "N/A";
      return person.roblox_display_name || person.roblox_username || person.display_name || "Unknown";
    };
    const callers = [
      `${identity(captain)} (C)`,
      ...viceCaptains.map((person) => `${identity(person)} (Vice Captain)`)
    ];
    lines.push(`${team.emoji} **${team.name}:** ${callers.join(" · ")}`);
  }
  return lines.join("\n");
}

function resultBuilderScoreDescription(data, match, setNumber, wins) {
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  return [
    `Send the final score for **Set ${setNumber}** as \`25-19\`.`,
    "",
    `**Left:** ${teamA.emoji} ${teamA.name}`,
    `**Right:** ${teamB.name} ${teamB.emoji}`,
    `**Series:** ${wins.teamA}–${wins.teamB}`,
    "",
    resultBuilderLeadershipSummary(data, match)
  ].join("\n");
}

async function grantResultBuilderOfficialPermissions(matchId, officials) {
  const channel = await resultBuilderChannel(matchId);
  const ids = resultBuilderOfficialIds(officials);

  for (const userId of ids) {
    await panelAccess.grant(matchId, channel, "officials", userId, 1, "AVL result builder assigned official");
  }

  return ids;
}

function resultBuilderAudiencePlan(data, match, builder) {
  const officials = resultBuilderOfficials(data, match.id);
  const preflight = ['awaiting_preflight_link', 'preflight_confirmed', 'preflight_hidden', 'awaiting_match_link', 'awaiting_setup_start'].includes(builder.status);
  const expected = builder.status === 'preflight_hidden' ? [] : preflight ? [officials.main_referee].filter(Boolean) : resultBuilderOfficialIds(officials);
  const links = matchLinkAudience(data, match, builder);
  const expectedLinks = builder.match_link_released ? [...links.roles, ...links.members] : [];
  const difference = (desired, recorded) => ({
    add: desired.filter(id => !recorded.has(id)),
    remove: [...recorded].filter(id => !desired.includes(id))
  });
  const room = difference(expected, managedPanelIds(builder, 'officials'));
  const link = difference(expectedLinks, managedPanelIds(builder, 'links'));
  for (const entry of Object.values(builder.panel_access || {})) {
    if (!entry.grant_pending || entry.revoking) continue;
    const delta = entry.kind === 'officials' ? room : link;
    if (!delta.add.includes(entry.id) && !delta.remove.includes(entry.id)) delta.add.push(entry.id);
  }
  const assignmentChanged = Object.keys(officials).some(key => officials[key] !== (builder.officials?.[key] || null));
  return { officials, expected, expectedLinks, links, room, link, assignmentChanged,
    changed: Boolean(assignmentChanged || room.add.length || room.remove.length || link.add.length || link.remove.length) };
}

async function reconcileResultBuilderOfficials(matchId, changeDescription) {
  const data = loadData();
  const match = currentPublicationMatch(data, matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  if (!match || !builder || ['completed', 'hidden', 'preparing_panel'].includes(builder.status)) return null;
  const plan = resultBuilderAudiencePlan(data, match, builder);
  if (!plan.changed && !builder.panel_official_reconcile_pending) return builder;
  if (occupiedResultBuilderSlotIndexes(data, matchId).has(resultBuilderSlotIndex(builder))) {
    throw Error('This match slot has more than one owner. Review its access before changing permissions.');
  }

  const { officials } = plan;
  const addedIds = plan.expected.filter(id => !resultBuilderOfficialIds(builder.officials).includes(id));
  updateResultBuilder(matchId, { panel_official_reconcile_pending: true });
  await flushDataStore();
  const changes = [
    { kind: 'officials', resolve: resultBuilderChannel, delta: plan.room, desired: plan.expected },
    { kind: 'links', resolve: resultBuilderMatchLinkChannel, delta: plan.link, desired: plan.expectedLinks }
  ];
  // Revoke first, even when a stale grant currently prevents safe private publication.
  for (const { kind, resolve, delta } of changes) {
    if (!delta.remove.length) continue;
    const channel = await resolve(matchId, { cleanup: true });
    for (const id of delta.remove) await panelAccess.revoke(matchId, channel, kind, id, 'AVL match audience changed');
  }
  for (const { kind, resolve, delta, desired } of changes) {
    const additions = builder.panel_official_reconcile_pending ? desired : delta.add;
    if (!additions.length) continue;
    const channel = await resolve(matchId);
    for (const id of additions) {
      const type = kind === 'links' && plan.links.roles.includes(id) ? 0 : 1;
      await panelAccess.grant(matchId, channel, kind, id, type, 'AVL current match assignment');
    }
  }

  const identityWarnings = [];
  for (const userId of addedIds) {
    const latestData = loadData();
    const existing = latestData.people.find((person) => person.discord_id === userId);
    const person = existing || updatePerson(`p_discord_${userId}`, {
      discord_id: userId,
      display_name: `Discord ${userId}`
    });
    await enrichPersonWithBloxlinkRoblox({ id: userId }, person, identityWarnings);
  }

  const updated = updateResultBuilder(matchId, {
    officials, panel_official_reconcile_pending: false, permission_official_ids: plan.expected,
    ...(builder.match_link_released ? {
      match_link_official_ids: plan.links.officials, match_link_permission_ids: plan.expectedLinks,
      match_link_role_ids: [match.team_a_id, match.team_b_id].map(id => getTeamById(data, id)?.discord_role_id).filter(Boolean),
      match_link_captain_ids: plan.links.leadership.captainIds, match_link_vice_captain_ids: plan.links.leadership.viceCaptainIds
    } : {})
  });
  await flushDataStore();
  await updateReleasedMatchLink(matchId);
  if (!plan.assignmentChanged || builder.status === 'preflight_hidden') return updated;
  const addedOfficialUsernames = addedIds.map((userId) =>
    loadData().people.find((person) => person.discord_id === userId)?.roblox_username
  ).filter(Boolean);
  const inGameAccessNote = addedOfficialUsernames.length === 0
    ? null
    : ![
        "awaiting_match_link",
        "awaiting_setup_start",
        "awaiting_officials_confirmation",
        "awaiting_officials_edit",
        "awaiting_initial_link"
      ].includes(builder.status)
        ? `Main Referee: give the new official(s) in-game access now with \`tadmin USERNAME\` and move them to **Referees & Media**: ${addedOfficialUsernames.map((username) => `\`${username}\``).join(", ")}.`
        : null;
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "League Officials Updated Live",
      [
        changeDescription,
        "",
        resultBuilderOfficialsDescription(officials),
        inGameAccessNote ? `\n${inGameAccessNote}` : "",
        identityWarnings.length > 0 ? `\nIdentity note: ${identityWarnings.join(" ")}` : ""
      ].filter(Boolean).join("\n"),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [],
    {
      ...(addedIds.length > 0 ? {
        content: addedIds.map(mentionUser).join(" "),
        allowedMentions: { parse: [], users: addedIds, roles: [] }
      } : {}),
      // This is an informational side-effect, not a workflow prompt. Keeping the
      // current prompt active prevents an officials change from expiring its buttons.
      trackAsLastMessage: false
    }
  );
  return updated;
}

async function refreshResultBuilderIdentities(match, officials) {
  const data = loadData();
  const rosterPersonIds = [match.team_a_id, match.team_b_id].flatMap((teamId) =>
    getActiveRosterForTeam(data, match.season_id, teamId).map((membership) => membership.person_id)
  );
  const officialDiscordIds = resultBuilderOfficialIds(officials);
  const personIds = new Set(rosterPersonIds);

  for (const discordId of officialDiscordIds) {
    const existing = loadData().people.find((person) => person.discord_id === discordId);
    const person = existing || updatePerson(`p_discord_${discordId}`, {
      discord_id: discordId,
      display_name: `Discord ${discordId}`
    });
    personIds.add(person.id);
  }

  const warnings = [];
  for (const personId of personIds) {
    const person = loadData().people.find((candidate) => candidate.id === personId);
    if (!person?.discord_id) {
      warnings.push(`No Discord identity is stored for ${personId}.`);
      continue;
    }
    await enrichPersonWithBloxlinkRoblox({ id: person.discord_id }, person, warnings);
  }

  const guild = activeClient?.guilds?.cache?.get(config.discord.guildId) ||
    await activeClient?.guilds?.fetch(config.discord.guildId).catch(() => null);
  if (!guild) {
    warnings.push("The AVL Discord server was unavailable for player role synchronization.");
  } else {
    for (const personId of new Set(rosterPersonIds)) {
      try {
        const roleResult = await refreshPlayerManagedRoles({ guild }, personId);
        warnings.push(...roleResult.warnings);
      } catch (error) {
        warnings.push(`Could not run AVL player synchronization for ${personId}: ${error.message}`);
      }
    }
  }

  const teamsSheetWarning = await syncTeamsSheetWarning();
  if (teamsSheetWarning) warnings.push(teamsSheetWarning.trim());
  const qualifierSheetWarning = await syncQualifierSheetMatchWarning(match.id);
  if (qualifierSheetWarning) warnings.push(qualifierSheetWarning.trim());

  return { refreshed: personIds.size, warnings };
}

function officialsConfirmationRow(matchId) {
  return resultBuilderButtonRow([
    {
      id: resultBuilderActionId(matchId, "officials_confirm"),
      label: "Confirm",
      style: ButtonStyle.Success
    },
    {
      id: resultBuilderActionId(matchId, "officials_edit"),
      label: "Needs Editing",
      style: ButtonStyle.Danger
    }
  ]);
}

function setupProgressRow(matchId, action, label) {
  const buttons = [];
  buttons.push(
    {
      id: resultBuilderActionId(matchId, action),
      label,
      style: ButtonStyle.Success
    },
    {
      id: resultBuilderActionId(matchId, "go_back"),
      label: "Go Back",
      style: ButtonStyle.Secondary
    }
  );
  return resultBuilderButtonRow(buttons);
}

function scorePromptRow(matchId, builder) {
  const level = Number(builder.captain_link_level || 0);
  const label = level >= 1 ? "Refresh Link (2)" : "Refresh Link";
  const components = [];

  if (level < 2) {
    components.push({
      id: resultBuilderActionId(matchId, "captain_link"),
      label,
      style: ButtonStyle.Secondary,
      disabled: builder.status !== "awaiting_score" ||
        Boolean(builder.pending_captain_link_level) ||
        resultBuilderWinnerDecided(builder.series_type || "BO3", builder.sets || [])
    });
  }

  return components.length > 0 ? resultBuilderButtonRow(components) : null;
}

function captainLinkConfirmationRow(matchId) {
  return resultBuilderButtonRow([{
    id: resultBuilderActionId(matchId, "captain_link_confirm"),
    label: "Confirm New Link",
    style: ButtonStyle.Success
  }]);
}

function goBackRow(matchId) {
  return resultBuilderButtonRow([{
    id: resultBuilderActionId(matchId, "go_back"),
    label: "Go Back",
    style: ButtonStyle.Secondary
  }]);
}

async function postOfficialsConfirmation(match, officials, options = {}) {
  const description = [
    "Review the assigned match team below before continuing with setup.",
    "",
    resultBuilderOfficialsDescription(officials),
    "",
    "Select **Confirm** when the allocation is correct. If anything needs changing, select **Needs Editing**, then use `/resultofficials`."
  ].join("\n");
  const message = await sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Confirm League Officials", description, {
      color: options.color || RESULT_BUILDER_COLORS.primary,
      footer: `${options.refreshed || 0} roster/official identities refreshed through Bloxlink`
    }),
    [officialsConfirmationRow(match.id)],
    options.pingOfficials ? {
      content: resultBuilderOfficialIds(officials).map(mentionUser).join(" "),
      allowedMentions: {
        parse: [],
        users: resultBuilderOfficialIds(officials),
        roles: []
      }
    } : {}
  );
  updateResultBuilder(match.id, { officials_confirmation_message_id: message.id });
  return message;
}

async function purgeResultBuilderPanel(channel) {
  let before = null;
  for (let page = 0; page < 5; page += 1) {
    const messages = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });
    if (messages.size === 0) break;
    for (const message of messages.values()) {
      await message.delete().catch((error) => {
        if (Number(error?.code) !== 10008) throw error;
      });
    }
    if (messages.size < 100) return;
    before = messages.last()?.id || null;
  }
  if ((await channel.messages.fetch({ limit: 1 })).size) {
    throw new Error("Previous match messages remain; refusing to reuse the match panel until cleanup finishes.");
  }
}

function resultBuilderMatchLinkPromptDescription(data, match) {
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);

  return [
    `Thank you for claiming **${teamA.name} VS. ${teamB.name}**!`,
    "",
    `This match is scheduled to proceed soon, commencing <t:${Number(match.start_timestamp)}:R>.`,
    "Before the match proceeds, follow the brief instructions below to set its private-server link.",
    "",
    "1. **Copy the server link** — Open Volleyball 4.2, select **Server**, navigate to your private server, and copy its private-server link.",
    "2. **Use `/setlink` and paste** — Run `/setlink`, paste the private-server link, and optionally select the server owner when it is not your server.",
    "",
    "Once this has been done, the bot will use the submitted link when the match is deployed.",
    "If you refresh or lose the link, use `/setlink` in <#10000610051607994> to update it.",
    "",
    "-# The payout for reffing this match is <:robux:10000613026147231> **50 Robux**.",
    "-# Payouts will be designated once the match ends."
  ].join("\n");
}

async function prepareResultBuilderForMatchDay(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const mainReferee = resultBuilderOfficials(data, matchId).main_referee;
  const existing = resultBuilderForMatch(data.state, matchId);
  if (!match || match.status !== "scheduled" || !mainReferee) return null;
  if (existing?.match_link_prompt_message_id && existing.status !== "hidden") {
    return existing;
  }

  ensureResultBuilderSlot(matchId);
  const retainsExistingLink = existing?.status !== "hidden" &&
    existing?.officials?.main_referee === mainReferee;
  const retainedMatchLink = retainsExistingLink ? existing?.match_link || null : null;

  const channel = await resultBuilderChannel(matchId);
  await purgeResultBuilderPanel(channel);
  await purgeResultBuilderPanel(await resultBuilderMatchLinkChannel(matchId));
  await grantResultBuilderOfficialPermissions(matchId, { main_referee: mainReferee });
  updateResultBuilder(matchId, {
    status: retainedMatchLink ? "awaiting_setup_start" : "awaiting_match_link",
    officials: resultBuilderOfficials(loadData(), matchId),
    match_day_prepared_at: new Date().toISOString(),
    scheduled_start_timestamp: Number(match.start_timestamp),
    permission_official_ids: [mainReferee],
    match_link_prompt_message_id: null,
    match_link_reminder_message_id: null,
    match_link_reminded_at: null,
    match_link: retainedMatchLink,
    ps_owner_user_id: retainsExistingLink ? existing?.ps_owner_user_id || null : null
  });
  const message = await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Set Match Link",
      resultBuilderMatchLinkPromptDescription(data, match)
    ),
    [],
    {
      content: mentionUser(mainReferee),
      allowedMentions: { parse: [], users: [mainReferee], roles: [] }
    }
  );
  return updateResultBuilder(matchId, {
    match_link_prompt_message_id: message.id,
    match_link_prompted_at: new Date().toISOString()
  });
}

async function postInitialMatchLinkPrompt(match) {
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed(
      "Create the OCE Match Server",
      [
        "The **Main Referee** must set the private-server link before setup continues.",
        "",
        "1. Copy the private-server share link.",
        "2. Run `/setlink` in this channel and paste the link.",
        "3. Open the server now and roll an **OCE** instance for the match.",
        "",
        "The match commands and setup guide will appear as soon as the link is saved."
      ].join("\n"),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [goBackRow(match.id)]
  );
}

function manualSetupCommandLines(...args) {
  return matchSetupCommandLines(...args);
}

function matchCommandDescriptions(commandLines) {
  const blocks = [];
  for (const line of commandLines) {
    if (line.length <= 3500) {
      blocks.push(line);
      continue;
    }
    let batch = "run";
    for (const command of line.replace(/^run /, "").split(" && ")) {
      const next = batch === "run" ? `run ${command}` : `${batch} && ${command}`;
      if (next.length > 3500) {
        blocks.push(batch);
        batch = `run ${command}`;
      } else {
        batch = next;
      }
    }
    blocks.push(batch);
  }
  return blocks.map((block) => `\`\`\`\n${block}\n\`\`\``);
}

async function postMatchCommands(match) {
  const data = loadData();
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  const setup = await resultBuilderMatchSetup(data, match);
  const builder = resultBuilderForMatch(data.state, match.id);
  const teamARoster = resultBuilderMatchSetupRoster(data, match, teamA.id).usernames;
  const teamBRoster = resultBuilderMatchSetupRoster(data, match, teamB.id).usernames;
  const officialUsernames = resultBuilderOfficialIds(builder.officials).map((discordId) =>
    data.people.find((person) => person.discord_id === discordId)?.roblox_username
  ).filter(Boolean);
  const commandLines = manualSetupCommandLines(
    teamA,
    teamB,
    setup.refereeColor,
    officialUsernames,
    teamARoster,
    teamBRoster
  );
  updateResultBuilder(match.id, { status: "awaiting_setup_commands", setup_method: "commands" });
  const commands = matchCommandDescriptions(commandLines);
  for (let index = 0; index < commands.length; index += 1) {
    await sendResultBuilderMessage(
      match.id,
      resultBuilderEmbed(
        `Setup 1 of 7 — Match Command ${index + 1} of ${commands.length}`,
        [
          index === 0 ? `Join the saved private server and roll an **OCE** instance: <${builder.match_link}>` : null,
          index === 0 ? `Run these commands **in order** using the [default command workflow](${MATCH_SETUP_COMMANDS_URL}).` : null,
          commands[index]
        ].filter(Boolean).join("\n\n")
      )
    );
  }
  const description = [
    "**How to run them**",
    "• Use the **F2** command panel, or **Fn+2** on a 60% keyboard. Do not add the chat `:` prefix there.",
    "• On mobile, use team chat to avoid cluttering public chat.",
    "• Keep scoreboard side **1 / left** as the first listed team and side **2 / right** as the second.",
    "• `admins` first shows existing admins. Remove every player or unexpected admin before granting temporary admin to the assigned officials.",
    "• Additional unassigned Side Referees are not included in payment or the official setup.",
    "",
    "**Then verify**",
    "• Spectating and F3X/build tools are available.",
    "• Point, clear-ball, countdown, and clear-countdown controls work.",
    `• Assigned officials are in **Referees & Media**: ${officialUsernames.map((username) => `\`${username}\``).join(", ") || "check each official manually"}.`,
    `• Active rosters are on the correct teams — **${teamA.name}:** ${teamARoster.map((username) => `\`${username}\``).join(", ") || "check the roster"}; **${teamB.name}:** ${teamBRoster.map((username) => `\`${username}\``).join(", ") || "check the roster"}.`,
    "",
    setup.warnings.length > 0 ? `**Manual check:** ${setup.warnings.join(" ")}` : null,
    "Press **Commands Finished** once these items are ready."
  ].filter((line) => line !== null).join("\n");
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Setup 1 of 7 — Verify Match Commands", description),
    [setupProgressRow(match.id, "setup_commands_complete", "Commands Finished")]
  );
}

function mapCleanupDescription() {
  return [
    "Clean up the court with **F3X**:",
    "",
    "1. Select **F3X** in your toolbar.",
    "2. Press **Shift+H**.",
    "3. Hold **Ctrl** and select **First Court**, **Third Court**, and **SpawnLocation**.",
    "4. Press **Shift+X**.",
    "5. Scroll down and select **SpawnLocation**.",
    "6. Set its coordinates to **`-40, 1, 0`**.",
    "7. Press **Shift+H** again.",
    "",
    "Press **Map Cleanup Done** when the court is ready."
  ].join("\n");
}

function storedTeamHexColour(team) {
  const hex = String(team?.hex_color || "").trim().toUpperCase();
  const rgb = parseHexRgb(hex);
  if (!rgb) {
    throw new Error(`${team?.name || "The team"} requires a valid stored hex colour for its substitution box.`);
  }
  return { hex: hex.startsWith("#") ? hex : `#${hex}`, rgb: `${rgb.r}, ${rgb.g}, ${rgb.b}` };
}

function teamColourThumbnailOptions(team) {
  const file = teamColourSwatch(storedTeamHexColour(team).hex);
  return { files: [file], thumbnail: `attachment://${file.name}` };
}

function firstSubBoxDescription(team) {
  storedTeamHexColour(team);
  return [
    `Create the first substitution box for **${team.name}**:`,
    "",
    "1. Select **New Part** — the bold **+** beside the globe.",
    "2. Click anywhere on the map.",
    "3. Set the coordinates to **`-50, 0, 37`**.",
    "4. Select **Resize** at the top right.",
    "5. Set the size to **`13.99, 1.36, 26.99`**.",
    "6. Select **Paint**, directly underneath Resize.",
    "7. Open the small colour palette.",
    "8. Match the paint colour to the **team-colour thumbnail** on this step.",
    "9. Press the tick.",
    "",
    "Press **First Box Done** when it looks right."
  ].join("\n");
}

function secondSubBoxDescription(team) {
  storedTeamHexColour(team);
  return [
    `Clone and finish the second substitution box for **${team.name}**:`,
    "",
    "1. Select **Move** at the top left.",
    "2. Press **Clone** — the copy icon.",
    "3. Set the cloned box coordinates to **`-50, 0, -36`**.",
    "4. Select **Paint**, then open the colour palette.",
    "5. Match the paint colour to the **team-colour thumbnail** on this step.",
    "6. Press the tick.",
    "7. Select **Move** again.",
    "8. Unequip F3X, open your inventory with **backtick (`)**, and drag your btools up.",
    "",
    "Press **Second Box Done** when finished."
  ].join("\n");
}

function finalSetupChecksDescription() {
  return [
    "• **Footprints** are on and visible in play.",
    "• **Hitfeed** is enabled and recording actions.",
    "• The **Charsuno** map is enabled.",
    "• The Recorder is ready to capture the full match and can provide clips when a call needs review."
  ].join("\n");
}

function resultBuilderSettingsAssetUrl() {
  return resultBuilderSettingsAsset()?.message_url || null;
}

function resultBuilderSettingsAssetImageUrl() {
  return resultBuilderSettingsAsset()?.attachment_url || null;
}

function recorderCheckRow(matchId, action) {
  const buttons = [{
    id: resultBuilderActionId(matchId, action),
    label: "Confirm",
    style: ButtonStyle.Success
  }];
  const assetUrl = resultBuilderSettingsAssetUrl();
  if (assetUrl) {
    buttons.push({ url: assetUrl, label: "Open Settings Reference", style: ButtonStyle.Link });
  }
  buttons.push({
    id: resultBuilderActionId(matchId, "go_back"),
    label: "Go Back",
    style: ButtonStyle.Secondary
  });
  return resultBuilderButtonRow(buttons);
}

function recorderPingOptions(builder) {
  const recorderId = builder.officials?.recorder || builder.officials?.main_referee;
  return recorderId ? {
    content: mentionUser(recorderId),
    allowedMentions: { parse: [], users: [recorderId], roles: [] }
  } : {};
}

async function postMapCleanup(match) {
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Setup 2 of 7 — Map Cleanup", mapCleanupDescription()),
    [setupProgressRow(match.id, "map_cleanup_complete", "Map Cleanup Done")]
  );
}

async function postFirstSubBox(match) {
  const team = resultBuilderTeam(loadData(), match.team_a_id);
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Setup 3 of 7 — First Team Sub Box", firstSubBoxDescription(team)),
    [setupProgressRow(match.id, "sub_box_one_complete", "First Box Done")],
    teamColourThumbnailOptions(team)
  );
}

async function postSecondSubBox(match) {
  const team = resultBuilderTeam(loadData(), match.team_b_id);
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Setup 4 of 7 — Second Team Sub Box", secondSubBoxDescription(team)),
    [setupProgressRow(match.id, "sub_box_two_complete", "Second Box Done")],
    teamColourThumbnailOptions(team)
  );
}

async function postRecorderGameplayChecks(match) {
  const builder = resultBuilderForMatch(loadState(), match.id);
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Setup 5 of 7 — Recorder Gameplay Check", finalSetupChecksDescription(), {
      image: resultBuilderSettingsAssetImageUrl()
    }),
    [recorderCheckRow(match.id, "recorder_gameplay_confirm")],
    recorderPingOptions(builder)
  );
}

async function postRecorderGraphicsChecks(match) {
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed(
      "Setup 6 of 7 — Recorder Graphics & Effects",
      [
        "Recorder, confirm these settings match the reference:",
        "",
        "• **Graphics Mode:** Manual.",
        "• **Graphics Quality:** maximum.",
        "• **Extra ball models and trails:** enabled.",
        "• **Player effects:** enabled.",
        "• **Player stickers:** enabled.",
        "• **Emote sounds:** enabled.",
        "• **Shoe squeak noises:** enabled."
      ].join("\n"),
      { image: resultBuilderSettingsAssetImageUrl() }
    ),
    [recorderCheckRow(match.id, "recorder_graphics_confirm")]
  );
}

async function postRecorderLightingChecks(match) {
  return sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed(
      "Setup 7 of 7 — Recorder Lighting",
      [
        "Recorder, confirm the lighting panel matches the reference:",
        "",
        "• **Brightness:** 10",
        "• **Ambient:** 10",
        "• **Time of day:** 12",
        "",
        "Press **Confirm** only after all three values are correct."
      ].join("\n"),
      { image: resultBuilderSettingsAssetImageUrl() }
    ),
    [recorderCheckRow(match.id, "recorder_lighting_confirm")]
  );
}

async function postScorePrompt(match, builder) {
  const data = loadData();
  const setNumber = (builder.sets || []).length + 1;
  const wins = builderSetWins(builder.sets || []);
  const row = scorePromptRow(match.id, builder);
  const description = resultBuilderScoreDescription(data, match, setNumber, wins);
  const message = await sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed(`Set ${setNumber}`, description, {
      footer: "Spaces are optional. Captains and Vice Captains may call timeouts and challenges."
    }),
    row ? [row] : []
  );
  updateResultBuilder(match.id, {
    score_prompt_message_id: message.id,
    score_prompt_set_number: setNumber
  });
  return message;
}

function currentBuilderContext(channelId = null) {
  const data = loadData();
  const builder = activeResultBuilders(data.state).find((candidate) =>
    !channelId || String(resultBuilderOfficialsChannelId(candidate.match_id)) === String(channelId)
  ) || null;
  const match = builder
    ? data.matches.find((candidate) => candidate.id === builder.match_id)
    : null;
  return { data, builder, match };
}

function resultBuilderCommandPermissionError(interaction, builder, match, options = {}) {
  if (!builder || !match) {
    return "There is no active result builder.";
  }
  if (match.status === "completed" || getResultForMatch(loadData(), match.id)) {
    return "This match has ended, so its result-builder controls are locked.";
  }
  const authority = matchScoreAuthority(interaction, loadData(), match);
  if (!mayScoreMatch(authority)) return "Only the currently assigned Main Referee or Council may change this match.";
  const channelId = resultBuilderOfficialsChannelId(match.id);
  const commandChannelAllowed = options.allowBotCommandsChannel &&
    String(interaction.channelId) === String(config.channels.botCommands);
  if (interaction.channelId !== channelId && !commandChannelAllowed) {
    return `Use this command in <#${channelId}>.`;
  }
  return null;
}

function validatedRobloxPrivateServerLink(rawValue) {
  return validatedExternalUrl(rawValue, "Match link", (url) =>
    ["roblox.com", "www.roblox.com"].includes(url.hostname.toLowerCase()) &&
    (url.pathname === "/share" || url.pathname.startsWith("/games/"))
  );
}

async function handleResultOfficials(interaction) {
  await ensureEphemeralDeferred(interaction);
  const { data, builder, match } = currentBuilderContext(interaction.channelId);
  const permissionError = resultBuilderCommandPermissionError(interaction, builder, match);
  if (permissionError) {
    await replyResultBuilder(interaction, "Result Builder Unavailable", permissionError, { color: RESULT_BUILDER_COLORS.danger });
    return;
  }

  const provided = Object.fromEntries(RESULT_BUILDER_OFFICIAL_ROLES.map((roleType) => [
    roleType,
    interaction.options.getUser(roleType)
  ]));
  if (Object.values(provided).every((user) => !user)) {
    await replyResultBuilder(interaction, "No Changes Provided", "Select at least one official to update.", { color: RESULT_BUILDER_COLORS.warning });
    return;
  }

  const replacements = Object.entries(provided).filter(([, user]) => user);
  for (const [roleType, user] of replacements) {
    const member = await interaction.guild.members.fetch(user.id);
    const requiredRoleId = ["main_referee", "side_referee"].includes(roleType)
      ? config.roles.referee
      : config.roles.media;
    if (requiredRoleId && !member.roles.cache.has(requiredRoleId)) {
      await replyResultBuilder(
        interaction,
        "Official Role Required",
        `${mentionUser(user.id)} does not have the required ${POSITION_LABELS[roleType]} Discord role.`,
        { color: RESULT_BUILDER_COLORS.danger }
      );
      return;
    }
  }
  // Validate the whole change and recheck the editor after asynchronous role reads.
  const currentAuthority = matchScoreAuthority(interaction, loadData(), match);
  if (!mayScoreMatch(currentAuthority)) {
    await replyResultBuilder(interaction, "Assignment Changed", "Your current assignment cannot change these officials.");
    return;
  }
  for (const [roleType, user] of replacements) {
    const existing = getAssignment(data, match.id, roleType);
    upsertAssignment(match.id, roleType, {
      person_id: data.people.find((person) => person.discord_id === user.id)?.id || null,
      discord_user_id: user.id,
      display_name: user.globalName || user.username,
      claimed_at: existing?.claimed_at || new Date().toISOString()
    });
  }

  const workflowStatus = builder.status;
  const officials = resultBuilderOfficials(loadData(), match.id);
  await reconcileResultBuilderOfficials(match.id, `${mentionUser(interaction.user.id)} updated the result-builder official allocation.`);
  const previewResult = builder.preview_result
    ? resultBuilderResultWithCurrentOfficials(builder.preview_result, officials)
    : null;
  const requiresOfficialsConfirmation = [
    "awaiting_officials_confirmation",
    "awaiting_officials_edit"
  ].includes(workflowStatus);
  updateResultBuilder(match.id, {
    officials,
    ...(requiresOfficialsConfirmation ? { status: "awaiting_officials_confirmation" } : {}),
    ...(previewResult ? { preview_result: previewResult } : {})
  });
  if (requiresOfficialsConfirmation) {
    await postOfficialsConfirmation(match, officials);
  } else if (previewResult) {
    updateResultBuilder(match.id, { status: "awaiting_result_preview" });
    await sendResultBuilderResultPreview(match.id, previewResult);
  }
  await replyResultBuilder(
    interaction,
    "Officials Updated",
    requiresOfficialsConfirmation
      ? "The revised allocation is ready for Main Referee confirmation."
      : previewResult
        ? "The allocation and pending result were updated. Review the refreshed result confirmation below."
        : "The allocation was updated without changing the current result-builder step.",
    { color: RESULT_BUILDER_COLORS.success }
  );
}

async function handleResultMvps(interaction) {
  await ensureEphemeralDeferred(interaction);
  const { data, builder, match } = currentBuilderContext(interaction.channelId);
  const permissionError = resultBuilderCommandPermissionError(interaction, builder, match);
  if (permissionError) {
    await replyResultBuilder(interaction, "Result Builder Unavailable", permissionError, { color: RESULT_BUILDER_COLORS.danger });
    return;
  }
  if (builder.status !== "awaiting_mvps") {
    await replyResultBuilder(interaction, "MVPs Not Ready", "Finish entering the set scores before assigning MVPs.", { color: RESULT_BUILDER_COLORS.warning });
    return;
  }

  const parseMvpSide = (primaryName, secondaryName, label) => {
    const ids = [
      interaction.options.getUser(primaryName)?.id,
      interaction.options.getUser(secondaryName)?.id
    ].filter(Boolean);
    validateMvpSelections(ids, label);
    return ids;
  };

  let wmvpUserIds;
  let lmvpUserIds;
  try {
    wmvpUserIds = parseMvpSide("wmvp", "wmvp_2", "WMVP");
    lmvpUserIds = parseMvpSide("lmvp", "lmvp_2", "LMVP");
  } catch (error) {
    await replyResultBuilder(interaction, "Invalid MVP Entry", error.message, { color: RESULT_BUILDER_COLORS.danger });
    return;
  }

  const outcome = determineOutcome(match, builder.sets || []);
  const winnerIds = resultBuilderSimulationTeamRosterUserIds(data, match, outcome.winner_team_id);
  const loserIds = resultBuilderSimulationTeamRosterUserIds(data, match, outcome.loser_team_id);
  if (wmvpUserIds.some((userId) => !winnerIds.has(userId)) || lmvpUserIds.some((userId) => !loserIds.has(userId))) {
    await replyResultBuilder(interaction, "MVP Team Mismatch", "WMVP entries must be on the winning roster and LMVP entries must be on the losing roster. Leave a field blank when no MVP applies.", { color: RESULT_BUILDER_COLORS.danger });
    return;
  }

  updateResultBuilder(match.id, {
    wmvp_user_ids: wmvpUserIds,
    lmvp_user_ids: lmvpUserIds,
    wmvp_user_id: wmvpUserIds[0] || null,
    lmvp_user_id: lmvpUserIds[0] || null,
    status: "awaiting_quote"
  });
  await sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed("Add the Match Quote", "Type the match quote as your next message in this channel. The author of that message will be credited as the quoter.")
  );
  await replyResultBuilder(interaction, "MVPs Saved", "MVP selections are saved. Type the match quote next; you will preview it before publishing.", { color: RESULT_BUILDER_COLORS.success });
}

async function handleSetLink(interaction) {
  await ensureEphemeralDeferred(interaction);
  let { builder, match } = currentBuilderContext(interaction.channelId);
  const inBotCommandsChannel = String(interaction.channelId) === String(config.channels.botCommands);
  if (!builder && inBotCommandsChannel) {
    const data = loadData();
    const candidates = activeResultBuilders(data.state).filter(
      (candidate) => assignmentDiscordId(data, getAssignment(data, candidate.match_id, "main_referee")) === interaction.user.id
    );
    if (candidates.length > 1) {
      const channels = candidates.map((candidate) =>
        `<#${resultBuilderOfficialsChannelId(candidate.match_id)}>`
      );
      await replyResultBuilder(
        interaction,
        "Choose a Match Panel",
        `You are managing more than one active match. Use \`/setlink\` in ${channels.join(" or ")} so the bot knows which link to update.`
      );
      return;
    }
    builder = candidates[0] || null;
    match = builder
      ? data.matches.find((candidate) => candidate.id === builder.match_id) || null
      : null;
  }
  const permissionError = resultBuilderCommandPermissionError(interaction, builder, match, {
    allowBotCommandsChannel: true
  });
  if (permissionError) {
    await replyResultBuilder(interaction, "Result Builder Unavailable", permissionError, { color: RESULT_BUILDER_COLORS.danger });
    return;
  }
  if (["completed", "hidden", "awaiting_mvps", "awaiting_quote", "awaiting_result_preview"].includes(builder.status)) {
    await replyResultBuilder(interaction, "Match Link Locked", "The match has ended, so its private-server link can no longer be changed.", { color: RESULT_BUILDER_COLORS.danger });
    return;
  }

  const link = validatedRobloxPrivateServerLink(interaction.options.getString("link", true));
  const selectedOwner = interaction.options.getUser("owner");
  const fields = {
    match_link: link,
    ps_owner_user_id: selectedOwner?.id || interaction.user.id,
    link_updated_at: new Date().toISOString()
  };

  if (builder.match_link_reminder_message_id) {
    const channel = await resultBuilderChannel(match.id);
    await channel.messages.delete(builder.match_link_reminder_message_id).catch((error) => {
      if (Number(error?.code) !== 10008) throw error;
    });
    Object.assign(fields, {
      match_link_reminder_message_id: null,
      match_link_reminded_at: null
    });
  }

  if (["awaiting_match_link", "awaiting_setup_start"].includes(builder.status)) {
    Object.assign(fields, {
      status: "awaiting_setup_start",
      initial_link_set_at: builder.initial_link_set_at || new Date().toISOString()
    });
    updateResultBuilder(match.id, fields);
    await sendResultBuilderMessage(
      match.id,
      resultBuilderEmbed(
        "Match Link Saved",
        `The private-server link for **${match.reference_id}** is ready. Match setup will begin 30 minutes before the scheduled start.`
      )
    );
  } else if (["awaiting_preflight_link", "preflight_confirmed"].includes(builder.status)) {
    Object.assign(fields, {
      status: "preflight_confirmed",
      preflight_confirmed_at: new Date().toISOString()
    });
    updateResultBuilder(match.id, fields);
    const confirmation = await sendResultBuilderMessage(
      match.id,
      resultBuilderEmbed(
        "Match Link Confirmed",
        [
          `The OCE private-server link for **${match.reference_id}** is saved.`,
          "It will be used automatically when match setup begins.",
          "",
          "This temporary panel will hide and clear itself in **30 seconds**."
        ].join("\n"),
        { color: RESULT_BUILDER_COLORS.success }
      )
    );
    updateResultBuilder(match.id, {
      preflight_message_ids: [...new Set([...(builder.preflight_message_ids || []), confirmation.id])]
    });
    await upsertScheduledJob({
      id: resultBuilderJobId(RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE, match.id),
      type: RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE,
      dueAt: new Date(Date.now() + 30 * 1000),
      payload: { match_id: match.id },
      maxAttempts: null
    });
  } else if (builder.status === "awaiting_captain_link") {
    const pendingLevel = Number(builder.pending_captain_link_level || 0);
    if (![1, 2].includes(pendingLevel) || pendingLevel !== Number(builder.captain_link_level || 0) + 1) {
      await replyResultBuilder(interaction, "Refresh Sequence Expired", "Return to the score prompt and select the next Refresh Link button again.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    Object.assign(fields, {
      captain_link_ready: false,
      pending_captain_link_level: pendingLevel
    });
    updateResultBuilder(match.id, fields);
    await updateReleasedMatchLink(match.id);
    await applyRefreshedMatchLinkVisibility(match.id);
    await replyToRefreshedMatchLink(match.id);
    updateResultBuilder(match.id, {
      captain_link_level: pendingLevel,
      captain_link_ready: true,
      pending_captain_link_level: null
    });
    await sendResultBuilderMessage(
      match.id,
      resultBuilderEmbed("Confirm Refreshed Captain Link", "The released link and channel visibility have been updated. Confirm when the new link is ready for play.", { color: RESULT_BUILDER_COLORS.warning }),
      [captainLinkConfirmationRow(match.id)]
    );
  } else if (builder.status === "awaiting_initial_link") {
    Object.assign(fields, {
      status: "awaiting_setup_commands",
      initial_link_set_at: new Date().toISOString()
    });
    updateResultBuilder(match.id, fields);
    await postMatchCommands(match);
  } else {
    Object.assign(fields, {
      status: ["awaiting_link", "ready"].includes(builder.status) ? "ready" : builder.status
    });
    updateResultBuilder(match.id, fields);
    if (Date.now() >= Number(match.start_timestamp) * 1000 - 10 * 60 * 1000) {
      await releaseResultBuilderMatchLink(match.id);
    }
  }

  await commenceReadyResultBuilder(match);
  await replyResultBuilder(interaction, "Match Link Saved", "The private-server link has been saved for this match.", { color: RESULT_BUILDER_COLORS.success });
}

function brisbaneMatchTime(timestamp) {
  return new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Brisbane",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  }).format(new Date(Number(timestamp) * 1000)).toUpperCase();
}

function resultBuilderMatchLinkContent(data, match, builder) {
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  const officials = builder.officials || resultBuilderOfficials(data, match.id);
  const title = `${seasonDisplayName(data)} - ${formatStageLabel(match)}: Match ${match.match_number}`;
  const refreshLevel = Number(builder.pending_captain_link_level || builder.captain_link_level || 0);
  const visibility = refreshLevel === 1
    ? "Captains, Vice Captains, and assigned match officials"
    : refreshLevel >= 2
      ? "Captains and assigned match officials"
      : "both teams and assigned Referee/Media members";

  return [
    `\`${title}\``,
    "",
    `# ${teamA.emoji} ${teamA.name} VS. ${teamB.name} ${teamB.emoji}`,
    "",
    `The match link for **${teamA.name} VS. ${teamB.name}** has been released.`,
    `Match links are released 10 minutes early. The match will begin at **${brisbaneMatchTime(match.start_timestamp)} GMT+10.**`,
    "",
    "### **Match Link:**",
    "",
    `> <${builder.match_link}>`,
    `> -# This link is visible to ${visibility}.`,
    "",
    `PS Owner: ${builder.ps_owner_user_id ? mentionUser(builder.ps_owner_user_id) : "N/A"}`,
    "",
    `Main Referee: ${officials.main_referee ? mentionUser(officials.main_referee) : "N/A"}`,
    `Side Referee: ${officials.side_referee ? mentionUser(officials.side_referee) : "N/A"}`,
    `Recorder: ${officials.recorder ? mentionUser(officials.recorder) : "N/A"}`,
    `Streamer: ${officials.streamer ? mentionUser(officials.streamer) : "N/A"}`,
    "",
    `-# ||${mentionRole(teamA.discord_role_id)}${mentionRole(teamB.discord_role_id)}||`
  ].join("\n");
}

async function resultBuilderMatchLinkChannel(matchId = null, { cleanup = false } = {}) {
  const route = resultBuilderRouteForMatch(matchId);
  const configured = await fetchBotChannel(route.matchLinksChannelKind);
  const channel = configured.guildId === config.discord.guildId &&
    await configured.guild.channels.fetch(configured.id, { force: true });
  if (channel?.guildId !== config.discord.guildId || !channel?.permissionOverwrites) {
    throw new Error("The configured match-link channel does not support permission overwrites.");
  }
  if (!cleanup) assertPrivateResultPanel(channel, matchId, resultBuilderMatchLinksChannelId(matchId));
  return channel;
}

async function grantInitialMatchLinkVisibility(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  const channel = await resultBuilderMatchLinkChannel(matchId);
  const teams = [
    resultBuilderTeam(data, match.team_a_id),
    resultBuilderTeam(data, match.team_b_id)
  ];
  const leadership = resultBuilderLeadershipIds(data, match);
  const officialIds = resultBuilderOfficialIds(resultBuilderOfficials(data, matchId));
  const roleIds = teams.map((team) => team.discord_role_id).filter(Boolean);
  const userIds = [...new Set([
    ...leadership.captainIds,
    ...leadership.viceCaptainIds,
    ...officialIds
  ])];

  for (const roleId of roleIds) {
    await panelAccess.grant(matchId, channel, "links", roleId, 0, "AVL match link release");
  }
  for (const userId of userIds) {
    await panelAccess.grant(matchId, channel, "links", userId, 1, "AVL match link release");
  }

  updateResultBuilder(matchId, {
    match_link_role_ids: roleIds,
    match_link_captain_ids: leadership.captainIds,
    match_link_vice_captain_ids: leadership.viceCaptainIds,
    match_link_official_ids: officialIds,
    match_link_permission_ids: [...new Set([...roleIds, ...userIds])]
  });
}

const RVL_RULEBOOK_URL = process.env.LEAGUE_RULEBOOK_URL || null;

function preMatchPlayerInspectionDescription() {
  return [
    "The match link is live. Walk around the server and inspect **every player before the first serve**.",
    "",
    "**Identity and roster**",
    "• Match each Roblox username to the current AVL roster/spreadsheet.",
    "• If someone is using a different Roblox account, they must reverify it through **Bloxlink** and run `/avlupdate` before playing.",
    "• Confirm players are on the correct teams and playoff jerseys are worn.",
    "",
    "**Avatar legality**",
    "• Default blocky body parts only; head, torso, arms, and legs must remain clearly visible.",
    "• No black, white, or gray skin tones; no fully solid-coloured avatar without contrasting clothing.",
    "• No outline-obstructing masks, animated accessories, particles, 3D props, or excessively bright/flashing items.",
    "",
    "**Animation legality**",
    "• Spiking: **Tommy RH** or **Tommy LH**. Blocking and receiving: **Default**. Diving: all listed dive animations are permitted.",
    "• Animation cancelling with emotes while interacting with the ball is illegal."
  ].join("\n");
}

function matchRulesQuickCheckDescription() {
  return [
    "Keep these match-control rules visible during play:",
    "",
    "• Exactly **6 players** per team on court. Substitutes must remain inside their substitution box and may enter only while the ball is dead.",
    "• A libero must be declared before each set and remains libero for that set; changes happen only between sets.",
    "• Each team has **2 timeouts and 2 challenges per set**; in a fifth set, only **1 of each**. Only Captains/VCs—or an acknowledged Court Captain—may call them.",
    "• Challenges must be called immediately. Teams have **120 seconds** to provide an accessible clip; a successful challenge is retained, while an unsuccessful/late challenge is consumed.",
    "• At least one official/Recorder should have clipping available. If reviewing in voice, use a public voice channel and remain deafened.",
    "• Watch rotations, illegal avatars, exploiting, and alternate-account use carefully because these can affect the final result retroactively."
  ].join("\n");
}

function rulebookButtonRow() {
  return resultBuilderButtonRow([{
    url: RVL_RULEBOOK_URL,
    label: "Open Official Rulebook",
    style: ButtonStyle.Link
  }]);
}

async function releaseResultBuilderMatchLink(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  if (!match || !builder?.match_link) {
    throw new Error("The match link has not been set yet.");
  }

  if (!builder.match_link_released) await grantInitialMatchLinkVisibility(matchId);
  const currentBuilder = resultBuilderForMatch(loadState(), matchId);
  const route = resultBuilderRouteForMatch(matchId);
  const expectedChannelId = resultBuilderMatchLinksChannelId(matchId);
  const payload = createPayload(resultBuilderMatchLinkContent(loadData(), match, currentBuilder), {
    allowedMentions: {
      parse: [],
      users: [...new Set([
        currentBuilder.ps_owner_user_id,
        ...resultBuilderOfficialIds(currentBuilder.officials)
      ].filter(Boolean))],
      roles: currentBuilder.match_link_role_ids || []
    }
  });
  let message;
  const useWebhook = Boolean(
    route.matchLinksWebhookKind && config.webhooks[route.matchLinksWebhookKind]
  );
  let transport = useWebhook ? "webhook" : "bot";

  if (currentBuilder.match_link_message_id) {
    if (currentBuilder.match_link_transport === "bot" || !useWebhook) {
      transport = "bot";
      const channel = await resultBuilderMatchLinkChannel(matchId);
      message = await channel.messages.edit(currentBuilder.match_link_message_id, payload);
    } else {
      message = await verifiedMatchWebhook(matchId, currentBuilder.match_link_message_id, payload);
    }
  } else if (useWebhook) {
    message = await verifiedMatchWebhook(matchId, null, payload);
  } else {
    message = await (await resultBuilderMatchLinkChannel(matchId)).send(payload);
  }
  if (message.channelId && String(message.channelId) !== String(expectedChannelId)) {
    throw new Error("The match-link webhook posted to an unexpected channel.");
  }

  updateResultBuilder(matchId, {
    match_link_released: true,
    match_link_released_at: currentBuilder.match_link_released_at || new Date().toISOString(),
    match_link_message_id: message.id,
    match_link_channel_id: message.channelId || expectedChannelId,
    match_link_transport: transport
  });
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Pre-Match Player Inspection",
      preMatchPlayerInspectionDescription(),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [rulebookButtonRow()],
    { trackAsLastMessage: false }
  );
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Match Rules Quick Check",
      matchRulesQuickCheckDescription(),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [rulebookButtonRow()],
    { trackAsLastMessage: false }
  );
  return message;
}

async function updateReleasedMatchLink(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  if (!builder?.match_link_released || !builder.match_link_message_id) {
    return null;
  }
  const payload = createPayload(resultBuilderMatchLinkContent(data, match, builder), {
    allowedMentions: {
      parse: [],
      users: [...new Set([
        builder.ps_owner_user_id,
        ...resultBuilderOfficialIds(builder.officials)
      ].filter(Boolean))],
      roles: builder.match_link_role_ids || []
    }
  });
  const route = resultBuilderRouteForMatch(matchId);
  if (builder.match_link_transport === "bot" || !config.webhooks[route.matchLinksWebhookKind]) {
    const channel = await resultBuilderMatchLinkChannel(matchId);
    return channel.messages.edit(builder.match_link_message_id, payload);
  }
  return verifiedMatchWebhook(matchId, builder.match_link_message_id, payload);
}

async function hideMatchLinkForRefresh(matchId) {
  const data = loadData();
  const builder = resultBuilderForMatch(data.state, matchId);
  const channel = await resultBuilderMatchLinkChannel(matchId, { cleanup: true });
  const officialIds = new Set(resultBuilderOfficialIds(resultBuilderOfficials(data, matchId)));
  const targets = [...managedPanelIds(builder, 'links', channel.id)].filter(id => !officialIds.has(id));
  updateResultBuilder(matchId, { match_link_refresh_hidden_at: new Date().toISOString(), match_link_refresh_releasing: false,
    match_link_refresh_visible_at: null });
  await flushDataStore();
  for (const targetId of targets) {
    await panelAccess.revoke(matchId, channel, "links", targetId, "AVL private-server link refresh");
  }
  await resultBuilderMatchLinkChannel(matchId);
  return resultBuilderForMatch(loadState(), matchId);
}

async function applyRefreshedMatchLinkVisibility(matchId) {
  const data = loadData();
  const builder = resultBuilderForMatch(data.state, matchId);
  const match = currentPublicationMatch(data, matchId);
  // The new link was edited while only officials could see it. Persist the
  // intended handover before granting the first captain access.
  updateResultBuilder(matchId, { match_link_refresh_releasing: true });
  await flushDataStore();
  const channel = await resultBuilderMatchLinkChannel(matchId);
  const audience = matchLinkAudience(data, match, builder, { reveal: true });
  for (const userId of audience.members) {
    await panelAccess.grant(matchId, channel, "links", userId, 1, "AVL refreshed match link visibility");
  }
  return updateResultBuilder(matchId, { match_link_refresh_visible_at: new Date().toISOString(), match_link_refresh_releasing: false,
    match_link_captain_ids: audience.leadership.captainIds, match_link_vice_captain_ids: audience.leadership.viceCaptainIds,
    match_link_official_ids: audience.officials, match_link_permission_ids: audience.members });
}

function refreshedMatchLinkNotice(data, match, level) {
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  return [
    `||${mentionRole(teamA.discord_role_id)}${mentionRole(teamB.discord_role_id)}||`,
    "",
    `## Match Link has been refreshed!${level === 2 ? " (2)" : ""}`,
    "",
    level === 1
      ? "The match link has been refreshed, and teams can no longer view this link."
      : "The match link has been refreshed again, and Vice Captains can no longer view this link.",
    level === 1
      ? "This link is now visible to only **Captains**, **Vice Captains**, and **match officials**."
      : "This link is now visible to only **Captains** and **match officials**."
  ].join("\n");
}

async function replyToRefreshedMatchLink(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  const channel = await resultBuilderMatchLinkChannel(matchId);
  const linkMessage = await channel.messages.fetch(builder.match_link_message_id);
  const reply = await linkMessage.reply({
    content: refreshedMatchLinkNotice(
      data,
      match,
      Number(builder.pending_captain_link_level || builder.captain_link_level || 0)
    ),
    allowedMentions: {
      parse: [],
      roles: builder.match_link_role_ids || [],
      users: []
    }
  });
  updateResultBuilder(matchId, {
    match_link_refresh_notice_ids: [
      ...(builder.match_link_refresh_notice_ids || []),
      reply.id
    ]
  });
  return reply;
}

async function cleanupResultBuilderPermissions(matchId) {
  const data = loadData();
  const builder = resultBuilderForMatch(data.state, matchId);
  if (!builder || (builder.status === 'hidden' && !hasManagedPanelAccess(builder) && !builder.slot_reserved)) return;
  updateResultBuilder(matchId, { panel_cleanup_pending: true });
  await flushDataStore();
  const configured = new Set(config.resultBuilder.slots.flatMap(slot => [
    config.channels[slot.officialsChannelKind], config.channels[slot.matchLinksChannelKind]
  ]).filter(Boolean));
  const guild = activeClient.guilds.cache.get(config.discord.guildId) || await activeClient.guilds.fetch(config.discord.guildId);
  const journal = Object.values(builder.panel_access || {});
  const missing = [];
  const channels = new Map();
  for (const kind of ['officials', 'links']) {
    const routed = kind === 'officials' ? resultBuilderOfficialsChannelId(matchId) : resultBuilderMatchLinksChannelId(matchId);
    const recorded = kind === 'officials' ? builder.builder_channel_id : builder.match_link_channel_id;
    const targets = journal.filter(entry => entry.kind === kind);
    const known = new Set(targets.map(entry => entry.id));
    for (const id of managedPanelIds(builder, kind)) {
      if (!known.has(id)) targets.push({ id, channel_id: recorded || routed, legacy: true });
    }
    for (const target of targets) {
      try {
        if (!configured.has(target.channel_id)) throw Error('The recorded grant is outside the configured match rooms.');
        if (!channels.has(target.channel_id)) channels.set(target.channel_id, await guild.channels.fetch(target.channel_id, { force: true }));
        const channel = channels.get(target.channel_id);
        if (channel?.guildId !== config.discord.guildId || !channel.permissionOverwrites) throw Error('A recorded match room is unavailable.');
        if (target.legacy && builder.status === 'hidden' &&
            channel.permissionOverwrites.cache.get(target.id)?.allow.has(PermissionFlagsBits.ViewChannel, false)) {
          throw Error('The standing overwrite has ambiguous ownership. Review it before reusing this match room.');
        }
        await panelAccess.revoke(matchId, channel, kind, target.id, 'AVL match panel closed');
      } catch (error) { missing.push(error); }
    }
  }
  if (missing.length) throw missing[0];
  updateResultBuilder(matchId, {
    status: "hidden", slot_reserved: false, panel_cleanup_pending: false, panel_official_reconcile_pending: false,
    hidden_at: new Date().toISOString()
  });
}

async function resetResultBuilderForScheduleChange(matchId) {
  const builder = resultBuilderForMatch(loadState(), matchId);
  if (!builder || ["hidden", "completed"].includes(builder.status)) return null;

  await cleanupResultBuilderPermissions(matchId);
  await purgeResultBuilderPanel(await resultBuilderChannel(matchId));
  await purgeResultBuilderPanel(await resultBuilderMatchLinkChannel(matchId));
  return updateResultBuilder(matchId, {
    status: "hidden",
    slot_index: null,
    scheduled_start_timestamp: null,
    match_day_prepared_at: null,
    match_link_prompt_message_id: null,
    match_link_prompted_at: null,
    match_link_reminder_message_id: null,
    match_link_reminded_at: null,
    officials_confirmation_message_id: null,
    started_at: null,
    scheduled_start_reached_at: null,
    scheduled_start_message_id: null,
    match_commenced_at: null,
    match_commenced_message_id: null,
    score_prompt_message_id: null,
    score_prompt_set_number: null,
    setup_confirmed_at: null,
    recorder_confirmed_at: null,
    match_link: null,
    ps_owner_user_id: null,
    match_link_released: false,
    match_link_message_id: null,
    match_link_transport: null
  });
}

async function cleanupResultBuilderPreflight(matchId) {
  const builder = resultBuilderForMatch(loadState(), matchId);
  if (!builder) return null;
  const channel = await resultBuilderChannel(matchId);
  const isStillPreflight = ["awaiting_preflight_link", "preflight_confirmed"].includes(builder.status);

  if (isStillPreflight) {
    await purgeResultBuilderPanel(channel);
    const preflightTargets = [...(builder.preflight_permission_ids || []), ...(builder.permission_official_ids || []),
      ...Object.values(builder.panel_access || {}).filter(entry => entry.channel_id === channel.id).map(entry => entry.id)];
    for (const userId of new Set(preflightTargets)) {
      await panelAccess.revoke(matchId, channel, "officials", userId, "AVL link preflight completed");
    }
  } else {
    for (const messageId of builder.preflight_message_ids || []) {
      await channel.messages.delete(messageId).catch((error) => {
        if (Number(error?.code) !== 10008) throw error;
      });
    }
  }

  return updateResultBuilder(matchId, {
    ...(isStillPreflight ? { status: "preflight_hidden", slot_reserved: false, preflight_hidden_at: new Date().toISOString() } : {}),
    preflight_message_ids: [],
    preflight_permission_ids: []
  });
}

async function startResultBuilder(matchId) {
  let data = loadData();
  let match = data.matches.find((candidate) => candidate.id === matchId);
  let existing = resultBuilderForMatch(data.state, matchId);
  if (!match || match.status !== "scheduled") return existing;
  if (existing?.officials_confirmation_message_id && existing.status !== "hidden") {
    return existing;
  }

  if (!existing?.match_link_prompt_message_id) {
    await prepareResultBuilderForMatchDay(matchId);
    data = loadData();
    match = data.matches.find((candidate) => candidate.id === matchId);
    existing = resultBuilderForMatch(data.state, matchId);
  }

  const officialsChannelId = resultBuilderOfficialsChannelId(matchId);
  const other = activeResultBuilders(data.state).find((candidate) =>
    candidate.match_id !== matchId &&
    resultBuilderOfficialsChannelId(candidate.match_id) === officialsChannelId
  );
  if (other) {
    throw new Error(`Result builder ${other.match_id} is still active in the shared channel.`);
  }

  const officials = resultBuilderOfficials(data, matchId);
  if (!officials.main_referee) {
    throw new Error(`${match.reference_id} does not have a Main Referee yet.`);
  }
  const identityResult = await refreshResultBuilderIdentities(match, officials);
  updateResultBuilder(matchId, { status: "opening_officials" });
  await flushDataStore();
  const permissionOfficialIds = await grantResultBuilderOfficialPermissions(matchId, officials);
  const builder = updateResultBuilder(matchId, {
    status: "awaiting_officials_confirmation",
    started_at: new Date().toISOString(),
    scheduled_start_timestamp: Number(match.start_timestamp),
    officials,
    permission_official_ids: permissionOfficialIds,
    sets: [],
    series_type: match.series_type,
    captain_link_level: 0,
    pending_captain_link_level: null,
    match_link_refresh_hidden_at: null,
    match_link_refresh_visible_at: null,
    match_link_refresh_releasing: false,
    match_link: existing?.match_link || null,
    ps_owner_user_id: existing?.ps_owner_user_id || null,
    match_link_released: false,
    match_link_message_id: null,
    wmvp_user_id: null,
    lmvp_user_id: null,
    wmvp_user_ids: [],
    lmvp_user_ids: [],
    preview_result: null,
    identity_refresh_count: identityResult.refreshed,
    identity_warnings: identityResult.warnings
  });
  await flushDataStore();
  const teamA = resultBuilderTeam(loadData(), match.team_a_id);
  const teamB = resultBuilderTeam(loadData(), match.team_b_id);
  await sendResultBuilderMessage(
    match.id,
    resultBuilderEmbed(
      "Officials Panel",
      [
        "Welcome to the AVL Officials Panel! Designed by exampleoperator, this system helps Referee and Media members prepare and run league matches to AVL standards.",
        "",
        `With **${teamA.name} VS. ${teamB.name}** bound to commence <t:${Number(match.start_timestamp)}:R>, it is now time to begin preparations. Follow each prompt below in order to set up the league match, organise its officials, and keep proceedings aligned with AVL policies.`,
        "",
        "Thank you for reffing for AVL.",
        "-# All payouts will be designated once the match ends."
      ].join("\n")
    ),
    [],
    {
      content: mentionUser(officials.main_referee),
      allowedMentions: { parse: [], users: [officials.main_referee], roles: [] }
    }
  );
  await postOfficialsConfirmation(match, officials, {
    refreshed: identityResult.refreshed,
    pingOfficials: false
  });
  await flushDataStore();
  return builder;
}

async function commenceReadyResultBuilder(match) {
  const builder = resultBuilderForMatch(loadState(), match.id);
  if (["ready", "awaiting_link"].includes(builder?.status) &&
    !builder.match_commenced_at && Date.now() >= Number(match.start_timestamp) * 1000) {
    await commenceResultBuilder(match.id);
  }
}

async function commenceResultBuilder(matchId) {
  let data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  if (!match || match.status !== "scheduled" || getResultForMatch(data, matchId)) return null;
  if (Date.now() < Number(match.start_timestamp) * 1000) return null;
  let builder = resultBuilderForMatch(data.state, matchId);
  if (!builder) {
    await startResultBuilder(matchId);
    data = loadData();
    builder = resultBuilderForMatch(data.state, matchId);
  }

  if (!builder) throw new Error(`${match.reference_id} has no officials panel.`);
  if (builder.match_commenced_at) return builder;

  const setupReady = Boolean(builder.match_link && builder.setup_confirmed_at &&
    ["ready", "awaiting_link", "awaiting_score"].includes(builder.status));
  if (!builder.scheduled_start_reached_at) {
    const promptLink = builder.last_message_id
      ? `https://discord.com/channels/${config.discord.guildId}/${resultBuilderOfficialsChannelId(matchId)}/${builder.last_message_id}`
      : null;
    const message = await sendResultBuilderMessage(
      matchId,
      resultBuilderEmbed(
        "Scheduled Match Time Reached",
        [
          `**${match.reference_id}** has reached its scheduled start time (<t:${Number(match.start_timestamp)}:t>).`,
          setupReady ? "Setup is complete. The match and score entry will begin now." :
            `Finish ${!builder.match_link ? "saving the OCE private-server link with /setlink and " : ""}the remaining setup and Recorder checks. Score entry opens automatically when they are confirmed.`,
          !setupReady && promptLink ? `[Return to the current setup step](${promptLink}).` : null
        ].filter(Boolean).join("\n\n"),
        { color: setupReady ? RESULT_BUILDER_COLORS.success : RESULT_BUILDER_COLORS.warning }
      ),
      [],
      { trackAsLastMessage: false }
    );
    builder = updateResultBuilder(matchId, {
      scheduled_start_reached_at: new Date().toISOString(),
      scheduled_start_message_id: message.id
    });
    await flushDataStore();
  }
  if (!setupReady) return builder;

  if (!builder.match_commenced_message_id) {
    const commencedMessage = await sendResultBuilderMessage(
      matchId,
      resultBuilderEmbed("Match Commences Now", `**${match.reference_id}** is ready. Begin the match and enter each completed set score below.`, { color: RESULT_BUILDER_COLORS.success })
    );
    builder = updateResultBuilder(matchId, { match_commenced_message_id: commencedMessage.id });
    await flushDataStore();
  }
  builder = updateResultBuilder(matchId, { status: "awaiting_score", sets: builder.sets || [] });
  if (!builder.score_prompt_message_id) await postScorePrompt(match, builder);
  return updateResultBuilder(matchId, { match_commenced_at: new Date().toISOString() });
}

function resultBuilderRosterFields(data, match) {
  return [match.team_a_id, match.team_b_id].map((teamId) => {
    const team = resultBuilderTeam(data, teamId);
    const roster = getActiveRosterForTeam(data, match.season_id, teamId)
      .sort((left, right) => Number(left.roster_slot || 99) - Number(right.roster_slot || 99))
      .map((membership) => {
        const person = data.people.find((candidate) => candidate.id === membership.person_id);
        return person?.discord_id
          ? `${membership.roster_slot}. ${mentionUser(person.discord_id)}`
          : `${membership.roster_slot}. ${person?.roblox_username || person?.display_name || "Unknown"}`;
      });
    return {
      name: `${team.emoji} ${team.name}`,
      value: roster.join("\n") || "No active roster",
      inline: true
    };
  });
}

async function promptResultBuilderMvps(matchId) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  updateResultBuilder(matchId, { status: "awaiting_mvps" });
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Select Match MVPs",
      "Use `/resultmvps` and optionally select `wmvp`, `lmvp`, `wmvp_2`, or `lmvp_2`. Every field is optional; an empty side is published as **N/A**.",
      { fields: resultBuilderRosterFields(data, match) }
    )
  );
}

function resultBuilderQuoterUsername(data, quoter) {
  const person = data.people.find((candidate) => candidate.discord_id === quoter.id);
  return person?.roblox_username || quoter.username || "AVL Staff";
}

function buildResultBuilderResultPayload(data, match, builder, quote, quoter) {
  const outcome = determineOutcome(match, builder.sets || []);
  return {
    quote,
    submitted_at: new Date().toISOString(),
    submitted_by_user_id: quoter.id,
    submitted_by_display: resultBuilderQuoterUsername(data, quoter),
    last_edited_by_user_id: quoter.id,
    sets: builder.sets,
    wmvp_user_ids: builder.wmvp_user_ids || [builder.wmvp_user_id].filter(Boolean),
    lmvp_user_ids: builder.lmvp_user_ids || [builder.lmvp_user_id].filter(Boolean),
    staff: resultBuilderResultStaff(builder.officials),
    ...outcome
  };
}

function resultBuilderResultStaff(officials = {}) {
  return {
    main_referee: officials.main_referee || null,
    side_referees: officials.side_referee ? [officials.side_referee] : [],
    recorder: officials.recorder || null,
    streamer: officials.streamer || null
  };
}

function resultBuilderResultWithCurrentOfficials(resultPayload, officials) {
  return {
    ...resultPayload,
    staff: resultBuilderResultStaff(officials)
  };
}

function resultBuilderPublishRow(matchId) {
  return resultBuilderButtonRow([
    {
      id: resultBuilderActionId(matchId, "publish_result"),
      label: "Publish",
      style: ButtonStyle.Success
    },
    {
      id: resultBuilderActionId(matchId, "go_back"),
      label: "Go Back",
      style: ButtonStyle.Secondary
    }
  ]);
}

async function postResultBuilderResultPreview(matchId, quote, quoter) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  const resultPayload = buildResultBuilderResultPayload(data, match, builder, quote, quoter);
  validateResultPeople(resultPayload);
  updateResultBuilder(matchId, {
    status: "awaiting_result_preview",
    quote,
    quote_user_id: quoter.id,
    preview_result: resultPayload
  });
  return sendResultBuilderResultPreview(matchId, resultPayload);
}

async function sendResultBuilderResultPreview(matchId, resultPayload) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  return sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Preview Match Result",
      renderResultPost(data, match, resultPayload),
      {
        color: RESULT_BUILDER_COLORS.warning,
        footer: "Nothing has been published yet. Main Referee: review carefully."
      }
    ),
    [resultBuilderPublishRow(matchId)]
  );
}

async function restorePendingResultBuilderPreviews() {
  const data = loadData();
  const candidates = (data.state.result_builders || []).filter((builder) => {
    const match = currentPublicationMatch(data, builder.match_id);
    return Boolean(
      builder.preview_result &&
      builder.status !== "awaiting_result_preview" &&
      !["completed", "hidden"].includes(builder.status) &&
      match?.status === "scheduled" &&
      !getResultForMatch(data, builder.match_id)
    );
  });

  for (const builder of candidates) {
    const officials = builder.officials || resultBuilderOfficials(loadData(), builder.match_id);
    const previewResult = resultBuilderResultWithCurrentOfficials(builder.preview_result, officials);
    updateResultBuilder(builder.match_id, {
      status: "awaiting_result_preview",
      officials,
      preview_result: previewResult
    });
    await sendResultBuilderResultPreview(builder.match_id, previewResult);
  }

  if (candidates.length > 0) await flushDataStore();
  return candidates.map((builder) => builder.match_id);
}

async function finalizeResultBuilder(matchId, actor) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === matchId);
  const builder = resultBuilderForMatch(data.state, matchId);
  if (!match || match.status === "completed" || getResultForMatch(data, matchId)) throw new Error("This match already has a result.");
  const authority = matchScoreAuthority(actor, data, match);
  if (!mayScoreMatch(authority)) throw new Error("Your assignment no longer permits this result.");
  const previewMessageId = builder.last_message_id;
  const resultPayload = builder.preview_result
    ? resultBuilderResultWithCurrentOfficials(
        builder.preview_result,
        resultBuilderOfficials(data, matchId)
      )
    : null;
  if (!resultPayload) throw new Error("The result preview is unavailable; edit the quote to rebuild it.");
  resultPayload.submitted_at = new Date().toISOString();
  Object.assign(resultPayload, resultAuthorityFields(authority.assignedMain, null, authority.actorId, authority.council));
  resultPayload.last_edited_by_user_id = authority.actorId;
  validateResultPeople(resultPayload);
  upsertResult(matchId, resultPayload);
  updateMatch(matchId, {
    status: "completed",
    winner_team_id: resultPayload.winner_team_id,
    loser_team_id: resultPayload.loser_team_id,
    completed_at: new Date().toISOString()
  });
  updateResultBuilder(matchId, {
    status: "completed",
    quote: resultPayload.quote,
    quote_user_id: resultPayload.submitted_by_user_id,
    preview_result: resultPayload,
    completed_at: new Date().toISOString()
  });

  // Commit the authoritative result and completed match state before any public
  // post, spreadsheet update, or bracket progression can observe it.
  await flushDataStore();

  const identityResult = await refreshQualifierStaffIdentities([matchId]);
  for (const warning of identityResult.warnings) console.warn(warning);
  await upsertDescriptionPost(matchId);
  await syncQualifierSheetMatchWarning(matchId);
  enqueueResultPost(matchId);
  await upsertMatchupPost(matchId);
  await handlePlayoffProgression(matchId);
  await upsertScheduledJob({
    id: resultBuilderJobId(RESULT_BUILDER_HIDE_JOB_TYPE, matchId),
    type: RESULT_BUILDER_HIDE_JOB_TYPE,
    dueAt: new Date(Date.now() + RESULT_BUILDER_HIDE_DELAY_MS),
    payload: { match_id: matchId },
    maxAttempts: null
  });
  if (previewMessageId) {
    const channel = await resultBuilderChannel(matchId);
    await channel.messages.edit(previewMessageId, { components: [] }).catch((error) => {
      if (Number(error?.code) !== 10008) throw error;
    });
  }
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed("Result Published", `Thank you ${mentionUser(resultPayload.submitted_by_user_id)} for refereeing **${match.reference_id}**. The result has been queued for publication. This channel will hide in five minutes.`, { color: RESULT_BUILDER_COLORS.success })
  );
}

async function disableResultBuilderScoreControls(matchId, builder) {
  if (!builder?.score_prompt_message_id) return;
  const channel = await resultBuilderChannel(matchId);
  const level = Number(builder.captain_link_level || 0);
  const row = level < 2
    ? resultBuilderButtonRow([{
      id: resultBuilderActionId(matchId, "captain_link"),
      label: level >= 1 ? "Refresh Link (2)" : "Refresh Link",
      style: ButtonStyle.Secondary,
      disabled: true
    }])
    : null;
  await channel.messages.edit(builder.score_prompt_message_id, {
    components: row ? [row] : []
  }).catch((error) => {
    if (Number(error?.code) !== 10008) throw error;
  });
}

async function lockResultBuilderAfterExternalResult(matchId, submittedByUserId) {
  const builder = resultBuilderForMatch(loadState(), matchId);
  if (!builder || ["completed", "hidden"].includes(builder.status)) return null;

  await disableResultBuilderScoreControls(matchId, builder);
  if (builder.last_message_id) {
    const channel = await resultBuilderChannel(matchId);
    await channel.messages.edit(builder.last_message_id, { components: [] }).catch((error) => {
      if (Number(error?.code) !== 10008) throw error;
    });
  }
  const updated = updateResultBuilder(matchId, {
    status: "completed",
    completed_at: new Date().toISOString(),
    completed_outside_builder: true
  });
  await upsertScheduledJob({
    id: resultBuilderJobId(RESULT_BUILDER_HIDE_JOB_TYPE, matchId),
    type: RESULT_BUILDER_HIDE_JOB_TYPE,
    dueAt: new Date(Date.now() + RESULT_BUILDER_HIDE_DELAY_MS),
    payload: { match_id: matchId },
    maxAttempts: null
  });
  await sendResultBuilderMessage(
    matchId,
    resultBuilderEmbed(
      "Result Builder Closed",
      `The match result was submitted by ${mentionUser(submittedByUserId)}. All builder controls are now disabled, and this channel will hide in five minutes.`,
      { color: RESULT_BUILDER_COLORS.success }
    )
  );
  return updated;
}

async function handleResultBuilderButton(interaction) {
  const [, action, matchId] = String(interaction.customId || "").split(":");

  await resultBuilderMutex.run("workflow", async () => {
    await refreshAllDataStoreDocuments();
    const data = loadData();
    const match = data.matches.find((candidate) => candidate.id === matchId);
    let builder = resultBuilderForMatch(data.state, matchId);

    if (!match || !builder) {
      await replyResultBuilder(interaction, "Builder Expired", "This result-builder workflow is no longer active.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    if (String(interaction.channelId) !== String(resultBuilderOfficialsChannelId(matchId))) {
      await replyResultBuilder(interaction, "Wrong Match Panel", `Use this control in <#${resultBuilderOfficialsChannelId(matchId)}>.`, { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    const recorderStatuses = new Set([
      "awaiting_recorder_gameplay_checks",
      "awaiting_recorder_graphics_checks",
      "awaiting_recorder_lighting_checks"
    ]);
    const authority = matchScoreAuthority(interaction, data, match);
    const recorder = assignmentDiscordId(data, getAssignment(data, match.id, "recorder"));
    const expectedUserId = recorderStatuses.has(builder.status) && recorder ? recorder : authority.assignedMain;
    if (!authority.council && interaction.user.id !== expectedUserId) {
      const recorderOwned = recorderStatuses.has(builder.status) && builder.officials?.recorder;
      await replyResultBuilder(
        interaction,
        recorderOwned ? "Recorder Only" : "Main Referee Only",
        recorderOwned
          ? "Only the allocated Recorder can verify this settings step."
          : "Only the allocated Main Referee can confirm this step.",
        { color: RESULT_BUILDER_COLORS.danger }
      );
      return;
    }

    if (
      match.status === "completed" ||
      getResultForMatch(data, matchId) ||
      ["completed", "hidden"].includes(builder.status)
    ) {
      await replyResultBuilder(interaction, "Match Ended", "This control is disabled because the game-winning set has already been submitted.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }

    if (action === "officials_edit" && builder.status === "awaiting_officials_confirmation") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_officials_edit" });
      await sendResultBuilderMessage(
        matchId,
        resultBuilderEmbed("Edit League Officials", "Use `/resultofficials` to update any incorrect allocation. A new confirmation card will be posted afterward.", { color: RESULT_BUILDER_COLORS.warning }),
        [goBackRow(matchId)]
      );
    } else if (action === "officials_confirm" && builder.status === "awaiting_officials_confirmation") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, {
        status: builder.match_link ? "awaiting_setup_commands" : "awaiting_initial_link",
        officials_confirmed_at: new Date().toISOString()
      });
      if (builder.match_link) {
        await postMatchCommands(match);
      } else {
        await postInitialMatchLinkPrompt(match);
      }
    } else if (["autohotkey_ready", "manual_setup"].includes(action) && builder.status === "awaiting_autohotkey") {
      await interaction.update({ components: [] });
      await postMatchCommands(match);
    } else if (
      ["setup_commands_complete", "manual_setup_complete", "setup_macro_complete"].includes(action) &&
      ["awaiting_setup_commands", "awaiting_manual_setup", "awaiting_setup_macro"].includes(builder.status)
    ) {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_map_cleanup" });
      await postMapCleanup(match);
    } else if (action === "map_cleanup_complete" && builder.status === "awaiting_map_cleanup") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_sub_box_one" });
      await postFirstSubBox(match);
    } else if (action === "sub_box_one_complete" && builder.status === "awaiting_sub_box_one") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_sub_box_two" });
      await postSecondSubBox(match);
    } else if (action === "sub_box_two_complete" && builder.status === "awaiting_sub_box_two") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_recorder_gameplay_checks" });
      await postRecorderGameplayChecks(match);
    } else if (action === "recorder_gameplay_confirm" && builder.status === "awaiting_recorder_gameplay_checks") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_recorder_graphics_checks" });
      await postRecorderGraphicsChecks(match);
    } else if (action === "recorder_graphics_confirm" && builder.status === "awaiting_recorder_graphics_checks") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_recorder_lighting_checks" });
      await postRecorderLightingChecks(match);
    } else if (action === "recorder_lighting_confirm" && builder.status === "awaiting_recorder_lighting_checks") {
      await interaction.update({ components: [] });
      builder = updateResultBuilder(matchId, {
        status: builder.match_link ? "ready" : "awaiting_link",
        setup_confirmed_at: new Date().toISOString(),
        recorder_confirmed_at: new Date().toISOString(),
        recorder_confirmed_by_user_id: interaction.user.id
      });
      await sendResultBuilderMessage(
        matchId,
        resultBuilderEmbed(
          "Match Setup Confirmed",
          builder.match_link
            ? "The Main Referee setup and Recorder verification are complete. The saved link will release ten minutes before match time."
            : "The Main Referee setup and Recorder verification are complete. Use `/setlink link:` when the private-server link is ready.",
          { color: RESULT_BUILDER_COLORS.success }
        )
      );
    } else if (action === "setup_confirm" && builder.status === "awaiting_setup_confirmation") {
      await interaction.update({ components: [] });
      builder = updateResultBuilder(matchId, {
        status: builder.match_link ? "ready" : "awaiting_link",
        setup_confirmed_at: new Date().toISOString()
      });
      await sendResultBuilderMessage(
        matchId,
        resultBuilderEmbed(
          "Match Setup Confirmed",
          builder.match_link
            ? "The setup and private-server link are ready. The link will release ten minutes before match time."
            : "The setup is confirmed. Use `/setlink link:` when the private-server link is ready; it will release ten minutes before match time.",
          { color: RESULT_BUILDER_COLORS.success }
        )
      );
    } else if (action === "captain_link") {
      const scorePromptIsCurrent = String(interaction.message?.id || "") === String(builder.score_prompt_message_id || "");
      const winnerDecided = resultBuilderWinnerDecided(match.series_type, builder.sets || []);
      if (
        builder.status !== "awaiting_score" ||
        !scorePromptIsCurrent ||
        winnerDecided ||
        builder.pending_captain_link_level ||
        Number(builder.captain_link_level || 0) >= 2
      ) {
        await replyResultBuilder(interaction, "Refresh Link Unavailable", "Finish the current refresh step, or use the Refresh Link button on the latest score prompt.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const disabledRow = scorePromptRow(matchId, { ...builder, status: "refreshing" });
      await interaction.update({ components: disabledRow ? [disabledRow] : [] });
      const nextLevel = Math.min(2, Number(builder.captain_link_level || 0) + 1);
      await hideMatchLinkForRefresh(matchId);
      updateResultBuilder(matchId, {
        status: "awaiting_captain_link",
        pending_captain_link_level: nextLevel,
        captain_link_ready: false
      });
      await sendResultBuilderMessage(
        matchId,
        resultBuilderEmbed(
          nextLevel === 1 ? "Captain Link Timeout" : "Captain-Only Link Timeout",
          [
            "Call a referee timeout now.",
            "The match-link channel is now hidden from both teams; assigned officials retain access.",
            "Refresh the Roblox private-server link, then use `/setlink link:` with the new URL.",
            nextLevel === 1
              ? "The match-link channel will remain visible only to Captains, Vice Captains, and assigned officials."
              : "The match-link channel will remain visible only to Captains and assigned officials."
          ].join("\n\n"),
          { color: RESULT_BUILDER_COLORS.warning }
        ),
        []
      );
    } else if (action === "captain_link_confirm" && builder.status === "awaiting_captain_link" && builder.captain_link_ready) {
      await interaction.update({ components: [] });
      builder = updateResultBuilder(matchId, {
        status: "awaiting_score",
        captain_link_ready: false
      });
      await postScorePrompt(match, builder);
    } else if (action === "publish_result" && builder.status === "awaiting_result_preview") {
      if (String(interaction.message?.id || "") !== String(builder.last_message_id || "")) {
        await replyResultBuilder(interaction, "Preview Expired", "Use Publish on the latest result preview.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      await interaction.deferUpdate();
      await finalizeResultBuilder(matchId, interaction);
    } else if (action === "go_back" && builder.status === "awaiting_initial_link") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_officials_confirmation" });
      await postOfficialsConfirmation(match, builder.officials || resultBuilderOfficials(data, matchId));
    } else if (action === "go_back" && ["awaiting_autohotkey", "awaiting_setup_commands", "awaiting_setup_macro", "awaiting_manual_setup"].includes(builder.status)) {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_officials_confirmation" });
      await postOfficialsConfirmation(match, builder.officials || resultBuilderOfficials(data, matchId));
    } else if (action === "go_back" && builder.status === "awaiting_map_cleanup") {
      await interaction.update({ components: [] });
      await postMatchCommands(match);
    } else if (action === "go_back" && builder.status === "awaiting_sub_box_one") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_map_cleanup" });
      await postMapCleanup(match);
    } else if (action === "go_back" && builder.status === "awaiting_sub_box_two") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_sub_box_one" });
      await postFirstSubBox(match);
    } else if (action === "go_back" && builder.status === "awaiting_recorder_gameplay_checks") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_sub_box_two" });
      await postSecondSubBox(match);
    } else if (action === "go_back" && builder.status === "awaiting_recorder_graphics_checks") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_recorder_gameplay_checks" });
      await postRecorderGameplayChecks(match);
    } else if (action === "go_back" && builder.status === "awaiting_recorder_lighting_checks") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_recorder_graphics_checks" });
      await postRecorderGraphicsChecks(match);
    } else if (action === "go_back" && builder.status === "awaiting_setup_confirmation") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_sub_box_two" });
      await postSecondSubBox(match);
    } else if (action === "go_back" && builder.status === "awaiting_officials_edit") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, { status: "awaiting_officials_confirmation" });
      await postOfficialsConfirmation(match, resultBuilderOfficials(loadData(), matchId));
    } else if (action === "go_back" && builder.status === "awaiting_captain_link" && !builder.captain_link_ready) {
      await interaction.update({ components: [] });
      builder = updateResultBuilder(matchId, {
        status: "awaiting_score",
        pending_captain_link_level: null,
        captain_link_ready: false
      });
      await postScorePrompt(match, builder);
    } else if (action === "go_back" && builder.status === "awaiting_result_preview") {
      await interaction.update({ components: [] });
      updateResultBuilder(matchId, {
        status: "awaiting_quote",
        preview_result: null
      });
      await sendResultBuilderMessage(
        matchId,
        resultBuilderEmbed("Edit the Match Quote", "Type the replacement quote as your next message. A fresh preview will appear before anything is published.")
      );
    } else {
      await replyResultBuilder(interaction, "Control Expired", "That control no longer matches the current result-builder step.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }

    await commenceReadyResultBuilder(match);
    await flushDataStore();
  });
}

async function handleResultBuilderMessage(message) {
  if (
    message.author?.bot ||
    !activeResultBuilders(loadState()).some((builder) =>
      String(resultBuilderOfficialsChannelId(builder.match_id)) === String(message.channelId)
    ) ||
    !message.guildId
  ) {
    return;
  }

  await resultBuilderMutex.run("workflow", async () => {
    await refreshAllDataStoreDocuments();
    const { data, builder, match } = currentBuilderContext(message.channelId);
    if (!builder || !match || match.status === "completed" || getResultForMatch(data, match.id) ||
        !mayScoreMatch(matchScoreAuthority(message, data, match))) {
      return;
    }

    if (builder.status === "awaiting_score") {
      let score;
      try {
        score = parseBuilderSetScore(message.content);
        validateSetScore(
          score.team_a_score,
          score.team_b_score,
          message.content,
          setWinningScoreForMatch(match, (builder.sets || []).length + 1)
        );
      } catch (error) {
        await sendResultBuilderMessage(
          match.id,
          resultBuilderEmbed("Invalid Set Score", error.message, { color: RESULT_BUILDER_COLORS.danger })
        );
        return;
      }

      const sets = [...(builder.sets || []), score];
      if (sets.length > maxSetsForSeries(match.series_type)) {
        await sendResultBuilderMessage(
          match.id,
          resultBuilderEmbed("Too Many Sets", `${match.series_type} cannot contain another set.`, { color: RESULT_BUILDER_COLORS.danger })
        );
        return;
      }
      updateResultBuilder(match.id, { sets });
      await disableResultBuilderScoreControls(match.id, { ...builder, sets });
      await sendResultBuilderMessage(
        match.id,
        resultBuilderEmbed(
          `Set ${sets.length} Saved`,
          `Recorded **${score.team_a_score} - ${score.team_b_score}** in Team A / Team B order.`,
          { color: RESULT_BUILDER_COLORS.success }
        )
      );
      if (resultBuilderWinnerDecided(match.series_type, sets)) {
        await promptResultBuilderMvps(match.id);
      } else {
        const latest = updateResultBuilder(match.id, { status: "awaiting_score" });
        await postScorePrompt(match, latest);
      }
    } else if (builder.status === "awaiting_quote") {
      const quote = String(message.content || "").trim();
      if (!quote) return;
      await postResultBuilderResultPreview(match.id, quote, {
        id: message.author.id,
        displayName: message.member?.displayName,
        globalName: message.author.globalName,
        username: message.author.username
      });
    }

    await flushDataStore();
  });
}

function currentResultBuilderSimulationContext() {
  const data = loadData();
  const simulation = resultBuilderSimulation(data.state);
  const match = simulation
    ? data.matches.find((candidate) => candidate.id === simulation.match_id)
    : null;
  return { data, simulation, match };
}

function updateResultBuilderSimulation(fields) {
  let updated = null;
  mutateState((state) => {
    const next = upsertResultBuilderSimulation(state, fields);
    updated = next.result_builder_simulation;
    return next;
  });
  return updated;
}

function isResultBuilderSimulationOfficialsChannel(channelId) {
  return String(channelId || "") === String(config.resultBuilderSimulation.officialsChannelId) &&
    (
      config.resultBuilderSimulation.enabled ||
      Boolean(resultBuilderSimulation(loadState()))
    );
}

async function resultBuilderSimulationChannel(channelId) {
  const simulation = config.resultBuilderSimulation;
  if ([simulation.officialsChannelId, simulation.matchLinksChannelId].includes(channelId) &&
      (simulation.officialsChannelId === simulation.matchLinksChannelId || config.resultBuilder.slots.some(slot =>
        [config.channels[slot.officialsChannelKind], config.channels[slot.matchLinksChannelKind]].includes(channelId)))) {
    throw new Error("Rehearsal channels must be separate from each other and from live match rooms.");
  }
  const channel = activeClient?.channels?.cache?.get(channelId) ||
    await activeClient?.channels?.fetch(channelId).catch(() => null);
  if (channel?.guildId !== config.discord.guildId || !channel?.isTextBased?.() || typeof channel.send !== "function") {
    throw new Error(`Result-builder simulation channel ${channelId} is unavailable.`);
  }
  return channel;
}

async function sendResultBuilderSimulationMessage(embed, components = [], options = {}) {
  const channel = await resultBuilderSimulationChannel(
    config.resultBuilderSimulation.officialsChannelId
  );
  const { simulation, match } = currentResultBuilderSimulationContext();
  const context = resultBuilderEmbedContext(
    match,
    Number(simulation?.scheduled_start_timestamp) || match?.start_timestamp
  );
  const rendered = options.editable === false
    ? { embed, base_embed: null, template_key: null }
    : await renderConfiguredResultBuilderEmbed(embed, context, true);
  if (options.thumbnail) {
    rendered.embed.setThumbnail(options.thumbnail);
    if (rendered.base_embed) rendered.base_embed.thumbnail = { url: options.thumbnail };
  }
  const message = await channel.send({
    content: options.content || undefined,
    embeds: [rendered.embed],
    components: options.editable === false
      ? components
      : resultBuilderSimulationEditableComponents(components),
    files: options.files || [],
    allowedMentions: options.allowedMentions || { parse: [], users: [], roles: [] }
  });
  updateResultBuilderSimulation({
    ...(options.trackAsLastMessage === false ? {} : { last_message_id: message.id }),
    officials_channel_id: channel.id
  });
  if (rendered.template_key) {
    trackResultBuilderEmbedInstance({
      message_id: message.id,
      channel_id: channel.id,
      match_id: match?.id || null,
      template_key: rendered.template_key,
      base_embed: rendered.base_embed,
      context,
      simulation: true,
      updated_at: new Date().toISOString()
    });
  }
  return message;
}

function resultBuilderSimulationButtonRow(buttons) {
  return resultBuilderButtonRow(buttons.map((button) => ({
    ...button,
    id: resultBuilderSimulationCustomId(button.action)
  })));
}

function resultBuilderSimulationTimeskipButton() {
  return {
    action: "timeskip",
    label: "Timeskip",
    style: ButtonStyle.Secondary
  };
}

function resultBuilderSimulationEditButton() {
  return new ButtonBuilder()
    .setCustomId(resultBuilderSimulationCustomId("embed_edit"))
    .setLabel("Edit")
    .setStyle(ButtonStyle.Secondary)
    .toJSON();
}

function resultBuilderSimulationEditableComponents(components = []) {
  const rows = components.map((row) => (
    typeof row?.toJSON === "function" ? row.toJSON() : structuredClone(row)
  ));
  const editButton = resultBuilderSimulationEditButton();
  const timeskipId = resultBuilderSimulationCustomId("timeskip");

  for (const row of rows) {
    const index = row.components?.findIndex((component) => component.custom_id === timeskipId) ?? -1;
    if (index >= 0 && row.components.length < 5) {
      row.components.splice(index, 0, editButton);
      return rows;
    }
  }

  const availableRow = [...rows].reverse().find((row) => (row.components?.length || 0) < 5);
  if (availableRow) {
    availableRow.components.push(editButton);
  } else {
    rows.push(resultBuilderButtonRow([{
      id: resultBuilderSimulationCustomId("embed_edit"),
      label: "Edit",
      style: ButtonStyle.Secondary
    }]).toJSON());
  }
  return rows;
}

function resultBuilderSimulationEditorButton(action, label, style = ButtonStyle.Secondary, disabled = false) {
  return {
    id: resultBuilderSimulationCustomId(action),
    label,
    style,
    disabled
  };
}

function isCurrentResultBuilderSimulationEditor(editor, interaction) {
  return Boolean(
    editor &&
    editor.editor_user_id === interaction.user.id &&
    String(editor.panel_message_id || "") === String(interaction.message?.id || "")
  );
}

function resultBuilderSimulationEditorRows(editor) {
  const saveButtons = [resultBuilderSimulationEditorButton("embed_confirm", "Save rehearsal", ButtonStyle.Success)];
  if (editor.can_publish) saveButtons.push(resultBuilderSimulationEditorButton("embed_publish", "Publish live", ButtonStyle.Primary));
  if (editor.mode === "fields") {
    const page = Math.max(0, Number(editor.field_page || 0));
    const fields = editor.draft?.fields || [];
    const start = page * 15;
    const fieldButtons = fields.slice(start, start + 15).map((_field, index) =>
      resultBuilderSimulationEditorButton(
        `embed_field_select:${start + index}`,
        `Field ${start + index + 1}`
      )
    );
    const rows = [];
    for (let index = 0; index < fieldButtons.length; index += 5) {
      rows.push(resultBuilderButtonRow(fieldButtons.slice(index, index + 5)));
    }
    rows.push(resultBuilderButtonRow([
      resultBuilderSimulationEditorButton("embed_field_page:prev", "Previous", ButtonStyle.Secondary, page === 0),
      resultBuilderSimulationEditorButton("embed_field_page:next", "Next", ButtonStyle.Secondary, start + 15 >= fields.length),
      resultBuilderSimulationEditorButton("embed_field_add", "Add Field", ButtonStyle.Secondary, fields.length >= 25)
    ]));
    rows.push(resultBuilderButtonRow([
      resultBuilderSimulationEditorButton("embed_core", "Embed Properties"),
      ...saveButtons
    ]));
    return rows;
  }
  if (editor.mode === "field") {
    const index = Number(editor.selected_field_index || 0);
    return [
      resultBuilderButtonRow(RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.map((field) =>
        resultBuilderSimulationEditorButton(`embed_field_property:${field.key}`, field.label)
      )),
      resultBuilderButtonRow([
        resultBuilderSimulationEditorButton("embed_field_up", "Move Up", ButtonStyle.Secondary, index <= 0),
        resultBuilderSimulationEditorButton("embed_field_down", "Move Down", ButtonStyle.Secondary, index >= (editor.draft?.fields?.length || 0) - 1),
        resultBuilderSimulationEditorButton("embed_field_remove", "Remove Field", ButtonStyle.Danger),
        resultBuilderSimulationEditorButton("embed_fields", "All Fields")
      ]),
      resultBuilderButtonRow([
        resultBuilderSimulationEditorButton("embed_core", "Embed Properties"),
        ...saveButtons
      ])
    ];
  }
  const propertyButtons = RESULT_BUILDER_EMBED_EDIT_FIELDS.map((field) =>
    resultBuilderSimulationEditorButton(`embed_field:${field.key}`, field.label)
  );
  return [
    resultBuilderButtonRow(propertyButtons.slice(0, 5)),
    resultBuilderButtonRow(propertyButtons.slice(5, 10)),
    resultBuilderButtonRow(propertyButtons.slice(10)),
    resultBuilderButtonRow([
      resultBuilderSimulationEditorButton("embed_fields", `Fields (${editor.draft?.fields?.length || 0})`),
      ...saveButtons
    ])
  ];
}

function resultBuilderSimulationEditorValue(value) {
  if (value == null || value === "") return "N/A";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return `#${value.toString(16).padStart(6, "0").toUpperCase()}`;
  return String(value).slice(0, 350);
}

function resultBuilderSimulationEditorEmbed(editor) {
  let selected = RESULT_BUILDER_EMBED_EDIT_FIELDS.find((field) =>
    editor.pending_field === `core:${field.key}`
  );
  if (editor.pending_field?.startsWith("field:")) {
    selected = RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.find((field) =>
      field.key === editor.pending_field.split(":")[2]
    );
  }
  const instructions = selected
    ? `Send the new **${selected.label}** as your next message. Send **N/A** to leave it empty.`
    : [
        "Choose a grey property button, then send its replacement as your next message. Changes update the selected embed immediately.",
        "Use `Team VS. Team` for the current matchup. Timestamp tokens include `<:R>`, `<:R+10>`, `<:t>`, `<:F-30>`, and every Discord timestamp style; offsets are minutes."
      ].join("\n\n");
  const embed = new EmbedBuilder()
    .setColor(RESULT_BUILDER_COLORS.primary)
    .setTitle(`Edit Embed — ${editor.template_key}`.slice(0, 256))
    .setDescription(instructions)
    .setFooter({ text: "Save rehearsal updates simulation templates. Commissioner or Council can use Publish live to update league messages." });

  if (editor.mode === "fields") {
    const page = Math.max(0, Number(editor.field_page || 0));
    const start = page * 15;
    const fields = (editor.draft?.fields || []).slice(start, start + 15);
    embed.addFields(fields.length > 0 ? fields.map((field, index) => ({
      name: `Field ${start + index + 1}: ${resultBuilderSimulationEditorValue(field.name)}`.slice(0, 100),
      value: `${resultBuilderSimulationEditorValue(field.value)}\nInline: ${field.inline ? "True" : "False"}`.slice(0, 250)
    })) : [{ name: "No fields", value: "Select **Add Field** to create one." }]);
  } else if (editor.mode === "field") {
    const index = Number(editor.selected_field_index || 0);
    const field = editor.draft?.fields?.[index] || {};
    embed.addFields(RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.map((definition) => ({
      name: definition.label,
      value: resultBuilderSimulationEditorValue(field[definition.key]),
      inline: false
    })));
  } else {
    embed.addFields(RESULT_BUILDER_EMBED_EDIT_FIELDS.map((field) => ({
      name: field.label,
      value: resultBuilderSimulationEditorValue(editor.draft?.[field.key]),
      inline: false
    })));
  }
  return embed;
}

async function startResultBuilderSimulationEmbedEditor(interaction, simulation) {
  const sourceEmbed = interaction.message?.embeds?.[0];
  const source = sourceEmbed?.toJSON?.() || sourceEmbed?.data;
  const state = loadState();
  const instance = (state.result_builder_embed_instances || []).find((candidate) =>
    String(candidate.message_id) === String(interaction.message.id)
  );
  const templateKey = instance?.template_key || source?.title;
  if (!source || !templateKey) {
    await replyResultBuilder(interaction, "Embed Unavailable", "This embed cannot be edited.", { color: RESULT_BUILDER_COLORS.danger });
    return;
  }
  await interaction.deferUpdate();
  const existingTemplate = state.result_builder_simulation_templates?.[templateKey] || state.result_builder_embed_templates?.[templateKey] || {};
  const editor = {
    target_channel_id: interaction.channelId,
    target_message_id: interaction.message.id,
    template_key: templateKey,
    can_publish: isCommissionerOrCouncil(interaction),
    source_rendered_title: source.title,
    editor_user_id: interaction.user.id,
    pending_field: null,
    mode: "core",
    field_page: 0,
    selected_field_index: null,
    changed_fields: [],
    base_embed: instance?.base_embed || source,
    context: instance?.context || resultBuilderEmbedContext(
      currentResultBuilderSimulationContext().match,
      simulation.scheduled_start_timestamp
    ),
    draft: { ...editableResultBuilderEmbed(source), ...existingTemplate },
    opened_at: new Date().toISOString()
  };
  updateResultBuilderSimulation({ embed_editor: editor });
  const panel = await sendResultBuilderSimulationMessage(
    resultBuilderSimulationEditorEmbed(editor),
    resultBuilderSimulationEditorRows(editor),
    { editable: false, trackAsLastMessage: false }
  );
  updateResultBuilderSimulation({
    embed_editor: { ...editor, panel_message_id: panel.id }
  });
}

async function updateResultBuilderSimulationEditorPreview(editor) {
  const channel = await resultBuilderSimulationChannel(editor.target_channel_id);
  const target = await channel.messages.fetch(editor.target_message_id);
  const renderedDraft = await resolveResultBuilderEmbedAssetReferences(
    resolveResultBuilderEmbedTemplate(editor.draft, editor.context)
  );
  await target.edit({ embeds: [applyEditableResultBuilderEmbed(editor.base_embed, renderedDraft)] });
  const panel = await channel.messages.fetch(editor.panel_message_id);
  await panel.edit({
    embeds: [resultBuilderSimulationEditorEmbed(editor)],
    components: resultBuilderSimulationEditorRows(editor)
  });
}

async function archiveResultBuilderEmbedImageSource({ sourceUrl, field, submittedByUserId, sourceName = null }) {
  const { body: buffer, headers } = await publicRead(sourceUrl, { maxBytes: 10 * 1024 * 1024, accept: "image/*" });
  const contentType = String(headers["content-type"] || "").toLowerCase();
  if (!contentType.startsWith("image/")) throw new Error(`${field.label} must resolve to an image.`);
  if (buffer.length === 0 || buffer.length > 10 * 1024 * 1024) {
    throw new Error(`${field.label} must be a non-empty image no larger than 10 MB.`);
  }
  const urlName = (() => {
    try {
      return path.basename(new URL(sourceUrl).pathname);
    } catch {
      return "image.png";
    }
  })();
  const proposedExtension = path.extname(sourceName || urlName);
  const extension = /^\.[a-z0-9]{1,8}$/i.test(proposedExtension)
    ? proposedExtension
    : `.${contentType.split("/")[1]?.split(";")[0]?.replace(/[^a-z0-9]/gi, "") || "png"}`;
  const fileName = `result-builder-${field.key}-${Date.now()}${extension}`
    .replace(/[^a-z0-9._-]/gi, "-");
  const assetsChannel = await resultBuilderSimulationChannel(config.channels.resultBuilderAssets);
  const archivedMessage = await assetsChannel.send({
    content: `Result-builder embed asset: **${field.label}** submitted by ${mentionUser(submittedByUserId)}.`,
    files: [{ attachment: buffer, name: fileName }],
    allowedMentions: { parse: [], users: [], roles: [] }
  });
  const archivedAttachment = archivedMessage.attachments?.first?.();
  if (!archivedAttachment?.id) throw new Error("Discord did not return the archived image attachment.");
  return `result-builder-asset://${assetsChannel.id}/${archivedMessage.id}/${archivedAttachment.id}`;
}

async function archiveResultBuilderEmbedImage(message, field, sourceUrl) {
  return archiveResultBuilderEmbedImageSource({
    sourceUrl,
    field,
    submittedByUserId: message.author.id,
    sourceName: message.attachments?.first?.()?.name || null
  });
}

async function migrateResultBuilderEmbedTemplateAssets() {
  const state = loadState();
  const templates = structuredClone(state.result_builder_embed_templates || {});
  const failures = [];
  let archived = 0;
  for (const [templateKey, template] of Object.entries(templates)) {
    for (const field of RESULT_BUILDER_EMBED_EDIT_FIELDS.filter((candidate) => candidate.image)) {
      const sourceUrl = template[field.key];
      if (!sourceUrl || String(sourceUrl).startsWith("result-builder-asset://")) continue;
      try {
        template[field.key] = await archiveResultBuilderEmbedImageSource({
          sourceUrl,
          field,
          submittedByUserId: config.resultBuilderSimulation.controllerUserId,
          sourceName: `${templateKey}-${field.key}.png`
        });
        archived += 1;
      } catch (error) {
        failures.push({ templateKey, field: field.key, error });
      }
    }
  }
  if (archived > 0) {
    mutateState((currentState) => ({
      ...currentState,
      result_builder_embed_templates: templates
    }));
    await flushDataStore();
  }
  return { archived, failures };
}

function saveResultBuilderSimulationEmbedTemplate(editor, publish = false) {
  let savedTemplate = null;
  mutateState((state) => {
    savedTemplate = {
      ...(state.result_builder_simulation_templates?.[editor.template_key] || state.result_builder_embed_templates?.[editor.template_key] || {}),
      ...Object.fromEntries(
        (editor.changed_fields || []).map((fieldKey) => [fieldKey, editor.draft[fieldKey]])
      )
    };
    return {
      ...state,
      ...(publish ? { result_builder_embed_templates: {
        ...(state.result_builder_embed_templates || {}), [editor.template_key]: savedTemplate
      } } : {}),
      result_builder_simulation_templates: {
        ...(state.result_builder_simulation_templates || {}), [editor.template_key]: savedTemplate
      },
      result_builder_simulation: {
        ...state.result_builder_simulation,
        embed_editor: null,
        version: RESULT_BUILDER_SIMULATION_VERSION,
        updated_at: new Date().toISOString()
      }
    };
  });
  return savedTemplate;
}

async function propagateResultBuilderEmbedTemplate(editor, template, publish = false) {
  const rehearsalChannelId = String(config.resultBuilderSimulation.officialsChannelId);
  if (String(editor.target_channel_id) !== rehearsalChannelId) throw new Error("Open this editor in the rehearsal room.");
  const data = loadData();
  const state = data.state;
  const contextsByChannel = new Map();
  for (const builder of publish ? activeResultBuilders(state) : []) {
    const match = data.matches.find((candidate) => candidate.id === builder.match_id);
    const channelId = resultBuilderOfficialsChannelId(builder.match_id);
    if (match && channelId) contextsByChannel.set(String(channelId), resultBuilderEmbedContext(match));
  }
  const simulation = resultBuilderSimulation(state);
  const simulationMatch = simulation
    ? data.matches.find((candidate) => candidate.id === simulation.match_id)
    : null;
  if (simulationMatch) {
    contextsByChannel.set(
      String(config.resultBuilderSimulation.officialsChannelId),
      resultBuilderEmbedContext(
        simulationMatch,
        Number(simulation.scheduled_start_timestamp) || simulationMatch.start_timestamp
      )
    );
  }

  const candidates = new Map();
  candidates.set(String(editor.target_message_id), {
    message_id: editor.target_message_id,
    channel_id: editor.target_channel_id,
    match_id: editor.context?.match_id || null,
    template_key: editor.template_key,
    base_embed: editor.base_embed,
    context: editor.context,
    simulation: String(editor.target_channel_id) === String(config.resultBuilderSimulation.officialsChannelId),
    updated_at: new Date().toISOString()
  });
  for (const instance of state.result_builder_embed_instances || []) {
    const liveChannel = config.resultBuilder.slots.some(slot => config.channels[slot.officialsChannelKind] === instance.channel_id);
    if (instance.template_key === editor.template_key && (String(instance.channel_id) === rehearsalChannelId || publish && liveChannel)) {
      candidates.set(String(instance.message_id), { ...instance });
    }
  }
  for (const [channelId, context] of contextsByChannel) {
    const channel = await resultBuilderSimulationChannel(channelId);
    const messages = await channel.messages.fetch({ limit: 100 });
    for (const message of messages.values()) {
      const current = message.embeds?.[0]?.toJSON?.() || message.embeds?.[0]?.data;
      if (
        !current ||
        String(message.author?.id || "") !== String(activeClient?.user?.id || "") ||
        ![editor.template_key, editor.source_rendered_title].includes(current.title)
      ) continue;
      const existing = candidates.get(String(message.id));
      candidates.set(String(message.id), {
        message_id: message.id,
        channel_id: channelId,
        match_id: context.match_id,
        template_key: editor.template_key,
        base_embed: existing?.base_embed || current,
        context: existing?.context || context,
        simulation: channelId === String(config.resultBuilderSimulation.officialsChannelId),
        updated_at: new Date().toISOString()
      });
    }
  }

  const updatedInstances = [];
  const retryableInstances = [];
  const failures = [];
  for (const instance of candidates.values()) {
    try {
      const channel = await resultBuilderSimulationChannel(instance.channel_id);
      const message = await channel.messages.fetch(instance.message_id);
      const resolvedTemplate = await resolveResultBuilderEmbedAssetReferences(
        resolveResultBuilderEmbedTemplate(template, instance.context)
      );
      await message.edit({
        embeds: [applyEditableResultBuilderEmbed(instance.base_embed, resolvedTemplate)]
      });
      updatedInstances.push({ ...instance, updated_at: new Date().toISOString() });
    } catch (error) {
      if (!isUnknownDiscordResource(error)) {
        failures.push(error);
        retryableInstances.push(instance);
      }
    }
  }

  mutateState((currentState) => {
    const retained = (currentState.result_builder_embed_instances || []).filter((instance) =>
      !candidates.has(String(instance.message_id))
    );
    return {
      ...currentState,
      result_builder_embed_instances: [
        ...retained,
        ...retryableInstances,
        ...updatedInstances
      ].slice(-1000)
    };
  });
  return { updated: updatedInstances.length, failures };
}

function resultBuilderSimulationGoBackButton() {
  return {
    action: "go_back",
    label: "Go Back",
    style: ButtonStyle.Secondary
  };
}

function resultBuilderSimulationOfficialsRow() {
  return resultBuilderSimulationButtonRow([
    { action: "officials_confirm", label: "Confirm", style: ButtonStyle.Success },
    { action: "officials_edit", label: "Needs Editing", style: ButtonStyle.Danger }
  ]);
}

function resultBuilderSimulationDisplayMatch(match, simulation = resultBuilderSimulation(loadState())) {
  return {
    ...match,
    start_timestamp: Number(simulation?.scheduled_start_timestamp) ||
      Math.floor(Date.now() / 1000) + 30 * 60
  };
}

async function postResultBuilderSimulationOfficials(match, simulation) {
  const displayMatch = resultBuilderSimulationDisplayMatch(match, simulation);
  const data = loadData();
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Officials Panel",
      [
        "Welcome to the AVL Officials Panel! Designed by exampleoperator, this system helps Referee and Media members prepare and run league matches to AVL standards.",
        "",
        `With **${teamA.name} VS. ${teamB.name}** bound to commence <t:${Number(displayMatch.start_timestamp)}:R>, it is now time to begin preparations. Follow each prompt below in order to set up the league match, organise its officials, and keep proceedings aligned with AVL policies.`,
        "",
        "Thank you for reffing for AVL.",
        "-# All payouts will be designated once the match ends."
      ].join("\n")
    ),
    [],
    {
      content: mentionUser(simulation.officials.main_referee),
      allowedMentions: { parse: [], users: [simulation.officials.main_referee], roles: [] }
    }
  );
  const message = await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Confirm League Officials",
      [
        `Please confirm the officials currently allocated to **${match.reference_id}**.`,
        "",
        resultBuilderOfficialsDescription(simulation.officials),
        "",
        "Select **Needs Editing** if any allocation is wrong, then use `/resultofficials`."
      ].join("\n"),
      { color: RESULT_BUILDER_COLORS.primary }
    ),
    [resultBuilderSimulationOfficialsRow()]
  );
  updateResultBuilderSimulation({
    status: "awaiting_officials_confirmation",
    officials_confirmation_message_id: message.id
  });
  return message;
}

async function postResultBuilderSimulationInitialLink(match) {
  updateResultBuilderSimulation({ status: "awaiting_initial_link" });
  const simulation = resultBuilderSimulation(loadState());
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Set Match Link",
      resultBuilderMatchLinkPromptDescription(
        loadData(),
        resultBuilderSimulationDisplayMatch(match, simulation)
      )
    ),
    [],
    {
      content: mentionUser(simulation.officials.main_referee),
      allowedMentions: { parse: [], users: [simulation.officials.main_referee], roles: [] }
    }
  );
}

async function postResultBuilderSimulationPreflightConfirmed(match) {
  updateResultBuilderSimulation({ status: "preflight_confirmed" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Match Link Saved",
      `The private-server link for **${match.reference_id}** is ready. Match setup will begin 30 minutes before the scheduled start.`
    ),
    [resultBuilderSimulationButtonRow([resultBuilderSimulationTimeskipButton()])]
  );
}

function resultBuilderSimulationSetupRow(action, label) {
  return resultBuilderButtonRow([
    {
      id: resultBuilderSimulationCustomId(action),
      label,
      style: ButtonStyle.Success
    },
    {
      id: resultBuilderSimulationCustomId("go_back"),
      label: "Go Back",
      style: ButtonStyle.Secondary
    }
  ]);
}

async function postResultBuilderSimulationCommands(match) {
  const data = loadData();
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  const simulation = resultBuilderSimulation(data.state);
  const setup = await resultBuilderMatchSetup(data, match, simulation.officials);
  const teamARoster = resultBuilderMatchSetupRoster(data, match, teamA.id).usernames;
  const teamBRoster = resultBuilderMatchSetupRoster(data, match, teamB.id).usernames;
  const officialUsernames = resultBuilderOfficialIds(simulation.officials).map((discordId) =>
    data.people.find((person) => person.discord_id === discordId)?.roblox_username
  ).filter(Boolean);
  updateResultBuilderSimulation({ status: "awaiting_setup_commands", setup_method: "commands" });
  const commands = matchCommandDescriptions(manualSetupCommandLines(
    teamA, teamB, setup.refereeColor, officialUsernames, teamARoster, teamBRoster
  ));
  for (let index = 0; index < commands.length; index += 1) {
    await sendResultBuilderSimulationMessage(
      resultBuilderEmbed(
        `Setup 1 of 7 — Match Command ${index + 1} of ${commands.length}`,
        [
          index === 0 ? `Join the saved private server and roll an **OCE** instance: <${simulation.match_link}>` : null,
          index === 0 ? `Run these commands **in order** using the [default command workflow](${MATCH_SETUP_COMMANDS_URL}).` : null,
          commands[index]
        ].filter(Boolean).join("\n\n")
      )
    );
  }
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Setup 1 of 7 — Verify Match Commands",
      [
        "Use **F2** (or **Fn+2**) without a `:` prefix; use team chat on mobile.",
        "Keep side 1 on the left and side 2 on the right.",
        "Remove players/unexpected admins before granting assigned officials tadmin.",
        "Unassigned Side Referees are not included in payment.",
        "",
        setup.warnings.length > 0 ? `**Manual check:** ${setup.warnings.join(" ")}` : null,
        "Press **Commands Finished** once these items are ready."
      ].filter((line) => line !== null).join("\n")
    ),
    [resultBuilderSimulationSetupRow("setup_commands_complete", "Commands Finished")]
  );
}

async function postResultBuilderSimulationMapCleanup(match) {
  updateResultBuilderSimulation({ status: "awaiting_map_cleanup" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed("Setup 2 of 7 — Map Cleanup", mapCleanupDescription()),
    [resultBuilderSimulationSetupRow("map_cleanup_complete", "Map Cleanup Done")]
  );
}

async function postResultBuilderSimulationFirstSubBox(match) {
  const team = resultBuilderTeam(loadData(), match.team_a_id);
  updateResultBuilderSimulation({ status: "awaiting_sub_box_one" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed("Setup 3 of 7 — First Team Sub Box", firstSubBoxDescription(team)),
    [resultBuilderSimulationSetupRow("sub_box_one_complete", "First Box Done")],
    teamColourThumbnailOptions(team)
  );
}

async function postResultBuilderSimulationSecondSubBox(match) {
  const team = resultBuilderTeam(loadData(), match.team_b_id);
  updateResultBuilderSimulation({ status: "awaiting_sub_box_two" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed("Setup 4 of 7 — Second Team Sub Box", secondSubBoxDescription(team)),
    [resultBuilderSimulationSetupRow("sub_box_two_complete", "Second Box Done")],
    teamColourThumbnailOptions(team)
  );
}

function resultBuilderSimulationRecorderRow(action) {
  const buttons = [
    { id: resultBuilderSimulationCustomId(action), label: "Confirm", style: ButtonStyle.Success }
  ];
  const assetUrl = resultBuilderSettingsAssetUrl();
  if (assetUrl) buttons.push({ url: assetUrl, label: "Open Settings Reference", style: ButtonStyle.Link });
  buttons.push({ id: resultBuilderSimulationCustomId("go_back"), label: "Go Back", style: ButtonStyle.Secondary });
  return resultBuilderButtonRow(buttons);
}

async function postResultBuilderSimulationRecorderGameplay(match) {
  const simulation = updateResultBuilderSimulation({ status: "awaiting_recorder_gameplay_checks" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed("Setup 5 of 7 — Recorder Gameplay Check", finalSetupChecksDescription(), {
      image: resultBuilderSettingsAssetImageUrl()
    }),
    [resultBuilderSimulationRecorderRow("recorder_gameplay_confirm")],
    {
      content: mentionUser(simulation.officials?.recorder || simulation.officials?.main_referee),
      allowedMentions: {
        parse: [],
        users: [simulation.officials?.recorder || simulation.officials?.main_referee].filter(Boolean),
        roles: []
      }
    }
  );
}

async function postResultBuilderSimulationRecorderGraphics(match) {
  updateResultBuilderSimulation({ status: "awaiting_recorder_graphics_checks" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Setup 6 of 7 — Recorder Graphics & Effects",
      [
        "Recorder, confirm **Graphics Mode** is Manual and **Graphics Quality** is maximum.",
        "",
        "Enable all five: **Extra ball models and trails**, **Player effects**, **Player stickers**, **Emote sounds**, and **Shoe squeak noises**."
      ].join("\n"),
      { image: resultBuilderSettingsAssetImageUrl() }
    ),
    [resultBuilderSimulationRecorderRow("recorder_graphics_confirm")]
  );
}

async function postResultBuilderSimulationRecorderLighting(match) {
  updateResultBuilderSimulation({ status: "awaiting_recorder_lighting_checks" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Setup 7 of 7 — Recorder Lighting",
      "Confirm **Brightness: 10**, **Ambient: 10**, and **Time of day: 12**.",
      { image: resultBuilderSettingsAssetImageUrl() }
    ),
    [resultBuilderSimulationRecorderRow("recorder_lighting_confirm")]
  );
}

async function postResultBuilderSimulationLinkWait(match) {
  updateResultBuilderSimulation({ status: "awaiting_link_release" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Match Setup Confirmed",
      [
        `**${match.reference_id}** is set up.`,
        "The next scheduled prompt is the ten-minute match-link release.",
        "The saved link will release ten minutes before match time."
      ].join("\n\n"),
      { color: RESULT_BUILDER_COLORS.success }
    ),
    [resultBuilderSimulationButtonRow([
      resultBuilderSimulationGoBackButton(),
      resultBuilderSimulationTimeskipButton()
    ])]
  );
}

function resultBuilderSimulationPlaceholderLink(level = 0) {
  const suffix = level > 0 ? `_REFRESH_${level}` : "";
  return `https://www.roblox.com/share?code=AVL_PREVIEW${suffix}&type=Server`;
}

async function releaseResultBuilderSimulationLink(match) {
  let { simulation } = currentResultBuilderSimulationContext();
  if (!simulation.match_link) {
    simulation = updateResultBuilderSimulation({
      match_link: resultBuilderSimulationPlaceholderLink(),
      ps_owner_user_id: simulation.controller_user_id
    });
  }
  const data = loadData();
  const linkChannel = await resultBuilderSimulationChannel(
    config.resultBuilderSimulation.matchLinksChannelId
  );
  const content = resultBuilderMatchLinkContent(
    data,
    resultBuilderSimulationDisplayMatch(match, simulation),
    simulation
  );
  const linkMessage = await linkChannel.send({
    content,
    allowedMentions: { parse: [], users: [], roles: [] }
  });
  updateResultBuilderSimulation({
    status: "awaiting_commence",
    match_link_released: true,
    match_link_message_id: linkMessage.id,
    match_links_channel_id: linkChannel.id
  });
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Match Link Released",
      `The match link was sent to <#${linkChannel.id}>. The match begins in ten minutes.`,
      { color: RESULT_BUILDER_COLORS.success }
    )
  );
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Pre-Match Player Inspection",
      preMatchPlayerInspectionDescription(),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [rulebookButtonRow()]
  );
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Match Rules Quick Check",
      matchRulesQuickCheckDescription(),
      { color: RESULT_BUILDER_COLORS.warning }
    ),
    [resultBuilderSimulationButtonRow([
      resultBuilderSimulationGoBackButton(),
      resultBuilderSimulationTimeskipButton()
    ])]
  );
  return linkMessage;
}

async function updateResultBuilderSimulationReleasedLink(match) {
  const data = loadData();
  const simulation = resultBuilderSimulation(data.state);
  const linkChannel = await resultBuilderSimulationChannel(config.resultBuilderSimulation.matchLinksChannelId);
  const linkMessage = await linkChannel.messages.fetch(simulation.match_link_message_id);
  await linkMessage.edit({
    content: resultBuilderMatchLinkContent(
      data,
      resultBuilderSimulationDisplayMatch(match, simulation),
      simulation
    ),
    allowedMentions: { parse: [], users: [], roles: [] }
  });
  const notice = await linkMessage.reply({
    content: refreshedMatchLinkNotice(data, match, Number(simulation.captain_link_level || 0)),
    allowedMentions: { parse: [], users: [], roles: [] }
  });
  updateResultBuilderSimulation({
    match_link_refresh_notice_ids: [
      ...(simulation.match_link_refresh_notice_ids || []),
      notice.id
    ]
  });
  return linkMessage;
}

function resultBuilderSimulationScoreRow(simulation) {
  const buttons = [];
  if (Number(simulation.captain_link_level || 0) < 2) {
    buttons.push({
      action: "refresh_link",
      label: Number(simulation.captain_link_level || 0) > 0 ? "Refresh Link (2)" : "Refresh Link",
      style: ButtonStyle.Secondary
    });
  }
  if ((simulation.sets || []).length > 0) buttons.push(resultBuilderSimulationGoBackButton());
  return resultBuilderSimulationButtonRow(buttons);
}

async function postResultBuilderSimulationScore(match, simulation) {
  const data = loadData();
  const setNumber = (simulation.sets || []).length + 1;
  const wins = builderSetWins(simulation.sets || []);
  const message = await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      `Set ${setNumber}`,
      resultBuilderScoreDescription(data, match, setNumber, wins),
      { footer: "Spaces are optional. Captains and Vice Captains may call timeouts and challenges." }
    ),
    [resultBuilderSimulationScoreRow(simulation)]
  );
  updateResultBuilderSimulation({
    status: "awaiting_score",
    captain_link_ready: Boolean(simulation.captain_link_ready),
    score_prompt_message_id: message.id,
    score_prompt_set_number: setNumber
  });
  return message;
}

async function commenceResultBuilderSimulation(match) {
  const data = loadData();
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  const simulation = updateResultBuilderSimulation({
    status: "awaiting_score",
    match_commenced_at: new Date().toISOString()
  });
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Match Commences Now",
      `**${match.reference_id}: ${teamA.name} vs ${teamB.name}** commences now. Enter each completed set score below.`,
      { color: RESULT_BUILDER_COLORS.success }
    )
  );
  return postResultBuilderSimulationScore(match, simulation);
}

async function disableResultBuilderSimulationScorePrompt(simulation) {
  if (!simulation?.score_prompt_message_id) return;
  const channel = await resultBuilderSimulationChannel(
    config.resultBuilderSimulation.officialsChannelId
  );
  await channel.messages.edit(simulation.score_prompt_message_id, { components: [] }).catch((error) => {
    if (!isUnknownDiscordResource(error)) throw error;
  });
}

async function promptResultBuilderSimulationMvps(match) {
  updateResultBuilderSimulation({ status: "awaiting_mvps" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Select Match MVPs",
      "Use `/resultmvps` and optionally select `wmvp`, `lmvp`, `wmvp_2`, or `lmvp_2`. Every field is optional; an empty side is published as **N/A**.",
      { fields: resultBuilderRosterFields(loadData(), match) }
    ),
    [resultBuilderSimulationButtonRow([
      resultBuilderSimulationGoBackButton()
    ])]
  );
}

async function recordResultBuilderSimulationScore(match, score) {
  const { simulation } = currentResultBuilderSimulationContext();
  const setNumber = (simulation.sets || []).length + 1;
  validateSetScore(
    score.team_a_score,
    score.team_b_score,
    `${score.team_a_score}-${score.team_b_score}`,
    setWinningScoreForMatch(match, setNumber)
  );
  const sets = [...(simulation.sets || []), score];
  if (sets.length > maxSetsForSeries(match.series_type)) {
    throw new Error(`${match.series_type} cannot contain another set.`);
  }
  await disableResultBuilderSimulationScorePrompt(simulation);
  updateResultBuilderSimulation({ sets });
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      `Set ${sets.length} Saved`,
      `Recorded **${score.team_a_score} - ${score.team_b_score}** in Team A / Team B order.`,
      { color: RESULT_BUILDER_COLORS.success }
    )
  );
  if (resultBuilderWinnerDecided(match.series_type, sets)) {
    return promptResultBuilderSimulationMvps(match);
  }
  return postResultBuilderSimulationScore(match, {
    ...resultBuilderSimulation(loadState()),
    status: "awaiting_score"
  });
}

function resultBuilderSimulationRosterUserIds(data, match) {
  return new Set([match.team_a_id, match.team_b_id].flatMap((teamId) =>
    getActiveRosterForTeam(data, match.season_id, teamId)
      .map((membership) => data.people.find((person) => person.id === membership.person_id)?.discord_id)
      .filter(Boolean)
  ));
}

function resultBuilderSimulationTeamRosterUserIds(data, match, teamId) {
  return new Set(
    getActiveRosterForTeam(data, match.season_id, teamId)
      .map((membership) => data.people.find((person) => person.id === membership.person_id)?.discord_id)
      .filter(Boolean)
  );
}

async function postResultBuilderSimulationQuotePrompt() {
  updateResultBuilderSimulation({ status: "awaiting_quote" });
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Add the Match Quote",
      "Type the match quote as your next message in this channel. You will preview it before publishing."
    ),
    [resultBuilderSimulationButtonRow([
      resultBuilderSimulationGoBackButton()
    ])]
  );
}

function resultBuilderSimulationDefaultMvpIds(data, match) {
  const outcome = determineOutcome(match, resultBuilderSimulation(data.state).sets || []);
  const captainIdFor = (teamId) => {
    const seasonTeam = data.seasonTeams.find((item) =>
      item.season_id === match.season_id && item.team_id === teamId && item.status === "active"
    );
    return data.people.find((person) => person.id === seasonTeam?.captain_person_id)?.discord_id || null;
  };
  const wmvpUserId = captainIdFor(outcome.winner_team_id);
  const lmvpUserId = captainIdFor(outcome.loser_team_id);
  return {
    wmvp_user_id: wmvpUserId,
    lmvp_user_id: lmvpUserId,
    wmvp_user_ids: [wmvpUserId].filter(Boolean),
    lmvp_user_ids: [lmvpUserId].filter(Boolean)
  };
}

function buildResultBuilderSimulationResult(data, match, simulation, quote, quoter) {
  const outcome = determineOutcome(match, simulation.sets || []);
  return {
    quote,
    submitted_at: new Date().toISOString(),
    submitted_by_user_id: quoter.id,
    submitted_by_display: resultBuilderQuoterUsername(data, quoter),
    sets: simulation.sets,
    wmvp_user_ids: simulation.wmvp_user_ids || [simulation.wmvp_user_id].filter(Boolean),
    lmvp_user_ids: simulation.lmvp_user_ids || [simulation.lmvp_user_id].filter(Boolean),
    staff: resultBuilderResultStaff(simulation.officials),
    ...outcome
  };
}

async function postResultBuilderSimulationResultPreview(match, quote, quoter) {
  const data = loadData();
  const simulation = resultBuilderSimulation(data.state);
  const result = buildResultBuilderSimulationResult(data, match, simulation, quote, quoter);
  updateResultBuilderSimulation({
    status: "awaiting_result_preview",
    quote,
    quote_user_id: quoter.id,
    preview_result: result
  });
  return sendResultBuilderSimulationResultPreview(match, result);
}

async function sendResultBuilderSimulationResultPreview(match, result) {
  const data = loadData();
  return sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Preview Match Result",
      renderResultPost(data, match, result),
      { color: RESULT_BUILDER_COLORS.warning, footer: "Nothing has been published yet. Main Referee: review carefully." }
    ),
    [resultBuilderSimulationButtonRow([
      { action: "publish_result", label: "Publish", style: ButtonStyle.Success },
      { action: "go_back", label: "Go Back", style: ButtonStyle.Secondary }
    ])]
  );
}

async function finalizeResultBuilderSimulation(match) {
  const data = loadData();
  const simulation = resultBuilderSimulation(data.state);
  const result = simulation.preview_result;
  if (!result) throw new Error("The simulation result preview is unavailable.");
  const channel = await resultBuilderSimulationChannel(
    config.resultBuilderSimulation.officialsChannelId
  );
  const resultMessage = await channel.send({
    content: renderResultPost(data, match, result),
    allowedMentions: { parse: [], users: [], roles: [] }
  });
  if (simulation.last_message_id) {
    await channel.messages.edit(simulation.last_message_id, { components: [] }).catch((error) => {
      if (!isUnknownDiscordResource(error)) throw error;
    });
  }
  updateResultBuilderSimulation({
    status: "completed",
    quote: result.quote,
    quote_user_id: result.submitted_by_user_id,
    result_message_id: resultMessage.id,
    completed_at: new Date().toISOString()
  });
  await sendResultBuilderSimulationMessage(
    resultBuilderEmbed(
      "Result Published",
      `Thank you ${mentionUser(result.submitted_by_user_id)} for refereeing **${match.reference_id}**. The result has been queued for publication. This channel will hide in five minutes.`,
      { color: RESULT_BUILDER_COLORS.success }
    ),
    [resultBuilderSimulationButtonRow([{
      action: "restart",
      label: "Restart",
      style: ButtonStyle.Primary
    }])]
  );
  return resultMessage;
}

async function beginResultBuilderSimulation(options = {}) {
  // The version/run ID starts a fresh live preview after deployment while
  // persisted embed templates remain available across every later restart.
  await refreshAllDataStoreDocuments();
  const data = loadData();
  const configuredMatch = data.matches.find((candidate) =>
    candidate.id === config.resultBuilderSimulation.matchId
  );
  const teamNames = new Map(data.teams.map((team) => [team.id, String(team.name || "").toLowerCase()]));
  const match = data.matches
    .filter((candidate) => {
      const names = [teamNames.get(candidate.team_a_id), teamNames.get(candidate.team_b_id)];
      return names.some((name) => name?.includes("democlub14")) &&
        names.some((name) => name?.includes("samplecity"));
    })
    .sort((left, right) =>
      Number(right.season_id === data.season.id) - Number(left.season_id === data.season.id) ||
      Number(right.status === "scheduled") - Number(left.status === "scheduled") ||
      Number(right.start_timestamp || 0) - Number(left.start_timestamp || 0)
    )[0] || configuredMatch;
  if (!match?.team_a_id || !match?.team_b_id) {
    throw new Error(`Simulation match ${config.resultBuilderSimulation.matchId} is unavailable.`);
  }
  const teamA = resultBuilderTeam(data, match.team_a_id);
  const teamB = resultBuilderTeam(data, match.team_b_id);
  const fixtureNames = [teamA.name, teamB.name].map((name) => String(name).toLowerCase());
  if (!fixtureNames.some((name) => name.includes("democlub14")) || !fixtureNames.some((name) => name.includes("samplecity"))) {
    throw new Error(`Simulation match must be DemoClub14 vs Samplecity; found ${teamA.name} vs ${teamB.name}.`);
  }
  const existing = resultBuilderSimulation(data.state);
  if (
    !options.force &&
    existing?.run_id === config.resultBuilderSimulation.runId &&
    existing.version === RESULT_BUILDER_SIMULATION_VERSION &&
    existing.last_message_id
  ) {
    return existing;
  }

  const claimedOfficials = resultBuilderOfficials(data, match.id);
  const officials = {
    ...claimedOfficials,
    main_referee: claimedOfficials.main_referee || config.resultBuilderSimulation.controllerUserId
  };
  const simulation = updateResultBuilderSimulation({
    run_id: config.resultBuilderSimulation.runId,
    match_id: match.id,
    controller_user_id: config.resultBuilderSimulation.controllerUserId,
    status: "awaiting_initial_link",
    started_at: new Date().toISOString(),
    scheduled_start_timestamp: Math.floor(Date.now() / 1000) + 30 * 60,
    officials,
    sets: [],
    series_type: match.series_type,
    captain_link_level: 0,
    pending_captain_link_level: null,
    match_link: null,
    match_link_released: false,
    wmvp_user_id: null,
    lmvp_user_id: null,
    wmvp_user_ids: [],
    lmvp_user_ids: [],
    preview_result: null,
    embed_editor: null
  });
  await purgeResultBuilderPanel(await resultBuilderSimulationChannel(config.resultBuilderSimulation.officialsChannelId));
  await purgeResultBuilderPanel(await resultBuilderSimulationChannel(config.resultBuilderSimulation.matchLinksChannelId));
  await postResultBuilderSimulationInitialLink(match, simulation);
  await flushDataStore();
  return resultBuilderSimulation(loadState());
}

async function handleResultBuilderSimulationCommand(interaction) {
  await ensureEphemeralDeferred(interaction);
  const { data, simulation, match } = currentResultBuilderSimulationContext();
  if (!simulation || !match || !isActiveResultBuilderSimulation(simulation)) {
    await replyResultBuilder(interaction, "Result Builder Unavailable", "There is no active result builder.", { color: RESULT_BUILDER_COLORS.danger });
    return;
  }
  if (![simulation.controller_user_id, simulation.officials?.main_referee].includes(interaction.user.id) &&
      !hasRole(interaction, config.roles.council)) {
    await replyResultBuilder(interaction, "Referees Only", "Only assigned Referees can use these commands.", { color: RESULT_BUILDER_COLORS.danger });
    return;
  }

  if (interaction.commandName === "resultofficials") {
    const workflowStatus = simulation.status;
    const officials = { ...simulation.officials };
    let changed = false;
    for (const roleType of RESULT_BUILDER_OFFICIAL_ROLES) {
      const user = interaction.options.getUser(roleType);
      if (!user) continue;
      const member = await interaction.guild.members.fetch(user.id);
      const requiredRoleId = ["main_referee", "side_referee"].includes(roleType)
        ? config.roles.referee
        : config.roles.media;
      if (requiredRoleId && !member.roles.cache.has(requiredRoleId)) {
        await replyResultBuilder(
          interaction,
          "Official Role Required",
          `${mentionUser(user.id)} does not have the required ${POSITION_LABELS[roleType]} Discord role.`,
          { color: RESULT_BUILDER_COLORS.danger }
        );
        return;
      }
      officials[roleType] = user.id;
      changed = true;
    }
    if (!changed) {
      await replyResultBuilder(interaction, "No Changes Provided", "Select at least one official.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }
    const previewResult = simulation.preview_result
      ? resultBuilderResultWithCurrentOfficials(simulation.preview_result, officials)
      : null;
    const requiresOfficialsConfirmation = [
      "awaiting_officials_confirmation",
      "awaiting_officials_edit"
    ].includes(workflowStatus);
    const updated = updateResultBuilderSimulation({
      officials,
      ...(requiresOfficialsConfirmation ? { status: "awaiting_officials_confirmation" } : {}),
      ...(previewResult ? { preview_result: previewResult } : {})
    });
    if (requiresOfficialsConfirmation) {
      await postResultBuilderSimulationOfficials(match, updated);
    } else if (previewResult) {
      updateResultBuilderSimulation({ status: "awaiting_result_preview" });
      await sendResultBuilderSimulationResultPreview(match, previewResult);
    } else {
      await sendResultBuilderSimulationMessage(
        resultBuilderEmbed(
          "League Officials Updated Live",
          resultBuilderOfficialsDescription(officials),
          { color: RESULT_BUILDER_COLORS.warning }
        ),
        [],
        { trackAsLastMessage: false }
      );
    }
    await replyResultBuilder(
      interaction,
      "Officials Updated",
      requiresOfficialsConfirmation
        ? "The revised allocation is ready for Main Referee confirmation."
        : previewResult
          ? "The allocation and pending result were updated. Review the refreshed result confirmation below."
          : "The allocation was updated without changing the current result-builder step.",
      { color: RESULT_BUILDER_COLORS.success }
    );
    return;
  }

  if (interaction.commandName === "setlink") {
    if (interaction.user.id !== simulation.officials?.main_referee && interaction.user.id !== simulation.controller_user_id) {
      await replyResultBuilder(interaction, "Main Referee Only", "Only the assigned Main Referee can set the link.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    const link = validatedRobloxPrivateServerLink(interaction.options.getString("link", true));
    const ownerUserId = interaction.options.getUser("owner")?.id || interaction.user.id;
    if (simulation.status === "awaiting_refresh_link") {
      const level = Number(simulation.pending_captain_link_level || 0);
      updateResultBuilderSimulation({
        match_link: link,
        ps_owner_user_id: ownerUserId,
        captain_link_level: level,
        pending_captain_link_level: null,
        captain_link_ready: true
      });
      await updateResultBuilderSimulationReleasedLink(match);
      await sendResultBuilderSimulationMessage(
        resultBuilderEmbed("Confirm Refreshed Link", "The refreshed link is posted. Confirm to continue the score workflow.", { color: RESULT_BUILDER_COLORS.warning }),
        [resultBuilderSimulationButtonRow([
          { action: "refresh_confirm", label: "Confirm New Link", style: ButtonStyle.Success }
        ])]
      );
      updateResultBuilderSimulation({ status: "awaiting_refresh_link" });
    } else if (["awaiting_initial_link", "preflight_confirmed"].includes(simulation.status)) {
      updateResultBuilderSimulation({
        match_link: link,
        ps_owner_user_id: ownerUserId
      });
      await postResultBuilderSimulationPreflightConfirmed(match);
    } else {
      updateResultBuilderSimulation({ match_link: link, ps_owner_user_id: ownerUserId });
    }
    await replyResultBuilder(interaction, "Match Link Saved", "The private-server link has been saved for this match.", { color: RESULT_BUILDER_COLORS.success });
    return;
  }

  if (interaction.commandName === "resultmvps") {
    if (simulation.status !== "awaiting_mvps") {
      await replyResultBuilder(interaction, "MVPs Not Ready", "Finish entering the set scores first.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }
    const parseSide = (primary, secondary, label) => {
      const ids = [
        interaction.options.getUser(primary)?.id,
        interaction.options.getUser(secondary)?.id
      ].filter(Boolean);
      validateMvpSelections(ids, label);
      return ids;
    };
    let wmvpUserIds;
    let lmvpUserIds;
    try {
      wmvpUserIds = parseSide("wmvp", "wmvp_2", "WMVP");
      lmvpUserIds = parseSide("lmvp", "lmvp_2", "LMVP");
    } catch (error) {
      await replyResultBuilder(interaction, "Invalid MVP Entry", error.message, { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    const rosterIds = resultBuilderSimulationRosterUserIds(data, match);
    if ([...wmvpUserIds, ...lmvpUserIds].some((userId) => !rosterIds.has(userId))) {
      await replyResultBuilder(interaction, "Roster Players Required", "Both MVPs must be selected from the displayed rosters.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    const outcome = determineOutcome(match, simulation.sets || []);
    const winnerIds = resultBuilderSimulationTeamRosterUserIds(data, match, outcome.winner_team_id);
    const loserIds = resultBuilderSimulationTeamRosterUserIds(data, match, outcome.loser_team_id);
    if (wmvpUserIds.some((userId) => !winnerIds.has(userId)) || lmvpUserIds.some((userId) => !loserIds.has(userId))) {
      await replyResultBuilder(interaction, "MVP Side Mismatch", "WMVP must be selected from the winning team and LMVP from the losing team.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    updateResultBuilderSimulation({
      wmvp_user_ids: wmvpUserIds,
      lmvp_user_ids: lmvpUserIds,
      wmvp_user_id: wmvpUserIds[0] || null,
      lmvp_user_id: lmvpUserIds[0] || null
    });
    await postResultBuilderSimulationQuotePrompt();
    await replyResultBuilder(interaction, "MVPs Saved", "Type the match quote next.", { color: RESULT_BUILDER_COLORS.success });
  }
}

async function handleResultBuilderSimulationTimeskip(match, simulation) {
  if (simulation.status === "awaiting_initial_link") {
    updateResultBuilderSimulation({
      match_link: resultBuilderSimulationPlaceholderLink(),
      ps_owner_user_id: simulation.controller_user_id
    });
    return postResultBuilderSimulationPreflightConfirmed(match);
  }
  if (simulation.status === "preflight_confirmed") {
    return postResultBuilderSimulationOfficials(match, simulation);
  }
  if (["awaiting_officials_confirmation", "awaiting_officials_edit"].includes(simulation.status)) {
    return postResultBuilderSimulationCommands(match);
  }
  if (simulation.status === "awaiting_autohotkey") {
    return postResultBuilderSimulationCommands(match);
  }
  if (simulation.status === "awaiting_setup_macro") {
    return postResultBuilderSimulationMapCleanup(match);
  }
  if (["awaiting_setup_commands", "awaiting_manual_setup"].includes(simulation.status)) {
    return postResultBuilderSimulationMapCleanup(match);
  }
  if (simulation.status === "awaiting_map_cleanup") {
    return postResultBuilderSimulationFirstSubBox(match);
  }
  if (simulation.status === "awaiting_sub_box_one") {
    return postResultBuilderSimulationSecondSubBox(match);
  }
  if (simulation.status === "awaiting_sub_box_two") {
    return postResultBuilderSimulationRecorderGameplay(match);
  }
  if (simulation.status === "awaiting_recorder_gameplay_checks") {
    return postResultBuilderSimulationRecorderGraphics(match);
  }
  if (simulation.status === "awaiting_recorder_graphics_checks") {
    return postResultBuilderSimulationRecorderLighting(match);
  }
  if (simulation.status === "awaiting_recorder_lighting_checks") {
    return postResultBuilderSimulationLinkWait(match);
  }
  if (simulation.status === "awaiting_link_release") {
    return releaseResultBuilderSimulationLink(match);
  }
  if (simulation.status === "awaiting_commence") {
    return commenceResultBuilderSimulation(match);
  }
  if (simulation.status === "awaiting_score") {
    return recordResultBuilderSimulationScore(match, nextSimulationSetScore(simulation.sets));
  }
  if (simulation.status === "awaiting_refresh_link") {
    if (!simulation.captain_link_ready) {
      const level = Number(simulation.pending_captain_link_level || 1);
      const link = resultBuilderSimulationPlaceholderLink(level);
      updateResultBuilderSimulation({
        match_link: link,
        captain_link_level: level,
        pending_captain_link_level: null,
        captain_link_ready: true
      });
      await updateResultBuilderSimulationReleasedLink(match);
    }
    return postResultBuilderSimulationScore(match, {
      ...resultBuilderSimulation(loadState()),
      status: "awaiting_score",
      captain_link_ready: false
    });
  }
  if (simulation.status === "awaiting_mvps") {
    const defaults = resultBuilderSimulationDefaultMvpIds(loadData(), match);
    updateResultBuilderSimulation(defaults);
    return postResultBuilderSimulationQuotePrompt();
  }
  if (simulation.status === "awaiting_quote") {
    return postResultBuilderSimulationResultPreview(match, "Ready to fight for every point.", {
      id: simulation.controller_user_id,
      username: "exampleoperator"
    });
  }
  if (simulation.status === "awaiting_result_preview") {
    return finalizeResultBuilderSimulation(match);
  }
  return null;
}

async function handleResultBuilderSimulationButton(interaction) {
  const action = parseResultBuilderSimulationCustomId(interaction.customId);
  await resultBuilderMutex.run("simulation", async () => {
    await refreshAllDataStoreDocuments();
    let { simulation, match } = currentResultBuilderSimulationContext();
    const isEditorAction = action?.startsWith("embed_");
    const available = isActiveResultBuilderSimulation(simulation) ||
      (simulation?.status === "completed" && (isEditorAction || action === "restart"));
    if (!action || !simulation || !match || !available) {
      await replyResultBuilder(interaction, "Builder Expired", "This result-builder control is no longer active.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }
    const isController = interaction.user.id === simulation.controller_user_id;
    const isMainReferee = interaction.user.id === simulation.officials?.main_referee;
    const templatePublisher = isEditorAction && isCommissionerOrCouncil(interaction);
    if (isEditorAction && !isResultBuilderSimulationOfficialsChannel(interaction.channelId)) {
      await replyResultBuilder(interaction, "Wrong Room", "Open the template editor in the rehearsal room.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    if (!isController && !isMainReferee && !templatePublisher && !hasRole(interaction, config.roles.council)) {
      await replyResultBuilder(interaction, "Main Referee Only", "Only the assigned Main Referee can use this button.", { color: RESULT_BUILDER_COLORS.danger });
      return;
    }
    if (action === "embed_edit") {
      await startResultBuilderSimulationEmbedEditor(interaction, simulation);
      await flushDataStore();
      return;
    }
    if (["embed_core", "embed_fields"].includes(action)) {
      const editor = simulation.embed_editor;
      if (!isCurrentResultBuilderSimulationEditor(editor, interaction)) {
        await replyResultBuilder(interaction, "Editor Expired", "Open Edit on the embed again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const updatedEditor = {
        ...editor,
        mode: action === "embed_core" ? "core" : "fields",
        pending_field: null
      };
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await interaction.update({
        embeds: [resultBuilderSimulationEditorEmbed(updatedEditor)],
        components: resultBuilderSimulationEditorRows(updatedEditor)
      });
      await flushDataStore();
      return;
    }
    if (action?.startsWith("embed_field_page:")) {
      const editor = simulation.embed_editor;
      const direction = action.slice("embed_field_page:".length);
      if (!isCurrentResultBuilderSimulationEditor(editor, interaction)) {
        await replyResultBuilder(interaction, "Editor Expired", "Open Edit on the embed again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const updatedEditor = {
        ...editor,
        mode: "fields",
        pending_field: null,
        field_page: Math.max(0, Number(editor.field_page || 0) + (direction === "next" ? 1 : -1))
      };
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await interaction.update({
        embeds: [resultBuilderSimulationEditorEmbed(updatedEditor)],
        components: resultBuilderSimulationEditorRows(updatedEditor)
      });
      await flushDataStore();
      return;
    }
    if (action?.startsWith("embed_field_select:")) {
      const editor = simulation.embed_editor;
      const index = Number(action.slice("embed_field_select:".length));
      if (!isCurrentResultBuilderSimulationEditor(editor, interaction) || !editor.draft?.fields?.[index]) {
        await replyResultBuilder(interaction, "Editor Expired", "Open the field list again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const updatedEditor = { ...editor, mode: "field", selected_field_index: index, pending_field: null };
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await interaction.update({
        embeds: [resultBuilderSimulationEditorEmbed(updatedEditor)],
        components: resultBuilderSimulationEditorRows(updatedEditor)
      });
      await flushDataStore();
      return;
    }
    if (action?.startsWith("embed_field_property:")) {
      const propertyKey = action.slice("embed_field_property:".length);
      const editor = simulation.embed_editor;
      const index = Number(editor?.selected_field_index);
      if (
        !isCurrentResultBuilderSimulationEditor(editor, interaction) ||
        !editor.draft?.fields?.[index] ||
        !RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.some((field) => field.key === propertyKey)
      ) {
        await replyResultBuilder(interaction, "Editor Expired", "Open the field again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const updatedEditor = { ...editor, pending_field: `field:${index}:${propertyKey}` };
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await interaction.update({
        embeds: [resultBuilderSimulationEditorEmbed(updatedEditor)],
        components: resultBuilderSimulationEditorRows(updatedEditor)
      });
      await flushDataStore();
      return;
    }
    if (["embed_field_add", "embed_field_remove", "embed_field_up", "embed_field_down"].includes(action)) {
      const editor = simulation.embed_editor;
      if (!isCurrentResultBuilderSimulationEditor(editor, interaction)) {
        await replyResultBuilder(interaction, "Editor Expired", "Open Edit on the embed again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const fields = (editor.draft?.fields || []).map((field) => ({ ...field }));
      let index = Number(editor.selected_field_index || 0);
      if (action === "embed_field_add" && fields.length < 25) {
        fields.push({ name: "New Field", value: "Edit this field", inline: false });
        index = fields.length - 1;
      } else if (action === "embed_field_remove" && fields[index]) {
        fields.splice(index, 1);
        index = Math.min(index, Math.max(0, fields.length - 1));
      } else if (action === "embed_field_up" && index > 0) {
        [fields[index - 1], fields[index]] = [fields[index], fields[index - 1]];
        index -= 1;
      } else if (action === "embed_field_down" && index < fields.length - 1) {
        [fields[index + 1], fields[index]] = [fields[index], fields[index + 1]];
        index += 1;
      }
      const updatedEditor = {
        ...editor,
        mode: fields.length > 0 && action !== "embed_field_remove" ? "field" : "fields",
        selected_field_index: fields.length > 0 ? index : null,
        pending_field: null,
        changed_fields: [...new Set([...(editor.changed_fields || []), "fields", "field_overrides"])],
        draft: { ...editor.draft, fields, field_overrides: {} }
      };
      await interaction.deferUpdate();
      await updateResultBuilderSimulationEditorPreview(updatedEditor);
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await flushDataStore();
      return;
    }
    if (action?.startsWith("embed_field:")) {
      const fieldKey = action.slice("embed_field:".length);
      const editor = simulation.embed_editor;
      if (
        !editor ||
        editor.editor_user_id !== interaction.user.id ||
        String(editor.panel_message_id || "") !== String(interaction.message?.id || "") ||
        !RESULT_BUILDER_EMBED_EDIT_FIELDS.some((field) => field.key === fieldKey)
      ) {
        await replyResultBuilder(interaction, "Editor Expired", "Open Edit on the embed again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      const updatedEditor = { ...editor, pending_field: `core:${fieldKey}` };
      updateResultBuilderSimulation({ embed_editor: updatedEditor });
      await interaction.update({
        embeds: [resultBuilderSimulationEditorEmbed(updatedEditor)],
        components: resultBuilderSimulationEditorRows(updatedEditor)
      });
      await flushDataStore();
      return;
    }
    if (action === "embed_confirm" || action === "embed_publish") {
      const publish = action === "embed_publish";
      if (publish && !isCommissionerOrCouncil(interaction)) {
        await replyResultBuilder(interaction, "Publication Restricted", "Only the Commissioner or Council can publish league templates.", { color: RESULT_BUILDER_COLORS.danger });
        return;
      }
      const editor = simulation.embed_editor;
      if (
        !editor ||
        editor.editor_user_id !== interaction.user.id ||
        String(editor.panel_message_id || "") !== String(interaction.message?.id || "")
      ) {
        await replyResultBuilder(interaction, "Editor Expired", "Open Edit on the embed again.", { color: RESULT_BUILDER_COLORS.warning });
        return;
      }
      await interaction.deferUpdate();
      const savedTemplate = saveResultBuilderSimulationEmbedTemplate(editor, publish);
      await flushDataStore();
      const propagation = await propagateResultBuilderEmbedTemplate(editor, savedTemplate, publish);
      for (const error of propagation.failures) {
        console.warn(`Could not update a live ${editor.template_key} embed`, error);
      }
      await interaction.editReply({
        embeds: [new EmbedBuilder()
          .setColor(RESULT_BUILDER_COLORS.success)
          .setTitle("Embed Format Saved")
          .setDescription([
            publish ? `Published **${editor.template_key}** to live league templates.` : `Saved **${editor.template_key}** for rehearsal.`,
            `Updated **${propagation.updated}** message(s).`,
            propagation.failures.length > 0
              ? `**${propagation.failures.length}** message(s) could not be refreshed. The saved template applies to future messages in the selected scope.`
              : null
          ].filter(Boolean).join("\n"))],
        components: []
      });
      await flushDataStore();
      return;
    }
    if (action === "restart") {
      await interaction.deferUpdate();
      await beginResultBuilderSimulation({ force: true });
      return;
    }
    if (String(interaction.message?.id || "") !== String(simulation.last_message_id || "")) {
      await replyResultBuilder(interaction, "Control Expired", "Use the controls on the latest prompt.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }

    if (action === "timeskip") {
      await interaction.update({ components: [] });
      await handleResultBuilderSimulationTimeskip(match, simulation);
    } else if (action === "officials_confirm" && simulation.status === "awaiting_officials_confirmation") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationCommands(match);
    } else if (action === "officials_edit" && simulation.status === "awaiting_officials_confirmation") {
      await interaction.update({ components: [] });
      updateResultBuilderSimulation({ status: "awaiting_officials_edit" });
      await sendResultBuilderSimulationMessage(
        resultBuilderEmbed("Edit League Officials", "Use `/resultofficials` in this channel, or go back to the current allocation.", { color: RESULT_BUILDER_COLORS.warning }),
        [resultBuilderSimulationButtonRow([
          resultBuilderSimulationGoBackButton()
        ])]
      );
    } else if (["autohotkey_ready", "manual_setup"].includes(action) && simulation.status === "awaiting_autohotkey") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationCommands(match);
    } else if (
      ["setup_commands_complete", "manual_setup_complete", "setup_macro_complete"].includes(action) &&
      ["awaiting_setup_commands", "awaiting_manual_setup", "awaiting_setup_macro"].includes(simulation.status)
    ) {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationMapCleanup(match);
    } else if (action === "map_cleanup_complete" && simulation.status === "awaiting_map_cleanup") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationFirstSubBox(match);
    } else if (action === "sub_box_one_complete" && simulation.status === "awaiting_sub_box_one") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationSecondSubBox(match);
    } else if (action === "sub_box_two_complete" && simulation.status === "awaiting_sub_box_two") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationRecorderGameplay(match);
    } else if (action === "recorder_gameplay_confirm" && simulation.status === "awaiting_recorder_gameplay_checks") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationRecorderGraphics(match);
    } else if (action === "recorder_graphics_confirm" && simulation.status === "awaiting_recorder_graphics_checks") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationRecorderLighting(match);
    } else if (action === "recorder_lighting_confirm" && simulation.status === "awaiting_recorder_lighting_checks") {
      await interaction.update({ components: [] });
      await postResultBuilderSimulationLinkWait(match);
    } else if (action === "refresh_link" && simulation.status === "awaiting_score") {
      await interaction.update({ components: [] });
      const level = Number(simulation.captain_link_level || 0) + 1;
      updateResultBuilderSimulation({
        status: "awaiting_refresh_link",
        pending_captain_link_level: level,
        captain_link_ready: false
      });
      await sendResultBuilderSimulationMessage(
        resultBuilderEmbed(
          level === 1 ? "Captain or Vice Captain Link Refresh" : "Captain-Only Link Refresh",
          [
            "Call a referee timeout.",
            "The match-link channel is now hidden from both teams; assigned officials retain access.",
            "Refresh the private-server link and use `/setlink link:`.",
            `Visibility after refresh: **${level === 1 ? "Captains, Vice Captains, and officials" : "Captains and officials only"}**.`
          ].join("\n\n"),
          { color: RESULT_BUILDER_COLORS.warning }
        ),
        [resultBuilderSimulationButtonRow([
          resultBuilderSimulationGoBackButton()
        ])]
      );
    } else if (action === "refresh_confirm" && simulation.status === "awaiting_refresh_link" && simulation.captain_link_ready) {
      await interaction.update({ components: [] });
      simulation = updateResultBuilderSimulation({
        status: "awaiting_score",
        captain_link_ready: false
      });
      await postResultBuilderSimulationScore(match, simulation);
    } else if (action === "publish_result" && simulation.status === "awaiting_result_preview") {
      await interaction.deferUpdate();
      await finalizeResultBuilderSimulation(match);
    } else if (action === "go_back") {
      await interaction.update({ components: [] });
      if (simulation.status === "awaiting_officials_edit") {
        await postResultBuilderSimulationOfficials(match, simulation);
      } else if (["awaiting_autohotkey", "awaiting_setup_commands", "awaiting_setup_macro", "awaiting_manual_setup"].includes(simulation.status)) {
        await postResultBuilderSimulationOfficials(match, simulation);
      } else if (simulation.status === "awaiting_map_cleanup") {
        await postResultBuilderSimulationCommands(match);
      } else if (simulation.status === "awaiting_sub_box_one") {
        await postResultBuilderSimulationMapCleanup(match);
      } else if (simulation.status === "awaiting_sub_box_two") {
        await postResultBuilderSimulationFirstSubBox(match);
      } else if (simulation.status === "awaiting_recorder_gameplay_checks") {
        await postResultBuilderSimulationSecondSubBox(match);
      } else if (simulation.status === "awaiting_recorder_graphics_checks") {
        await postResultBuilderSimulationRecorderGameplay(match);
      } else if (simulation.status === "awaiting_recorder_lighting_checks") {
        await postResultBuilderSimulationRecorderGraphics(match);
      } else if (simulation.status === "awaiting_link_release") {
        await postResultBuilderSimulationRecorderLighting(match);
      } else if (simulation.status === "awaiting_commence") {
        await postResultBuilderSimulationLinkWait(match);
      } else if (simulation.status === "awaiting_refresh_link" && !simulation.captain_link_ready) {
        simulation = updateResultBuilderSimulation({
          status: "awaiting_score",
          pending_captain_link_level: null
        });
        await postResultBuilderSimulationScore(match, simulation);
      } else if (simulation.status === "awaiting_score" && (simulation.sets || []).length > 0) {
        simulation = updateResultBuilderSimulation({
          sets: simulation.sets.slice(0, -1),
          status: "awaiting_score"
        });
        await postResultBuilderSimulationScore(match, simulation);
      } else if (simulation.status === "awaiting_mvps") {
        simulation = updateResultBuilderSimulation({
          sets: simulation.sets.slice(0, -1),
          status: "awaiting_score"
        });
        await postResultBuilderSimulationScore(match, simulation);
      } else if (simulation.status === "awaiting_quote") {
        await promptResultBuilderSimulationMvps(match);
      } else if (simulation.status === "awaiting_result_preview") {
        updateResultBuilderSimulation({ status: "awaiting_quote", preview_result: null });
        await postResultBuilderSimulationQuotePrompt();
      }
    } else {
      await replyResultBuilder(interaction, "Control Expired", "Use the controls on the latest prompt.", { color: RESULT_BUILDER_COLORS.warning });
      return;
    }
    await flushDataStore();
  });
}

async function handleResultBuilderSimulationMessage(message) {
  if (
    message.author?.bot ||
    !isResultBuilderSimulationOfficialsChannel(message.channelId) ||
    !message.guildId
  ) return;

  await resultBuilderMutex.run("simulation", async () => {
    await refreshAllDataStoreDocuments();
    const { simulation, match } = currentResultBuilderSimulationContext();
    if (!simulation || !match || (!isActiveResultBuilderSimulation(simulation) && !simulation.embed_editor)) return;
    const editor = simulation.embed_editor;
    const allowed = message.author.id === simulation.controller_user_id ||
      message.author.id === simulation.officials?.main_referee || hasRole(message, config.roles.council);
    const editing = editor?.pending_field && editor.editor_user_id === message.author.id;
    if (!allowed && !(editing && isCommissionerOrCouncil(message))) return;
    if (editor?.pending_field && message.author.id === editor.editor_user_id) {
      const [scope, rawIndex, propertyKey] = editor.pending_field.split(":");
      const coreKey = scope === "core" ? rawIndex : null;
      const fieldIndex = scope === "field" ? Number(rawIndex) : null;
      const definition = scope === "core"
        ? RESULT_BUILDER_EMBED_EDIT_FIELDS.find((field) => field.key === coreKey)
        : RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.find((field) => field.key === propertyKey);
      const attachmentUrl = message.attachments?.first?.()?.url || null;
      const candidate = definition?.image && attachmentUrl ? attachmentUrl : message.content;
      try {
        let value = scope === "core"
          ? validateResultBuilderEmbedEdit(coreKey, candidate)
          : validateResultBuilderEmbedValue(definition, candidate);
        if (definition?.image && value) {
          value = await archiveResultBuilderEmbedImage(message, definition, value);
        }
        const draft = { ...editor.draft };
        const changedKey = scope === "core" ? coreKey : "fields";
        if (scope === "core") {
          draft[coreKey] = value;
        } else {
          draft.fields = (editor.draft?.fields || []).map((field, index) =>
            index === fieldIndex ? { ...field, [propertyKey]: value } : { ...field }
          );
          if (!(editor.changed_fields || []).includes("fields")) {
            draft.field_overrides = {
              ...(editor.draft?.field_overrides || {}),
              [fieldIndex]: {
                ...(editor.draft?.field_overrides?.[fieldIndex] || {}),
                [propertyKey]: value
              }
            };
          }
        }
        const updatedEditor = {
          ...editor,
          pending_field: null,
          changed_fields: [...new Set([
            ...(editor.changed_fields || []),
            scope === "field" && !(editor.changed_fields || []).includes("fields")
              ? "field_overrides"
              : changedKey
          ])],
          draft
        };
        await updateResultBuilderSimulationEditorPreview(updatedEditor);
        updateResultBuilderSimulation({ embed_editor: updatedEditor });
      } catch (error) {
        await message.reply({
          content: `Could not update **${definition?.label || "that field"}**: ${error.message}`,
          allowedMentions: { repliedUser: false, parse: [] }
        });
      }
    } else if (simulation.status === "awaiting_score") {
      try {
        await recordResultBuilderSimulationScore(match, parseBuilderSetScore(message.content));
      } catch (error) {
        await sendResultBuilderSimulationMessage(
          resultBuilderEmbed("Invalid Set Score", error.message, { color: RESULT_BUILDER_COLORS.danger })
        );
        await postResultBuilderSimulationScore(match, simulation);
      }
    } else if (simulation.status === "awaiting_quote") {
      const quote = String(message.content || "").trim();
      if (quote) {
        await postResultBuilderSimulationResultPreview(match, quote, {
          id: message.author.id,
          username: message.author.username
        });
      }
    }
    await flushDataStore();
  });
}

async function reconcileResultBuilderJobs() {
  const data = loadData();
  const unavailable = new Set();
  const activeIds = new Set(activeResultBuilders(data.state).map(builder => builder.match_id));
  const now = Date.now();
  for (const builder of data.state.result_builders || []) {
    if (!activeIds.has(builder.match_id) && !builder.slot_reserved && !hasManagedPanelAccess(builder)) continue;
    if ((resultBuilderReconcileRetryAfter.get(builder.match_id) || 0) > now) {
      unavailable.add(builder.match_id);
      continue;
    }
    resultBuilderReconcileRetryAfter.delete(builder.match_id);
    try {
      const entries = Object.values(builder.panel_access || {});
      const match = currentPublicationMatch(data, builder.match_id);
      const completedAt = Date.parse(builder.completed_at || match?.completed_at);
      const completionElapsed = builder.status === 'completed' &&
        (!Number.isFinite(completedAt) || now >= completedAt + RESULT_BUILDER_HIDE_DELAY_MS);
      if (builder.panel_cleanup_pending || completionElapsed || !match || builder.status === 'hidden' ||
          (match.status !== 'scheduled' && builder.status !== 'completed')) {
        await cleanupResultBuilderPermissions(builder.match_id);
        continue;
      }
      for (const entry of entries.filter(item => item.revoking)) {
        const guild = await activeClient.guilds.fetch(config.discord.guildId);
        const channel = await guild.channels.fetch(entry.channel_id);
        if (!channel) throw new Error("A pending match access revocation could not find its channel.");
        await panelAccess.revoke(builder.match_id, channel, entry.kind, entry.id, "Retry match panel revocation");
      }
      if (match?.status === "scheduled" && (builder.panel_official_reconcile_pending ||
          (activeIds.has(builder.match_id) && builder.status !== 'completed' &&
            resultBuilderAudiencePlan(data, match, builder).changed))) {
        await reconcileResultBuilderOfficials(builder.match_id, "Retrying saved official permission changes.");
      }
      if (!activeIds.has(builder.match_id)) continue;
      if (
        match?.status === "scheduled" &&
        builder.scheduled_start_timestamp &&
        Number(builder.scheduled_start_timestamp) !== Number(match.start_timestamp)
      ) {
        await resetResultBuilderForScheduleChange(match.id);
      }
    } catch (error) {
      // Keep this match quarantined for retry without blocking the other slots.
      unavailable.add(builder.match_id);
      resultBuilderReconcileRetryAfter.set(builder.match_id, now + 60_000);
      console.warn(`Match panel recovery will retry for ${builder.match_id}.`, error);
    }
  }

  const currentData = loadData();
  const matches = currentData.matches.filter((match) =>
    !unavailable.has(match.id) &&
    match.season_id === currentData.season.id &&
    match.status === "scheduled" &&
    !isAllStarsMatch(match) &&
    !isByeMatch(match) &&
    Boolean(resultBuilderOfficials(currentData, match.id).main_referee)
  );
  for (const job of resultBuilderSchedule({ ...currentData, matches })) {
    const existingJob = await ensureScheduledJob(job);
    if (Number(existingJob.payload?.scheduled_start_timestamp) !== Number(job.payload.scheduled_start_timestamp)) {
      await upsertScheduledJob(job);
    }
  }
}

async function processResultBuilderJob(job) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === job.payload.match_id);

  if (![RESULT_BUILDER_HIDE_JOB_TYPE, RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE].includes(job.type)) {
    if (!currentPublicationMatch(data, job.payload.match_id) || match.status !== "scheduled") {
      await completeClaimedJob(job);
      return;
    }
    if (Number(match.start_timestamp) !== Number(job.payload.scheduled_start_timestamp)) {
      await completeClaimedJob(job);
      await reconcileResultBuilderJobs();
      return;
    }
  }

  if (job.type === RESULT_BUILDER_START_JOB_TYPE) {
    await startResultBuilder(job.payload.match_id);
  } else if (job.type === RESULT_BUILDER_LINK_JOB_TYPE) {
    const builder = resultBuilderForMatch(loadState(), job.payload.match_id);
    if (!builder?.match_link) {
      throw new Error(`${match.reference_id} is due for link release but /setlink has not been used.`);
    }
    await releaseResultBuilderMatchLink(job.payload.match_id);
  } else if (job.type === RESULT_BUILDER_COMMENCE_JOB_TYPE) {
    const builder = await commenceResultBuilder(job.payload.match_id);
    if (builder && !builder.match_commenced_at) {
      await flushDataStore();
      await retryJobAfter(job.id, job.claimToken, "Waiting for the OCE link and remaining setup checks.", 30 * 1000);
      return;
    }
  } else if (job.type === RESULT_BUILDER_HIDE_JOB_TYPE) {
    await cleanupResultBuilderPermissions(job.payload.match_id);
  } else if (job.type === RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE) {
    await cleanupResultBuilderPreflight(job.payload.match_id);
  } else {
    throw new Error(`Unknown result-builder job type ${job.type}.`);
  }

  await flushDataStore();
  await completeClaimedJob(job);
}

async function processResultBuilderJobs(now = new Date()) {
  const types = [
    RESULT_BUILDER_START_JOB_TYPE,
    RESULT_BUILDER_LINK_JOB_TYPE,
    RESULT_BUILDER_COMMENCE_JOB_TYPE,
    RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE,
    RESULT_BUILDER_HIDE_JOB_TYPE
  ];

  for (const type of types) {
    const jobs = await claimDueJobs(
      type,
      isPostgresBackendEnabled() ? { limit: 10 } : { now, limit: 10 }
    );
    for (const job of jobs) {
      try {
        await resultBuilderMutex.run("workflow", () => processResultBuilderJob(job));
      } catch (error) {
        console.error(`Result-builder job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  }
}

async function handleClaim(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const requestedPositions = getClaimPositionsFromInteraction(interaction);

  if (isAllStarsMatch(match)) {
    await interaction.editReply("All Stars matches are not available for claiming.");
    return;
  }

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds do not need staffing.");
    return;
  }

  if (match.status === "completed") {
    await interaction.editReply("Completed matches cannot be claimed.");
    return;
  }

  if (getResultForMatch(data, match.id)) {
    await interaction.editReply("Matches with submitted results cannot be claimed.");
    return;
  }

  const preparingSilently = silentlyPreparingRound(data.state, match, interaction);

  if (!isRoundCommenced(data.state, match) && !preparingSilently) {
    await interaction.editReply("This round has not been commenced yet. Only Council can prepare its claims.");
    return;
  }

  if (isRoundCommenced(data.state, match) && !hasPostedMatchupScaffold(data.state, match)) {
    await interaction.editReply("This matchup has not been posted yet. Run `/commence` before claiming match positions.");
    return;
  }

  if (requestedPositions.length === 0) {
    throw new Error("Unknown claim position.");
  }

  if (new Set(requestedPositions).size !== requestedPositions.length) {
    await interaction.editReply("Each claimed position must be unique.");
    return;
  }

  const invalidRoleSet = validateClaimRoleSet(requestedPositions);

  if (invalidRoleSet) {
    await interaction.editReply(invalidRoleSet);
    return;
  }

  for (const position of requestedPositions) {
    if (!canClaimPosition(interaction, position)) {
      await interaction.editReply(`You do not have permission to claim ${POSITION_LABELS[position]}.`);
      return;
    }
  }

  if (isUserOnMatchTeams(data, match, interaction)) {
    await interaction.editReply(
      "Players cannot claim referee or media roles for their own match. You can still claim positions on other matches."
    );
    return;
  }

  for (const position of requestedPositions) {
    const existing = getAssignment(data, match.id, position);
    const existingUserId = assignmentDiscordId(data, existing);

    if (existingUserId && existingUserId !== interaction.user.id) {
      await interaction.editReply(`${POSITION_LABELS[position]} is already claimed by <@${existingUserId}>.`);
      return;
    }
  }

  const existingUserPositions = getClaimedPositionsForUser(data, match.id, interaction.user.id);
  const finalRoleSet = [...new Set([...existingUserPositions, ...requestedPositions])];
  const finalRoleSetError = validateClaimRoleSet(finalRoleSet);

  if (finalRoleSetError) {
    await interaction.editReply(finalRoleSetError);
    return;
  }

  const positionsToClaim = requestedPositions.filter(
    (position) => !existingUserPositions.includes(position)
  );

  if (positionsToClaim.length === 0) {
    await interaction.editReply(
      `You already claimed ${formatPositionList(requestedPositions)} for this match.`
    );
    return;
  }

  const claimedAt = new Date().toISOString();
  const actionLines = [];
  let claimConflict = null;
  const latestData = loadData();

  for (const position of positionsToClaim) {
    const latestAssignment = getAssignment(latestData, match.id, position);
    const latestUserId = assignmentDiscordId(latestData, latestAssignment);

    if (latestUserId && latestUserId !== interaction.user.id) {
      claimConflict = `${POSITION_LABELS[position]} is already claimed by <@${latestUserId}>.`;
      break;
    }
  }

  if (!claimConflict) {
    for (const position of positionsToClaim) {
      const claimant = latestData.people.find(
        (person) => person.discord_id === interaction.user.id
      );
      upsertAssignment(match.id, position, {
        person_id: claimant?.id || null,
        discord_user_id: interaction.user.id,
        display_name: userDisplayName(interaction),
        claimed_at: claimedAt
      });

      actionLines.push(
        `${mentionUser(interaction.user.id)} claims this match as ${POSITION_LABELS[position]}`
      );
    }
  }

  if (claimConflict) {
    await interaction.editReply(claimConflict);
    return;
  }

  await reconcileResultBuilderOfficials(match.id, actionLines.join("\n"));
  await reconcileResultBuilderJobs();
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);

  if (preparingSilently) {
    await interaction.editReply(
      `Saved ${formatPositionList(positionsToClaim)} for ${match.reference_id}. It will appear when the round is commenced.${sheetsWarning}`
    );
    return;
  }

  await upsertMatchupPost(match.id);
  const updateDelivery = await postUpdate(match.id, actionLines);

  await interaction.editReply(
    `${confirmedUpdateReply(
      `claimed ${formatPositionList(positionsToClaim)} for ${match.reference_id}`,
      updateDelivery
    )}${sheetsWarning}`
  );
}

async function handleUnclaim(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const position = normalisePosition(interaction.options.getString("position", true));

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds do not have staffing to unclaim.");
    return;
  }

  if (match.status === "completed") {
    await interaction.editReply("Completed matches cannot be unclaimed.");
    return;
  }

  const preparingSilently = silentlyPreparingRound(data.state, match, interaction);

  if (!isRoundCommenced(data.state, match) && !preparingSilently) {
    await interaction.editReply("This round has not been commenced yet. Only Council can prepare its claims.");
    return;
  }

  if (!position) {
    throw new Error("Unknown unclaim position.");
  }

  const existing = getAssignment(data, match.id, position);
  const existingUserId = assignmentDiscordId(data, existing);

  if (!existingUserId) {
    await interaction.editReply(`${POSITION_LABELS[position]} is already unclaimed.`);
    return;
  }

  if (
    existingUserId !== interaction.user.id &&
    !isCouncilOrAdmin(interaction)
  ) {
    await interaction.editReply(`Only the claimer or Council can unclaim ${POSITION_LABELS[position]}.`);
    return;
  }

  const actionLine =
    existingUserId === interaction.user.id
      ? `${mentionUser(interaction.user.id)} withdraws from this match for ${POSITION_LABELS[position]}`
      : `${mentionUser(existingUserId)} has been removed from ${POSITION_LABELS[position]}`;

  clearAssignment(match.id, position);
  await reconcileResultBuilderOfficials(match.id, actionLine);
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);

  if (preparingSilently) {
    await interaction.editReply(
      `Saved the removal of ${POSITION_LABELS[position]} for ${match.reference_id}. No public update was sent because the round has not commenced.${sheetsWarning}`
    );
    return;
  }

  await upsertMatchupPost(match.id);

  const updateDelivery = await postUpdate(match.id, [actionLine]);

  await interaction.editReply(
    `${confirmedUpdateReply(
      `unclaimed ${POSITION_LABELS[position]} for ${match.reference_id}`,
      updateDelivery
    )}${sheetsWarning}`
  );
}

async function handleResults(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);

  const authority = matchScoreAuthority(interaction, data, match);
  if (!mayScoreMatch(authority)) {
    await interaction.editReply("Only the assigned Main Referee or Council can submit this match result.");
    return;
  }

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds do not accept results.");
    return;
  }

  if (!match.team_a_id || !match.team_b_id) {
    await interaction.editReply("This playoff match is still waiting for an earlier result before results can be submitted.");
    return;
  }

  if (!match.start_timestamp || Math.floor(Date.now() / 1000) < match.start_timestamp) {
    await interaction.editReply("Results can only be submitted at or after the scheduled match time.");
    return;
  }

  if (getResultForMatch(data, match.id)) {
    await interaction.editReply("A result already exists for this match. Use `/resultsedit` to make changes.");
    return;
  }

  const resultPayload = buildResultPayloadFromInteraction(match, interaction);
  Object.assign(resultPayload, resultAuthorityFields(authority.assignedMain, null, authority.actorId, authority.council));
  validateResultPeople(resultPayload);

  upsertResult(match.id, resultPayload);
  updateMatch(match.id, {
    status: "completed",
    winner_team_id: resultPayload.winner_team_id,
    loser_team_id: resultPayload.loser_team_id,
    completed_at: new Date().toISOString()
  });
  await lockResultBuilderAfterExternalResult(match.id, interaction.user.id);

  if (isSeasonFourQualifierMatch(match)) {
    const identityResult = await refreshQualifierStaffIdentities([match.id]);

    for (const warning of identityResult.warnings) {
      console.warn(warning);
    }
  }

  await upsertDescriptionPost(match.id);
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
  const resultDelivery = enqueueResultPost(match.id);
  await upsertMatchupPost(match.id);
  await handlePlayoffProgression(match.id);

  await interaction.editReply(
    `${confirmedResultReply(match.reference_id, resultDelivery)}${sheetsWarning}`
  );
}

async function handleResultsEdit(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const existingResult = getResultForMatch(data, match.id);

  const authority = matchScoreAuthority(interaction, data, match, existingResult);
  if (!mayScoreMatch(authority)) {
    const reason = existingResult?.council_edit_lock ? "Council edited this result. Only Council may edit it again." :
      existingResult && !Object.hasOwn(existingResult, "scoring_main_referee_id") ? "This historical result requires Council review because its original edit authority was not recorded." :
        "Only the assigned Main Referee or Council can edit this result.";
    await interaction.editReply(reason);
    return;
  }

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds do not accept results.");
    return;
  }

  if (!match.team_a_id || !match.team_b_id) {
    await interaction.editReply("This playoff match is still waiting for an earlier result before results can be edited.");
    return;
  }

  if (!existingResult) {
    await interaction.editReply("There is no existing result for that match yet.");
    return;
  }

  if (!authority.council && hasLaterRoundCommenced(data.state, match)) {
    await interaction.editReply("Results cannot be edited after the next round has commenced.");
    return;
  }

  const resultPayload = buildResultPayloadFromInteraction(match, interaction, existingResult);
  Object.assign(resultPayload, resultAuthorityFields(authority.assignedMain, existingResult, authority.actorId, authority.council));
  validateResultPeople(resultPayload);
  upsertResult(match.id, resultPayload);
  updateMatch(match.id, {
    status: "completed",
    winner_team_id: resultPayload.winner_team_id,
    loser_team_id: resultPayload.loser_team_id,
    completed_at: new Date().toISOString()
  });
  await lockResultBuilderAfterExternalResult(match.id, interaction.user.id);

  if (isSeasonFourQualifierMatch(match)) {
    const identityResult = await refreshQualifierStaffIdentities([match.id]);

    for (const warning of identityResult.warnings) {
      console.warn(warning);
    }
  }

  await upsertDescriptionPost(match.id);
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
  await upsertResultPost(match.id);
  await upsertMatchupPost(match.id);
  await handlePlayoffProgression(match.id);

  await interaction.editReply(`Confirmed — edited results for ${match.reference_id}.${sheetsWarning}`);
}

async function handleVod(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can attach match VODs.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const existingResult = getResultForMatch(data, match.id);

  if (!existingResult) {
    await interaction.editReply("A result must be submitted before a VOD can be attached.");
    return;
  }

  getWebhookUrl("vods");
  const recorder = interaction.options.getUser("recorder", true);
  const vodUrl = validatedYoutubeUrl(interaction.options.getString("link", true));

  if (
    existingResult.vod_url === vodUrl &&
    existingResult.staff?.recorder === recorder.id
  ) {
    await upsertResultPost(match.id);
    await upsertMatchupPost(match.id);
    const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
    const delivery = enqueueLeagueVodPost(match.id);
    await interaction.editReply(
      `${confirmedLeaguePublicationReply(
          `the VOD for ${match.reference_id} was already attached and has been queued for reconciliation in #league-vods`,
          delivery
        )}${sheetsWarning}`
    );
    return;
  }

  upsertResult(match.id, {
    vod_url: vodUrl,
    vod_recorder_user_id: recorder.id,
    staff: {
      ...(existingResult.staff || {}),
      recorder: recorder.id
    },
    last_edited_by_user_id: interaction.user.id
  });

  upsertAssignment(match.id, "recorder", {
    person_id: null,
    discord_user_id: recorder.id,
    display_name: optionUserDisplayName(interaction, "recorder", recorder),
    claimed_at: new Date().toISOString()
  });

  await upsertResultPost(match.id);
  await upsertMatchupPost(match.id);
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
  const delivery = enqueueLeagueVodPost(match.id);

  await interaction.editReply(
    `${confirmedLeaguePublicationReply(
        `attached the VOD for ${match.reference_id} and queued #league-vods`,
        delivery
      )}${sheetsWarning}`
  );
}

async function handleStats(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can attach match statistics.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const existingResult = getResultForMatch(data, match.id);

  if (!existingResult) {
    await interaction.editReply("A result must be submitted before statistics can be attached.");
    return;
  }

  getWebhookUrl("stats");
  const statTracker = interaction.options.getUser("stat_tracker", true);
  const statsUrl = validatedStatsUrl(interaction.options.getString("link", true));

  if (
    existingResult.stats_url === statsUrl &&
    existingResult.stat_tracker_user_id === statTracker.id
  ) {
    await upsertResultPost(match.id);
    await upsertMatchupPost(match.id);
    const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
    const delivery = enqueueLeagueStatsPost(match.id);
    await interaction.editReply(
      `${confirmedLeaguePublicationReply(
          `the statistics for ${match.reference_id} were already attached and have been queued for reconciliation in #league-stats`,
          delivery
        )}${sheetsWarning}`
    );
    return;
  }

  upsertResult(match.id, {
    stats_url: statsUrl,
    stat_tracker_user_id: statTracker.id,
    last_edited_by_user_id: interaction.user.id
  });

  await upsertResultPost(match.id);
  await upsertMatchupPost(match.id);
  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id);
  const delivery = enqueueLeagueStatsPost(match.id);

  await interaction.editReply(
    `${confirmedLeaguePublicationReply(
        `attached the statistics for ${match.reference_id} and queued #league-stats`,
        delivery
      )}${sheetsWarning}`
  );
}

async function handlePickemsView(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const pollPost = findPickemPoll(data.state, match.id);

  if (!pollPost) {
    await interaction.editReply(`No pick'em poll has been posted for ${match.reference_id}.`);
    return;
  }

  const pollChannel = interaction.guild.channels.cache.get(pollPost.channel_id);
  if (!callerCanAccess(interaction, pollChannel)) {
    await interaction.editReply("You need access to the original poll to see its votes.");
    return;
  }
  let snapshot = data.state.pickem_votes[match.id] || null;

  try {
    snapshot = (await snapshotPickemVotes(pollPost)) || snapshot;
  } catch (error) {
    console.warn(`Could not refresh pick'em votes for ${match.id}; using the saved snapshot.`);
    console.warn(error);
  }

  const latestData = loadData();
  const teamA = getTeamById(latestData, match.team_a_id);
  const teamB = getTeamById(latestData, match.team_b_id);
  const lines = [
    `# Pick'ems — ${match.reference_id}`,
    ...[teamA, teamB].map((team) => {
      const voterIds = snapshot?.team_votes?.[team?.id] || [];
      const voters = voterIds.length > 0 ? voterIds.map(mentionUser).join(", ") : "No votes";
      return `${team?.emoji || ""} **${team?.name || "Unknown Team"}** (${voterIds.length}): ${voters}`;
    })
  ];

  await interaction.editReply(lines.join("\n"));
}

function pickemGfxFile(attachment, altText = null) {
  const contentType = String(attachment?.contentType || "").toLowerCase();
  const fileName = String(attachment?.name || "pickems-gfx").trim();
  const hasImageExtension = /\.(?:avif|gif|jpe?g|png|webp)$/i.test(fileName);

  if (!attachment?.url || (!contentType.startsWith("image/") && !hasImageExtension)) {
    throw new Error("The `gfx` attachment must be an image file.");
  }

  return {
    attachment: attachment.url,
    name: fileName,
    description: altText || attachment.description || "Pick'em matchup graphic"
  };
}

async function archivePickemGfxDraft(match, attachment, altText, options = {}) {
  const archiveChannelId = options.channelId || config.channels.pickemGfxArchive;
  const archiveWebhook = options.webhook || (config.webhooks.pickemGfxArchive
    ? getWebhookClient("pickemGfxArchive")
    : null);

  if (!archiveChannelId) {
    throw new Error(
      "Missing PICKEMS_GFX_ARCHIVE_CHANNEL_ID for durable pick'em graphics."
    );
  }

  if (!archiveWebhook?.send) {
    throw new Error(
      "Missing PICKEMS_GFX_ARCHIVE_WEBHOOK_URL for durable pick'em graphics."
    );
  }

  let message;

  try {
    message = await archiveWebhook.send(
      createPayload(`Pick'em GFX draft: ${match.reference_id || match.id}`, {
        files: [pickemGfxFile(attachment, altText)],
        allowedMentions: { parse: [] }
      })
    );
  } catch (error) {
    throw new Error(`Could not archive Pick'em GFX: ${error.message}`);
  }
  const storedAttachment = message.attachments?.first?.() ||
    [...(message.attachments?.values?.() || [])][0] ||
    null;
  const messageChannelId = message.channelId || message.channel_id || null;

  if (messageChannelId && String(messageChannelId) !== String(archiveChannelId)) {
    throw new Error("The Pick'em GFX archive webhook posted to an unexpected channel.");
  }

  if (!storedAttachment?.url) {
    throw new Error("The pick'em GFX archive message did not retain an attachment.");
  }

  return {
    // Discord attachment URLs can require their signed query parameters. Keep
    // the exact archive-message URL; publication resolves it again from the
    // durable archive record before use.
    url: storedAttachment.url,
    archive_url: storedAttachment.url,
    filename: storedAttachment.name || attachment.name,
    contentType: storedAttachment.contentType || attachment.contentType || null,
    description: storedAttachment.description || altText || attachment.description || null,
    archive_channel_id: messageChannelId || archiveChannelId,
    archive_message_id: message.id,
    archive_attachment_id: storedAttachment.id || null,
    archive_webhook_kind: "pickemGfxArchive"
  };
}

function dataWithPickemGfx(data, matchId, pickemGfx) {
  const hasAnnouncement = data.state.posts.some(
    (post) => post.kind === "pickem_announcement" && post.match_id === matchId
  );

  return {
    ...data,
    state: {
      ...data.state,
      posts: [
        ...data.state.posts.map((post) =>
          post.kind === "pickem_announcement" && post.match_id === matchId
            ? { ...post, pickem_gfx: pickemGfx }
            : post
        ),
        ...(hasAnnouncement ? [] : [{ kind: "pickem_announcement", match_id: matchId, pickem_gfx: pickemGfx }])
      ]
    }
  };
}

function mergePickemGfxMetadata(existingGfx = {}, updates = {}, updatedAt = new Date().toISOString()) {
  return {
    ...existingGfx,
    credit_user_id: updates.creditUserId || existingGfx.credit_user_id || null,
    alt_text:
      updates.altText ||
      existingGfx.alt_text ||
      existingGfx.description ||
      null,
    updated_at: updatedAt
  };
}

async function fetchTrackedMessage(post, label = "tracked message") {
  if (post.webhook_kind) {
    return getWebhookClient(post.webhook_kind).fetchMessage(post.message_id);
  }

  if (!post.channel_id) {
    throw new Error(`The ${label} is missing its channel ID.`);
  }

  const channel = await fetchTextChannelById(post.channel_id, label);
  return channel.messages.fetch(post.message_id);
}

async function handlePickemsGfx(interaction) {
  if (!isCouncilOrAdmin(interaction)) {
    await interaction.reply({
      content: "Only Council can run `/pickemsgfx`.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);

  if (match.season_id !== data.season.id) {
    await interaction.editReply("Only current-season pick'em announcements can be updated.");
    return;
  }

  const gfx = interaction.options.getAttachment("gfx");
  const credit = interaction.options.getUser("credit");
  const altInput = getOptionString(interaction, "alt");

  if (!gfx && !credit && !altInput) {
    await interaction.editReply("Provide at least one option: `gfx`, `credit`, or `alt`.");
    return;
  }

  const announcement = getTrackedPost(data.state, "pickem_announcement", match.id);
  const draftPost = getTrackedPost(data.state, "pickem_gfx_draft", match.id);
  const existingGfx = announcement?.pickem_gfx || draftPost?.pickem_gfx || {};
  const archivedGfx = gfx
    ? await archivePickemGfxDraft(match, gfx, altInput || existingGfx.alt_text || null)
    : null;

  if (!announcement?.message_id) {
    if (altInput && !gfx && !existingGfx.url) {
      await interaction.editReply("Add a `gfx` before setting image alt text.");
      return;
    }

    const nextGfx = {
      ...mergePickemGfxMetadata(existingGfx, {
        creditUserId: credit?.id,
        altText: altInput
      }),
      ...(archivedGfx ? {
        ...archivedGfx,
        description: altInput || archivedGfx.description || existingGfx.description || null,
        uploaded_by_user_id: interaction.user.id
      } : {})
    };
    upsertStatePost({
      kind: "pickem_gfx_draft",
      match_id: match.id,
      pickem_gfx: nextGfx
    }, ["kind", "match_id"]);
    await flushDataStore();
    await interaction.editReply(
      `Saved the pick'em graphic metadata for **${match.reference_id || match.id}**. It will be attached when the scheduled pick'em is posted.`
    );
    return;
  }

  const existingMessage = await fetchTrackedMessage(announcement, "pick'em announcement");
  const existingAttachments = [...(existingMessage.attachments?.values?.() || [])];

  if (altInput && !gfx && existingAttachments.length === 0) {
    await interaction.editReply("Add a `gfx` before setting image alt text.");
    return;
  }

  const nextGfx = {
    ...mergePickemGfxMetadata(existingGfx, {
      creditUserId: credit?.id,
      altText: altInput
    }),
    ...(archivedGfx ? {
      ...archivedGfx,
      description: altInput || archivedGfx.description || existingGfx.description || null,
      uploaded_by_user_id: interaction.user.id
    } : {})
  };
  const renderData = dataWithPickemGfx(data, match.id, nextGfx);
  const payloadOptions = {
    allowedMentions: { parse: ["everyone"] }
  };

  if (gfx) {
    payloadOptions.attachments = [];
    payloadOptions.files = [await resolvePickemGfxFile(archivedGfx)];
  } else if (altInput) {
    const targetAttachmentId = existingGfx.attachment_id || existingAttachments[0]?.id;
    payloadOptions.attachments = existingAttachments.map((attachment) => ({
      id: attachment.id,
      filename: attachment.name,
      description:
        attachment.id === targetAttachmentId ? nextGfx.alt_text : attachment.description
    }));
  }

  const payload = createPayload(renderPickemAnnouncement(renderData, match), payloadOptions);
  let edited;

  if (announcement.webhook_kind) {
    edited = await editWebhookMessage(
      announcement.webhook_kind,
      announcement.message_id,
      payload
    );
  } else {
    if (!announcement.channel_id) {
      throw new Error("The tracked pick'em announcement is missing its channel ID.");
    }

    edited = await editBotChannelMessage(
      announcement.channel_id,
      announcement.message_id,
      payload
    );
  }

  const storedAttachment = edited.attachments?.first?.() || null;
  upsertStatePost(
    {
      ...announcement,
      pickem_gfx: {
        ...nextGfx,
        attachment_id: storedAttachment?.id || null,
        url: nextGfx.url || existingGfx.url || null,
        archive_url: nextGfx.archive_url || existingGfx.archive_url || nextGfx.url || null,
        filename: nextGfx.filename || existingGfx.filename || gfx?.name || null,
        description: storedAttachment?.description || nextGfx.alt_text || null,
        uploaded_by_user_id: gfx
          ? interaction.user.id
          : existingGfx.uploaded_by_user_id || null
      }
    },
    ["kind", "match_id"]
  );
  await flushDataStore();

  await interaction.editReply(
    `Updated the pick'em metadata for **${match.reference_id || match.id}**. Omitted fields and the poll were not changed.`
  );
}

function currentSeasonMatchIds(data) {
  return new Set(
    data.matches
      .filter((match) => match.season_id === data.season.id)
      .map((match) => match.id)
  );
}

function currentSeasonNativePickemPollCount(data, matchIds = currentSeasonMatchIds(data)) {
  return data.state.posts.filter(
    (post) =>
      post.kind === "pickem_poll" &&
      post.message_id &&
      post.match_id &&
      matchIds.has(post.match_id)
  ).length;
}

function replaceMatchVodLabels(content) {
  return String(content || "").replace(
    /\[League VOD\](\(<[^>\n]+>\)|\([^\n)]*\))/g,
    "[Match VOD]$1"
  );
}

function isUnknownDiscordMessageError(error) {
  return Number(error?.code) === 10008 ||
    String(error?.message || error || "").toLowerCase().includes("unknown message");
}

function emojiForHistoricalTeamName(guildEmojis, teamName) {
  const expectedName = normaliseId(teamName);
  const emoji = (guildEmojis || []).find(
    (candidate) => normaliseId(candidate?.name) === expectedName
  );

  return emoji ? canonicalGuildEmoji(emoji) : null;
}

function historicalBrandingFromFirstPostMatchRebrand(match, team, transactions, guildEmojis) {
  const completedAt = Date.parse(match?.completed_at || match?.updated_at || "");

  if (!Number.isFinite(completedAt) || !team?.id) {
    return null;
  }

  const rebrand = (transactions || [])
    .filter(
      (transaction) =>
        transaction.team_id === team.id &&
        transaction.type === "team_update" &&
        transaction.previous_name &&
        transaction.next_name &&
        transaction.previous_name !== transaction.next_name &&
        Date.parse(transaction.effective_at || transaction.created_at || "") > completedAt
    )
    .sort(
      (left, right) =>
        Date.parse(left.effective_at || left.created_at || 0) -
        Date.parse(right.effective_at || right.created_at || 0)
    )[0];

  if (!rebrand?.previous_icon_url) {
    return null;
  }

  const emoji = rebrand.previous_emoji || emojiForHistoricalTeamName(
    guildEmojis,
    rebrand.previous_name
  );

  if (!emoji) {
    return null;
  }

  return {
    id: team.id,
    name: rebrand.previous_name,
    emoji,
    icon_url: rebrand.previous_icon_url
  };
}

function completedMatchBrandingRepairPlan(data, guildEmojis = []) {
  const repairs = [];
  const unresolved = [];

  for (const match of data.matches) {
    if (match.status !== "completed") {
      continue;
    }

    const teamBranding = { ...(match.team_branding || {}) };
    let changed = false;

    for (const [side, teamId] of [["team_a", match.team_a_id], ["team_b", match.team_b_id]]) {
      if (teamBranding[side] || !teamId) {
        continue;
      }

      const team = getTeamById(data, teamId);
      const historical = historicalBrandingFromFirstPostMatchRebrand(
        match,
        team,
        data.transactions,
        guildEmojis
      );

      if (historical) {
        teamBranding[side] = historical;
        changed = true;
      } else if (team) {
        const hasPostMatchRebrand = data.transactions.some(
          (transaction) =>
            transaction.team_id === team.id &&
            transaction.type === "team_update" &&
            transaction.previous_name &&
            transaction.next_name &&
            transaction.previous_name !== transaction.next_name &&
            Date.parse(transaction.effective_at || transaction.created_at || "") >
              Date.parse(match.completed_at || match.updated_at || "")
        );

        if (hasPostMatchRebrand) {
          unresolved.push({ matchId: match.id, teamId });
        } else {
          teamBranding[side] = {
            id: team.id,
            name: team.name || null,
            emoji: team.emoji || "",
            icon_url: team.icon_url || team.logo_url || team.thumbnail_url || null
          };
          changed = true;
        }
      }
    }

    if (changed) {
      repairs.push({ matchId: match.id, team_branding: teamBranding });
    }
  }

  return { repairs, unresolved };
}

async function guildEmojiValues(guild) {
  if (!guild?.emojis) {
    return [];
  }

  try {
    const emojis = guild.emojis.fetch ? await guild.emojis.fetch() : guild.emojis.cache;
    return [...(emojis?.values?.() || [])];
  } catch (error) {
    console.warn("Could not fetch guild emojis for historical branding repair.");
    console.warn(error);
    return [...(guild.emojis.cache?.values?.() || [])];
  }
}

async function repairHistoricalCompletedMatchBranding(guild) {
  const plan = completedMatchBrandingRepairPlan(loadData(), await guildEmojiValues(guild));

  for (const repair of plan.repairs) {
    updateMatch(repair.matchId, { team_branding: repair.team_branding });
  }

  if (plan.repairs.length > 0) {
    await flushDataStore();
  }

  return plan;
}

function isCompletedHistoricalProjectionPost(data, post) {
  if (!post?.match_id || !TEAM_EMOJI_REFRESH_POST_KINDS.has(post.kind)) {
    return false;
  }

  return data.matches.some(
    (match) => match.id === post.match_id && match.status === "completed"
  );
}

async function updateHistoricalResultVodLabels() {
  const channel = await fetchBotChannel("results");
  const webhook = getWebhookClient("results");
  const outcome = { scanned: 0, matched: 0, updated: 0, failures: [] };
  let before = null;

  while (true) {
    const messages = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });
    const batch = [...messages.values()];

    if (batch.length === 0) {
      break;
    }

    for (const message of batch) {
      outcome.scanned += 1;
      const isManagedWebhook = Boolean(
        message.webhookId && String(message.webhookId) === String(webhook.id)
      );
      const isManagedBotMessage = Boolean(
        !message.webhookId && String(message.author?.id || "") === String(activeClient?.user?.id || "")
      );

      if (!isManagedWebhook && !isManagedBotMessage) {
        continue;
      }

      const content = String(message.content || "");
      const nextContent = replaceMatchVodLabels(content);

      if (nextContent === content) {
        continue;
      }

      outcome.matched += 1;
      try {
        if (message.webhookId) {
          await editWebhookMessage(
            "results",
            message.id,
            createPayload(nextContent, { allowedMentions: { parse: [] } })
          );
        } else {
          await message.edit(createPayload(nextContent, { allowedMentions: { parse: [] } }));
        }
        outcome.updated += 1;
      } catch (error) {
        outcome.failures.push({
          messageId: message.id,
          code: Number(error?.code) || null,
          stale: isUnknownDiscordMessageError(error),
          message: error.message
        });
      }
    }

    if (batch.length < 100) {
      break;
    }
    before = batch[batch.length - 1].id;
  }

  return outcome;
}

async function runLeagueMessageFormatMigration() {
  const state = loadState();
  const appliedMigrations = Array.isArray(state.applied_operational_migrations)
    ? state.applied_operational_migrations
    : [];

  if (appliedMigrations.includes(LEAGUE_MESSAGE_FORMAT_MIGRATION_ID)) {
    return { applied: false, skipped: true, failures: [] };
  }

  const tracked = await refreshTrackedMessages(
    (post) => LEAGUE_MESSAGE_FORMAT_POST_KINDS.has(post.kind)
  );
  const historicalResults = await updateHistoricalResultVodLabels();
  const stale = [
    ...tracked.failures.filter((failure) => failure.stale),
    ...historicalResults.failures
      .filter((failure) => failure.stale)
      .map((failure) => ({ kind: "result_history", ...failure }))
  ];
  const failures = [
    ...tracked.failures.filter((failure) => !failure.stale),
    ...historicalResults.failures
      .filter((failure) => !failure.stale)
      .map((failure) => ({ kind: "result_history", ...failure }))
  ];

  if (failures.length > 0) {
    return {
      applied: false,
      skipped: false,
      failures,
      tracked,
      historicalResults
    };
  }

  saveState({
    ...loadState(),
    applied_operational_migrations: [
      ...new Set([
        ...(loadState().applied_operational_migrations || []),
        LEAGUE_MESSAGE_FORMAT_MIGRATION_ID
      ])
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: LEAGUE_MESSAGE_FORMAT_MIGRATION_ID,
    tracked_messages_matched: tracked.matched,
    tracked_messages_updated: tracked.updated,
    stale_tracked_messages: stale.length,
    historical_results_scanned: historicalResults.scanned,
    historical_results_updated: historicalResults.updated
  });
  await flushDataStore();

  return {
    applied: true,
    skipped: false,
    failures: [],
    stale,
    tracked,
    historicalResults
  };
}

async function runSeasonFourPlayoffRoundOneCommencement(guild) {
  const data = loadData();
  const appliedMigrations = Array.isArray(data.state.applied_operational_migrations)
    ? data.state.applied_operational_migrations
    : [];

  if (
    data.season.id !== "s4" ||
    appliedMigrations.includes(SEASON_FOUR_PLAYOFF_ROUND_ONE_COMMENCE_MIGRATION_ID)
  ) {
    return { applied: false, skipped: true };
  }

  await importSeasonFourPlayoffRound(1);
  const matches = getRoundMatches("playoffs", 1);

  if (matches.length !== 4) {
    throw new Error(
      `Season IV Playoff Round I commencement expected 4 bracket entries, found ${matches.length}.`
    );
  }

  const matchupResult = await commenceRoundImmediately(matches);
  const sheetsWarning = await syncQualifierSheetMatchesWarning(matches, {
    includeSchedule: true
  });

  if (sheetsWarning) {
    throw new Error(sheetsWarning.trim());
  }

  const rosterLockResult = await refreshRosterLocksFromSpreadsheet({ guild }, loadData());
  for (const warning of rosterLockResult.warnings) {
    console.warn(`Playoff commencement roster lock reconciliation: ${warning}`);
  }

  await upsertTrackedBotPost({
    kind: "season_four_playoff_round_one_announcement",
    uniqueKeys: ["kind", "season_id", "stage_type", "round_number"],
    channelKind: "announcements",
    content: renderSeasonFourPlayoffRoundOneAnnouncement(),
    allowedMentions: { parse: ["everyone", "users"] },
    extra: {
      season_id: "s4",
      stage_type: "playoffs",
      round_number: 1
    }
  });
  await flushDataStore();

  const finalData = loadData();
  const publishedMatches = matches.filter((match) =>
    getTrackedPost(finalData.state, "matchup", match.id)?.message_id
  );

  if (
    !isRoundCommenced(finalData.state, matches[0]) ||
    publishedMatches.length !== matches.length ||
    !hasTrackedRoundScaffold(finalData.state, matches[0]) ||
    finalData.state.transactions_open !== true
  ) {
    throw new Error(
      "Season IV Playoff Round I did not reach a fully published, claimable, transaction-open state."
    );
  }

  saveState({
    ...finalData.state,
    applied_operational_migrations: [
      ...new Set([
        ...(finalData.state.applied_operational_migrations || []),
        SEASON_FOUR_PLAYOFF_ROUND_ONE_COMMENCE_MIGRATION_ID
      ])
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SEASON_FOUR_PLAYOFF_ROUND_ONE_COMMENCE_MIGRATION_ID,
    match_ids: matches.map((match) => match.id),
    matchup_result: matchupResult,
    roster_locks_reconciled: rosterLockResult.locked
  });
  await flushDataStore();

  return {
    applied: true,
    skipped: false,
    matches: matches.length,
    rosterLocks: rosterLockResult.locked,
    matchupResult
  };
}

async function runSeasonFourPlayoffRoundTwoMatchupRelease() {
  const data = loadData();
  const appliedMigrations = Array.isArray(data.state.applied_operational_migrations)
    ? data.state.applied_operational_migrations
    : [];

  if (
    data.season.id !== "s4" ||
    appliedMigrations.includes(SEASON_FOUR_PLAYOFF_ROUND_TWO_MATCHUP_RELEASE_MIGRATION_ID)
  ) {
    return { applied: false, skipped: true };
  }

  retireAutomatedPlayoffPublicationJobs();
  const matches = await importSeasonFourPlayoffRound(2);

  if (matches.length !== 3) {
    throw new Error(
      `Season IV Playoff Round II matchup release expected 3 matches, found ${matches.length}.`
    );
  }

  markSeasonStageFromMatch(matches[0]);
  markRoundCommenced(matches[0]);
  await retireLegacyRoundPublicationJobs(matches[0]);
  await flushDataStore();

  // Replace the prior block with one #league-matchups-only round header at
  // the top. No other operational channel receives another header.
  await rebuildRoundMatchupBlock(matches, { throttleMs: 0 });

  for (const match of matches) {
    await refreshPickemSchedule(match.id);
  }
  scheduleReleasedPickems(new Date());
  const sheetsWarning = await syncQualifierSheetMatchesWarning(matches, {
    includeSchedule: true
  });

  if (sheetsWarning) {
    throw new Error(sheetsWarning.trim());
  }

  const finalData = loadData();
  const publishedMatches = matches.filter((match) =>
    getTrackedPost(finalData.state, "matchup", match.id)?.message_id
  );

  if (publishedMatches.length !== matches.length) {
    throw new Error(
      `Season IV Playoff Round II published ${publishedMatches.length}/${matches.length} matchup cards.`
    );
  }

  saveState({
    ...finalData.state,
    applied_operational_migrations: [
      ...new Set([
        ...(finalData.state.applied_operational_migrations || []),
        SEASON_FOUR_PLAYOFF_ROUND_TWO_MATCHUP_RELEASE_MIGRATION_ID
      ])
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SEASON_FOUR_PLAYOFF_ROUND_TWO_MATCHUP_RELEASE_MIGRATION_ID,
    match_ids: matches.map((match) => match.id),
    matchup_header_published: true,
    operational_headers_published: false,
    pickem_schedules_refreshed: true,
    matchup_throttle_ms: 0
  });
  await flushDataStore();

  return {
    applied: true,
    skipped: false,
    matches: matches.length
  };
}

async function runSeasonFourPlayoffRoundThreePickemRepost(now = new Date()) {
  const data = loadData();
  const appliedMigrations = data.state.applied_operational_migrations || [];

  if (
    data.season.id !== "s4" ||
    appliedMigrations.includes(
      SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_REPOST_MIGRATION_ID
    )
  ) {
    return { applied: false, skipped: true };
  }

  const match = data.matches.find(
    (candidate) => candidate.id === SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_MATCH_ID
  );
  const header = getTrackedPost(
    data.state,
    (post) =>
      post.kind === "round_header" &&
      post.season_id === "s4" &&
      post.stage_type === "playoffs" &&
      Number(post.round_number) === 3 &&
      post.webhook_kind === "pickems"
  );

  if (!match || !header?.message_id) {
    throw new Error("Cannot repair the Round III Pick'em without its match and channel header.");
  }

  const channel = await fetchBotChannel("pickems");
  const headerMessage = await channel.messages.fetch(header.message_id);
  const releaseAt = new Date(
    Number(headerMessage.createdTimestamp) + PICKEM_POST_GAP_MS
  );

  if (!Number.isFinite(releaseAt.getTime())) {
    throw new Error("The Round III Pick'em header has no valid creation time.");
  }

  for (const messageId of SEASON_FOUR_PLAYOFF_ROUND_THREE_OLD_PICKEM_MESSAGE_IDS) {
    try {
      await channel.messages.delete(messageId);
    } catch (error) {
      if (!isUnknownDiscordResource(error)) {
        throw error;
      }
    }
  }

  mutateState((state) => {
    const pickemVotes = { ...(state.pickem_votes || {}) };
    const existingVotes = pickemVotes[match.id];

    if (
      existingVotes?.poll_message_id &&
      SEASON_FOUR_PLAYOFF_ROUND_THREE_OLD_PICKEM_MESSAGE_IDS.has(
        String(existingVotes.poll_message_id)
      )
    ) {
      delete pickemVotes[match.id];
    }

    return {
      ...state,
      posts: (state.posts || []).filter(
        (post) =>
          post.match_id !== match.id ||
          !SEASON_FOUR_PLAYOFF_ROUND_THREE_OLD_PICKEM_MESSAGE_IDS.has(
            String(post.message_id || "")
          )
      ),
      pending_pickems: (state.pending_pickems || []).filter(
        (entry) => entry.match_id !== match.id
      ),
      pickem_votes: pickemVotes
    };
  });
  await flushDataStore();

  const immediate = releaseAt.getTime() <= now.getTime();

  if (immediate) {
    await postPickemBundle({ match_id: match.id });
  } else {
    mutateState((state) => ({
      ...state,
      pending_pickems: [
        ...(state.pending_pickems || []),
        {
          match_id: match.id,
          scheduled_at: releaseAt.toISOString(),
          created_at: now.toISOString()
        }
      ]
    }));
  }

  saveState({
    ...loadState(),
    applied_operational_migrations: [
      ...new Set([
        ...(loadState().applied_operational_migrations || []),
        SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_REPOST_MIGRATION_ID
      ])
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SEASON_FOUR_PLAYOFF_ROUND_THREE_PICKEM_REPOST_MIGRATION_ID,
    match_id: match.id,
    header_message_id: header.message_id,
    release_at: releaseAt.toISOString(),
    posted_immediately: immediate,
    deleted_message_ids: [
      ...SEASON_FOUR_PLAYOFF_ROUND_THREE_OLD_PICKEM_MESSAGE_IDS
    ]
  });
  await flushDataStore();

  return {
    applied: true,
    skipped: false,
    immediate,
    releaseAt: releaseAt.toISOString()
  };
}

function currentSampleblueTeam(data) {
  const record = activeSeasonTeamRecords(data, data.season.id).find(
    ({ team }) => normaliseId(team?.name) === "sampleblue"
  );

  if (!record?.team) {
    throw new Error("No active current-season team named Sampleblue was found.");
  }

  return record.team;
}

function sampleblueBrandingEmojiRepairPlan(data, teamId, emojiText) {
  const repairs = [];

  for (const match of data.matches) {
    if (match.season_id !== data.season.id || !match.team_branding) {
      continue;
    }

    const teamBranding = { ...match.team_branding };
    let changed = false;

    for (const side of ["team_a", "team_b"]) {
      const snapshot = teamBranding[side];

      if (
        snapshot?.id !== teamId ||
        normaliseId(snapshot.name) !== "sampleblue" ||
        snapshot.emoji === emojiText
      ) {
        continue;
      }

      teamBranding[side] = { ...snapshot, emoji: emojiText };
      changed = true;
    }

    if (changed) {
      repairs.push({ matchId: match.id, team_branding: teamBranding });
    }
  }

  return repairs;
}

function isSampleblueCustomUpdatePost(data, post, teamId) {
  if (!post?.match_id || !TEAM_EMOJI_REFRESH_POST_KINDS.has(post.kind)) {
    return false;
  }

  return data.matches.some(
    (match) =>
      match.id === post.match_id &&
      match.season_id === data.season.id &&
      (match.team_a_id === teamId || match.team_b_id === teamId)
  );
}

function replaceSampleblueEmojiPlaceholders(content, emojiText) {
  const replacement = String(emojiText || "").trim();

  if (!/^<a?:sampleblue:\d+>$/i.test(replacement)) {
    throw new Error("Sampleblue replacement must be a canonical server emoji mention.");
  }

  return String(content || "").replace(
    /<a?:sampleblue:\d+>|\\?:sampleblue:/gi,
    replacement
  );
}

function sampleblueMessageRepairPayload(message, emojiText) {
  const replace = (value) => {
    if (typeof value === "string") return replaceSampleblueEmojiPlaceholders(value, emojiText);
    if (Array.isArray(value)) return value.map(replace);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)]));
    return value;
  };
  const payload = {};
  for (const key of ["content", "embeds", "components"]) {
    const original = key === "content" ? String(message.content || "")
      : (message[key] || []).map((item) => item.toJSON ? item.toJSON() : item);
    const updated = replace(original);
    if (JSON.stringify(original) !== JSON.stringify(updated)) payload[key] = updated;
  }
  return Object.keys(payload).length ? { ...payload, allowedMentions: { parse: [] } } : null;
}

async function repairLegacySampleblueMessages(emojiText, options = {}) {
  const client = options.client || activeClient;

  if (!client?.user?.id) {
    throw new Error("Discord client is not ready.");
  }

  const outcome = {
    channels: 0,
    scanned: 0,
    matched: 0,
    updated: 0,
    failures: []
  };
  const visitedChannelIds = new Set();

  for (const kind of CUSTOM_UPDATE_SAMPLEBLUE_CHANNEL_KINDS) {
    const channelId = channelIdForKind(kind);

    if (!channelId || visitedChannelIds.has(channelId)) {
      continue;
    }

    visitedChannelIds.add(channelId);
    let channel;

    try {
      channel = await fetchBotChannel(kind, client);
    } catch (error) {
      outcome.failures.push({ kind, messageId: null, message: error.message });
      continue;
    }

    outcome.channels += 1;
    const webhook = config.webhooks[kind] ? getWebhookClient(kind) : null;
    let before = null;

    while (true) {
      let messages;

      try {
        messages = await channel.messages.fetch({
          limit: 100,
          ...(before ? { before } : {})
        });
      } catch (error) {
        outcome.failures.push({ kind, messageId: null, message: error.message });
        break;
      }

      const batch = [...messages.values()];

      if (batch.length === 0) {
        break;
      }

      for (const message of batch) {
        outcome.scanned += 1;
        const isManagedWebhook = Boolean(
          message.webhookId && webhook && String(message.webhookId) === String(webhook.id)
        );
        const isManagedBotMessage = Boolean(
          !message.webhookId && String(message.author?.id || "") === String(client.user.id)
        );

        if (!isManagedWebhook && !isManagedBotMessage) {
          continue;
        }

        const payload = sampleblueMessageRepairPayload(message, emojiText);
        if (!payload) {
          continue;
        }

        outcome.matched += 1;

        try {
          if (isManagedWebhook) {
            await editWebhookMessage(kind, message.id, payload);
          } else {
            await message.edit(payload);
          }

          outcome.updated += 1;
        } catch (error) {
          outcome.failures.push({ kind, messageId: message.id, message: error.message });
        }
      }

      if (batch.length < 100) {
        break;
      }

      before = batch[batch.length - 1].id;
    }
  }

  return outcome;
}

async function runSampleblueLegacyEmojiRepairMigration(guild, client) {
  const state = loadState();
  const appliedMigrations = Array.isArray(state.applied_operational_migrations)
    ? state.applied_operational_migrations
    : [];

  if (appliedMigrations.includes(SAMPLEBLUE_LEGACY_EMOJI_REPAIR_MIGRATION_ID)) {
    return { applied: false, skipped: true, failures: [] };
  }

  const emojiText = canonicalGuildEmoji(await resolveCurrentSampleblueEmoji(guild));
  const outcome = await repairLegacySampleblueMessages(emojiText, { client });

  if (outcome.failures.length > 0) {
    return { ...outcome, applied: false, skipped: false, emojiText };
  }

  saveState({
    ...loadState(),
    applied_operational_migrations: [
      ...appliedMigrations,
      SAMPLEBLUE_LEGACY_EMOJI_REPAIR_MIGRATION_ID
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SAMPLEBLUE_LEGACY_EMOJI_REPAIR_MIGRATION_ID,
    emoji: emojiText,
    channels_scanned: outcome.channels,
    messages_scanned: outcome.scanned,
    messages_updated: outcome.updated
  });
  await flushDataStore();

  return { ...outcome, applied: true, skipped: false, emojiText };
}

async function runSamplecityDemoClub14ResultBuilderRepairMigration() {
  const state = loadState();
  const appliedMigrations = Array.isArray(state.applied_operational_migrations)
    ? state.applied_operational_migrations
    : [];
  if (appliedMigrations.includes(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_REPAIR_MIGRATION_ID)) {
    return { applied: false, skipped: true };
  }

  const data = loadData();
  const result = getResultForMatch(data, SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
  if (!result) {
    throw new Error("The Samplecity vs DemoClub14 result is unavailable for result-builder repair.");
  }

  upsertResult(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID, {
    submitted_by_display: "exampleoperator"
  });
  await upsertResultPost(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
  let missingHistoricalLink = false;
  try {
    await updateReleasedMatchLink(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
  } catch (error) {
    if (Number(error?.code) !== 10008 && !String(error?.message || "").includes("Unknown Message")) {
      throw error;
    }
    missingHistoricalLink = true;
    updateResultBuilder(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID, {
      match_link_released: false,
      match_link_message_id: null
    });
  }
  const builder = resultBuilderForMatch(loadState(), SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
  if (builder) {
    await disableResultBuilderScoreControls(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID, builder);
    if (builder.last_message_id) {
      const channel = await resultBuilderChannel(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
      await channel.messages.edit(builder.last_message_id, { components: [] }).catch((error) => {
        if (Number(error?.code) !== 10008) throw error;
      });
    }
    await cleanupResultBuilderPermissions(SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID);
  }

  saveState({
    ...loadState(),
    applied_operational_migrations: [
      ...new Set([
        ...(loadState().applied_operational_migrations || []),
        SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_REPAIR_MIGRATION_ID
      ])
    ]
  });
  queueDataStoreAuditEvent("operational_migration.applied", null, {
    migration_id: SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_REPAIR_MIGRATION_ID,
    match_id: SAMPLECITY_DEMOCLUB14_RESULT_BUILDER_MATCH_ID,
    submitted_by_display: "exampleoperator",
    missing_historical_link: missingHistoricalLink
  });
  await flushDataStore();
  return { applied: true, skipped: false };
}

async function resolveCurrentSampleblueEmoji(guild) {
  if (!guild?.emojis) {
    throw new Error("This command must be used inside the AVL Discord server.");
  }

  const fetched = await guild.emojis.fetch();
  const emoji = selectGuildEmoji([...fetched.values()], "sampleblue");

  if (emoji.available === false) {
    throw new Error("The current Sampleblue server emoji is unavailable.");
  }

  return emoji;
}

async function handleCustomUpdate(interaction) {
  if (!isCouncilOrAdmin(interaction)) {
    await interaction.reply({
      content: "Only Council can run `/customupdate`.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const team = currentSampleblueTeam(data);
  const emojiText = canonicalGuildEmoji(
    await resolveCurrentSampleblueEmoji(interaction.guild)
  );
  const brandingRepairs = sampleblueBrandingEmojiRepairPlan(
    data,
    team.id,
    emojiText
  );

  upsertTeam(team.id, { emoji: emojiText });

  for (const repair of brandingRepairs) {
    updateMatch(repair.matchId, { team_branding: repair.team_branding });
  }

  await flushDataStore();

  const latestData = loadData();
  const refreshed = await refreshTrackedMessages((post) =>
    isSampleblueCustomUpdatePost(latestData, post, team.id)
  );
  const legacyRepair = await repairLegacySampleblueMessages(emojiText, {
    client: interaction.client
  });
  const affectedMatchIds = currentSeasonMatchIdsForTeam(latestData, team.id);
  const nativePollCount = currentSeasonNativePickemPollCount(
    latestData,
    affectedMatchIds
  );
  const lines = [
    `Sampleblue emoji synchronized to ${emojiText}.`,
    `Completed Sampleblue branding snapshots updated: ${brandingRepairs.length}.`,
    `Tracked Sampleblue posts updated across matchups, results, pick'ems, updates, reminders, reschedules, VODs, and stats: ${refreshed.updated}/${refreshed.matched}.`,
    `Legacy Sampleblue placeholders repaired in ${legacyRepair.channels} channel${legacyRepair.channels === 1 ? "" : "s"}: ${legacyRepair.updated}/${legacyRepair.matched} (${legacyRepair.scanned} messages scanned).`
  ];

  if (nativePollCount > 0) {
    lines.push(
      `Preserved ${nativePollCount} native pick'em poll${nativePollCount === 1 ? "" : "s"}; Discord does not allow poll-option emoji edits. Future polls use ${emojiText}.`
    );
  }

  const failures = [...refreshed.failures, ...legacyRepair.failures];

  if (failures.length > 0) {
    lines.push(
      "",
      "Failures:",
      ...failures.map(
        (failure) => `- ${failure.kind} (${failure.matchId || failure.messageId || "channel scan"}): ${failure.message}`
      )
    );
  }

  await interaction.editReply(lines.join("\n"));
}

async function handleReschedule(interaction) {
  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);
  const leadershipContext = leadershipContextForUser(
    data,
    currentSeasonId(data),
    interaction.user.id
  );
  const senderTeamId = [match.team_a_id, match.team_b_id].includes(
    leadershipContext?.team?.id
  )
    ? leadershipContext.team.id
    : null;

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds cannot be rescheduled.");
    return;
  }

  if (!match.team_a_id || !match.team_b_id) {
    await interaction.editReply("This playoff match is still waiting for an earlier result before it can be rescheduled.");
    return;
  }

  if (match.status === "completed") {
    await interaction.editReply("Completed matches cannot be rescheduled.");
    return;
  }

  const preparingSilently = silentlyPreparingRound(data.state, match, interaction);

  if (!isRoundCommenced(data.state, match) && !preparingSilently) {
    await interaction.editReply("This round has not been commenced yet. Only Council can prepare its schedule.");
    return;
  }

  if (isRescheduleCutoffReached(match.start_timestamp)) {
    await interaction.editReply(
      "A reschedule request cannot be created at or after the one-hour cutoff before the match."
    );
    return;
  }

  if (!senderTeamId && !isCouncilOrAdmin(interaction)) {
    await interaction.editReply("Only a listed captain, listed vice captain, or Council member from the match can request a reschedule.");
    return;
  }

  const isCouncilRequester = isCouncilOrAdmin(interaction);
  const requesterTeamId = senderTeamId || match.team_a_id;
  const opposingTeamId = getOpposingTeamId(match, requesterTeamId);
  const requesterRoleLabel = isCouncilRequester
    ? "Council"
    : getCaptainRoleForTeamUser(data, requesterTeamId, interaction.user.id);
  const newTimestamp = parseBrisbaneTimestamp(
    interaction.options.getString("date", true),
    interaction.options.getString("time", true)
  );
  const deadlineTimestamp = ensureRescheduleDeadline(match);
  const timeError = rescheduleTimeError(
    newTimestamp,
    Math.floor(Date.now() / 1000),
    deadlineTimestamp
  );

  if (timeError) {
    await interaction.editReply(timeError);
    return;
  }

  if (preparingSilently) {
    updateMatch(match.id, {
      start_timestamp: newTimestamp,
      status: "scheduled",
      ...(isSeasonFourQualifierMatch(match)
        ? {
            [QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]: newTimestamp,
            [QUALIFIER_SCHEDULE_RESCHEDULED_FIELD]: true
          }
        : {}),
      ...(isSeasonFourPlayoffMatch(match)
        ? {
            [PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]: newTimestamp,
            [PLAYOFF_SCHEDULE_RESCHEDULED_FIELD]: true
          }
        : {})
    });
    const sheetsWarning = await syncQualifierSheetMatchWarning(match.id, {
      includeSchedule: true
    });
    await interaction.editReply(
      `Saved the schedule for ${match.reference_id}. No public reschedule request was sent because the round has not commenced.${sheetsWarning}`
    );
    return;
  }

  const pendingRequest = findPendingRescheduleRequest(data, match.id);

  if (pendingRequest) {
    await interaction.editReply(
      `There is already a pending reschedule request for ${match.reference_id}. It must be accepted, denied, or revoked before another request can be submitted.`
    );
    return;
  }

  const requestId = `resched_${match.id}_${Date.now()}`;
  const opposingTeam = getTeamById(data, opposingTeamId);
  const deliveryRequestedAt = new Date().toISOString();
  const request = upsertRescheduleRequest(requestId, {
    match_id: match.id,
    requester_user_id: interaction.user.id,
    requester_team_id: requesterTeamId,
    requester_role_label: requesterRoleLabel,
    opposing_team_id: opposingTeamId,
    opposing_team_name: opposingTeam?.name || "Opposing Team",
    old_timestamp: match.start_timestamp || null,
    new_timestamp: newTimestamp,
    deadline_timestamp: deadlineTimestamp,
    status: "pending",
    created_at: deliveryRequestedAt,
    delivery_status: "pending",
    delivery_requested_at: deliveryRequestedAt
  });
  await flushDataStore();

  for (const schedule of [
    () => scheduleReschedulePublishJob(request),
    () => scheduleRescheduleExpiryJob(request)
  ]) {
    try {
      await schedule();
    } catch (error) {
      console.error(`Could not immediately schedule reschedule request ${request.id}; reconciliation will retry.`);
      console.error(error);
    }
  }

  await interaction.editReply(`Confirmed - queued the reschedule request for ${match.reference_id}.`);
}

async function handleForceSched(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can force schedule matches.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const { data, match } = await getMatchFromInteraction(interaction);

  if (isByeMatch(match)) {
    await interaction.editReply("Bye rounds cannot be force scheduled because they do not have a playable matchup.");
    return;
  }

  if (!match.team_a_id || !match.team_b_id) {
    await interaction.editReply("This playoff match is still waiting for an earlier result before it can be force scheduled.");
    return;
  }

  if (match.status === "completed" || getResultForMatch(data, match.id)) {
    await interaction.editReply("Completed matches cannot be force scheduled without first removing or repairing the submitted result.");
    return;
  }

  const preparingSilently = silentlyPreparingRound(data.state, match, interaction);

  const newTimestamp = parseBrisbaneTimestamp(
    interaction.options.getString("date", true),
    interaction.options.getString("time", true)
  );
  const assignmentsBefore = loadData().assignments.filter((assignment) => assignment.match_id === match.id);
  const removalLines = removedAssignmentLines(loadData(), assignmentsBefore);

  clearAllAssignmentsForMatch(match.id);
  resetRemindersForRescheduledMatch(match.id, newTimestamp);
  updateMatch(match.id, {
    start_timestamp: newTimestamp,
    status: "scheduled",
    ...(isSeasonFourQualifierMatch(match)
      ? {
          [QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]: newTimestamp,
          [QUALIFIER_SCHEDULE_RESCHEDULED_FIELD]: true
        }
      : {}),
    ...(isSeasonFourPlayoffMatch(match)
      ? {
          [PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]: newTimestamp,
          [PLAYOFF_SCHEDULE_RESCHEDULED_FIELD]: true
        }
      : {})
  });
  await cancelPendingRescheduleRequestsForMatch(
    match.id,
    interaction.user.id,
    "Match was force scheduled by Council."
  );

  const sheetsWarning = await syncQualifierSheetMatchWarning(match.id, {
    includeSchedule: true
  });

  if (preparingSilently) {
    await interaction.editReply(
      `Saved the schedule for ${match.reference_id}. No public matchup or update was sent because the round has not commenced.${sheetsWarning}`
    );
    return;
  }

  await upsertMatchupPost(match.id);
  await refreshPickemSchedule(match.id);
  const updateDelivery = await postUpdate(
    match.id,
    ["Match has been rescheduled to a new time", ...removalLines],
    rescheduleRemovalNoteLines(removalLines)
  );

  await interaction.editReply(
    `${confirmedUpdateReply(
      `force scheduled ${match.reference_id} to <t:${newTimestamp}:F>`,
      updateDelivery
    )}${sheetsWarning}`
  );
}

function personIdForTeamSlot(team, slot, seasonId = null) {
  const teamToken = String(team.id || team.name || "team")
    .replace(/^team_/, "")
    .replace(/[^a-zA-Z0-9_]+/g, "_")
    .toLowerCase();

  return `p_${seasonId ? `${seasonId}_` : ""}${teamToken}_${slot}`;
}

function resolveSetCaptainsTeam(interaction, data) {
  return resolveTeamOption(interaction, data);
}

function newRecordId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${randomUUID().slice(0, 8)}`;
}

function currentSeasonId(data) {
  const seasonId = String(data.season.id || "").trim();

  if (!seasonId) {
    throw new Error("The current season does not have an ID.");
  }

  return seasonId;
}

function currentSeasonPhase(data) {
  return seasonPhaseFromStatus(data.season?.status);
}

function markSeasonStageFromMatch(match) {
  const status = seasonStatusForMatch(match);

  if (!status) {
    return;
  }

  reconcileSeasonLifecycleState({ status });
}

function reconcileSeasonLifecycleState(options = {}) {
  const data = loadData();
  const result = reconcileSeasonDocument(data, options.status ?? data.season?.status);

  if (result.changed) {
    saveSeason(result.season);
    queueDataStoreAuditEvent("season.lifecycle_reconciled", null, {
      status: result.season.status,
      spreadsheet_sync_enabled: result.season.spreadsheet_sync_enabled,
      previous_stage_statuses: data.season?.stage_statuses || null,
      stage_statuses: result.season.stage_statuses
    });
  }

  return result;
}

function transactionWindowClosedMessage(state) {
  const opensAt = Date.parse(state?.transactions_open_at || "");
  return Number.isFinite(opensAt)
    ? `AVL transactions are currently **Closed**. They will open <t:${Math.floor(opensAt / 1000)}:R>.`
    : "AVL transactions are currently **Closed**.";
}

function transactionTeamScopeMessage(data) {
  const destinationTeamIds = scopedTransactionTeamIds(data?.state);
  const names = destinationTeamIds
    .map((teamId) => getTeamById(data, teamId)?.name)
    .filter(Boolean);
  const sourceNames = [...new Set([
    ...destinationTeamIds,
    ...scopedTransactionSourceTeamIds(data?.state)
  ])]
    .map((teamId) => getTeamById(data, teamId)?.name)
    .filter(Boolean);
  const teamLabel = names.length > 0
    ? names.join(names.length === 2 ? " and " : ", ")
    : "the currently eligible teams";
  const sourceLabel = sourceNames.length > 0
    ? sourceNames.join(", ").replace(/, ([^,]*)$/, " and $1")
    : "those teams";

  return `AVL transactions are only open for ${teamLabel}. They may only transact unregistered players or players rostered to ${sourceLabel}.`;
}

function transactionTeamScopeError(data, teamIds = [], sourceTeamIds = []) {
  return areTransactionsOpen(data?.state) &&
    !areTransactionsOpenForTeams(data?.state, teamIds, { sourceTeamIds })
    ? transactionTeamScopeMessage(data)
    : null;
}

function assertAvlTransactionsOpen(data, options = {}) {
  if (options.allowTransactionWindowOverride === true) {
    return;
  }

  if (!areTransactionsOpen(data?.state)) {
    throw new Error(transactionWindowClosedMessage(data?.state));
  }

  const scopeError = transactionTeamScopeError(
    data,
    options.teamIds,
    options.sourceTeamIds
  );

  if (scopeError) {
    throw new Error(scopeError);
  }
}

function hasRosterLockFields(membership) {
  return ["teams_sheet", "match_deadline"].includes(membership?.roster_lock_source);
}

function isRosterLockActive(data, membership) {
  return playerStatus.isRosterLocked(data, membership);
}

function shouldHoldRosterLockedRole(membership) {
  return membership?.status === "active" &&
    membership.roster_lock_source === "teams_sheet";
}

function matchDeadlineTeamLocks(data) {
  const persisted = Array.isArray(data?.state?.match_deadline_team_locks)
    ? data.state.match_deadline_team_locks
    : [];
  const byTeam = new Map(
    persisted
      .filter((lock) => lock?.season_id && lock?.team_id)
      .map((lock) => [`${lock.season_id}:${lock.team_id}`, lock])
  );

  // Membership-derived records make deployments safe for closures that were
  // committed before team-level locks were introduced.
  for (const membership of data?.rosterMemberships || []) {
    if (
      membership.status !== "active" ||
      membership.roster_lock_source !== "match_deadline"
    ) {
      continue;
    }

    const key = `${membership.season_id}:${membership.team_id}`;
    if (!byTeam.has(key)) {
      byTeam.set(key, {
        season_id: membership.season_id,
        team_id: membership.team_id,
        match_id: membership.roster_lock_match_id || null,
        stage_type: membership.roster_lock_stage || null,
        round_number: membership.roster_lock_until_round || null,
        locked_at: membership.roster_locked_at || null,
        source: "match_deadline"
      });
    }
  }

  return [...byTeam.values()];
}

function findMatchDeadlineTeamLock(data, seasonId, teamId) {
  return matchDeadlineTeamLocks(data).find(
    (lock) => lock.season_id === seasonId && lock.team_id === teamId
  ) || null;
}

function planMatchDeadlineTeamLockBackfill(data) {
  const persistedKeys = new Set(
    (data?.state?.match_deadline_team_locks || [])
      .filter((lock) => lock?.season_id && lock?.team_id)
      .map((lock) => `${lock.season_id}:${lock.team_id}`)
  );
  return matchDeadlineTeamLocks(data).filter(
    (lock) =>
      lock.match_id &&
      !persistedKeys.has(`${lock.season_id}:${lock.team_id}`)
  );
}

function matchDeadlineTeamLockMessage(data, lock) {
  const team = getTeamById(data, lock?.team_id);
  const round = lock?.round_number
    ? ` for Round ${lock.round_number}${lock.stage_type === "qualifiers" ? " Qualifiers" : ""}`
    : "";
  return `${team?.name || "That team"}'s roster is locked${round} and cannot receive or release players until Council unlocks it or commences a round.`;
}

function planMatchDeadlineRosterUnlock(data, options = {}) {
  const seasonId = options.seasonId || currentSeasonId(data);
  const selectedTeamIds = options.teamIds ? new Set(options.teamIds) : null;
  const unlockingTeamIds = selectedTeamIds || new Set(
    matchDeadlineTeamLocks(data)
      .filter((lock) => lock.season_id === seasonId)
      .map((lock) => lock.team_id)
  );
  const sheetLockedMembershipIds = new Set(options.sheetLockedMembershipIds || []);
  const unlocksMembership = (membership) =>
    membership.season_id === seasonId &&
    membership.roster_lock_source === "match_deadline" &&
    (!selectedTeamIds || selectedTeamIds.has(membership.team_id));
  const updates = (data.rosterMemberships || [])
    .filter(unlocksMembership)
    .map((membership) => ({
      id: membership.id,
      ...rosterLockFields(
        sheetLockedMembershipIds.has(membership.id),
        membership,
        options.now || new Date().toISOString(),
        "teams_sheet"
      )
    }));
  const remainingTeamLocks = (data.state?.match_deadline_team_locks || []).filter(
    (lock) =>
      lock.season_id !== seasonId ||
      (selectedTeamIds && !selectedTeamIds.has(lock.team_id))
  );

  return {
    updates,
    remainingTeamLocks,
    affectedPersonIds: [...new Set(
      (data.rosterMemberships || [])
        .filter((membership) =>
          unlocksMembership(membership) ||
          (
            membership.season_id === seasonId &&
            membership.status === "active" &&
            unlockingTeamIds.has(membership.team_id)
          )
        )
        .map((membership) => membership.person_id)
    )]
  };
}

function findRosterLockForPerson(data, seasonId, personId) {
  return [...(data.rosterMemberships || [])]
    .filter((membership) =>
      membership.season_id === seasonId &&
      membership.person_id === personId &&
      membership.status === "active" &&
      isRosterLockActive(data, membership)
    )
    .sort((left, right) =>
      Date.parse(right.roster_locked_at || right.updated_at || 0) -
      Date.parse(left.roster_locked_at || left.updated_at || 0)
    )[0] || null;
}

function assertRosterMembershipMutationPolicy({
  memberships,
  currentMembership,
  nextMembership,
  options
}) {
  const data = {
    ...loadData(),
    rosterMemberships: memberships
  };
  const seasonId = nextMembership?.season_id || currentMembership?.season_id;
  const personId = nextMembership?.person_id || currentMembership?.person_id;
  const error = rosterMembershipMutationPolicyError(
    data,
    seasonId,
    personId,
    currentMembership,
    nextMembership,
    options
  );

  if (error) {
    throw new Error(error);
  }
}

function rosterMembershipMutationPolicyError(
  data,
  seasonId,
  personId,
  currentMembership,
  nextMembership,
  options = {}
) {
  const lock = findRosterLockForPerson(data, seasonId, personId);
  const sourceTeamLock = currentMembership?.status === "active"
    ? findMatchDeadlineTeamLock(data, seasonId, currentMembership.team_id)
    : null;
  const destinationTeamLock = nextMembership?.status === "active"
    ? findMatchDeadlineTeamLock(data, seasonId, nextMembership.team_id)
    : null;
  const closesOrMovesActiveMembership =
    currentMembership?.status === "active" &&
    (
      nextMembership?.status !== "active" ||
      nextMembership?.team_id !== currentMembership.team_id
    );
  const addsAnotherActiveMembership =
    !currentMembership &&
    nextMembership?.status === "active";

  const lockedRolePerson = data.people?.find(p => p.id === personId);
  if (addsAnotherActiveMembership && options.allowRosterLockOverride !== true &&
      (data.state?.roster_locked_discord_ids || []).includes(lockedRolePerson?.discord_id)) {
    return 'This player has the Roster Locked role and cannot be transacted.';
  }

  if (
    (closesOrMovesActiveMembership || addsAnotherActiveMembership) &&
    options.allowTransactionWindowOverride !== true
  ) {
    try {
      assertAvlTransactionsOpen(data, {
        teamIds: [nextMembership?.status === "active" ? nextMembership?.team_id : null],
        sourceTeamIds: [
          closesOrMovesActiveMembership ? currentMembership?.team_id : null
        ]
      });
    } catch (error) {
      return error.message;
    }
  }

  if (
    sourceTeamLock &&
    options.allowRosterLockOverride !== true &&
    closesOrMovesActiveMembership
  ) {
    return matchDeadlineTeamLockMessage(data, sourceTeamLock);
  }

  if (
    destinationTeamLock &&
    options.allowRosterLockOverride !== true &&
    (
      addsAnotherActiveMembership ||
      (closesOrMovesActiveMembership && nextMembership.team_id !== currentMembership.team_id)
    )
  ) {
    return matchDeadlineTeamLockMessage(data, destinationTeamLock);
  }

  if (
    lock &&
    options.allowRosterLockOverride !== true &&
    (
      (closesOrMovesActiveMembership && currentMembership.id === lock.id) ||
      addsAnotherActiveMembership
    )
  ) {
    return `Roster-locked membership ${lock.id} cannot be closed, replaced, or moved without an explicit Council force override.`;
  }

  return null;
}

configureRosterMembershipMutationPolicy(assertRosterMembershipMutationPolicy);

function rosterLockBlockMessage(data, person, membership, action = "move") {
  const team = getTeamById(data, membership.roster_locked_team_id || membership.team_id);
  const subject = person?.discord_id ? mentionUser(person.discord_id) : person?.display_name || "That player";
  return `${subject} is roster locked to ${team?.name || "their team"} and cannot ${action}.`;
}

async function cleanupExpiredRosterLocks(interaction, data = loadData()) {
  // Roster transactions must not mutate lock records or the roster-locked role.
  return [];
}

async function rejectIfRosterLocked(interaction, data, seasonId, person, action) {
  const lock = person ? findRosterLockForPerson(data, seasonId, person.id) : null;

  if (!lock) {
    return false;
  }

  await interaction.editReply(rosterLockBlockMessage(data, person, lock, action));
  return true;
}

async function clearMatchDeadlineRosterLocks(interaction, options = {}) {
  const data = loadData();
  const lockedTeamIds = new Set(
    matchDeadlineTeamLocks(data)
      .filter((lock) =>
        lock.season_id === (options.seasonId || currentSeasonId(data)) &&
        (!options.teamIds || options.teamIds.includes(lock.team_id))
      )
      .map((lock) => lock.team_id)
  );
  let plan = planMatchDeadlineRosterUnlock(data, options);
  const warnings = [];

  if (lockedTeamIds.size > 0 && currentSeasonId(data) === 's4') {
    const cellsByTeamSlot = await readSeasonFourRosterLockCells();
    const sheetPlan = planSpreadsheetRosterLockRefresh(data, cellsByTeamSlot);
    plan = planMatchDeadlineRosterUnlock(data, {
      ...options,
      sheetLockedMembershipIds: sheetPlan.roleChanges
        .filter((change) => change.sheetLocked)
        .map((change) => change.membershipId)
    });
    const selectedSheetUpdates = sheetPlan.updates.filter((update) => {
      const membership = data.rosterMemberships.find((candidate) => candidate.id === update.id);
      return membership && lockedTeamIds.has(membership.team_id);
    });
    plan.updates = [...new Map(
      [...selectedSheetUpdates, ...plan.updates].map((update) => [update.id, update])
    ).values()];
    warnings.push(...sheetPlan.warnings);
  }

  if (plan.updates.length > 0) {
    applyRosterMembershipChanges({ updates: plan.updates });
  }
  mutateState((state) => ({
    ...state,
    match_deadline_team_locks: plan.remainingTeamLocks
  }));

  if (lockedTeamIds.size > 0 || plan.updates.length > 0) {
    queueDataStoreAuditEvent("transactions.match_locks_cleared", options.actorId || null, {
      season_id: options.seasonId || currentSeasonId(data),
      team_ids: [...lockedTeamIds],
      reconciled_membership_count: plan.updates.length,
      reason: options.reason || null
    });
  }
  await flushDataStore();

  for (const personId of plan.affectedPersonIds) {
    const latestData = loadData();
    const person = latestData.people.find((candidate) => candidate.id === personId);
    if (!person?.discord_id || findRosterLockForPerson(
      latestData,
      options.seasonId || currentSeasonId(latestData),
      personId
    )) {
      continue;
    }

    const warning = await tryRemoveMemberRole(
      interaction,
      person.discord_id,
      ROSTER_LOCKED_ROLE_ID,
      `${seasonDisplayName(latestData)} ${options.reason || "match-deadline roster unlock"}`,
      "roster locked role"
    );
    if (warning) {
      warnings.push(warning);
    }
  }

  return {
    unlockedTeams: lockedTeamIds.size,
    reconciledMemberships: plan.updates.length,
    warnings
  };
}

function resolveTeamOption(interaction, data) {
  const rawTeam = interaction.options.getString("team", true).trim();
  const seasonId = currentSeasonId(data);
  const activeRecord = activeSeasonTeamRecords(data, seasonId).find(({ team }) => {
    const name = String(team.name || "").trim().toLowerCase();
    return team.id === rawTeam || name === rawTeam.toLowerCase();
  });

  if (!activeRecord) {
    const team = getTeamById(data, rawTeam);
    throw new Error(
      team
        ? `${team.name} belongs to a past or inactive season and is not available for Season IV commands.`
        : "No active current-season team was found for that input."
    );
  }

  return activeRecord.team;
}

function selectGuildEmoji(emojis, input) {
  const raw = String(input || "").trim();
  const mentionMatch = /^<a?:([^:]+):(\d+)>$/.exec(raw);
  const idInput = mentionMatch?.[2] || (/^\d+$/.test(raw) ? raw : null);

  if (idInput) {
    const emoji = emojis.find((candidate) => String(candidate.id) === idInput);

    if (!emoji) {
      throw new Error("That emoji does not belong to this Discord server.");
    }

    return emoji;
  }

  const nameInput = raw.replace(/^:/, "").replace(/:$/, "").toLowerCase();
  const matches = emojis.filter(
    (candidate) => String(candidate.name || "").toLowerCase() === nameInput
  );

  if (matches.length === 0) {
    throw new Error("No server emoji matched that mention, name, or ID.");
  }

  if (matches.length > 1) {
    throw new Error("More than one server emoji has that name. Paste the emoji itself or its ID.");
  }

  return matches[0];
}

function canonicalGuildEmoji(emoji) {
  return `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
}

async function resolveTeamEmojiOption(interaction) {
  if (!interaction.guild) {
    throw new Error("This command must be used inside the AVL Discord server.");
  }

  const fetched = await interaction.guild.emojis.fetch();
  const emoji = selectGuildEmoji(
    [...fetched.values()],
    interaction.options.getString("emoji", true)
  );

  if (emoji.available === false) {
    throw new Error("That server emoji is currently unavailable.");
  }

  return emoji;
}

function requireActiveSeasonTeam(data, teamId) {
  const seasonTeam = getCurrentSeasonTeam(data, teamId);

  if (!seasonTeam || seasonTeam.status !== "active") {
    const team = getTeamById(data, teamId);
    throw new Error(
      `${team?.name || teamId} is not actively enrolled in ${data.season.league_name || "AVL"} Season ${data.season.season_roman || data.season.season_number || data.season.id}.`
    );
  }

  return seasonTeam;
}

function ensurePersonForUser(data, user, displayName) {
  const existing = data.people.find((person) => person.discord_id === user.id);
  const personId = existing?.id || `p_discord_${user.id}`;

  return updatePerson(personId, {
    discord_id: user.id,
    display_name: displayName
  });
}

function transactionActor(interaction) {
  return {
    approved_by_user_id: interaction.user.id,
    approved_by_display: userDisplayName(interaction),
    approved_by_avatar_url: interaction.user.displayAvatarURL({
      extension: "png",
      size: 128
    })
  };
}

function transactionTimestamp(transaction) {
  const timestamp = Math.floor(
    Date.parse(transaction.effective_at || transaction.created_at || new Date()) / 1000
  );
  return Number.isFinite(timestamp) ? `<t:${timestamp}:f>` : "Unknown time";
}

function transactionTypeLabel(type) {
  const labels = {
    team_enrollment: "Team enrollment",
    team_withdrawal: "Team withdrawal",
    team_update: "Team update",
    team_icon: "Team icon update",
    team_disbanded: "Team disbanded",
    sign: "Signing",
    release: "Release",
    leave: "Player leave",
    transfer: "Transfer",
    captain_change: "Captain change",
    captain_transfer: "Captain transfer",
    vice_change: "Vice Captain change",
    roster_update: "Roster update",
    force_add: "Force add",
    force_remove: "Force remove",
    force_roster: "Force roster override",
    username_change: "Username change"
  };

  return labels[type] || String(type || "Transaction");
}

function transactionSummary(data, transaction) {
  const person = transaction.person_id
    ? data.people.find((item) => item.id === transaction.person_id)
    : null;
  const team = getTeamById(data, transaction.team_id);
  const fromTeam = getTeamById(data, transaction.from_team_id);
  const toTeam = getTeamById(data, transaction.to_team_id);
  const subject = person?.discord_id
    ? mentionUser(person.discord_id)
    : person?.display_name || team?.name || "Unknown";
  let movement = team?.name || "";

  if (transaction.type === "transfer") {
    movement = `${fromTeam?.name || transaction.from_team_id} -> ${toTeam?.name || transaction.to_team_id}`;
  } else if (transaction.type === "sign") {
    movement = `joined ${toTeam?.name || transaction.to_team_id}`;
  } else if (transaction.type === "release" || transaction.type === "leave") {
    movement = `left ${fromTeam?.name || transaction.from_team_id}`;
  }

  return `\`${transaction.id}\` — **${transactionTypeLabel(transaction.type)}** — ${subject}${movement ? ` · ${movement}` : ""}`;
}

function seasonDisplayName(data) {
  const season = data.season || {};
  const number = season.season_roman || season.season_number || season.id || "";
  return `${season.league_name || "AVL"} Season ${number}`.trim();
}

function normaliseTeamName(rawName) {
  const name = String(rawName || "").trim().replace(/\s+/g, " ");

  if (name.length < TEAM_NAME_MIN_LENGTH || name.length > TEAM_NAME_MAX_LENGTH) {
    throw new Error(`Team name must be ${TEAM_NAME_MIN_LENGTH}-${TEAM_NAME_MAX_LENGTH} characters.`);
  }

  return name;
}

function normaliseHexColor(rawValue) {
  const value = String(rawValue || "").trim();

  if (!HEX_COLOR_PATTERN.test(value)) {
    throw new Error("Hex must be a valid 6-digit colour, for example #FF00AA.");
  }

  return `#${value.replace(/^#/, "").toUpperCase()}`;
}

function resolveTeamHexColor(hexInput, brick) {
  if (hexInput) {
    return normaliseHexColor(hexInput);
  }

  if (brick?.hex) {
    return normaliseHexColor(brick.hex);
  }

  throw new Error("Hex is required when the selected BrickColor does not have a stored hex value.");
}

function applyTeamBrickColorFields(nextFields, brickInput, brick, hexInput) {
  nextFields.brick_color = brick?.brickColor || null;
  nextFields.brick_name = brick?.name || brickInput.trim();
  nextFields.brick_hex = brick?.hex || null;
  nextFields.hex_color = resolveTeamHexColor(hexInput, brick);
}

function parseHexColorInt(rawValue, fallback = 16711778) {
  try {
    return Number.parseInt(normaliseHexColor(rawValue).slice(1), 16);
  } catch {
    return fallback;
  }
}

function teamSlug(name) {
  const slug = String(name || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");

  return slug || "team";
}

function uniqueSeasonTeamId(data, seasonId, name) {
  const base = `team_${seasonId}_${teamSlug(name)}`;
  const usedIds = new Set(data.teams.map((team) => team.id));

  if (!usedIds.has(base)) {
    return base;
  }

  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base}_${index}`;

    if (!usedIds.has(candidate)) {
      return candidate;
    }
  }

  return `${base}_${Date.now().toString(36)}`;
}

function activeSeasonTeamEntries(data, seasonId = currentSeasonId(data)) {
  return data.seasonTeams.filter(
    (seasonTeam) =>
      seasonTeam.season_id === seasonId && seasonTeam.status === "active"
  );
}

function activeSeasonTeamRecords(data, seasonId = currentSeasonId(data)) {
  return activeSeasonTeamEntries(data, seasonId)
    .map((seasonTeam) => ({
      seasonTeam,
      team: getTeamById(data, seasonTeam.team_id)
    }))
    .filter((record) => record.team);
}

function assertSeasonTeamCapacity(data, seasonId, currentTeamId = null) {
  const activeCount = activeSeasonTeamEntries(data, seasonId)
    .filter((seasonTeam) => seasonTeam.team_id !== currentTeamId)
    .length;

  if (activeCount >= MAX_SEASON_TEAMS) {
    throw new Error(`Season IV already has ${MAX_SEASON_TEAMS}/${MAX_SEASON_TEAMS} active team slots filled.`);
  }
}

function assertUniqueActiveTeamName(data, seasonId, name, currentTeamId = null) {
  const normalised = name.toLowerCase();
  const existing = activeSeasonTeamRecords(data, seasonId).find(
    ({ seasonTeam, team }) =>
      seasonTeam.team_id !== currentTeamId &&
      String(team.name || "").trim().toLowerCase() === normalised
  );

  if (existing) {
    throw new Error(`${name} is already an active team name in ${seasonDisplayName(data)}.`);
  }
}

async function resolveBrickColor(rawBrick, required = true) {
  const value = String(rawBrick || "").trim();

  if (!value) {
    if (required) {
      throw new Error("BrickColor is required.");
    }

    return null;
  }

  if (!isPostgresBackendEnabled()) {
    return {
      brickColor: null,
      name: value,
      hex: null
    };
  }

  const brickColor = await getBrickColor(value);

  if (!brickColor) {
    throw new Error(`No Roblox BrickColor was found for "${value}". Import BrickColors first or pick a valid BrickColor.`);
  }

  return brickColor;
}

function getPersonByDiscordId(data, discordId) {
  return data.people.find((person) => person.discord_id === discordId) || null;
}

function rosterSlotLabel(slot) {
  const number = Number(slot);
  return ROSTER_SLOT_LABELS.get(number) || `${number}.`;
}

function rosterSortValue(membership) {
  const slot = Number(membership.roster_slot);

  if (Number.isInteger(slot) && slot > 0) {
    return slot;
  }

  if (membership.role === "captain") {
    return 1;
  }

  if (membership.role === "vice_captain") {
    return 2;
  }

  return MAX_ROSTER_SIZE + 1;
}

function sortRosterMemberships(memberships) {
  return [...memberships].sort((left, right) => {
    const slotDiff = rosterSortValue(left) - rosterSortValue(right);

    if (slotDiff !== 0) {
      return slotDiff;
    }

    return String(left.person_id).localeCompare(String(right.person_id));
  });
}

function rosterRoleLabel(role) {
  const labels = {
    captain: "Captain",
    vice_captain: "Vice Captain",
    player: "Player",
    substitute: "Substitute"
  };

  return labels[role] || String(role || "Player");
}

function rosterLine(data, membership) {
  const person = data.people.find((item) => item.id === membership.person_id);
  const player = person?.discord_id
    ? mentionUser(person.discord_id)
    : person?.display_name || membership.person_id;
  const slot = rosterSortValue(membership);
  const slotPrefix = slot <= MAX_ROSTER_SIZE ? `${rosterSlotLabel(slot)} ` : "";
  const username = person?.roblox_username ? ` · @${person.roblox_username}` : "";

  return `- ${slotPrefix}${player} — ${rosterRoleLabel(membership.role)}${username}`;
}

function teamViewSpreadsheetLine(data, teamId) {
  if (data.season.id === "s5") {
    const sheet = seasonFiveTeamSheet(data, teamId);
    return `-# [${seasonDisplayName(data)} Spreadsheet > ${sheet.label}](<${sheet.url}>)`;
  }
  const spreadsheetUrl = data.season?.teams_spreadsheet_url ||
    data.season?.spreadsheet_url ||
    SEASON_IV_TEAMS_SPREADSHEET_URL;

  return `-# [${seasonDisplayName(data)} Spreadsheet > ${data.season.id === "s5" ? "Team Applications" : "Teams"}](<${spreadsheetUrl}>)`;
}

function teamViewRosterLine(data, membership, slotNumber) {
  const label = rosterSlotLabel(slotNumber);

  if (!membership) {
    return label;
  }

  const person = data.people.find((item) => item.id === membership.person_id);
  const player = person?.discord_id
    ? mentionUser(person.discord_id)
    : person?.display_name || membership.person_id;
  const username = person?.roblox_username || "Unknown";

  return `${label} ${player} | ${username}`;
}

function teamViewRosterLines(data, memberships, maxSlot = 12) {
  const membershipBySlot = new Map();

  for (const membership of memberships) {
    const slot = rosterSortValue(membership);

    if (!membershipBySlot.has(slot)) {
      membershipBySlot.set(slot, membership);
    }
  }

  return Array.from({ length: maxSlot }, (_, index) => {
    const slotNumber = index + 1;
    return teamViewRosterLine(data, membershipBySlot.get(slotNumber), slotNumber);
  });
}

function teamViewHex(team) {
  return normaliseHexColor(team?.hex_color || team?.brick_hex || "#FFFFFF");
}

function teamEnrollmentTransaction(data, teamId) {
  return (data.transactions || [])
    .filter((transaction) =>
      transaction.season_id === currentSeasonId(data) &&
      transaction.type === "team_enrollment" &&
      transaction.team_id === teamId
    )
    .sort((left, right) =>
      Date.parse(left.effective_at || left.created_at || 0) -
      Date.parse(right.effective_at || right.created_at || 0)
    )[0] || null;
}

function seasonIconReplyAsset() {
  const season = loadData().season;
  const relativePath = season.icon_image?.path || (season.id === "s4" ? SEASON_IV_ASSET_PATHS.icon : null);
  const iconPath = resolveAssetPath(relativePath);

  if (!iconPath || !fs.existsSync(iconPath)) {
    return { iconUrl: null, files: [] };
  }

  const fileName = path.basename(relativePath);
  return {
    iconUrl: `attachment://${fileName}`,
    files: [{ attachment: iconPath, name: fileName }]
  };
}

function guildRingCheckAuthorIconUrl(guild) {
  const emoji = guild?.emojis?.cache?.find((item) =>
    RING_CHECK_AUTHOR_EMOJI_NAMES.includes(item.name)
  );

  return emoji?.imageURL({ extension: "png", size: 128 }) || null;
}

function ringCheckAuthorIconAsset(guild) {
  const iconPath = config.ringCheck.authorIconPath;

  if (iconPath && fs.existsSync(iconPath)) {
    const fileName = path.basename(iconPath);
    return {
      iconUrl: `attachment://${fileName}`,
      files: [{ attachment: iconPath, name: fileName }]
    };
  }

  const emojiIconUrl = guildRingCheckAuthorIconUrl(guild);

  if (emojiIconUrl) {
    return { iconUrl: emojiIconUrl, files: [] };
  }

  if (isHttpUrl(config.ringCheck.authorIconUrl)) {
    return { iconUrl: config.ringCheck.authorIconUrl, files: [] };
  }

  return seasonIconReplyAsset();
}

function orderedOceRings(data) {
  return (Array.isArray(data.oceRings) ? data.oceRings : [])
    .filter((ring) => ring?.name && ring?.season && ring?.role_id)
    .sort((left, right) => {
      const leftOrder = Number(left.order || 0);
      const rightOrder = Number(right.order || 0);

      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }

      return String(left.id || "").localeCompare(String(right.id || ""));
    });
}

function ringLine(ring, displayIndex) {
  return `${RING_TROPHY.repeat(displayIndex)} **${ring.name}** - ${ring.season}`;
}

function ringCheckDescription(username, rings) {
  const count = rings.length;

  if (count === 0) {
    return `## ${username} has 0 OCE rings.\nThat's a shame.`;
  }

  const summary =
    count === 1
      ? `## ${username} has 1 OCE ring.`
      : `## ${username} has ${count} OCE rings.`;
  const lines = rings.map((ring, index) => ringLine(ring, index + 1));
  return [...lines, summary, "How many do you have?"].join("\n");
}

async function messageMemberForRingCheck(message) {
  if (message.member) {
    return message.member;
  }

  if (!message.guild) {
    return null;
  }

  try {
    return await message.guild.members.fetch(message.author.id);
  } catch (error) {
    console.error(`Could not fetch ring check member ${message.author.id}.`);
    console.error(error);
    return null;
  }
}

function isRingCheckChannel(channelId) {
  return config.ringCheck.channelIds.includes(String(channelId));
}

async function robloxIdentityForRingCheck(message, member) {
  const displayName = displayNameFromUser(message.author, member);
  let data = loadData();
  let person = data.people.find((item) => item.discord_id === message.author.id) || null;

  if (!person) {
    person = ensurePersonForUser(data, message.author, displayName);
  }

  if (!person.roblox_ownership_verified_at || !person.roblox_user_id || !person.roblox_username) {
    const warnings = [];
    person = await enrichPersonWithBloxlinkRoblox(message.author, person, warnings);
    if (warnings.length) return { username: displayName, headshotUrl: null };
  }

  let headshotUrl = null;

  if (person?.roblox_user_id) {
    try {
      headshotUrl = await getRobloxAvatarHeadshotUrl(person.roblox_user_id);
    } catch (error) {
      console.error(`Could not fetch ring check Roblox headshot for ${message.author.id}.`);
      console.error(error);
    }
  }

  return {
    username: person?.roblox_username || displayName,
    headshotUrl
  };
}

function memberOceRings(data, member) {
  const roleCache = member?.roles?.cache;

  if (!roleCache) {
    return [];
  }

  return memberRings(orderedOceRings(data), member);
}

function ringCheckEmbed(username, rings, guild, thumbnailUrl = null) {
  const newestRing = rings[rings.length - 1] || null;
  const authorIcon = ringCheckAuthorIconAsset(guild);
  const author = {
    name: RING_CHECK_AUTHOR_NAME
  };

  if (authorIcon.iconUrl) {
    author.icon_url = authorIcon.iconUrl;
  }

  const embed = {
    author,
    title: `${username}'s Ring Check`,
    description: ringCheckDescription(username, rings),
    color: parseHexColorInt(newestRing?.hex_color || RING_CHECK_FALLBACK_COLOR)
  };

  if (isHttpUrl(thumbnailUrl)) {
    embed.thumbnail = { url: thumbnailUrl };
  }

  return {
    embed,
    files: authorIcon.files
  };
}

async function handleRingCheckMessage(message) {
  if (message.author?.bot) {
    return;
  }

  if (!isRingCheckChannel(message.channelId)) {
    return;
  }

  if (String(message.content || "").toLowerCase() !== RING_CHECK_TRIGGER) {
    return;
  }

  const member = await messageMemberForRingCheck(message);
  const data = loadData();
  const rings = memberOceRings(data, member);
  const robloxIdentity = await robloxIdentityForRingCheck(message, member);
  const { embed, files } = ringCheckEmbed(
    robloxIdentity.username,
    rings,
    message.guild,
    robloxIdentity.headshotUrl
  );

  if (isTrollMember(member)) {
    embed.author.name = '\u{1F3C6} 4.2 OCE SEASON LXXIII';
    embed.description = trollDescription(robloxIdentity.username, rings);
    embed.color = 0xFF0060;
  }
  for (const payload of ringPayloads(embed, files, isTrollMember(member))) await message.channel.send(payload);
}

async function handleRingRoleCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can register a ring role.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);
  const guild = interaction.guild;
  const selectedRole = interaction.options.getRole("team", true);
  const role = guild && await guild.roles.fetch(selectedRole.id).catch(() => null);
  const channel = guild && await guild.channels.fetch(config.ringCheck.voiceChannelId).catch(() => null);
  const me = guild && (guild.members.me || await guild.members.fetchMe().catch(() => null));

  if (!role || role.id === guild.id || !role.editable ||
      !me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    await interaction.editReply("The bot cannot edit that team role. Check Manage Roles and the role hierarchy.");
    return;
  }

  if (!channel || channel.type !== ChannelType.GuildVoice ||
      !channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageChannels)) {
    await interaction.editReply("The ring voice channel is unavailable or the bot cannot manage its permissions.");
    return;
  }

  const data = loadData();
  const seasonNumber = Number(data.season?.season_number);

  if (!Number.isInteger(seasonNumber) || seasonNumber < 1) {
    await interaction.editReply("The current season number is unavailable.");
    return;
  }

  const seasonLabel = `${data.season.league_name || "AVL"} S${seasonNumber}`;
  const existing = data.oceRings.find((ring) => String(ring.role_id) === role.id);

  if (existing && existing.season !== seasonLabel) {
    await interaction.editReply("That role is already linked to a ring from another season. Select a separate role to preserve its history.");
    return;
  }

  const teamName = existing?.name || role.name.replace(/^🏆\s*/, "").replace(/\s*\(S\d+\)$/, "").trim();
  const roleName = ringRoleName(`${teamName} (S${seasonNumber})`, await guild.fetch());

  if (!teamName || roleName.length > 100) {
    await interaction.editReply("The team role name is empty or too long for the ring label.");
    return;
  }

  await channel.permissionOverwrites.edit(role, {
    ViewChannel: true,
    Connect: true
  }, `${seasonLabel} ring winner`);

  if (role.name !== roleName) {
    await role.setName(roleName, `${seasonLabel} ring winner`);
  }

  if (!existing) {
    data.oceRings.push({
      id: newRecordId("ring"),
      name: teamName,
      season: seasonLabel,
      role_id: role.id,
      hex_color: `#${role.color.toString(16).padStart(6, "0")}`,
      order: Math.max(0, ...data.oceRings.map((ring) => Number(ring.order) || 0)) + 1
    });
    saveDataStoreDocuments({ oce_rings: data.oceRings });
    await flushDataStore();
  }

  await interaction.editReply(`${roleName} is in ring check and can connect to <#${channel.id}>.`);
}

function rosterCount(data, seasonId, teamId) {
  return getActiveRosterForTeam(data, seasonId, teamId).length;
}

function usernameRoleTag(membership) {
  if (!membership) {
    return "";
  }

  if (membership.role === "captain" || Number(membership.roster_slot) === 1) {
    return " [C]";
  }

  if (membership.role === "vice_captain" || Number(membership.roster_slot) === 2) {
    return " [Vice Captain]";
  }

  return "";
}

function robloxUsernameLine(person, membership = null) {
  const display = person?.roblox_display_name || person?.display_name || person?.roblox_username || "Unknown";
  const username = person?.roblox_username || "unknown";
  return `${display} (@${username})${usernameRoleTag(membership)}`;
}

function plainTextChunks(title, lines) {
  const chunks = [];
  let current = `${title}\n\n`;

  for (const line of lines) {
    const next = `${current}${line}\n`;

    if (next.length > 1900 && current.trim()) {
      chunks.push(current.trimEnd());
      current = `${title} (continued)\n\n${line}\n`;
    } else {
      current = next;
    }
  }

  chunks.push(current.trimEnd());
  return chunks;
}

function normaliseSpreadsheetTextColor(value) {
  const normalised = String(value || "").trim().toUpperCase();
  const choice = TEAM_TEXT_COLOR_CHOICES.find(
    (item) => item.value === normalised || item.name.toUpperCase() === normalised
  );

  return choice?.value || null;
}

async function syncTeamsSheetWarning() {
  try {
    const data = loadData();
    const seasonId = currentSeasonId(data);

    if (seasonId === "s5") {
      return syncS5ApplicationsWarning();
    }
    if (seasonId !== "s4") {
      return "";
    }

    const slots = buildCurrentSeasonTeamRosterSlots(data, seasonId);
    await syncSeasonRosterValues(slots);
    await syncRosterAvailabilityColors();
    return "";
  } catch (error) {
    console.error("Could not synchronize the current Season IV rosters.");
    console.error(error);
    return `\nNote: Could not synchronize the Season IV rosters: ${error.message}`;
  }
}

async function fetchConfiguredGuildMembers(client = activeClient) {
  if (!client) {
    throw new Error("Discord client is not ready.");
  }

  return guildMemberFetchMutex.run("configured-guild", async () => {
    if (
      cachedGuildMembers &&
      Date.now() - cachedGuildMembersAt < GUILD_MEMBER_CACHE_TTL_MS
    ) {
      return cachedGuildMembers;
    }

    const guild = client.guilds.cache.get(config.discord.guildId) ||
      await client.guilds.fetch(config.discord.guildId);

    try {
      cachedGuildMembers = await guild.members.fetch();
      cachedGuildMembersAt = Date.now();
      return cachedGuildMembers;
    } catch (error) {
      throw new Error(
        `Could not fetch AVL guild members for reconciliation: ${error.message}`
      );
    }
  });
}

function leadershipPresencePlan(data, presentDiscordUserIds) {
  const peopleById = new Map(data.people.map((person) => [person.id, person]));
  const leadershipDiscordIds = new Set();

  for (const seasonTeam of data.seasonTeams) {
    if (
      seasonTeam.season_id !== data.season.id ||
      String(seasonTeam.status || "active").toLowerCase() !== "active"
    ) {
      continue;
    }

    const personIds = [
      seasonTeam.captain_person_id,
      ...(Array.isArray(seasonTeam.vice_captain_person_ids)
        ? seasonTeam.vice_captain_person_ids
        : seasonTeam.vice_captain_person_id
          ? [seasonTeam.vice_captain_person_id]
          : [])
    ].filter(Boolean);

    for (const personId of personIds) {
      const discordId = peopleById.get(personId)?.discord_id;

      if (discordId) {
        leadershipDiscordIds.add(discordId);
      }
    }
  }

  return {
    leadershipDiscordIds: [...leadershipDiscordIds].sort(),
    absentGuildMemberIds: [...leadershipDiscordIds]
      .filter((discordId) => !presentDiscordUserIds.has(discordId))
      .sort()
  };
}

function sameStringArray(left, right) {
  return (
    left.length === right.length &&
    left.every((value, index) => value === right[index])
  );
}

async function reconcileTrackedMatchupCaptainState() {
  const data = loadData();
  const currentMatchIds = new Set(
    data.matches
      .filter((match) => match.season_id === data.season.id)
      .map((match) => match.id)
  );
  const trackedMatchIds = [...new Set(
    data.state.posts
      .filter(
        (post) =>
          post.kind === "matchup" &&
          post.match_id &&
          post.message_id &&
          currentMatchIds.has(post.match_id)
      )
      .map((post) => post.match_id)
  )];

  for (const matchId of trackedMatchIds) {
    await upsertMatchupPost(matchId, { allowUncommenced: true });
  }

  return trackedMatchIds.length;
}

async function reconcileLeagueMatchupCaptainState(client = activeClient) {
  return captainStateSyncMutex.run("league-matchups", async () => {
    const members = await fetchConfiguredGuildMembers(client);
    await persistDiscordPlayerStatuses(members);
    const plan = leadershipPresencePlan(loadData(), new Set(members.keys()));
    const previousAbsentIds = [
      ...(loadState().absent_guild_member_ids || [])
    ].map(String).sort();

    if (!sameStringArray(previousAbsentIds, plan.absentGuildMemberIds)) {
      mutateState((state) => ({
        ...state,
        absent_guild_member_ids: plan.absentGuildMemberIds
      }));
      await flushDataStore();
    }

    const trackedMatchups = await reconcileTrackedMatchupCaptainState();
    return { ...plan, trackedMatchups };
  });
}

async function persistDiscordPlayerStatuses(members) {
  const snapshot = playerStatus.discordStatusSnapshot(members);
  const data = loadData();
  snapshot.roster_absent_discord_ids = [...new Set(data.rosterMemberships
    .filter(m => m.season_id === data.season.id && m.status === 'active')
    .map(m => data.people.find(p => p.id === m.person_id)?.discord_id)
    .filter(id => id && !members.has(id)))].sort();
  await transactionGate.runQueued(async () => {
    const state = loadState();
    const profiles = countryProfiles(state, members);
    if (isDeepStrictEqual(profiles, state.player_country_profiles || {}) &&
        Object.entries(snapshot).every(([key, ids]) => JSON.stringify(state[key] || []) === JSON.stringify(ids))) return;
    saveState({ ...state, ...snapshot, player_country_profiles: profiles, s5_profile_revision: (state.s5_profile_revision || 0) + 1 });
    await flushDataStore();
  });
}

async function persistDiscordCountryProfiles(members) {
  await transactionGate.runQueued(async () => {
    const state = loadState();
    const profiles = countryProfiles(state, members);
    if (isDeepStrictEqual(profiles, state.player_country_profiles || {})) return;
    saveState({ ...state, player_country_profiles: profiles, s5_profile_revision: (state.s5_profile_revision || 0) + 1 });
    await flushDataStore();
  });
}

async function updateDiscordPlayerStatus(member, present = true) {
  if (member.guild.id !== config.discord.guildId) return;
  await transactionGate.runQueued(async () => {
    const state = loadState();
    const snapshot = playerStatus.discordStatusSnapshot(new Map(present ? [[member.id, member]] : []));
    const updates = Object.fromEntries(Object.entries(snapshot).map(([key, ids]) => [key,
      [...new Set([...(state[key] || []).filter(id => id !== member.id), ...ids])].sort()]));
    // Departures can still carry the final role snapshot; partial departures
    // leave the previously persisted selection intact.
    const profiles = countryProfiles(state, new Map([[member.id, member]]));
    saveState({ ...state, ...updates, player_country_profiles: profiles,
      s5_profile_revision: (state.s5_profile_revision || 0) + 1 });
    const losesEligibility = !present || updates.roster_locked_discord_ids.includes(member.id) ||
      updates.suspended_discord_ids.includes(member.id) ||
      !member.roles.cache.has(config.roles.bloxlinkVerified) || !member.roles.cache.has(config.roles.dcVerified);
    if (losesEligibility) {
      for (const request of loadData().transactions) {
        if (request.status === 'pending_acceptance' && request.target_user_id === member.id && isRosterConsentRequest(request)) {
          await scheduleTransactionExpiryJob(expireRosterRequest(request, 'player_no_longer_eligible'));
        }
      }
    }
    await flushDataStore();
  });
}

async function syncRosterAvailabilityColors(client = activeClient) {
  return rosterAvailabilitySyncMutex.run("season-roster", async () => {
    const data = loadData();
    const seasonId = currentSeasonId(data);

    if (seasonId === 's5') {
      await persistDiscordPlayerStatuses(await fetchConfiguredGuildMembers(client));
      return { updatedCells: 0, queued: true };
    }
    if (seasonId !== "s4") {
      return { updatedCells: 0 };
    }

    const members = await fetchConfiguredGuildMembers(client);
    const presentDiscordUserIds = new Set(members.keys());
    return syncSeasonRosterTextColors(
      buildRosterAvailabilityColorSlots(data, presentDiscordUserIds, seasonId)
    );
  });
}

async function syncCurrentSeasonTeamHeadersWarning() {
  try {
    const data = loadData();
    const seasonId = currentSeasonId(data);

    if (seasonId === "s5") {
      return syncS5ApplicationsWarning();
    }
    if (seasonId !== "s4") {
      return "";
    }

    const slots = buildCurrentSeasonTeamHeaderSlots(data, seasonId);
    await syncSeasonTeamHeaders(slots);
    return "";
  } catch (error) {
    console.error("Could not synchronize the current Season IV team headers.");
    console.error(error);
    return `\nNote: Could not synchronize the Season IV team headers: ${error.message}`;
  }
}

function nextRosterSlot(memberships, requestedRole = "player") {
  const rosterLimit = loadData().season.id === "s5" ? 12 : MAX_ROSTER_SIZE;
  const usedSlots = new Set(
    memberships
      .map((membership) => Number(membership.roster_slot))
      .filter((slot) => Number.isInteger(slot) && slot > 0)
  );

  if (requestedRole === "captain") {
    if (usedSlots.has(1)) {
      throw new Error("Captain slot is already filled.");
    }

    return 1;
  }

  if (requestedRole === "vice_captain") {
    if (usedSlots.has(2)) {
      throw new Error("Vice Captain slot is already filled.");
    }

    return 2;
  }

  for (let slot = 3; slot <= rosterLimit; slot += 1) {
    if (!usedSlots.has(slot)) {
      return slot;
    }
  }

  throw new Error(`Roster is full at ${rosterLimit}/${rosterLimit}.`);
}

function roleForRosterSlot(slot, requestedRole = "player") {
  if (slot === 1) {
    return "captain";
  }

  if (slot === 2) {
    return "vice_captain";
  }

  return requestedRole === "substitute" ? "substitute" : "player";
}

function activeRosterContextForUser(data, seasonId, userId) {
  const person = getPersonByDiscordId(data, userId);

  if (!person) {
    return null;
  }

  const membership = getActiveRosterMembership(data, seasonId, person.id);

  if (!membership) {
    return null;
  }

  const team = getTeamById(data, membership.team_id);
  const seasonTeam = getCurrentSeasonTeam(data, membership.team_id);

  return { person, membership, team, seasonTeam };
}

function teamTransactionBlock(data, seasonId, teamId, userId) {
  return (data.teamIgnores || []).find(
    (entry) =>
      entry.season_id === seasonId &&
      entry.team_id === teamId &&
      entry.discord_user_id === userId &&
      entry.status === "blocked"
  ) || null;
}

function teamTransactionBlockError(data, seasonId, teamId, userId) {
  const block = teamTransactionBlock(data, seasonId, teamId, userId);

  if (!block) {
    return null;
  }

  const team = getTeamById(data, teamId);
  return `That user has blocked ${team?.name || "this team"} from transacting them. They must use \`/avlunblock\` for this team before they can be added or sent a transfer request.`;
}

function teamBlockPermissionError(data, seasonId, teamId, userId) {
  const person = getPersonByDiscordId(data, userId);
  const membership = person
    ? getActiveRosterMembership(data, seasonId, person.id)
    : null;

  if (!membership || membership.team_id !== teamId) {
    return null;
  }

  const team = getTeamById(data, teamId);
  return `You cannot block ${team?.name || "your current team"} while you are on its active roster. Leave or transfer teams first.`;
}

function isPendingTeamTransactionForUser(
  data,
  transaction,
  seasonId,
  teamId,
  userId
) {
  if (
    !transaction ||
    transaction.season_id !== seasonId ||
    transaction.status !== "pending_acceptance"
  ) {
    return false;
  }

  const targetPerson = transaction.person_id
    ? data.people.find((person) => person.id === transaction.person_id)
    : null;
  const targetsUser =
    transaction.target_user_id === userId || targetPerson?.discord_id === userId;
  const requestTeamId = transaction.to_team_id ||
    (transaction.type === "captain_transfer" ? transaction.team_id : null);
  const isRosterRequest =
    transaction.type === "transfer" ||
    transaction.type === "captain_transfer" ||
    (transaction.type === "sign" && transaction.action === "consent_add");

  return targetsUser && requestTeamId === teamId && isRosterRequest;
}

function captainContextForUser(data, seasonId, userId, options = {}) {
  const captainOnly = options.captainOnly !== false;
  const contexts = [];

  for (const seasonTeam of activeSeasonTeamEntries(data, seasonId)) {
    const team = getTeamById(data, seasonTeam.team_id);

    if (!team) {
      continue;
    }

    const captain = seasonTeam.captain_person_id
      ? data.people.find((person) => person.id === seasonTeam.captain_person_id)
      : null;
    const captainMembership = captain
      ? getActiveRosterMembership(data, seasonId, captain.id)
      : null;

    if (
      captain?.discord_id === userId &&
      captainMembership?.team_id === team.id &&
      captainMembership.role === "captain" &&
      Number(captainMembership.roster_slot) === 1
    ) {
      contexts.push({
        role: "captain",
        person: captain,
        membership: captainMembership,
        seasonTeam,
        team
      });
      continue;
    }

    if (!captainOnly) {
      for (const vicePersonId of seasonTeam.vice_captain_person_ids || []) {
        const viceCaptain = data.people.find((person) => person.id === vicePersonId);
        const viceMembership = viceCaptain
          ? getActiveRosterMembership(data, seasonId, viceCaptain.id)
          : null;

        if (
          viceCaptain?.discord_id === userId &&
          viceMembership?.team_id === team.id &&
          viceMembership.role === "vice_captain" &&
          Number(viceMembership.roster_slot) === 2
        ) {
          contexts.push({
            role: "vice_captain",
            person: viceCaptain,
            membership: viceMembership,
            seasonTeam,
            team
          });
        }
      }
    }
  }

  return contexts.length === 1 ? contexts[0] : null;
}

async function validateBloxlinkVerified(interaction, user, force = false) {
  if (!interaction.guild || !config.roles.bloxlinkVerified || !config.roles.dcVerified) {
    throw new Error("Both Discord verification roles must be configured before transacting.");
  }
  const member = await interaction.guild.members.fetch(force ? { user: user.id, force: true } : user.id);
  const error = discordRosterRoleError(member, user);
  if (error) throw new Error(error);
  return member;
}

function discordRosterRoleError(member, user) {
  if (member.user.bot) return "Bots cannot be transacted.";
  if (!member.roles.cache.has(config.roles.bloxlinkVerified)) {
    return `${mentionUser(user.id)} must have the Bloxlink verified role before being transacted.`;
  }
  if (!member.roles.cache.has(config.roles.dcVerified)) {
    return `${mentionUser(user.id)} must have the Discord verified role before being transacted.`;
  }
  if (playerStatus.isSuspended(loadData(), null, member)) {
    return `${mentionUser(user.id)} is suspended and cannot join or transfer teams.`;
  }
  return null;
}

function teamSlotRoleName(slotNumber) {
  return `${slotNumber}${TEAM_SLOT_ROLE_PREFIX}`;
}

function activeSeasonTeamBySlot(data, seasonId, slotNumber) {
  return activeSeasonTeamRecords(data, seasonId).find(
    ({ seasonTeam }) => Number(seasonTeam.slot_number) === Number(slotNumber)
  ) || null;
}

function activeSeasonTeamByRole(data, seasonId, roleId) {
  return activeSeasonTeamRecords(data, seasonId).find(
    ({ team }) => team.discord_role_id && team.discord_role_id === roleId
  ) || null;
}

function slotNumberFromRoleId(roleId) {
  for (const [slotNumber, slotRoleId] of SEASON_IV_SLOT_ROLE_IDS.entries()) {
    if (slotRoleId === roleId) {
      return slotNumber;
    }
  }

  return null;
}

async function findAvailableSlotRole(interaction, data, seasonId, slotNumber) {
  if (!interaction.guild) {
    return null;
  }

  const roleId = SEASON_IV_SLOT_ROLE_IDS.get(slotNumber);

  if (!roleId || activeSeasonTeamBySlot(data, seasonId, slotNumber)) {
    return null;
  }

  return interaction.guild.roles.fetch(roleId).catch(() => null);
}

async function resolveTeamSlotRoleForCreate(interaction, data, seasonId, teamName, hexColor) {
  const selectedSlotNumber = interaction.options.getInteger("slot");

  if (selectedSlotNumber) {
    const slotTakenRecord = activeSeasonTeamBySlot(data, seasonId, selectedSlotNumber);

    if (slotTakenRecord) {
      throw new Error(`Slot ${selectedSlotNumber}/${MAX_SEASON_TEAMS} is already assigned to ${slotTakenRecord.team.name}.`);
    }

    const selectedRole = await findAvailableSlotRole(interaction, data, seasonId, selectedSlotNumber);

    if (!selectedRole) {
      throw new Error(`Configured role for slot ${selectedSlotNumber}/${MAX_SEASON_TEAMS} was not found.`);
    }

    if (!selectedRole.editable) {
      throw new Error("The bot cannot edit that slot role. Move the bot role above it in the role list.");
    }

    await selectedRole.setName(teamName, `${seasonDisplayName(data)} team slot claim`);
    await selectedRole.setColor(hexColor, `${seasonDisplayName(data)} team slot claim`);

    return {
      roleId: selectedRole.id,
      slotNumber: selectedSlotNumber,
      warning: null,
      claimed: true
    };
  }

  if (!interaction.guild) {
    return {
      roleId: null,
      slotNumber: null,
      warning: "No Discord guild was available, so no team role was created.",
      claimed: false
    };
  }

  for (let slotNumber = 1; slotNumber <= MAX_SEASON_TEAMS; slotNumber += 1) {
    if (activeSeasonTeamBySlot(data, seasonId, slotNumber)) {
      continue;
    }

    const role = await findAvailableSlotRole(interaction, data, seasonId, slotNumber);

    if (!role) {
      continue;
    }

    if (!role.editable) {
      throw new Error(`The bot cannot edit ${role.name}. Move the bot role above it in the role list.`);
    }

    await role.setName(teamName, `${seasonDisplayName(data)} team slot claim`);
    await role.setColor(hexColor, `${seasonDisplayName(data)} team slot claim`);

    return {
      roleId: role.id,
      slotNumber,
      warning: null,
      claimed: true
    };
  }

  return {
    roleId: null,
    slotNumber: null,
    warning: "No unused Season IV slot role was found.",
    claimed: false
  };
}

function currentTeamRoleIds(data = loadData()) {
  if (data.season.id === "s4") return new Set(SEASON_IV_SLOT_ROLE_IDS.values());
  return new Set(activeSeasonTeamRecords(data, data.season.id)
    .map(({ team }) => team.discord_role_id).filter(Boolean));
}

function currentTeamSlotRoleIds(data = loadData()) {
  if (data.season.id === "s4") return SEASON_IV_SLOT_ROLE_IDS;
  return new Map(activeSeasonTeamRecords(data, data.season.id)
    .map(({ seasonTeam, team }) => [Number(seasonTeam.slot_number), team.discord_role_id]));
}

async function tryAddMemberRole(
  interaction,
  userId,
  roleId,
  reason = `${seasonDisplayName(loadData())} team roster update`,
  roleLabel = "team role"
) {
  if (!roleId) {
    return `Could not add the ${roleLabel} to ${mentionUser(userId)}: no role is configured.`;
  }

  if (!interaction.guild) {
    return `Could not add the ${roleLabel} to ${mentionUser(userId)}: no Discord guild is available.`;
  }

  if (
    roleLabel === "team role" &&
    !currentTeamRoleIds().has(roleId)
  ) {
    return `Could not add the ${roleLabel} to ${mentionUser(userId)}: the stored role is not an active team role.`;
  }

  try {
    const member = await interaction.guild.members.fetch(userId);

    if (member.roles.cache.has(roleId)) {
      return null;
    }

    const permissionError = await roleMutationError(
      interaction.guild,
      roleId,
      member
    );

    if (permissionError) {
      return `Could not add the ${roleLabel} to ${mentionUser(userId)}: ${permissionError}`;
    }

    await member.roles.add(roleId, reason);
    return null;
  } catch (error) {
    return `Could not add the ${roleLabel} to ${mentionUser(userId)}: ${error.message}`;
  }
}

async function tryRemoveMemberRole(
  interaction,
  userId,
  roleId,
  reason = `${seasonDisplayName(loadData())} team roster update`,
  roleLabel = "team role"
) {
  if (!roleId) {
    return `Could not remove the ${roleLabel} from ${mentionUser(userId)}: no role is configured.`;
  }

  if (!interaction.guild) {
    return `Could not remove the ${roleLabel} from ${mentionUser(userId)}: no Discord guild is available.`;
  }

  if (
    roleLabel === "team role" &&
    !currentTeamRoleIds().has(roleId)
  ) {
    return `Could not remove the ${roleLabel} from ${mentionUser(userId)}: the stored role is not an active team role.`;
  }

  try {
    const member = await interaction.guild.members.fetch(userId);

    if (!member.roles.cache.has(roleId)) {
      return null;
    }

    const permissionError = await roleMutationError(
      interaction.guild,
      roleId,
      member
    );

    if (permissionError) {
      return `Could not remove the ${roleLabel} from ${mentionUser(userId)}: ${permissionError}`;
    }

    await member.roles.remove(roleId, reason);
    return null;
  } catch (error) {
    return `Could not remove the ${roleLabel} from ${mentionUser(userId)}: ${error.message}`;
  }
}

function timeoutAfter(ms, message) {
  return new Promise((_, reject) => {
    setTimeout(() => reject(new Error(message)), ms);
  });
}

async function fetchRoleMemberIds(interaction, roleId) {
  if (!roleId || !interaction.guild) {
    return {
      userIds: null,
      warning: "No Discord guild was available, so the team role could not be fully checked."
    };
  }

  try {
    const members = await Promise.race([
      interaction.guild.members.fetch(),
      timeoutAfter(
        ROLE_MEMBER_FETCH_TIMEOUT_MS,
        "Discord member fetch timed out. Enable the Server Members Intent for airtight role sweeps."
      )
    ]);

    return {
      userIds: [...members.values()]
        .filter((member) => member.roles.cache.has(roleId))
        .map((member) => member.id),
      warning: null
    };
  } catch (error) {
    return {
      userIds: null,
      warning: `Could not fetch every current holder of the team role: ${error.message}`
    };
  }
}

async function removeTeamRoleFromRoster(interaction, data, seasonId, team, reason) {
  if (!team?.discord_role_id) {
    return [];
  }

  const warnings = [];
  const userIds = new Set();
  const activeRoster = getActiveRosterForTeam(data, seasonId, team.id);

  for (const membership of activeRoster) {
    const person = data.people.find((item) => item.id === membership.person_id);

    if (!person?.discord_id) {
      continue;
    }

    userIds.add(person.discord_id);
  }

  const roleMemberResult = await fetchRoleMemberIds(interaction, team.discord_role_id);

  if (roleMemberResult.warning) {
    warnings.push(roleMemberResult.warning);
  }

  if (roleMemberResult.userIds) {
    for (const userId of roleMemberResult.userIds) {
      userIds.add(userId);
    }
  }

  for (const userId of userIds) {
    const warning = await tryRemoveMemberRole(interaction, userId, team.discord_role_id, reason);

    if (warning) {
      warnings.push(warning);
    }
  }

  if (roleMemberResult.userIds) {
    const verifyResult = await fetchRoleMemberIds(interaction, team.discord_role_id);

    if (verifyResult.warning) {
      warnings.push(`Could not verify that the team role is empty after removal: ${verifyResult.warning}`);
    } else if (verifyResult.userIds.length > 0) {
      warnings.push(
        `The team role still has ${verifyResult.userIds.length} member(s): ${verifyResult.userIds.map(mentionUser).join(", ")}.`
      );
    }
  } else {
    warnings.push(
      "Only bot-rostered users were unroled. I could not verify whether extra Discord members still had the team role."
    );
  }

  return warnings;
}

async function resetTeamSlotRole(interaction, data, seasonTeam, team, roleId = team?.discord_role_id) {
  if (!interaction.guild || !roleId) {
    return null;
  }

  if (data.season.id === "s5") {
    if (seasonTeam?.season_id !== "s5" || [...SEASON_IV_SLOT_ROLE_IDS.values()].includes(roleId)) {
      throw new Error("Refusing to remove an archived Season IV role.");
    }
    const role = await interaction.guild.roles.fetch(roleId).catch(() => null);
    if (role) await role.delete("Season V team disband");
    return null;
  }

  assertSeasonTeamRoleMapping(data, seasonTeam, {
    ...team,
    discord_role_id: roleId
  });

  const slotNumber = slotNumberFromRoleId(roleId) || Number(seasonTeam?.slot_number);

  if (!Number.isInteger(slotNumber) || slotNumber < 1 || slotNumber > MAX_SEASON_TEAMS) {
    return "Could not reset the Discord team role because the team slot number is missing.";
  }

  try {
    const role = await interaction.guild.roles.fetch(roleId);

    if (!role) {
      return "Could not reset the Discord team role because the linked role was not found.";
    }

    if (!role.editable) {
      return "Could not reset the Discord team role because the bot cannot edit it.";
    }

    const templateRole = config.roles.teamSlotTemplate
      ? await interaction.guild.roles.fetch(config.roles.teamSlotTemplate).catch(() => null)
      : null;
    const defaultColor = templateRole?.color ?? 0;

    await role.setName(teamSlotRoleName(slotNumber), `${seasonDisplayName(data)} team slot reset`);
    await role.setColor(defaultColor, `${seasonDisplayName(data)} team slot reset`);

    if (areRoleIconsEnabled() && typeof role.setIcon === "function") {
      try {
        await role.setIcon(null, `${seasonDisplayName(data)} team slot reset`);
      } catch (error) {
        return `Could not reset the Discord team role icon: ${error.message}`;
      }
    }

    return null;
  } catch (error) {
    return `Could not reset the Discord team role: ${error.message}`;
  }
}

function rosterDiscordUserIds(data, seasonId, teamId) {
  return getActiveRosterForTeam(data, seasonId, teamId)
    .map((membership) => data.people.find((person) => person.id === membership.person_id)?.discord_id)
    .filter(Boolean);
}

async function removeRoleFromAllMembers(interaction, roleId, reason) {
  if (![...SEASON_IV_SLOT_ROLE_IDS.values()].includes(roleId)) {
    throw new Error("Refusing to sweep a role that is not an approved Season IV slot role.");
  }

  const warnings = [];
  const roleMemberResult = await fetchRoleMemberIds(interaction, roleId);

  if (roleMemberResult.warning) {
    warnings.push(roleMemberResult.warning);
  }

  for (const userId of roleMemberResult.userIds || []) {
    const warning = await tryRemoveMemberRole(interaction, userId, roleId, reason);

    if (warning) {
      warnings.push(warning);
    }
  }

  return warnings;
}

async function addRoleToRoster(interaction, data, seasonId, teamId, roleId, reason) {
  if (![...SEASON_IV_SLOT_ROLE_IDS.values()].includes(roleId)) {
    throw new Error("Refusing to grant a role that is not an approved Season IV slot role.");
  }

  const warnings = [];

  for (const userId of rosterDiscordUserIds(data, seasonId, teamId)) {
    const warning = await tryAddMemberRole(interaction, userId, roleId, reason);

    if (warning) {
      warnings.push(warning);
    }
  }

  return warnings;
}

async function migrateTeamSlotRole(interaction, data, seasonId, team, seasonTeam, slotNumber, nextTeam) {
  if (!interaction.guild) {
    throw new Error("No Discord guild was available, so the team slot role could not be migrated.");
  }

  const targetRoleId = SEASON_IV_SLOT_ROLE_IDS.get(slotNumber);

  if (!targetRoleId) {
    throw new Error(`No configured Discord role exists for slot ${slotNumber}/${MAX_SEASON_TEAMS}.`);
  }

  const roleTakenRecord = activeSeasonTeamByRole(data, seasonId, targetRoleId);

  if (roleTakenRecord && roleTakenRecord.team.id !== team.id) {
    throw new Error(`The Discord role for slot ${slotNumber}/${MAX_SEASON_TEAMS} is already linked to ${roleTakenRecord.team.name}.`);
  }

  const targetRole = await interaction.guild.roles.fetch(targetRoleId).catch(() => null);

  if (!targetRole) {
    throw new Error(`Configured role for slot ${slotNumber}/${MAX_SEASON_TEAMS} was not found.`);
  }

  if (!targetRole.editable) {
    throw new Error(`The bot cannot edit ${targetRole.name}. Move the bot role above it in the role list.`);
  }

  const previousRoleId = team.discord_role_id || null;
  const warnings = [];
  const reason = `${seasonDisplayName(data)} team slot migration`;

  if (previousRoleId && previousRoleId !== targetRoleId) {
    assertSeasonTeamRoleMapping(data, seasonTeam, team);
    warnings.push(...await removeRoleFromAllMembers(interaction, previousRoleId, reason));

    const resetWarning = await resetTeamSlotRole(interaction, data, seasonTeam, team, previousRoleId);

    if (resetWarning) {
      warnings.push(resetWarning);
    }
  }

  warnings.push(...await removeRoleFromAllMembers(interaction, targetRoleId, reason));
  await targetRole.setName(nextTeam.name, reason);
  await targetRole.setColor(nextTeam.hex_color || "#FFFFFF", reason);

  if (areRoleIconsEnabled() && typeof targetRole.setIcon === "function") {
    try {
      await targetRole.setIcon(null, reason);
    } catch (error) {
      warnings.push(`Could not reset the Discord team role icon: ${error.message}`);
    }
  }

  if (areRoleIconsEnabled() && nextTeam.icon_url) {
    try {
      const iconWarning = await trySetTeamRoleIcon(
        interaction,
        { ...nextTeam, discord_role_id: targetRoleId },
        await fetchUrlBuffer(nextTeam.icon_url)
      );

      if (iconWarning) {
        warnings.push(iconWarning);
      }
    } catch (error) {
      warnings.push(`Could not copy the team icon onto the new slot role: ${error.message}`);
    }
  }

  warnings.push(...await addRoleToRoster(interaction, data, seasonId, team.id, targetRoleId, reason));

  return {
    roleId: targetRoleId,
    warnings
  };
}

function teamRoleText(team) {
  return team?.discord_role_id ? `<@&${team.discord_role_id}>` : "`[NO ROLE]`";
}

function isHttpUrl(value) {
  return /^https?:\/\//i.test(String(value || ""));
}

function teamIconUrl(team) {
  const url = [team?.icon_url, team?.logo_url, team?.thumbnail_url].find(isHttpUrl) || null;
  return canonicalDiscordAttachmentUrl(url);
}

function addUniqueWarning(warnings, warning) {
  if (Array.isArray(warnings) && warning && !warnings.includes(warning)) {
    warnings.push(warning);
  }
}

function cachedRobloxNickname(discordId) {
  const member = activeClient?.guilds.cache.get(config.bloxlink.guildId)?.members.cache.get(String(discordId));
  return member ? nicknameUsername(member.nickname) : null;
}

async function getBloxlinkRobloxId(discordUserId) {
  if (!config.bloxlink.apiKey || !config.bloxlink.guildId) return null;
  const guild = activeClient?.guilds.cache.get(config.bloxlink.guildId);
  if (!guild) throw Error('Roblox account verification is pending until the Discord guild is available.');
  const member = guild.members.cache.get(String(discordUserId)) ||
    await withNetworkTimeout(guild.members.fetch(String(discordUserId)), 'Discord nickname lookup', 2500);
  const nickname = nicknameUsername(member.nickname);
  const account = await resolveVerifiedBloxlinkAccount(guild.id, discordUserId, nickname);
  if (cachedRobloxNickname(discordUserId) !== nickname) throw Error('Discord nickname changed. Roblox verification is pending.');
  return account;
}

async function getRobloxUserInfo(robloxUserId) {
  const response = await fetchWithNetworkTimeout(
    `https://users.roblox.com/v1/users/${encodeURIComponent(robloxUserId)}`
  );

  if (!response.ok) {
    throw new Error(`Roblox user lookup failed (${response.status}).`);
  }

  return response.json();
}

async function getRobloxAvatarBustUrl(robloxUserId, retries = 2) {
  const url = new URL("https://thumbnails.roblox.com/v1/users/avatar-bust");
  url.searchParams.set("userIds", String(robloxUserId));
  url.searchParams.set("size", "150x150");
  url.searchParams.set("format", "Png");
  url.searchParams.set("isCircular", "false");

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const response = await fetchWithNetworkTimeout(url);

    if (!response.ok) {
      throw new Error(`Roblox avatar bust lookup failed (${response.status}).`);
    }

    const payload = await response.json();
    const thumbnail = payload?.data?.[0] || null;

    if (thumbnail?.state === "Completed" && isHttpUrl(thumbnail.imageUrl)) {
      return thumbnail.imageUrl;
    }

    if (attempt < retries && thumbnail?.state === "Pending") {
      await sleep(500);
      continue;
    }

    return null;
  }

  return null;
}

async function getRobloxAvatarHeadshotUrl(robloxUserId, retries = 2) {
  const url = new URL("https://thumbnails.roblox.com/v1/users/avatar-headshot");
  url.searchParams.set("userIds", String(robloxUserId));
  url.searchParams.set("size", "150x150");
  url.searchParams.set("format", "Png");
  url.searchParams.set("isCircular", "false");

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    const response = await fetchWithNetworkTimeout(url);

    if (!response.ok) {
      throw new Error(`Roblox avatar headshot lookup failed (${response.status}).`);
    }

    const payload = await response.json();
    const thumbnail = payload?.data?.[0] || null;

    if (thumbnail?.state === "Completed" && isHttpUrl(thumbnail.imageUrl)) {
      return thumbnail.imageUrl;
    }

    if (attempt < retries && thumbnail?.state === "Pending") {
      await sleep(500);
      continue;
    }

    return null;
  }

  return null;
}

async function fetchRobloxIdentity(person, robloxUserId) {
  const [robloxUser, robloxBustUrl] = await Promise.all([
    getRobloxUserInfo(robloxUserId),
    getRobloxAvatarBustUrl(robloxUserId).catch(() => null)
  ]);

  return {
    roblox_user_id: String(robloxUserId),
    roblox_username: robloxUser?.name || null,
    roblox_display_name: robloxUser?.displayName || null,
    roblox_bust_url: robloxBustUrl || (String(person.roblox_user_id) === String(robloxUserId) ? person.roblox_bust_url : null) || null,
    roblox_profile_url: `https://www.roblox.com/users/${robloxUserId}/profile`,
    roblox_synced_at: new Date().toISOString(),
    roblox_ownership_verified_at: new Date().toISOString()
  };
}

async function updatePersonWithRobloxIdentity(person, robloxUserId) {
  const nickname = person.discord_id && cachedRobloxNickname(person.discord_id);
  const fields = await fetchRobloxIdentity(person, robloxUserId);
  if (person.discord_id && cachedRobloxNickname(person.discord_id) !== nickname) throw Error('Discord nickname changed. Roblox verification is pending.');
  return updatePerson(person.id, fields);
}

async function enrichPersonWithBloxlinkRoblox(user, person, warnings = []) {
  if (!person?.id || !user?.id) {
    return person;
  }

  if (!config.bloxlink.apiKey || !config.bloxlink.guildId) {
    addUniqueWarning(warnings, "Roblox account verification is pending until Bloxlink is configured.");
    return person;
  }

  try {
    const robloxUserId = await getBloxlinkRobloxId(user.id);
    return await updatePersonWithRobloxIdentity(person, robloxUserId);
  } catch {
    addUniqueWarning(warnings, `Roblox account verification is pending for ${mentionUser(user.id)}. The saved account has not been refreshed.`);
    return person;
  }
}

async function fetchAttachmentBuffer(attachment, options) {
  if (!attachment?.url) {
    throw new Error("No attachment URL was provided.");
  }

  return fetchUrlBuffer(originalAttachmentUrl(attachment.url), options);
}

async function refreshQualifierStaffIdentities(matchIds = null) {
  const data = loadData();
  const selectedIds = matchIds ? new Set(matchIds) : null;
  const qualifierIds = new Set(
    data.matches
      .filter(
        (match) =>
          isSeasonFourQualifierMatch(match) &&
          (!selectedIds || selectedIds.has(match.id))
      )
      .map((match) => match.id)
  );
  const assignments = data.assignments.filter(
    (assignment) =>
      qualifierIds.has(assignment.match_id) && assignment.discord_user_id
  );
  const discordIds = [...new Set(
    assignments.map((assignment) => String(assignment.discord_user_id))
  )];
  const warnings = [];

  await Promise.all(discordIds.map(async (discordId) => {
    const latestData = loadData();
    const assignment = assignments.find(
      (candidate) => String(candidate.discord_user_id) === discordId
    );
    const existing = latestData.people.find(
      (person) => String(person.discord_id) === discordId
    );
    const person = existing || updatePerson(`p_discord_${discordId}`, {
      discord_id: discordId,
      display_name: assignment?.display_name || `Discord ${discordId}`
    });

    await enrichPersonWithBloxlinkRoblox({ id: discordId }, person, warnings);
  }));

  const latestData = loadData();

  for (const assignment of latestData.assignments.filter(
    (candidate) =>
      qualifierIds.has(candidate.match_id) && candidate.discord_user_id
  )) {
    const person = latestData.people.find(
      (candidate) =>
        String(candidate.discord_id) === String(assignment.discord_user_id)
    );

    if (person && assignment.person_id !== person.id) {
      upsertAssignment(assignment.match_id, assignment.role_type, {
        person_id: person.id
      });
    }
  }

  return { refreshed: discordIds.length, warnings };
}

async function archiveTeamIconForUpdate(team, attachment, interaction) {
  return archiveTeamIconAttachment({
    team,
    attachment,
    client: interaction.client || activeClient,
    channelId: config.channels.teamIcons,
    webhook: config.webhooks.teamIcons
      ? getWebhookClient("teamIcons")
      : null,
    fetchBuffer: fetchAttachmentBuffer
  });
}

async function fetchUrlBuffer(url, options = {}) {
  const { body } = await publicRead(url, { maxBytes: 25 * 1024 * 1024, accept: "image/*", ...options });
  return body;
}

async function trySetTeamRoleIcon(interaction, team, iconBuffer) {
  if (!areRoleIconsEnabled()) {
    return null;
  }

  if (!team.discord_role_id) {
    return "No Discord team role is linked to this team, so only the bot embed icon was saved.";
  }

  if (!interaction.guild) {
    return "No Discord guild was available, so only the bot embed icon was saved.";
  }

  const me = interaction.guild.members.me ||
    await interaction.guild.members.fetchMe().catch(() => null);

  if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
    return "The bot is missing Manage Roles, so only the bot embed icon was saved.";
  }

  const role = await interaction.guild.roles.fetch(team.discord_role_id).catch(() => null);

  if (!role) {
    return "The linked Discord team role could not be found, so only the bot embed icon was saved.";
  }

  if (!role.editable) {
    return "The bot's highest role is not above the team role, so only the bot embed icon was saved.";
  }

  try {
    await role.setIcon(iconBuffer, `${seasonDisplayName(loadData())} team icon update`);
    return null;
  } catch (error) {
    return `Could not update the Discord role icon: ${error.message}`;
  }
}

function transactionPerson(data, transaction) {
  return transaction.person_id
    ? data.people.find((person) => person.id === transaction.person_id)
    : null;
}

function transactionPersonMention(data, transaction) {
  const person = transactionPerson(data, transaction);

  if (person?.discord_id) {
    return mentionUser(person.discord_id);
  }

  return person?.display_name || transaction.player_name || "A player";
}

function transactionPrimaryTeam(data, transaction) {
  if (
    transaction.type === "transfer" &&
    ["denied", "revoked"].includes(transaction.status)
  ) {
    return transaction.from_team_id
      ? getTeamById(data, transaction.from_team_id)
      : null;
  }

  const teamId =
    transaction.to_team_id ||
    transaction.team_id ||
    transaction.from_team_id ||
    transaction.previous_team_id;

  return teamId ? getTeamById(data, teamId) : null;
}

function transactionDescription(data, transaction) {
  const subject = transactionPersonMention(data, transaction);
  const teamText = (team) => transactionTeamReference(team, transaction.season_id || data.season.id, { bold: false });
  const team = getTeamById(data, transaction.team_id);
  const fromTeam = getTeamById(data, transaction.from_team_id);
  const toTeam = getTeamById(data, transaction.to_team_id);

  if (transaction.type === "sign") {
    if (transaction.action === "consent_add") {
      if (transaction.status === "pending_acceptance") {
        return `${subject} has been invited to join ${teamText(toTeam) || "the team"}`;
      }

      if (transaction.status === "denied") {
        return `${subject} denied the roster invitation from ${teamText(toTeam) || "the team"}`;
      }

      if (transaction.status === "revoked") {
        return `${subject}'s roster invitation from ${teamText(toTeam) || "the team"} was revoked`;
      }
    }

    return `${subject} has been added to ${teamText(toTeam) || "the team"}`;
  }

  if (transaction.type === "release") {
    return `${subject} has been removed from ${teamText(fromTeam) || "the team"}`;
  }

  if (transaction.type === "leave") {
    return `${subject} has removed themselves from ${teamText(fromTeam) || "the team"}.`;
  }

  if (transaction.type === "transfer") {
    if (transaction.status === "revoked") {
      return `${subject}'s snake request for ${teamText(toTeam) || "the new team"} was revoked, and they stay in ${teamText(fromTeam) || "their current team"}`;
    }

    if (transaction.status === "denied") {
      return `${subject} has ${transaction.blocked ? "blocked" : "denied snaking for"} ${teamText(toTeam) || "the new team"} and stays in ${teamText(fromTeam) || "their current team"}`;
    }

    return `${subject} has snaked ${teamText(fromTeam) || "their team"} to join ${teamText(toTeam) || "a new team"}.`;
  }

  if (transaction.type === "force_add") {
    return `${subject} has been force-added to ${teamText(toTeam) || teamText(team) || "the team"}`;
  }

  if (transaction.type === "force_remove") {
    return `${subject} has been force-removed from ${teamText(fromTeam) || teamText(team) || "the team"}`;
  }

  if (transaction.type === "force_roster") {
    const slot = transaction.roster_slot === 1
      ? "C."
      : transaction.roster_slot === 2
      ? "Vice Captain"
      : `${transaction.roster_slot}.`;
    const previousTeam = getTeamById(data, transaction.previous_team_id);
    const overriddenPerson = transaction.overridden_person_id
      ? data.people.find((person) => person.id === transaction.overridden_person_id)
      : null;
    const overriddenSubject = overriddenPerson?.discord_id
      ? mentionUser(overriddenPerson.discord_id)
      : overriddenPerson?.display_name || null;
    const movedFrom = previousTeam && previousTeam.id !== team?.id
      ? ` from ${teamText(previousTeam)}`
      : "";
    const override = overriddenSubject
      ? `, moving ${overriddenSubject} to slot ${transaction.overridden_roster_slot || "an open position"}`
      : "";

    return `${subject} has been force-set to ${slot} on ${teamText(team) || "the team"}${movedFrom}${override}`;
  }

  if (transaction.type === "team_enrollment") {
    if ((transaction.season_id || data.season.id) === "s5") {
      return `${teamText(team) || "A team"} has registered in Season V team applications.`;
    }
    return `${teamText(team) || "A team"} has been created and enrolled in ${seasonDisplayName(data)}.`;
  }

  if (transaction.type === "team_update") {
    return `${teamText(team) || "A team"} has updated its team information.`;
  }

  if (transaction.type === "team_icon") {
    return `${teamText(team) || "A team"} has updated its team icon.`;
  }

  if (transaction.type === "team_disbanded") {
    const actorId = transaction.approved_by_user_id || transaction.requested_by_user_id;
    const actor = actorId ? mentionUser(actorId) : transaction.approved_by_display || "AVL";
    const lines = [`${actor} has disbanded ${teamText(team) || "the team"}.`];
    const roster = transaction.disbandment;
    if (roster?.releasedPlayers.length) {
      lines.push("The following players are now teamless:", "", ...roster.releasedPlayers);
    }
    if (roster?.lockedPlayers.length) {
      const round = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"][roster.round] || roster.round;
      const slot = roster.slot ? ` into Slot ${roster.slot}` : "";
      lines.push(`### Roster Locked${slot}${round ? ` for Round ${round}` : ""}`, ...roster.lockedPlayers);
    }
    return lines.join("\n");
  }

  if (transaction.type === "username_change") {
    return `${subject} has changed their stored username to \`${transaction.new_roblox_username}\`.`;
  }

  if (transaction.type === "captain_transfer") {
    if (transaction.status === "pending_acceptance") {
      return `${subject} has been asked to accept captaincy for ${teamText(team) || "their team"}.`;
    }

    if (transaction.status === "denied") {
      return `${subject} denied ${teamText(team) || "their team"} captaincy.`;
    }

    if (transaction.status === "revoked") {
      return `${subject}'s captain transfer request for ${teamText(team) || "their team"} was revoked.`;
    }

    return `${subject} is now captain of ${teamText(team) || "their team"}.`;
  }

  if (transaction.type === "captain_change") {
    return `${teamText(team) || "A team"} has updated its Captain and Vice Captain.`;
  }

  if (transaction.type === "vice_change") {
    return transaction.removed
      ? `${subject} has been removed as Vice Captain of ${teamText(team) || "the team"}`
      : `${subject} has been made Vice Captain of ${teamText(team) || "the team"}`;
  }

  if (transaction.type === "roster_update") {
    return `${teamText(team) || "A team"} has updated its roster slots.`;
  }

  return transactionSummary(data, transaction);
}

function transactionSpreadsheetLine(data, transaction) {
  if (transaction?.season_id === "s5") {
    const sheet = seasonFiveTeamSheet(data, transactionPrimaryTeam(data, transaction)?.id);
    return `-# [${seasonDisplayName(data)} Spreadsheet > ${sheet.label}](<${sheet.url}>)`;
  }
  const spreadsheetUrl = data.season?.transaction_spreadsheet_url ||
    data.season?.teams_spreadsheet_url ||
    data.season?.spreadsheet_url ||
    SEASON_IV_TEAMS_SPREADSHEET_URL;

  return `-# [${seasonDisplayName(data)} Spreadsheet > ${data.season.id === "s5" ? "Team Applications" : "Teams"}](<${spreadsheetUrl}>)`;
}

function transactionRobloxProfileLine(data, transaction) {
  const person = transactionPerson(data, transaction);
  const profileUrl = transaction.roblox_profile_url ||
    person?.roblox_profile_url ||
    (person?.roblox_user_id
      ? `https://www.roblox.com/users/${encodeURIComponent(person.roblox_user_id)}/profile`
      : null);

  return isHttpUrl(profileUrl)
    ? `-# [View Profile on Roblox](<${profileUrl}>)`
    : null;
}

function teamEnrollmentEmbedPayload(data, transaction, options = {}) {
  const team = transactionPrimaryTeam(data, transaction);
  const person = transactionPerson(data, transaction);
  const iconUrl = options.teamIconUrl || teamIconUrl(team);
  const actorAvatarUrl = transaction.approved_by_avatar_url || transaction.requested_by_avatar_url || null;
  const seasonTeam = team ? getCurrentSeasonTeam(data, team.id) : null;
  const hexValue = normaliseHexColor(
    transaction.provided_hex_color ||
      transaction.hex_color ||
      team?.hex_color ||
      team?.brick_hex ||
      "#FFFFFF"
  );
  const footer = {
    text: `Accepted by ${transaction.approved_by_display || transaction.requested_by_display || "AVL"}`
  };

  if (isHttpUrl(actorAvatarUrl)) {
    footer.icon_url = actorAvatarUrl;
  }

  const embed = {
    author: {
      name: team?.name || seasonDisplayName(data),
      ...(isHttpUrl(iconUrl) ? { icon_url: iconUrl } : {})
    },
    title: (transaction.season_id || data.season.id) === "s5" ? "Team Application Submitted" : "Team Enrolled",
    fields: [
      {
        name: "Team",
        value: transactionTeamReference(team, transaction.season_id || data.season.id),
        inline: true
      },
      {
        name: "Brick",
        value: String(transaction.brick_color || team?.brick_color || "`[PENDING]`"),
        inline: true
      },
      {
        name: "HEX",
        value: hexValue,
        inline: true
      },
      {
        name: "Captain",
        value: person?.discord_id ? mentionUser(person.discord_id) : person?.display_name || "`[PENDING]`",
        inline: true
      },
      {
        name: (transaction.season_id || data.season.id) === "s5" ? "Application Slot" : "Team Slot",
        value: seasonTeam?.slot_number ? `Slot ${seasonTeam.slot_number}` : "`[PENDING]`",
        inline: true
      }
    ],
    footer,
    timestamp: transaction.effective_at || transaction.created_at || new Date().toISOString(),
    color: parseHexColorInt(hexValue)
  };

  if (isHttpUrl(iconUrl)) {
    embed.thumbnail = { url: iconUrl };
  }

  const payload = {
    embeds: [embed],
    allowedMentions: allowedMentions(),
    username: data.season?.transaction_webhook_username || seasonDisplayName(data)
  };
  const avatarUrl = data.season?.transaction_webhook_avatar_url || data.season?.webhook_avatar_url;

  if (isHttpUrl(avatarUrl)) {
    payload.avatarURL = avatarUrl;
  }

  return payload;
}

function transactionEmbedPayload(data, transaction, options = {}) {
  if (transaction.type === "team_enrollment") {
    return teamEnrollmentEmbedPayload(data, transaction, options);
  }

  const team = transactionPrimaryTeam(data, transaction);
  const person = transactionPerson(data, transaction);
  const disbandment = transaction.type === "team_disbanded" ? transaction.disbandment : null;
  const descriptionLines = [
    transactionDescription(data, transaction),
    "",
    disbandment ? null : transactionRobloxProfileLine(data, transaction),
    transactionSpreadsheetLine(data, transaction)
  ].filter((line) => line !== null && line !== undefined);
  const rosterTotal = transaction.roster_count ?? (
    team ? rosterCount(data, transaction.season_id, team.id) : null
  );
  const fields = [];

  if (person && !disbandment) {
    fields.push({
      name: "Username",
      value:
        transaction.new_roblox_username ||
        transaction.roblox_username ||
        person.roblox_username ||
        person.display_name ||
        "Unknown",
      inline: true
    });
  }

  if (team) {
    fields.push({
      name: "Team",
      value: transactionTeamReference(team, transaction.season_id || data.season.id),
      inline: true
    });
  }

  if (disbandment) {
    fields.push(
      { name: "Roster", value: disbandment.lockedPlayers.join("\n").slice(0, 1024) || "None", inline: true },
      { name: "Slot", value: disbandment.slot ? String(disbandment.slot) : "Unassigned", inline: true }
    );
  } else if (rosterTotal !== null && rosterTotal !== undefined) {
    fields.push({
      name: "Roster",
      value: `${rosterTotal}/${(transaction.season_id || data.season.id) === "s5" ? 12 : MAX_ROSTER_SIZE}`,
      inline: true
    });
  }

  const author = {
    name: team?.name || seasonDisplayName(data)
  };
  const iconUrl = options.teamIconUrl || teamIconUrl(team);

  if (iconUrl) {
    author.icon_url = iconUrl;
  }

  const actionLabel = transaction.type === "team_disbanded" ? "Action"
    : transaction.type?.startsWith("force_") || options.title === "Force Transaction" ? "Force transaction"
    : "Transaction";
  const footer = {
    text: `${actionLabel} made by ${transaction.approved_by_display || transaction.requested_by_display || "AVL"}`
  };
  const actorAvatarUrl = transaction.approved_by_avatar_url || transaction.requested_by_avatar_url || null;

  if (isHttpUrl(actorAvatarUrl)) {
    footer.icon_url = actorAvatarUrl;
  } else if (isHttpUrl(data.season?.transaction_footer_icon_url)) {
    footer.icon_url = data.season.transaction_footer_icon_url;
  }

  const embed = {
    author,
    title: transaction.type === "leave" ? "Self Removal Successful!"
      : transaction.type === "vice_change" ? "Vice Captain Update"
      : transaction.type === "team_disbanded" ? "Team Disbandment"
      : options.title || (options.custom ? "Custom Transaction Logged" : "Transaction Successful!"),
    description: descriptionLines.join("\n"),
    fields,
    footer,
    timestamp: transaction.effective_at || transaction.created_at || new Date().toISOString(),
    color: parseHexColorInt(team?.hex_color || team?.hex || data.season?.transaction_embed_color)
  };

  const playerBustUrl = transaction.roblox_bust_url || person?.roblox_bust_url || null;

  if (isHttpUrl(playerBustUrl)) {
    embed.thumbnail = { url: playerBustUrl };
  } else if (isHttpUrl(iconUrl)) {
    embed.thumbnail = { url: iconUrl };
  }

  const payload = {
    content: person?.discord_id ? mentionUser(person.discord_id) : "",
    embeds: [embed],
    allowedMentions: { parse: [], users: person?.discord_id ? [person.discord_id] : [] },
    username: data.season?.transaction_webhook_username || seasonDisplayName(data)
  };
  if (disbandment) {
    payload.content = disbandment.roleId ? `<@&${disbandment.roleId}>` : "";
    payload.allowedMentions = { parse: [], roles: disbandment.roleId ? [disbandment.roleId] : [] };
  }
  const avatarUrl = data.season?.transaction_webhook_avatar_url || data.season?.webhook_avatar_url;

  if (isHttpUrl(avatarUrl)) {
    payload.avatarURL = avatarUrl;
  }

  return payload;
}

function disabledTransactionPreviewRow(kind) {
  if (kind === "confirmation") {
    return new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("preview_transaction:confirm")
        .setLabel("Confirm")
        .setStyle(ButtonStyle.Success)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId("preview_transaction:cancel")
        .setLabel("Cancel")
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true)
    );
  }

  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`preview_transaction:${kind}:accept`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`preview_transaction:${kind}:deny`)
      .setLabel("Deny")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(true),
    new ButtonBuilder()
      .setCustomId(`preview_transaction:${kind}:revoke`)
      .setLabel("Revoke")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(true)
  );
}

function transactionPreviewContext(data, interaction) {
  const seasonId = currentSeasonId(data);
  const activeTeamIds = new Set(
    (data.seasonTeams || [])
      .filter((seasonTeam) => seasonTeam.season_id === seasonId && seasonTeam.status === "active")
      .map((seasonTeam) => seasonTeam.team_id)
  );
  const rankedTeams = [...(data.teams || [])].sort((left, right) => {
    const leftScore = (activeTeamIds.has(left.id) ? 4 : 0) + (teamIconUrl(left) ? 2 : 0) + (left.hex_color ? 1 : 0);
    const rightScore = (activeTeamIds.has(right.id) ? 4 : 0) + (teamIconUrl(right) ? 2 : 0) + (right.hex_color ? 1 : 0);
    return rightScore - leftScore;
  });
  const fallbackTeams = [
    {
      id: "team_transaction_preview_alpha",
      name: "Preview Alpha",
      hex_color: "#5865F2"
    },
    {
      id: "team_transaction_preview_beta",
      name: "Preview Beta",
      hex_color: "#ED4245"
    }
  ];
  const teamA = rankedTeams[0] || fallbackTeams[0];
  const teamB = rankedTeams.find((team) => team.id !== teamA.id) || fallbackTeams[1];
  const rankedPeople = [...(data.people || [])].sort((left, right) => {
    const leftScore = (left.discord_id ? 2 : 0) + (left.roblox_bust_url ? 1 : 0);
    const rightScore = (right.discord_id ? 2 : 0) + (right.roblox_bust_url ? 1 : 0);
    return rightScore - leftScore;
  });
  const fallbackPerson = {
    id: "person_transaction_preview",
    discord_id: interaction.user.id,
    display_name: userDisplayName(interaction),
    roblox_username: "PreviewPlayer"
  };
  const person = rankedPeople[0] || fallbackPerson;
  const actor = {
    approved_by_user_id: interaction.user.id,
    approved_by_display: userDisplayName(interaction),
    approved_by_avatar_url: interaction.user.displayAvatarURL({ extension: "png", size: 128 })
  };
  const previewData = {
    ...data,
    teams: [...(data.teams || [])],
    people: [...(data.people || [])],
    seasonTeams: [...(data.seasonTeams || [])]
  };

  for (const team of [teamA, teamB]) {
    if (!previewData.teams.some((candidate) => candidate.id === team.id)) {
      previewData.teams.push(team);
    }

    if (!previewData.seasonTeams.some(
      (seasonTeam) => seasonTeam.season_id === seasonId && seasonTeam.team_id === team.id
    )) {
      previewData.seasonTeams.push({
        season_id: seasonId,
        team_id: team.id,
        status: "active",
        slot_number: team.id === teamA.id ? 1 : 2,
        captain_person_id: person.id,
        vice_captain_person_ids: []
      });
    }
  }

  if (!previewData.people.some((candidate) => candidate.id === person.id)) {
    previewData.people.push(person);
  }

  return { actor, data: previewData, person, seasonId, teamA, teamB };
}

function transactionPreviewEntries(data, interaction) {
  const { actor, data: previewData, person, seasonId, teamA, teamB } =
    transactionPreviewContext(data, interaction);
  const now = new Date().toISOString();
  const base = {
    id: "txn_preview",
    season_id: seasonId,
    status: "approved",
    person_id: person.id,
    team_id: teamA.id,
    roster_count: 7,
    roster_role: "player",
    roster_slot: 7,
    roblox_username: person.roblox_username || "PreviewPlayer",
    created_at: now,
    effective_at: now,
    ...actor
  };
  const embed = (label, transaction, options = {}) => ({
    label,
    payload: transactionEmbedPayload(previewData, { ...base, ...transaction }, options),
    transport: "embed"
  });
  const prompt = (label, content, kind) => ({
    label,
    payload: {
      content,
      components: [disabledTransactionPreviewRow(kind)],
      allowedMentions: { parse: [] }
    },
    transport: "prompt"
  });
  const personMention = mentionUser(person.discord_id || interaction.user.id);
  const request = (label, kind, transaction) => ({
    label,
    payload: {
      ...transactionPromptPayload(previewData, {
        ...base, ...transaction,
        target_user_id: person.discord_id || interaction.user.id,
        requested_by_user_id: interaction.user.id,
        expires_at: new Date(Date.now() + TRANSACTION_REQUEST_TTL_MS).toISOString()
      }),
      components: [disabledTransactionPreviewRow(kind)],
      allowedMentions: { parse: [] }
    }
  });

  return [
    embed("Team enrollment", {
      type: "team_enrollment",
      team_id: teamA.id,
      brick_color: teamA.brick_color || teamA.brick_name || "Bright blue",
      provided_hex_color: teamA.hex_color || "#5865F2",
      roster_count: 1,
      roster_slot: 1
    }, { custom: true }),
    embed("Add / signing", { type: "sign", team_id: null, to_team_id: teamA.id }),
    embed("Remove / release", { type: "release", team_id: null, from_team_id: teamA.id }),
    embed("Player leave", { type: "leave", team_id: null, from_team_id: teamA.id }),
    request("Snake request", "snake", { type: "transfer", from_team_id: teamA.id, to_team_id: teamB.id }),
    request("Roster invitation", "roster", { type: "sign", action: "consent_add", to_team_id: teamA.id }),
    embed("Snake accepted", {
      type: "transfer",
      team_id: null,
      from_team_id: teamA.id,
      to_team_id: teamB.id
    }, { title: "Transaction Successful!" }),
    embed("Snake denied", {
      type: "transfer",
      status: "denied",
      team_id: null,
      from_team_id: teamA.id,
      to_team_id: teamB.id
    }, { custom: true, title: "Snake Transaction Denied" }),
    embed("Snake revoked", {
      type: "transfer",
      status: "revoked",
      team_id: null,
      from_team_id: teamA.id,
      to_team_id: teamB.id
    }, { custom: true, title: "Snake Transaction Revoked" }),
    embed("Force add", {
      type: "force_add",
      team_id: teamA.id,
      to_team_id: teamA.id,
      reason: "Preview reason"
    }, { title: "Force Transaction" }),
    embed("Force remove", {
      type: "force_remove",
      team_id: teamA.id,
      from_team_id: teamA.id,
      reason: "Preview reason"
    }, { title: "Force Transaction" }),
    embed("Force roster override", {
      type: "force_roster",
      team_id: teamA.id,
      previous_team_id: teamB.id,
      roster_slot: 3
    }, { title: "Force Transaction" }),
    embed("Team update (custom)", { type: "team_update" }, { custom: true }),
    embed("Team icon update (custom)", { type: "team_icon" }, { custom: true }),
    embed("Team disbandment", {
      type: "team_disbanded",
      disbandment: {
        releasedPlayers: [`${personMention} | PreviewPlayer`],
        lockedPlayers: ["<@10000899617366485> | LockedPlayer"],
        slot: 4,
        round: 3
      }
    }, { custom: true }),
    embed("Team withdrawal / legacy", {
      type: "team_withdrawal",
      person_id: null,
      roster_count: 0
    }, { custom: true }),
    embed("Username change (custom)", {
      type: "username_change",
      new_roblox_username: "PreviewPlayerNew"
    }, { custom: true }),
    embed("Roster update (custom)", { type: "roster_update" }, { custom: true }),
    embed("Vice Captain added (custom)", { type: "vice_change" }, { custom: true }),
    embed("Vice Captain removed (custom)", {
      type: "vice_change",
      removed: true
    }, { custom: true }),
    embed("Captain change (custom)", { type: "captain_change" }, { custom: true }),
    request("Captain transfer request", "captain", { type: "captain_transfer" }),
    embed("Captain transfer accepted", {
      type: "captain_transfer",
      status: "approved"
    }, { custom: true, title: "Captain Transfer Accepted" }),
    embed("Captain transfer denied", {
      type: "captain_transfer",
      status: "denied"
    }, { custom: true, title: "Captain Transfer Denied" }),
    embed("Captain transfer revoked", {
      type: "captain_transfer",
      status: "revoked"
    }, { custom: true, title: "Captain Transfer Revoked" }),
    embed("Captain transfer confirmed / legacy", {
      type: "captain_transfer",
      status: "approved"
    }, { custom: true, title: "Captain Transfer Confirmed" }),
    prompt(
      "Vice Captain removal confirmation",
      "Confirm demoting yourself from Vice Captain to Player?",
      "confirmation"
    ),
    prompt(
      "Team disband confirmation",
      `Confirm disbanding ${teamA.name}?`,
      "confirmation"
    ),
    prompt(
      "Self-remove confirmation",
      `Confirm removing yourself from ${teamA.name}?`,
      "confirmation"
    )
  ];
}

async function sendTransactionPreviewEmbed(payload, client) {
  const safePayload = {
    ...payload,
    allowedMentions: { parse: [] }
  };

  if (config.webhooks.formatting) {
    return sendWebhookMessage("formatting", safePayload);
  }

  const { avatarURL, username, ...channelPayload } = safePayload;
  return sendBotChannelMessage("formatting", channelPayload, client);
}

async function handlePreviewTransactionsCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can preview transaction formats.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const entries = transactionPreviewEntries(loadData(), interaction);
  const indexLines = entries.map((entry, index) => `${index + 1}. ${entry.label}`);
  await sendBotChannelMessage("formatting", {
    content: [
      "## Transaction format audit",
      `Requested by ${mentionUser(interaction.user.id)}. No transactions or roster data were changed.`,
      "Interactive prompt buttons are disabled in this preview.",
      "",
      ...indexLines
    ].join("\n"),
    allowedMentions: { parse: [] }
  }, interaction.client);

  for (const entry of entries) {
    if (entry.transport === "embed") {
      await sendTransactionPreviewEmbed(entry.payload, interaction.client);
    } else {
      await sendBotChannelMessage("formatting", entry.payload, interaction.client);
    }
  }

  await interaction.editReply(
    `Sent ${entries.length} transaction format previews to <#${channelIdForKind("formatting")}>. No transaction data was changed.`
  );
}

async function prepareTransactionLogMessage(transaction, options = {}) {
  const data = loadData();
  const kind = transactionChannelKind(options, data.state);
  const team = transactionPrimaryTeam(data, transaction);
  const archivedIconUrl = await resolveArchivedTeamIconUrl(team, activeClient);
  const payload = transactionEmbedPayload(data, transaction, {
    ...options,
    ...(archivedIconUrl ? { teamIconUrl: archivedIconUrl } : {})
  });
  if (kind === "customTransactions" && transaction.type !== "team_disbanded") {
    payload.content = "";
    payload.allowedMentions = { parse: [] };
  }
  if (transaction.disbandment?.roleId && activeSeasonTeamRecords(data, data.season.id)
    .some(({ team: activeTeam }) => activeTeam.discord_role_id === transaction.disbandment.roleId)) {
    payload.content = "";
    payload.allowedMentions = { parse: [] };
  }
  return { kind, payload };
}

async function findExistingTransactionLogMessage(kind, payload, attemptedAt, botAuthored = false) {
  const channel = await fetchBotChannel(kind);
  const webhookId = botAuthored ? null : getWebhookClient(kind).id;
  const attemptedTimestamp = new Date(attemptedAt || NaN).getTime();

  if (!Number.isFinite(attemptedTimestamp)) {
    return null;
  }

  const earliestTimestamp = attemptedTimestamp - TRANSACTION_LOG_RECOVERY_WINDOW_MS;
  let before = null;

  // A restarted worker cannot reclaim its old job lease for five minutes.
  // Page far enough back that newer logs cannot push the accepted message out
  // of a single 100-message fetch during that interval.
  for (let page = 0; page < 10; page += 1) {
    const messages = await channel.messages.fetch({
      limit: 100,
      ...(before ? { before } : {})
    });
    const candidates = botAuthored ? messages.filter((message) => message.author?.id === activeClient.user.id) : messages;
    const matchingMessage = findMatchingTransactionLogMessage(candidates, {
      webhookId,
      payload,
      attemptedAt
    });

    if (matchingMessage) {
      return matchingMessage;
    }

    const pageMessages = [...messages.values()];

    if (pageMessages.length < 100) {
      return null;
    }

    const oldestMessage = pageMessages.reduce(
      (oldest, message) =>
        !oldest || message.createdTimestamp < oldest.createdTimestamp
          ? message
          : oldest,
      null
    );

    if (!oldestMessage?.id || oldestMessage.createdTimestamp < earliestTimestamp) {
      return null;
    }

    before = oldestMessage.id;
  }

  return null;
}

function storedTransactionLogOptions(options = {}) {
  return {
    custom: options.custom === true,
    ...(options.editPrompt ? { editPrompt: true } : {}),
    ...(typeof options.title === "string" && options.title.trim()
      ? { title: options.title.trim() }
      : {})
  };
}

async function scheduleTransactionLogJob(transaction, delivery) {
  const requestedAt = new Date(delivery.requested_at);

  if (!Number.isFinite(requestedAt.getTime())) {
    throw new Error(
      `Transaction ${transaction.id} delivery ${delivery.id} has no valid request time.`
    );
  }

  return ensureScheduledJob({
    id: transactionLogJobId(transaction.id, delivery),
    type: TRANSACTION_LOG_JOB_TYPE,
    dueAt: requestedAt,
    payload: {
      transaction_id: transaction.id,
      delivery_id: delivery.id
    }
  });
}

function discordRoleSyncJobId(personId, revision) {
  return `discord-role-sync:${personId}:${revision}`;
}

async function scheduleDiscordRoleSyncJob(
  personId,
  data = loadData(),
  dueAt = null,
  options = {}
) {
  const seasonId = currentSeasonId(data);
  const revision = roleProjectionRevision(data, seasonId, personId);
  const requestedAt = dueAt || roleProjectionVersion(
    data,
    seasonId,
    personId
  );

  const persistJob = options.ensureOnly ? ensureScheduledJob : upsertScheduledJob;
  return persistJob({
    id: discordRoleSyncJobId(personId, revision),
    type: DISCORD_ROLE_SYNC_JOB_TYPE,
    dueAt: requestedAt,
    payload: { person_id: personId, revision }
  });
}

async function scheduleAffectedDiscordRoleSyncJobs(transaction) {
  const data = loadData();
  const personIds = affectedPersonIdsForTransaction(data, transaction);

  for (const personId of personIds) {
    try {
      await scheduleDiscordRoleSyncJob(personId, data);
    } catch (error) {
      console.error(`Could not immediately schedule Discord role sync for ${personId}; reconciliation will retry.`);
      console.error(error);
    }
  }
}

async function queueTransactionLog(transaction, options = {}) {
  const requestedAt = new Date().toISOString();
  const logOptions = storedTransactionLogOptions(options);
  const currentTransaction = loadData().transactions.find(
    (candidate) => candidate.id === transaction.id
  ) || transaction;
  const existingDeliveries = Array.isArray(currentTransaction.transaction_log_deliveries)
    ? currentTransaction.transaction_log_deliveries
    : [];
  const sequence = nextTransactionLogDeliverySequence(existingDeliveries);
  const snapshot = JSON.parse(JSON.stringify(transaction));
  delete snapshot.transaction_log_deliveries;
  const delivery = {
    id: `log_${String(sequence).padStart(4, "0")}_${randomUUID()}`,
    sequence,
    requested_at: requestedAt,
    status: "pending",
    kind: transactionChannelKind(logOptions),
    options: logOptions,
    transaction_snapshot: snapshot
  };
  const queued = updateTransaction(transaction.id, {
    transaction_log_deliveries: [...existingDeliveries, delivery]
  });

  // The business mutation and its delivery intent share the same durable
  // transaction document. Job reconciliation repairs a transient job-row failure.
  await flushDataStore();

  const scheduleCommittedWork = async () => {
    if (firstOpenTransactionLogDelivery(queued)?.id === delivery.id) {
      try {
        await scheduleTransactionLogJob(queued, delivery);
      } catch (error) {
        console.error(
          `Could not immediately schedule transaction log ${queued.id}/${delivery.id}; reconciliation will retry.`
        );
        console.error(error);
      }
    }

    if (!queued.disbandment) await scheduleAffectedDiscordRoleSyncJobs(queued);
  };

  if (!queueDataStoreAfterCommit(scheduleCommittedWork)) {
    await scheduleCommittedWork();
  }

  return queued;
}

async function appendAndPostTransaction(transaction, options = {}) {
  const record = appendTransaction(transaction);
  return queueTransactionLog(record, options);
}

function transactionOptionUsers(interaction, optionNames) {
  const users = [];

  for (const optionName of optionNames) {
    const user = getOptionUser(interaction, optionName);

    if (user && !users.some((item) => item.id === user.id)) {
      users.push(user);
    }
  }

  return users;
}

async function handleTeamCommand(interaction) {
  const subcommand = interaction.options.getSubcommand();

  if (subcommand === "list") {
    await replyTeamList(interaction);
  }
}

function teamListContent(data) {
  const seasonId = currentSeasonId(data);
  const records = activeSeasonTeamRecords(data, seasonId).sort((left, right) => {
    const leftSlot = Number(left.seasonTeam.slot_number || left.seasonTeam.initial_seed || Number.MAX_SAFE_INTEGER);
    const rightSlot = Number(right.seasonTeam.slot_number || right.seasonTeam.initial_seed || Number.MAX_SAFE_INTEGER);

    if (leftSlot !== rightSlot) {
      return leftSlot - rightSlot;
    }

    return left.team.name.localeCompare(right.team.name);
  });

  if (records.length === 0) {
    return `${seasonDisplayName(data)} has no active teams yet.`;
  }

  const lines = records.map(({ seasonTeam, team }, index) => {
    const captain = seasonTeam.captain_person_id
      ? data.people.find((person) => person.id === seasonTeam.captain_person_id)
      : null;
    const captainText = captain?.discord_id ? mentionUser(captain.discord_id) : "`[PENDING]`";
    const slot = seasonTeam.slot_number || index + 1;
    return `- ${slot}/${MAX_SEASON_TEAMS} ${team.emoji || "•"} **${team.name}** — ${rosterCount(data, seasonId, team.id)}/${MAX_ROSTER_SIZE} rostered — Captain: ${captainText}`;
  });

  return [`## ${seasonDisplayName(data)} Teams`, ...lines].join("\n");
}

async function replyTeamList(interaction) {
  await interaction.reply({
    content: teamListContent(loadData()),
    flags: MessageFlags.Ephemeral
  });
}

async function handleTeamListCommand(interaction) {
  await replyTeamList(interaction);
}

async function replyUsernameChunks(interaction, title, lines, warnings = []) {
  const chunks = plainTextChunks(title, lines.length > 0 ? lines : ["No users found."]);
  const warningText = warnings.length > 0
    ? "\nNote: Some Roblox usernames could not be resolved through Bloxlink, so they may show as `unknown`."
    : "";

  await interaction.editReply(`${chunks[0]}${warningText}`);

  for (const chunk of chunks.slice(1)) {
    await interaction.followUp({
      content: chunk,
      flags: MessageFlags.Ephemeral
    });
  }
}

async function enrichedRosterPerson(person, warnings) {
  if (!person?.discord_id) {
    return person;
  }

  return enrichPersonWithBloxlinkRoblox({ id: person.discord_id }, person, warnings);
}

async function handleTeamUsernamesCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const selectedTeam = getOptionString(interaction, "team");
  const selectedRole = interaction.options.getRole("role");
  const warnings = [];

  if (selectedTeam && selectedRole) {
    await interaction.editReply("Pick either a team or a Discord role, not both.");
    return;
  }

  if (selectedRole) {
    await handleRoleUsernamesCommand(interaction, selectedRole, warnings);
    return;
  }

  const team = selectedTeam
    ? resolveTeamOption(interaction, data)
    : activeRosterContextForUser(data, seasonId, interaction.user.id)?.team;

  if (!team) {
    await interaction.editReply("Pick a team, pick a Discord role, or join an active Season IV roster first.");
    return;
  }

  const membershipsBySlot = new Map(
    getActiveRosterForTeam(data, seasonId, team.id)
      .map((membership) => [Number(membership.roster_slot), membership])
      .filter(([slot]) => Number.isInteger(slot) && slot >= 1 && slot <= MAX_ROSTER_SIZE)
  );
  const lines = Array.from({ length: MAX_ROSTER_SIZE }, () => "");

  for (let slot = 1; slot <= MAX_ROSTER_SIZE; slot += 1) {
    const membership = membershipsBySlot.get(slot);

    if (!membership) {
      continue;
    }

    const person = data.people.find((item) => item.id === membership.person_id);
    const enrichedPerson = await enrichedRosterPerson(person, warnings);
    lines[slot - 1] = robloxUsernameLine(enrichedPerson, membership);
  }

  await replyUsernameChunks(interaction, `${team.name} Usernames`, lines, warnings);
}

async function handleRoleUsernamesCommand(interaction, role, warnings = []) {
  if (!interaction.guild) {
    await interaction.editReply("No Discord guild was available, so role usernames could not be listed.");
    return;
  }

  let members;

  try {
    const fetchedMembers = await interaction.guild.members.fetch();
    members = [...fetchedMembers.values()].filter((member) => member.roles.cache.has(role.id));
  } catch (error) {
    await interaction.editReply(
      `I could not fetch members for ${role}. The bot likely needs Discord's Server Members Intent enabled for role-wide username lists.`
    );
    return;
  }

  members.sort((left, right) => displayNameFromUser(left.user, left).localeCompare(displayNameFromUser(right.user, right)));

  const lines = [];

  for (const member of members) {
    const person = ensurePersonForUser(loadData(), member.user, displayNameFromUser(member.user, member));
    const enrichedPerson = await enrichPersonWithBloxlinkRoblox(member.user, person, warnings);
    lines.push(robloxUsernameLine(enrichedPerson));
  }

  await replyUsernameChunks(interaction, `${role.name} Usernames`, lines, warnings);
}

async function handleTeamInfoCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);
  const seasonTeam = requireActiveSeasonTeam(data, team.id);
  const memberships = sortRosterMemberships(getActiveRosterForTeam(data, seasonId, team.id));
  const captain = seasonTeam.captain_person_id
    ? data.people.find((person) => person.id === seasonTeam.captain_person_id)
    : null;
  const viceCaptain = (seasonTeam.vice_captain_person_ids || [])
    .map((personId) => data.people.find((person) => person.id === personId))
    .find(Boolean);
  const details = [
    `## ${team.emoji || ""} ${team.name}`,
    `Season: **${seasonDisplayName(data)}**`,
    `Team slot: **${seasonTeam.slot_number || "Unseeded"}/${MAX_SEASON_TEAMS}**`,
    `Roster: **${memberships.length}/${MAX_ROSTER_SIZE}**`,
    `Role: ${teamRoleText(team)}`,
    team.brick_name ? `Brick: **${team.brick_name}**${team.brick_color ? ` (${team.brick_color})` : ""}` : null,
    team.hex_color ? `Hex: **${team.hex_color}**` : null,
    `Captain: ${captain?.discord_id ? mentionUser(captain.discord_id) : "`[PENDING]`"}`,
    `Vice Captain: ${viceCaptain?.discord_id ? mentionUser(viceCaptain.discord_id) : "`[PENDING]`"}`,
    "",
    "### Roster",
    ...(memberships.length > 0 ? memberships.map((membership) => rosterLine(data, membership)) : ["No active roster members."])
  ].filter((line) => line !== null);

  await interaction.reply({
    content: details.join("\n"),
    flags: MessageFlags.Ephemeral
  });
}

async function handleTeamIgnoreCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);

  upsertTeamIgnore(seasonId, team.id, interaction.user.id, {
    status: "ignored",
    ignored_at: new Date().toISOString()
  });

  await interaction.reply({
    content: `Marked ${team.name} as ignored for you in ${seasonDisplayName(data)}. This is stored now; notification/display behaviour can be wired to it later.`,
    flags: MessageFlags.Ephemeral
  });
}

async function handleCreateTeamCommand(interaction) {
  if (loadData().season.id === "s5") {
    await interaction.reply({ content: "Season V teams register through the Apply button in the team applications panel.", flags: MessageFlags.Ephemeral });
    return;
  }
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can create Season IV teams.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const warnings = [];
  const name = normaliseTeamName(interaction.options.getString("name", true));
  const brickInput = interaction.options.getString("brick", true);
  const brick = await resolveBrickColor(brickInput);
  const hexInput = getOptionString(interaction, "hex");
  const providedHexColor = hexInput ? normaliseHexColor(hexInput) : null;
  const hexColor = resolveTeamHexColor(hexInput, brick);
  const captain = interaction.options.getUser("captain", true);
  const iconAttachment = interaction.options.getAttachment("icon", true);
  const spreadsheetTextColor = normaliseSpreadsheetTextColor(getOptionString(interaction, "textcolor"));

  assertSeasonTeamCapacity(data, seasonId);
  assertUniqueActiveTeamName(data, seasonId, name);

  if (!String(iconAttachment.contentType || "").startsWith("image/")) {
    await interaction.editReply("The team icon must be an image attachment.");
    return;
  }

  await validateBloxlinkVerified(interaction, captain);

  const captainPerson = ensurePersonForUser(
    data,
    captain,
    optionUserDisplayName(interaction, "captain", captain)
  );
  const currentData = loadData();
  const existingMembership = getActiveRosterMembership(currentData, seasonId, captainPerson.id);

  if (existingMembership) {
    const existingTeam = getTeamById(currentData, existingMembership.team_id);
    await interaction.editReply(
      `${mentionUser(captain.id)} is already rostered on ${existingTeam?.name || existingMembership.team_id} this season.`
    );
    return;
  }

  const roleResult = await resolveTeamSlotRoleForCreate(interaction, currentData, seasonId, name, hexColor);

  if (roleResult.warning) {
    warnings.push(roleResult.warning);
  }

  if (!roleResult.roleId || !roleResult.slotNumber) {
    await interaction.editReply(roleResult.warning || "No Season IV team slot role was available.");
    return;
  }

  const teamId = uniqueSeasonTeamId(currentData, seasonId, name);
  const slotNumber = roleResult.slotNumber;
  const now = new Date().toISOString();
  const team = upsertTeam(teamId, {
    season_id: seasonId,
    created_for_season_id: seasonId,
    status: "active",
    name,
    emoji: "",
    brick_color: brick?.brickColor || null,
    brick_name: brick?.name || brickInput.trim(),
    brick_hex: brick?.hex || null,
    hex_color: hexColor,
    spreadsheet_text_color: spreadsheetTextColor,
    icon_url: iconAttachment.url,
    icon_attachment_name: iconAttachment.name || null,
    icon_content_type: iconAttachment.contentType || null,
    icon_size: iconAttachment.size || null,
    discord_role_id: roleResult.roleId || null
  });

  upsertSeasonTeam(seasonId, team.id, {
    status: "active",
    slot_number: slotNumber,
    initial_seed: null,
    enrolled_at: now,
    withdrawn_at: null,
    withdrawal_reason: null,
    captain_person_id: captainPerson.id,
    vice_captain_person_ids: []
  });
  addRosterMembership({
    id: newRecordId("membership"),
    season_id: seasonId,
    team_id: team.id,
    person_id: captainPerson.id,
    role: "captain",
    roster_slot: 1
  }, {
    allowRosterLockOverride: true,
    allowTransactionWindowOverride: true
  });

  const roleWarning = await tryAddMemberRole(interaction, captain.id, team.discord_role_id);

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  await syncLeadershipRolesForUser(
    interaction,
    captain.id,
    "captain",
    warnings,
    `${seasonDisplayName(data)} team enrollment`
  );

  if (areRoleIconsEnabled()) {
    try {
      const iconBuffer = await fetchAttachmentBuffer(iconAttachment);
      const roleIconWarning = await trySetTeamRoleIcon(interaction, team, iconBuffer);

      if (roleIconWarning) {
        warnings.push(roleIconWarning);
      }
    } catch (error) {
      warnings.push(`Could not download/apply the team role icon: ${error.message}`);
    }
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "team_enrollment",
    team_id: team.id,
    person_id: captainPerson.id,
    roster_slot: 1,
    roster_count: 1,
    brick_color: team.brick_color,
    brick_name: team.brick_name,
    hex_color: hexColor,
    provided_hex_color: providedHexColor,
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n\n${warnings.map((warning) => `- ${warning}`).join("\n")}` : "";
  await interaction.editReply(
    `Created ${team.name} for ${seasonDisplayName(loadData())} in slot ${slotNumber}/${MAX_SEASON_TEAMS}. Captain: ${mentionUser(captain.id)}.${warningText}${sheetsWarning}`
  );
}

async function handleRosterCommand(interaction) {
  const subcommand = interaction.options.getSubcommand();
  const data = loadData();
  const seasonId = currentSeasonId(data);

  if (subcommand === "view") {
    const team = resolveTeamOption(interaction, data);
    const seasonTeam = getCurrentSeasonTeam(data, team.id);
    const memberships = sortRosterMemberships(getActiveRosterForTeam(data, seasonId, team.id));
    const lines = memberships.map((membership) => rosterLine(data, membership));

    await interaction.reply({
      content: [
        `## ${team.emoji || ""} ${team.name} roster`,
        `Season status: **${seasonTeam?.status || "not enrolled"}**`,
        `Roster count: **${memberships.length}/${MAX_ROSTER_SIZE}**`,
        ...(lines.length > 0 ? lines : ["No active roster members."])
      ].join("\n"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can change rosters.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const player = interaction.options.getUser("player", true);
  const warnings = [];
  assertAvlTransactionsOpen(data, { allowTransactionWindowOverride: true });
  warnings.push(...await cleanupExpiredRosterLocks(interaction, data));
  let person = ensurePersonForUser(
    data,
    player,
    optionUserDisplayName(interaction, "player", player)
  );
  const currentData = loadData();
  const activeMembership = getActiveRosterMembership(currentData, seasonId, person.id);
  const reason = getOptionString(interaction, "reason")?.trim() || null;

  if (subcommand === "add") {
    const team = resolveTeamOption(interaction, currentData);
    requireActiveSeasonTeam(currentData, team.id);

    if (activeMembership) {
      const existingTeam = getTeamById(currentData, activeMembership.team_id);
      await interaction.editReply(
        `${mentionUser(player.id)} is already active on ${existingTeam?.name || activeMembership.team_id}. Use \`/roster transfer\` to move them.`
      );
      return;
    }

    await validateBloxlinkVerified(interaction, player);

    const requestedRole = interaction.options.getString("role") || "player";
    const activeRoster = getActiveRosterForTeam(currentData, seasonId, team.id);
    const slot = nextRosterSlot(activeRoster, requestedRole);
    const role = roleForRosterSlot(slot, requestedRole);
    addRosterMembership({
      id: newRecordId("membership"),
      season_id: seasonId,
      team_id: team.id,
      person_id: person.id,
      role,
      roster_slot: slot
    }, {
      allowRosterLockOverride: true,
      allowTransactionWindowOverride: true
    });
    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "sign",
      person_id: person.id,
      to_team_id: team.id,
      roster_role: role,
      roster_slot: slot,
      roster_count: rosterCount(loadData(), seasonId, team.id),
      roblox_bust_url: person.roblox_bust_url || null,
      ...transactionActor(interaction)
    });

    const roleWarning = await tryAddMemberRole(interaction, player.id, team.discord_role_id);

    if (roleWarning) {
      warnings.push(roleWarning);
    }

    if (role === "captain" || role === "vice_captain") {
      await syncLeadershipRolesForUser(
        interaction,
        player.id,
        role,
        warnings,
        `${seasonDisplayName(loadData())} roster add`
      );
    }

    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await interaction.editReply(
      `Added ${mentionUser(player.id)} to ${team.name} as ${rosterRoleLabel(role)} in slot ${slot}.${warningText}${sheetsWarning}`
    );
    return;
  }

  if (!activeMembership) {
    await interaction.editReply(`${mentionUser(player.id)} is not on an active current-season roster.`);
    return;
  }

  const fromTeam = getTeamById(currentData, activeMembership.team_id);

  if (subcommand === "remove") {
    const roleWarning = await tryRemoveMemberRole(
      interaction,
      player.id,
      fromTeam?.discord_role_id,
      `${seasonDisplayName(loadData())} roster release`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }

    if (person.discord_id && (activeMembership.role === "captain" || activeMembership.role === "vice_captain")) {
      await syncLeadershipRolesForUser(
        interaction,
        person.discord_id,
        "player",
        warnings,
        `${seasonDisplayName(loadData())} roster release`
      );
    }

    closeRosterMembership(activeMembership.id, {
      status: "released"
    }, {
      allowRosterLockOverride: true,
      allowTransactionWindowOverride: true
    });
    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "release",
      person_id: person.id,
      from_team_id: activeMembership.team_id,
      roster_role: activeMembership.role,
      roster_slot: activeMembership.roster_slot || null,
      roster_count: rosterCount(loadData(), seasonId, activeMembership.team_id),
      roblox_bust_url: person.roblox_bust_url || null,
      reason,
      ...transactionActor(interaction)
    });

    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await interaction.editReply(
      `Released ${mentionUser(player.id)} from ${fromTeam?.name || activeMembership.team_id}.${warningText}${sheetsWarning}`
    );
    return;
  }

  if (subcommand === "transfer") {
    const toTeam = resolveTeamOption(interaction, currentData);
    requireActiveSeasonTeam(currentData, toTeam.id);

    if (toTeam.id === activeMembership.team_id) {
      await interaction.editReply(`${mentionUser(player.id)} is already on ${toTeam.name}.`);
      return;
    }

    await validateBloxlinkVerified(interaction, player);

    const requestedRole = interaction.options.getString("role") || activeMembership.role || "player";
    const slot = nextRosterSlot(getActiveRosterForTeam(currentData, seasonId, toTeam.id), requestedRole);
    const role = roleForRosterSlot(slot, requestedRole);
    closeRosterMembership(activeMembership.id, {
      status: "transferred"
    }, {
      allowRosterLockOverride: true,
      allowTransactionWindowOverride: true
    });
    addRosterMembership({
      id: newRecordId("membership"),
      season_id: seasonId,
      team_id: toTeam.id,
      person_id: person.id,
      role,
      roster_slot: slot
    }, {
      allowRosterLockOverride: true,
      allowTransactionWindowOverride: true
    });
    const removeRoleWarning = await tryRemoveMemberRole(
      interaction,
      player.id,
      fromTeam?.discord_role_id,
      `${seasonDisplayName(loadData())} roster transfer`
    );
    const addRoleWarning = await tryAddMemberRole(interaction, player.id, toTeam.discord_role_id);

    if (removeRoleWarning) {
      warnings.push(removeRoleWarning);
    }

    if (addRoleWarning) {
      warnings.push(addRoleWarning);
    }

    if (role === "captain" || role === "vice_captain") {
      await syncLeadershipRolesForUser(
        interaction,
        player.id,
        role,
        warnings,
        `${seasonDisplayName(loadData())} roster transfer`
      );
    } else if (activeMembership.role === "captain" || activeMembership.role === "vice_captain") {
      await syncLeadershipRolesForUser(
        interaction,
        player.id,
        "player",
        warnings,
        `${seasonDisplayName(loadData())} roster transfer`
      );
    }

    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "transfer",
      person_id: person.id,
      from_team_id: activeMembership.team_id,
      to_team_id: toTeam.id,
      previous_roster_role: activeMembership.role,
      roster_role: role,
      roster_slot: slot,
      roster_count: rosterCount(loadData(), seasonId, toTeam.id),
      roblox_bust_url: person.roblox_bust_url || null,
      reason,
      ...transactionActor(interaction)
    });

    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await interaction.editReply(
      `Transferred ${mentionUser(player.id)} from ${fromTeam?.name || activeMembership.team_id} to ${toTeam.name} as ${rosterRoleLabel(role)} in slot ${slot}.${warningText}${sheetsWarning}`
    );
  }
}

function leadershipContextForUser(data, seasonId, userId) {
  return captainContextForUser(data, seasonId, userId, { captainOnly: false });
}

function requireLeadershipContext(interaction, data, seasonId) {
  const context = leadershipContextForUser(data, seasonId, interaction.user.id);

  if (!context) {
    throw new Error("Only your team's Captain or Vice Captain can use this command.");
  }

  return context;
}

function requireCaptainContext(interaction, data, seasonId) {
  const context = captainContextForUser(data, seasonId, interaction.user.id);

  if (!context) {
    throw new Error("Only your team's Captain can use this command.");
  }

  return context;
}

function findActiveMembershipForUser(data, seasonId, userId) {
  const person = getPersonByDiscordId(data, userId);
  const membership = person
    ? getActiveRosterMembership(data, seasonId, person.id)
    : null;

  return { person, membership };
}

function isSnakeableCaptain(data, seasonId, personId, membership = null) {
  const activeMembership = membership || getActiveRosterMembership(data, seasonId, personId);
  const seasonTeam = activeMembership
    ? getCurrentSeasonTeam(data, activeMembership.team_id)
    : null;

  return Boolean(
    activeMembership?.status === "active" &&
    activeMembership.role === "captain" &&
    Number(activeMembership.roster_slot) === 1 &&
    seasonTeam?.captain_person_id === personId &&
    seasonTeam.captain_snakeable === true &&
    Boolean(seasonTeam.eliminated_at)
  );
}

function leadershipRoleConfig(role) {
  return {
    captain: {
      id: config.roles.captain,
      label: "captain role"
    },
    vice_captain: {
      id: config.roles.viceCaptain,
      label: "vice captain role"
    }
  }[role] || null;
}

async function syncLeadershipRolesForUser(interaction, userId, role, warnings = [], reason = `${seasonDisplayName(loadData())} leadership update`) {
  for (const leadershipRole of ["captain", "vice_captain"]) {
    const roleConfig = leadershipRoleConfig(leadershipRole);
    const warning = leadershipRole === role
      ? await tryAddMemberRole(interaction, userId, roleConfig?.id, reason, roleConfig?.label)
      : await tryRemoveMemberRole(interaction, userId, roleConfig?.id, reason, roleConfig?.label);

    if (warning) {
      warnings.push(warning);
    }
  }

  return warnings;
}

function teamRosterSlotTaken(data, seasonId, teamId, slot, exceptPersonIds = new Set()) {
  return getActiveRosterForTeam(data, seasonId, teamId).find(
    (membership) =>
      Number(membership.roster_slot) === Number(slot) &&
      !exceptPersonIds.has(membership.person_id)
  ) || null;
}

async function addUserToTeamRoster(interaction, team, player, options = {}) {
  const seasonId = currentSeasonId(loadData());
  const warnings = options.warnings || [];
  const openingData = loadData();
  const openingPerson = getPersonByDiscordId(openingData, player.id);
  const openingMembership = openingPerson
    ? getActiveRosterMembership(openingData, seasonId, openingPerson.id)
    : null;

  assertAvlTransactionsOpen(openingData, {
    teamIds: [team.id],
    sourceTeamIds: [openingMembership?.team_id]
  });
  warnings.push(...await cleanupExpiredRosterLocks(interaction, openingData));

  const activeRoster = getActiveRosterForTeam(loadData(), seasonId, team.id);
  const slot = options.slot || nextRosterSlot(activeRoster, options.role || "player");
  await validateOrdinaryRosterRecruit(interaction, openingData, team, player, openingPerson);

  const person = ensurePersonForUser(loadData(), player, displayNameFromUser(player));

  if (await rejectIfRosterLocked(interaction, loadData(), seasonId, person, "be added or moved")) {
    return null;
  }

  const role = roleForRosterSlot(slot, options.role || "player");

  addRosterMembership({
    id: newRecordId("membership"),
    season_id: seasonId,
    team_id: team.id,
    person_id: person.id,
    role,
    roster_slot: slot
  });

  const roleWarning = await tryAddMemberRole(interaction, player.id, team.discord_role_id);

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  if (role === "captain" || role === "vice_captain") {
    await syncLeadershipRolesForUser(
      interaction,
      player.id,
      role,
      warnings,
      `${seasonDisplayName(loadData())} roster add`
    );
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "sign",
    person_id: person.id,
    to_team_id: team.id,
    roster_role: role,
    roster_slot: slot,
    roster_count: rosterCount(loadData(), seasonId, team.id),
    roblox_bust_url: person.roblox_bust_url || null,
    reason: options.reason || null,
    ...transactionActor(interaction)
  });

  return { person, role, slot, warnings };
}

async function removeMembershipFromTeamRoster(interaction, team, person, membership, options = {}) {
  const seasonId = currentSeasonId(loadData());
  const warnings = options.warnings || [];

  const openingData = loadData();

  assertAvlTransactionsOpen(openingData, { sourceTeamIds: [team.id] });
  warnings.push(...await cleanupExpiredRosterLocks(interaction, openingData));

  if (await rejectIfRosterLocked(interaction, openingData, seasonId, person, "leave or be removed")) {
    return null;
  }

  const roleWarning = person.discord_id
    ? await tryRemoveMemberRole(
        interaction,
        person.discord_id,
        team.discord_role_id,
        `${seasonDisplayName(loadData())} roster removal`
      )
    : null;

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  closeRosterMembership(membership.id, {
    status: options.status || "released"
  });

  const data = loadData();
  const seasonTeam = getCurrentSeasonTeam(data, team.id);

  if ((seasonTeam?.vice_captain_person_ids || []).includes(person.id)) {
    updateSeasonTeam(seasonId, team.id, {
      vice_captain_person_ids: (seasonTeam.vice_captain_person_ids || []).filter(
        (personId) => personId !== person.id
      )
    });
  }

  if (person.discord_id && (membership.role === "captain" || membership.role === "vice_captain")) {
    await syncLeadershipRolesForUser(
      interaction,
      person.discord_id,
      "player",
      warnings,
      `${seasonDisplayName(loadData())} roster removal`
    );
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: options.type || "release",
    person_id: person.id,
    from_team_id: team.id,
    roster_role: membership.role,
    roster_slot: membership.roster_slot || null,
    roster_count: rosterCount(loadData(), seasonId, team.id),
    roblox_bust_url: person.roblox_bust_url || null,
    reason: options.reason || null,
    ...transactionActor(interaction)
  });

  await refreshTrackedMessagesForTeamAfterCommit(team.id);

  return warnings;
}

function removePersonFromTeamLeadership(seasonId, teamId, personId) {
  const data = loadData();
  const seasonTeam = getCurrentSeasonTeam(data, teamId);

  if (!seasonTeam) {
    return;
  }

  const nextFields = {};

  if (seasonTeam.captain_person_id === personId) {
    nextFields.captain_person_id = null;
  }

  if ((seasonTeam.vice_captain_person_ids || []).includes(personId)) {
    nextFields.vice_captain_person_ids = (seasonTeam.vice_captain_person_ids || [])
      .filter((candidateId) => candidateId !== personId);
  }

  if (Object.keys(nextFields).length > 0) {
    updateSeasonTeam(seasonId, teamId, nextFields);
  }
}

async function forceCloseRosterMembership(interaction, membership, status, warnings = []) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const person = data.people.find((candidate) => candidate.id === membership.person_id);
  const team = getTeamById(data, membership.team_id);

  if (!person || !team) {
    throw new Error("The force transaction references a missing player or team.");
  }

  if (person.discord_id) {
    const roleWarning = await tryRemoveMemberRole(
      interaction,
      person.discord_id,
      team.discord_role_id,
      `${seasonDisplayName(data)} force transaction`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }
  }

  closeRosterMembership(
    membership.id,
    { status },
    {
      allowRosterLockOverride: true,
      allowTransactionWindowOverride: true
    }
  );
  removePersonFromTeamLeadership(seasonId, team.id, person.id);

  return { person, team };
}

function forceRosterOptionEntries(interaction) {
  const entries = [];

  for (const [name, slot] of [["c", 1], ["vc", 2]]) {
    const user = getOptionUser(interaction, name);

    if (user) {
      entries.push({ slot, user, role: roleForRosterSlot(slot) });
    }
  }

  for (let slot = 3; slot <= FORCE_ROSTER_MAX_SLOT; slot += 1) {
    const user = getOptionUser(interaction, String(slot));

    if (user) {
      entries.push({ slot, user, role: "player" });
    }
  }

  return entries;
}

function forceRosterRemovalUsers(interaction) {
  return Array.from({ length: FORCE_ROSTER_REMOVE_LIMIT }, (_, index) =>
    getOptionUser(interaction, `rmv${index + 1}`)
  ).filter(Boolean);
}

function planForcedRosterPlacements(openingRoster, entries, removedPersonIds = new Set()) {
  const selectedPersonIds = new Set(entries.map((entry) => entry.person.id));
  const reservedSlots = new Set(entries.map((entry) => Number(entry.slot)));
  const activeRoster = openingRoster.filter(
    (membership) => !removedPersonIds.has(membership.person_id)
  );
  const occupantBySlot = new Map(
    activeRoster.map((membership) => [Number(membership.roster_slot), membership])
  );
  const usedSlots = new Set(
    activeRoster
      .filter((membership) => !selectedPersonIds.has(membership.person_id))
      .map((membership) => Number(membership.roster_slot))
  );
  const displaced = [];

  for (const entry of entries) {
    const occupant = occupantBySlot.get(Number(entry.slot));

    if (!occupant || selectedPersonIds.has(occupant.person_id)) {
      continue;
    }

    usedSlots.delete(Number(entry.slot));
    const playerSlots = Array.from(
      { length: MAX_ROSTER_SIZE - 2 },
      (_, index) => index + 3
    );
    const preferredSlots = [
      ...playerSlots.filter((slot) => slot > Number(entry.slot)),
      ...playerSlots.filter((slot) => slot <= Number(entry.slot))
    ];
    const replacementSlot = preferredSlots.find(
      (slot) => !reservedSlots.has(slot) && !usedSlots.has(slot)
    );

    if (!replacementSlot) {
      throw new Error(
        `${entry.teamName || "The team"}'s roster is full. Force-remove a player before overriding an occupied slot.`
      );
    }

    usedSlots.add(replacementSlot);
    entry.overriddenMembership = occupant;
    displaced.push({
      membership: occupant,
      roster_slot: replacementSlot,
      role: "player"
    });
  }

  return displaced;
}

function planCaptainTransferMembershipUpdates(
  roster,
  targetMembership,
  previousCaptainMembership,
  makePreviousCaptainVice
) {
  const otherViceMemberships = makePreviousCaptainVice
    ? roster.filter(
        (membership) =>
          membership.id !== targetMembership.id &&
          membership.id !== previousCaptainMembership?.id &&
          (membership.role === "vice_captain" || Number(membership.roster_slot) === 2)
      )
    : [];
  const changingIds = new Set([
    targetMembership.id,
    previousCaptainMembership?.id,
    ...otherViceMemberships.map((membership) => membership.id)
  ].filter(Boolean));
  const usedSlots = new Set(
    roster
      .filter((membership) => !changingIds.has(membership.id))
      .map((membership) => Number(membership.roster_slot))
  );
  const updates = [{
    id: targetMembership.id,
    role: "captain",
    roster_slot: 1
  }];
  usedSlots.add(1);

  if (previousCaptainMembership && previousCaptainMembership.id !== targetMembership.id) {
    let demotionSlot;

    if (makePreviousCaptainVice) {
      demotionSlot = 2;
    } else {
      const targetOldSlot = Number(targetMembership.roster_slot);
      const candidates = [
        ...(targetOldSlot > 2 ? [targetOldSlot] : []),
        ...Array.from({ length: MAX_ROSTER_SIZE - 2 }, (_, index) => index + 3)
      ];
      demotionSlot = candidates.find((slot) => !usedSlots.has(slot));
    }

    if (!demotionSlot) {
      throw new Error(
        "The roster has no valid player slot for the outgoing Captain. Make them Vice Captain or remove a player first."
      );
    }

    updates.push({
      id: previousCaptainMembership.id,
      role: makePreviousCaptainVice ? "vice_captain" : "player",
      roster_slot: demotionSlot
    });
    usedSlots.add(demotionSlot);
  }

  for (const viceMembership of otherViceMemberships) {
    const targetOldSlot = Number(targetMembership.roster_slot);
    const candidates = [
      ...(targetOldSlot > 2 ? [targetOldSlot] : []),
      ...Array.from({ length: MAX_ROSTER_SIZE - 2 }, (_, index) => index + 3)
    ];
    const demotionSlot = candidates.find((slot) => !usedSlots.has(slot));

    if (!demotionSlot) {
      throw new Error(
        "The roster has no open player slot for the existing Vice Captain. Remove a player first."
      );
    }

    updates.push({
      id: viceMembership.id,
      role: "player",
      roster_slot: demotionSlot
    });
    usedSlots.add(demotionSlot);
  }

  return { updates, demotedViceMemberships: otherViceMemberships };
}

function normaliseForcedTeamLeadership(seasonId, teamId) {
  const roster = getActiveRosterForTeam(loadData(), seasonId, teamId);
  const captainMembership = roster.find((membership) => Number(membership.roster_slot) === 1) || null;
  const viceMembership = roster.find((membership) => Number(membership.roster_slot) === 2) || null;

  for (const membership of roster) {
    const role = roleForRosterSlot(Number(membership.roster_slot));

    if (membership.role !== role) {
      updateRosterMembership(membership.id, { role });
    }
  }

  updateSeasonTeam(seasonId, teamId, {
    captain_person_id: captainMembership?.person_id || null,
    vice_captain_person_ids: viceMembership ? [viceMembership.person_id] : []
  });
}

async function syncForcedLeadershipRoles(interaction, personIds, warnings) {
  const data = loadData();
  const seasonId = currentSeasonId(data);

  for (const personId of personIds) {
    const currentData = loadData();
    const person = currentData.people.find((candidate) => candidate.id === personId);

    if (!person?.discord_id) {
      continue;
    }

    const membership = getActiveRosterMembership(currentData, seasonId, person.id);
    const role = ["captain", "vice_captain"].includes(membership?.role)
      ? membership.role
      : "player";

    await syncLeadershipRolesForUser(
      interaction,
      person.discord_id,
      role,
      warnings,
      `${seasonDisplayName(currentData)} force transaction`
    );
  }
}

async function handleAvlForceRosterCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can force roster positions.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);
  const seasonTeam = requireActiveSeasonTeam(data, team.id);
  const entries = forceRosterOptionEntries(interaction);
  const removalUsers = forceRosterRemovalUsers(interaction);
  const warnings = [];

  if (entries.length === 0 && removalUsers.length === 0) {
    await interaction.editReply("Pick at least one roster position or removal.");
    return;
  }

  const seenUserIds = new Set();

  for (const user of [...entries.map((entry) => entry.user), ...removalUsers]) {
    if (seenUserIds.has(user.id)) {
      await interaction.editReply(`${mentionUser(user.id)} was selected more than once.`);
      return;
    }

    seenUserIds.add(user.id);
  }

  for (const entry of entries) {
    const person = ensurePersonForUser(loadData(), entry.user, displayNameFromUser(entry.user));
    entry.person = person;
    entry.previousMembership = getActiveRosterMembership(loadData(), seasonId, person.id);
    entry.previousTeamId = entry.previousMembership?.team_id || null;
    entry.previousSlot = entry.previousMembership?.roster_slot || null;
  }

  const removals = [];

  for (const user of removalUsers) {
    const { person, membership } = findActiveMembershipForUser(loadData(), seasonId, user.id);

    if (!person || !membership || membership.team_id !== team.id) {
      await interaction.editReply(`${mentionUser(user.id)} is not on ${team.name}'s active roster.`);
      return;
    }

    removals.push({ user, person, membership });
  }

  const removedPersonIds = new Set(removals.map((removal) => removal.person.id));
  const openingRoster = getActiveRosterForTeam(loadData(), seasonId, team.id);
  const displacedMemberships = planForcedRosterPlacements(
    openingRoster,
    entries.map((entry) => ({ ...entry, teamName: team.name })),
    removedPersonIds
  );

  for (const displaced of displacedMemberships) {
    const entry = entries.find(
      (candidate) => Number(candidate.slot) === Number(displaced.membership.roster_slot)
    );

    if (entry) {
      entry.overriddenMembership = displaced.membership;
      entry.overriddenRosterSlot = displaced.roster_slot;
    }
  }

  const finalPersonIds = new Set(
    openingRoster
      .filter((membership) => !removedPersonIds.has(membership.person_id))
      .map((membership) => membership.person_id)
  );

  for (const entry of entries) {
    finalPersonIds.add(entry.person.id);
  }

  if (finalPersonIds.size > MAX_ROSTER_SIZE) {
    await interaction.editReply(
      `${team.name} would exceed the roster limit: ${finalPersonIds.size}/${MAX_ROSTER_SIZE}.`
    );
    return;
  }

  const affectedPersonIds = new Set([
    seasonTeam.captain_person_id,
    ...(seasonTeam.vice_captain_person_ids || [])
  ].filter(Boolean));
  const removalTransactions = [];
  const membershipUpdates = [];
  const membershipAdditions = [];
  const now = new Date().toISOString();

  for (const removal of removals) {
    membershipUpdates.push({
      id: removal.membership.id,
      status: "force_removed",
      left_at: now
    });
    affectedPersonIds.add(removal.person.id);
    removalTransactions.push({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "force_remove",
      person_id: removal.person.id,
      from_team_id: team.id,
      roster_role: removal.membership.role,
      roster_slot: removal.membership.roster_slot || null,
      roblox_bust_url: removal.person.roblox_bust_url || null,
      ...transactionActor(interaction)
    });
  }

  for (const displaced of displacedMemberships) {
    membershipUpdates.push({
      id: displaced.membership.id,
      role: displaced.role,
      roster_slot: displaced.roster_slot
    });
    affectedPersonIds.add(displaced.membership.person_id);
  }

  for (const entry of entries) {
    const currentMembership = entry.previousMembership;

    if (currentMembership && currentMembership.team_id !== team.id) {
      membershipUpdates.push({
        id: currentMembership.id,
        status: "force_transferred",
        left_at: now
      });
    }

    if (currentMembership?.team_id === team.id) {
      membershipUpdates.push({
        id: currentMembership.id,
        role: entry.role,
        roster_slot: entry.slot
      });
    } else {
      membershipAdditions.push({
        id: newRecordId("membership"),
        season_id: seasonId,
        team_id: team.id,
        person_id: entry.person.id,
        role: entry.role,
        roster_slot: entry.slot
      });
    }

    affectedPersonIds.add(entry.person.id);
  }

  applyRosterMembershipChanges({
    updates: membershipUpdates,
    additions: membershipAdditions
  }, {
    allowRosterLockOverride: true,
    allowTransactionWindowOverride: true
  });

  for (const removal of removals) {
    const roleWarning = await tryRemoveMemberRole(
      interaction,
      removal.user.id,
      team.discord_role_id,
      `${seasonDisplayName(data)} force transaction`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }

    removePersonFromTeamLeadership(seasonId, team.id, removal.person.id);
  }

  for (const entry of entries) {
    if (entry.previousMembership && entry.previousTeamId !== team.id) {
      const previousTeam = getTeamById(loadData(), entry.previousTeamId);
      const removeRoleWarning = await tryRemoveMemberRole(
        interaction,
        entry.user.id,
        previousTeam?.discord_role_id,
        `${seasonDisplayName(data)} force transaction`
      );

      if (removeRoleWarning) {
        warnings.push(removeRoleWarning);
      }

      removePersonFromTeamLeadership(seasonId, entry.previousTeamId, entry.person.id);
    }

    const roleWarning = await tryAddMemberRole(
      interaction,
      entry.user.id,
      team.discord_role_id,
      `${seasonDisplayName(data)} force transaction`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }
  }

  normaliseForcedTeamLeadership(seasonId, team.id);
  await syncForcedLeadershipRoles(interaction, affectedPersonIds, warnings);

  const finalRosterCount = rosterCount(loadData(), seasonId, team.id);

  for (const transaction of removalTransactions) {
    await appendAndPostTransaction({
      ...transaction,
      roster_count: finalRosterCount
    }, { title: "Force Transaction" });
  }

  for (const entry of entries) {
    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "force_roster",
      person_id: entry.person.id,
      team_id: team.id,
      from_team_id: entry.previousTeamId && entry.previousTeamId !== team.id
        ? entry.previousTeamId
        : null,
      to_team_id: team.id,
      previous_team_id: entry.previousTeamId,
      previous_roster_slot: entry.previousSlot,
      roster_role: entry.role,
      roster_slot: entry.slot,
      roster_count: finalRosterCount,
      overridden_person_id: entry.overriddenMembership?.person_id || null,
      overridden_roster_slot: entry.overriddenRosterSlot || null,
      roblox_bust_url: entry.person.roblox_bust_url || null,
      ...transactionActor(interaction)
    }, { title: "Force Transaction" });
  }

  const affectedTeamIds = new Set([
    team.id,
    ...entries.map((entry) => entry.previousTeamId).filter(Boolean)
  ]);

  for (const teamId of affectedTeamIds) {
    await refreshTrackedMessagesForTeamAfterCommit(teamId);
  }
  const sheetsWarning = await syncTeamsSheetWarning();
  const summaryLines = entries.map((entry) => {
    const slot = entry.slot === 1 ? "C." : entry.slot === 2 ? "Vice Captain" : `${entry.slot}.`;
    const overriddenPerson = entry.overriddenMembership
      ? loadData().people.find((person) => person.id === entry.overriddenMembership.person_id)
      : null;
    const displacementText = entry.overriddenMembership
      ? `; moved ${overriddenPerson?.discord_id ? mentionUser(overriddenPerson.discord_id) : overriddenPerson?.display_name || "the previous occupant"} to slot ${entry.overriddenRosterSlot}`
      : "";
    return `Set ${slot} to ${mentionUser(entry.user.id)}${displacementText}.`;
  });

  summaryLines.push(...removals.map((removal) => `Removed ${mentionUser(removal.user.id)}.`));
  const warningText = warnings.length > 0
    ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";
  await interaction.editReply(
    [`Force transaction complete for ${team.name}.`, ...summaryLines].join("\n") + warningText + sheetsWarning
  );
}

async function handleAvlForceAddCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can force-add players.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);
  const player = interaction.options.getUser("player", true);
  const reason = getOptionString(interaction, "reason")?.trim() || null;
  const warnings = [];
  let person = ensurePersonForUser(loadData(), player, displayNameFromUser(player));
  const membership = getActiveRosterMembership(loadData(), seasonId, person.id);

  if (membership?.team_id === team.id) {
    await interaction.editReply(`${mentionUser(player.id)} is already on ${team.name}.`);
    return;
  }

  if (rosterCount(loadData(), seasonId, team.id) >= MAX_ROSTER_SIZE) {
    await interaction.editReply(`${team.name}'s roster is full at ${MAX_ROSTER_SIZE}/${MAX_ROSTER_SIZE}.`);
    return;
  }

  const previousTeamId = membership?.team_id || null;
  const previousSlot = membership?.roster_slot || null;

  if (membership) {
    await forceCloseRosterMembership(interaction, membership, "force_transferred", warnings);
  }

  const slot = nextRosterSlot(getActiveRosterForTeam(loadData(), seasonId, team.id), "player");
  addRosterMembership({
    id: newRecordId("membership"),
    season_id: seasonId,
    team_id: team.id,
    person_id: person.id,
    role: "player",
    roster_slot: slot
  }, {
    allowRosterLockOverride: true,
    allowTransactionWindowOverride: true
  });

  const roleWarning = await tryAddMemberRole(
    interaction,
    player.id,
    team.discord_role_id,
    `${seasonDisplayName(data)} force transaction`
  );

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  await syncForcedLeadershipRoles(interaction, new Set([person.id]), warnings);
  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "force_add",
    person_id: person.id,
    from_team_id: previousTeamId,
    to_team_id: team.id,
    previous_team_id: previousTeamId,
    previous_roster_slot: previousSlot,
    roster_role: "player",
    roster_slot: slot,
    roster_count: rosterCount(loadData(), seasonId, team.id),
    roblox_bust_url: person.roblox_bust_url || null,
    reason,
    ...transactionActor(interaction)
  }, { title: "Force Transaction" });

  for (const teamId of new Set([team.id, previousTeamId].filter(Boolean))) {
    await refreshTrackedMessagesForTeamAfterCommit(teamId);
  }

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Force-added ${mentionUser(player.id)} to ${team.name}.${warningText}${sheetsWarning}`);
}

async function handleAvlForceRemoveCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can force-remove players.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);
  const player = interaction.options.getUser("player", true);
  const reason = getOptionString(interaction, "reason")?.trim() || null;
  const warnings = [];
  const { person, membership } = findActiveMembershipForUser(loadData(), seasonId, player.id);

  if (!person || !membership || membership.team_id !== team.id) {
    await interaction.editReply(`${mentionUser(player.id)} is not on ${team.name}'s active roster.`);
    return;
  }

  await forceCloseRosterMembership(interaction, membership, "force_removed", warnings);
  await syncForcedLeadershipRoles(interaction, new Set([person.id]), warnings);
  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "force_remove",
    person_id: person.id,
    from_team_id: team.id,
    roster_role: membership.role,
    roster_slot: membership.roster_slot || null,
    roster_count: rosterCount(loadData(), seasonId, team.id),
    roblox_bust_url: person.roblox_bust_url || null,
    reason,
    ...transactionActor(interaction)
  }, { title: "Force Transaction" });

  await refreshTrackedMessagesForTeamAfterCommit(team.id);

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Force-removed ${mentionUser(player.id)} from ${team.name}.${warningText}${sheetsWarning}`);
}

async function handleRosterLockRefreshCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can refresh roster locks.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (!interaction.deferred && !interaction.replied) {
    await ensureEphemeralDeferred(interaction);
  }
  const result = await refreshRosterLocksFromSpreadsheet(interaction, loadData());
  const warningText = result.warnings.length > 0
    ? `\n${result.warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";
  await interaction.editReply(
    `Refreshed the spreadsheet-authoritative roster-lock set: ${result.locked} locked player(s).${warningText}`
  );
}

async function handleAvlRosterUnlockCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can unlock match-deadline rosters.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);
  const data = loadData();
  const team = resolveTeamOption(interaction, data);
  const lock = findMatchDeadlineTeamLock(data, currentSeasonId(data), team.id);

  if (!lock) {
    await interaction.editReply(`${team.name} does not have an active match-deadline roster lock.`);
    return;
  }

  const result = await clearMatchDeadlineRosterLocks(interaction, {
    seasonId: currentSeasonId(data),
    teamIds: [team.id],
    actorId: interaction.user.id,
    reason: `manually unlocked by ${userDisplayName(interaction)}`
  });
  const warningText = result.warnings.length > 0
    ? `\n${result.warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";
  await interaction.editReply(
    `Unlocked ${team.name}'s match-deadline roster lock and reconciled ${result.reconciledMemberships} stored membership lock(s).${warningText}`
  );
}

async function handleAvlAddCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const warnings = await cleanupExpiredRosterLocks(interaction, data);
  const context = requireLeadershipContext(interaction, data, seasonId);
  const teamLock = findMatchDeadlineTeamLock(data, seasonId, context.team.id);
  if (teamLock) {
    await interaction.editReply(matchDeadlineTeamLockMessage(data, teamLock));
    return;
  }
  const player = interaction.options.getUser("player", true);
  let { person, membership } = findActiveMembershipForUser(loadData(), seasonId, player.id);

  assertAvlTransactionsOpen(loadData(), {
    teamIds: [context.team.id],
    sourceTeamIds: [membership?.team_id]
  });

  if (membership?.team_id === context.team.id) {
    await interaction.editReply(`${mentionUser(player.id)} is already on ${context.team.name}.`);
    return;
  }

  const blockError = teamTransactionBlockError(
    loadData(),
    seasonId,
    context.team.id,
    player.id
  );

  if (blockError) {
    await interaction.editReply(blockError);
    return;
  }

  if (membership && interaction.commandName !== "avlsnake") {
    await interaction.editReply(`${mentionUser(player.id)} is already on a team. Use \`/avlsnake\` to ask them to transfer.`);
    return;
  }
  if (!membership && interaction.commandName === "avlsnake") {
    await interaction.editReply("This player is not on a team. Use `/avladd` instead.");
    return;
  }
  if (membership && person) {
    if (await rejectIfRosterLocked(interaction, loadData(), seasonId, person, "move to another team")) {
      return;
    }

    const targetMember = await validateBloxlinkVerified(interaction, player);
    if (playerStatus.hasStatusRole(targetMember, 'Roster Locked', ROSTER_LOCKED_ROLE_ID)) {
      await interaction.editReply('This player is roster locked.');
      return;
    }
    const fromTeam = getTeamById(loadData(), membership.team_id);
    const fromSeasonTeam = getCurrentSeasonTeam(loadData(), membership.team_id);

    const targetIsCaptain =
      membership.role === "captain" ||
      fromSeasonTeam?.captain_person_id === person.id;

    if (
      targetIsCaptain &&
      !isSnakeableCaptain(loadData(), seasonId, person.id, membership)
    ) {
      await interaction.editReply(
        `${mentionUser(player.id)} is the captain of ${fromTeam?.name || "their current team"} and cannot be snake requested. Captaincy must be transferred first.`
      );
      return;
    }

    const promptContent = `${mentionUser(player.id)}, ${context.team.name} wants to add you from ${fromTeam?.name || "your current team"}. Only you can accept or deny; the requester can revoke. This request expires when transactions close.`;
    const transaction = appendTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "transfer",
      status: "pending_acceptance",
      transaction_log_kind: "customTransactions",
      person_id: person.id,
      target_user_id: player.id,
      source_membership_id: membership.id,
      from_team_id: membership.team_id,
      to_team_id: context.team.id,
      requester_person_id: context.person.id,
      requester_membership_id: context.membership.id,
      previous_roster_role: membership.role,
      previous_roster_slot: membership.roster_slot || null,
      requested_by_user_id: interaction.user.id,
      requested_by_display: userDisplayName(interaction),
      expires_at: transactionWindowExpiry(loadData(), loadState(), [membership.team_id, context.team.id]),
      expires_on_transaction_close: true,
      prompt_delivery: createTransactionPromptDelivery(
        "snake_transfer",
        promptContent,
        {
          allowedUserIds: [player.id, interaction.user.id]
        }
      ),
      ...transactionActor(interaction)
    });
    await supersedeCorrespondingRosterRequests(transaction);
    await queueTransactionPrompt(transaction);
    await interaction.editReply(
      `${mentionUser(player.id)} is currently on ${fromTeam?.name || "another team"}. Sent a snake transaction prompt in <#${channelIdForKind("customTransactions")}>.`
    );
    return;
  }

  if (playerStatus.requiresRosterConsent(data, person)) {
    const targetMember = await validateBloxlinkVerified(interaction, player);
    if (playerStatus.hasStatusRole(targetMember, 'Roster Locked', ROSTER_LOCKED_ROLE_ID)) {
      await interaction.editReply('This player is roster locked.');
      return;
    }

    if (await rejectIfRosterLocked(interaction, loadData(), seasonId, person, "be added")) {
      return;
    }

    // Validate that the team has room now; acceptance validates it again.
    nextRosterSlot(getActiveRosterForTeam(loadData(), seasonId, context.team.id), "player");

    const promptContent = `${mentionUser(player.id)}, ${context.team.name} wants to add you. Because you previously removed yourself from a team, only you can accept or deny this invitation; a current Captain or Vice Captain of ${context.team.name} can revoke it. This request expires when transactions close.`;
    const transaction = appendTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "sign",
      action: "consent_add",
      status: "pending_acceptance",
      transaction_log_kind: "customTransactions",
      person_id: person.id,
      target_user_id: player.id,
      to_team_id: context.team.id,
      requester_person_id: context.person.id,
      requester_membership_id: context.membership.id,
      requested_by_user_id: interaction.user.id,
      requested_by_display: userDisplayName(interaction),
      expires_at: transactionWindowExpiry(loadData(), loadState(), [context.team.id]),
      expires_on_transaction_close: true,
      prompt_delivery: createTransactionPromptDelivery(
        "roster_add_consent",
        promptContent,
        {
          allowedUserIds: [player.id, interaction.user.id]
        }
      ),
      ...transactionActor(interaction)
    });
    await supersedeCorrespondingRosterRequests(transaction);
    await queueTransactionPrompt(transaction);
    await interaction.editReply(
      `${mentionUser(player.id)} previously self-removed from a team, so they must accept the roster invitation in <#${channelIdForKind("customTransactions")}>.`
    );
    return;
  }

  const addition = await addUserToTeamRoster(interaction, context.team, player, { warnings });

  if (!addition) {
    return;
  }

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Added ${mentionUser(player.id)} to ${context.team.name}.${warningText}${sheetsWarning}`);
}

async function handleAvlRemoveCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const context = requireLeadershipContext(interaction, data, seasonId);
  const player = interaction.options.getUser("player", true);
  const warnings = [];
  const { person, membership } = findActiveMembershipForUser(loadData(), seasonId, player.id);

  if (!person || !membership || membership.team_id !== context.team.id) {
    await interaction.editReply(`${mentionUser(player.id)} is not on ${context.team.name}'s active roster.`);
    return;
  }

  if (player.id === interaction.user.id) {
    await interaction.editReply(
      "Use `/avlselfremove` to remove yourself so the required confirmation and future roster-consent protection are applied."
    );
    return;
  }

  if (membership.role === "captain" || context.seasonTeam.captain_person_id === person.id) {
    await interaction.editReply("Captains cannot be removed with `/avlremove`; use `/avlcaptaintransfer` or `/avldisband` first.");
    return;
  }

  const removal = await removeMembershipFromTeamRoster(interaction, context.team, person, membership, { warnings });

  if (!removal) {
    return;
  }

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Removed ${mentionUser(player.id)} from ${context.team.name}.${warningText}${sheetsWarning}`);
}

function avlRosterOptionEntries(interaction) {
  const entries = [];
  const vc = getOptionUser(interaction, "vc");

  if (vc) {
    entries.push({ slot: 2, user: vc, role: "vice_captain" });
  }

  for (let slot = 3; slot <= MAX_ROSTER_SIZE; slot += 1) {
    const user = getOptionUser(interaction, String(slot));

    if (user) {
      entries.push({ slot, user, role: "player" });
    }
  }

  return entries;
}

async function handleAvlRosterCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = requireLeadershipContext(interaction, data, seasonId);
  const entries = avlRosterOptionEntries(interaction);
  const warnings = [];

  if (entries.length === 0) {
    await interaction.editReply("Pick at least one roster slot to update.");
    return;
  }

  if (
    context.membership.role !== "captain" &&
    entries.some((entry) => entry.slot === 2 || entry.user.id === interaction.user.id)
  ) {
    await interaction.editReply(
      "Only the Captain can change the Vice Captain slot, and leaders cannot use `/avlroster` to bypass their own confirmation workflow."
    );
    return;
  }

  const seenUsers = new Set();
  const selectedPersonIds = new Set();

  for (const entry of entries) {
    if (seenUsers.has(entry.user.id)) {
      await interaction.editReply(`${mentionUser(entry.user.id)} was selected more than once.`);
      return;
    }

    seenUsers.add(entry.user.id);

    const { person, membership } = findActiveMembershipForUser(loadData(), seasonId, entry.user.id);

    if (!person || !membership || membership.team_id !== context.team.id) {
      await interaction.editReply(`${mentionUser(entry.user.id)} must already be on ${context.team.name}.`);
      return;
    }

    if (membership.role === "captain" || context.seasonTeam.captain_person_id === person.id) {
      await interaction.editReply("The Captain cannot be moved with `/avlroster`.");
      return;
    }

    selectedPersonIds.add(person.id);
    entry.person = person;
    entry.membership = membership;
  }

  for (const entry of entries) {
    const occupant = teamRosterSlotTaken(loadData(), seasonId, context.team.id, entry.slot, selectedPersonIds);

    if (occupant) {
      const occupantPerson = loadData().people.find((person) => person.id === occupant.person_id);
      await interaction.editReply(`Slot ${entry.slot} is already taken by ${occupantPerson?.discord_id ? mentionUser(occupantPerson.discord_id) : occupant.person_id}.`);
      return;
    }
  }

  applyRosterMembershipChanges({
    updates: entries.map((entry) => ({
      id: entry.membership.id,
      role: entry.role,
      roster_slot: entry.slot
    }))
  });

  const vcEntry = entries.find((entry) => entry.slot === 2);

  if (vcEntry) {
    for (const previousVicePersonId of context.seasonTeam.vice_captain_person_ids || []) {
      if (previousVicePersonId === vcEntry.person.id) {
        continue;
      }

      const previousVice = loadData().people.find((person) => person.id === previousVicePersonId);

      if (previousVice?.discord_id) {
        await syncLeadershipRolesForUser(
          interaction,
          previousVice.discord_id,
          "player",
          warnings,
          `${seasonDisplayName(data)} roster slot update`
        );
      }
    }

    updateSeasonTeam(seasonId, context.team.id, {
      vice_captain_person_ids: [vcEntry.person.id]
    });

    if (vcEntry.person.discord_id) {
      await syncLeadershipRolesForUser(
        interaction,
        vcEntry.person.discord_id,
        "vice_captain",
        warnings,
        `${seasonDisplayName(data)} roster slot update`
      );
    }
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "roster_update",
    team_id: context.team.id,
    roster_updates: entries.map((entry) => ({
      person_id: entry.person.id,
      roster_slot: entry.slot,
      role: entry.role
    })),
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Updated ${context.team.name}'s roster slots.${warningText}${sheetsWarning}`);
}

function confirmationRow(transactionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`avl_confirm:confirm:${transactionId}`)
      .setLabel("Confirm")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`avl_confirm:cancel:${transactionId}`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Secondary)
  );
}

async function createPendingConfirmation(interaction, transaction, message) {
  const record = appendTransaction({
    ...transaction,
    id: transaction.id || newRecordId("txn"),
    status: "pending_confirmation",
    requested_by_user_id: interaction.user.id,
    requested_by_display: userDisplayName(interaction),
    expires_at: new Date(Date.now() + TRANSACTION_REQUEST_TTL_MS).toISOString(),
    ...transactionActor(interaction)
  });

  await interaction.reply({
    content: message,
    components: [confirmationRow(record.id)],
    flags: MessageFlags.Ephemeral
  });

  await scheduleTransactionExpiryJob(record);
}

function pendingConfirmationPermissionError(data, seasonId, transaction, userId) {
  const allowedTypes = {
    vice_add: "vice_change",
    vice_remove: "vice_change",
    disband: "team_disbanded",
    self_remove: "leave"
  };

  if (
    !transaction ||
    transaction.status !== "pending_confirmation" ||
    allowedTypes[transaction.action] !== transaction.type
  ) {
    return "This confirmation action is not permitted.";
  }

  if (transaction.requested_by_user_id !== userId) {
    return "Only the user who created this confirmation can answer it.";
  }

  const team = getTeamById(data, transaction.team_id);
  const seasonTeam = getCurrentSeasonTeam(data, transaction.team_id);

  if (!team || !seasonTeam || seasonTeam.status !== "active") {
    return "The team attached to this confirmation is no longer active.";
  }

  if (transaction.action === "disband") {
    const captainContext = captainContextForUser(data, seasonId, userId);

    if (
      !captainContext ||
      captainContext.team.id !== team.id ||
      captainContext.membership.id !== transaction.requester_membership_id
    ) {
      return "You are no longer the active Captain who created this disband confirmation.";
    }

    return null;
  }

  const person = getPersonByDiscordId(data, userId);
  const membership = person
    ? getActiveRosterMembership(data, seasonId, person.id)
    : null;

  if (transaction.action === "self_remove") {
    if (
      !person ||
      !membership ||
      membership.id !== transaction.requester_membership_id ||
      membership.team_id !== team.id ||
      transaction.person_id !== person.id
    ) {
      return "Your roster membership changed after this confirmation was created.";
    }

    if (
      membership.role === "captain" ||
      Number(membership.roster_slot) === 1 ||
      seasonTeam.captain_person_id === person.id
    ) {
      return "Captains cannot remove themselves. Transfer captaincy first.";
    }

    return null;
  }

  const leadershipContext = leadershipContextForUser(data, seasonId, userId);
  const targetPerson = data.people.find(
    (candidate) => candidate.id === transaction.person_id
  );
  const targetMembership = targetPerson
    ? getActiveRosterMembership(data, seasonId, targetPerson.id)
    : null;

  if (
    !leadershipContext ||
    leadershipContext.role !== "vice_captain" ||
    leadershipContext.team.id !== team.id ||
    leadershipContext.person.id !== transaction.actor_person_id ||
    leadershipContext.membership.id !== transaction.requester_membership_id
  ) {
    return "You are no longer the active Vice Captain who created this confirmation.";
  }

  if (
    !targetPerson ||
    !targetMembership ||
    targetMembership.id !== transaction.target_membership_id ||
    targetMembership.team_id !== team.id
  ) {
    return "The target player's roster membership changed after this confirmation was created.";
  }

  if (transaction.action === "vice_add") {
    if (
      targetPerson.id === leadershipContext.person.id ||
      targetMembership.role === "captain" ||
      Number(targetMembership.roster_slot) === 1 ||
      seasonTeam.captain_person_id === targetPerson.id
    ) {
      return "That player cannot be assigned Vice Captain through this confirmation.";
    }
  }

  if (
    transaction.action === "vice_remove" &&
    (
      targetPerson.id !== leadershipContext.person.id ||
      targetMembership.role !== "vice_captain" ||
      !(seasonTeam.vice_captain_person_ids || []).includes(targetPerson.id)
    )
  ) {
    return "This Vice Captain removal is no longer valid.";
  }

  return null;
}

async function validateOrdinaryRosterRecruit(interaction, data, team, user, person) {
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data, { teamIds: [team.id] });
  const block = teamTransactionBlockError(data, seasonId, team.id, user.id);
  if (block) throw Error(block);
  if (playerStatus.requiresRosterConsent(data, person)) {
    throw Error('This player must accept a roster invitation. Use /avladd to request their consent.');
  }
  const lock = findMatchDeadlineTeamLock(data, seasonId, team.id);
  if (lock) throw Error(matchDeadlineTeamLockMessage(data, lock));
  const member = await validateBloxlinkVerified(interaction, user, true);
  if (data.state?.roster_locked_discord_ids?.includes(user.id) || playerStatus.hasStatusRole(member, 'Roster Locked', ROSTER_LOCKED_ROLE_ID)) {
    throw Error('This player has the Roster Locked role and cannot join a team.');
  }
}

async function applyViceChange(interaction, team, targetPerson, targetMembership, warnings = []) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const previousTeamId = targetMembership?.team_id;
  const alreadyOnTeam = previousTeamId === team.id;
  if (targetMembership && !alreadyOnTeam) throw Error('This player belongs to another team. Use /avlsnake to request their transfer before promoting them.');
  if (targetMembership && (targetMembership.role === 'captain' || Number(targetMembership.roster_slot) === 1 ||
      getCurrentSeasonTeam(data, team.id)?.captain_person_id === targetPerson.id)) {
    throw Error('Transfer captaincy before assigning the current Captain to the Vice Captain slot.');
  }
  if (!alreadyOnTeam) await validateOrdinaryRosterRecruit(interaction, data, team, { id: targetPerson.discord_id }, targetPerson);
  const targetOldSlot = Number(targetMembership?.roster_slot);
  const roster = getActiveRosterForTeam(data, seasonId, team.id);
  const rosterLimit = seasonId === "s5" ? 12 : MAX_ROSTER_SIZE;
  if (!alreadyOnTeam && roster.length >= rosterLimit) {
    throw new Error(`${team.name}'s roster is full at ${rosterLimit}/${rosterLimit}.`);
  }
  const previousVices = roster.filter(
    (membership) =>
      membership.id !== targetMembership?.id &&
      (membership.role === "vice_captain" || Number(membership.roster_slot) === 2)
  );
  const changingIds = new Set([
    targetMembership?.id,
    ...previousVices.map((membership) => membership.id)
  ]);
  const usedSlots = new Set(
    roster
      .filter((membership) => !changingIds.has(membership.id))
      .map((membership) => Number(membership.roster_slot))
  );
  const updates = [];
  const additions = [];
  if (alreadyOnTeam) {
    updates.push({ id: targetMembership.id, role: "vice_captain", roster_slot: 2 });
  } else {
    additions.push({
      id: newRecordId("membership"), season_id: seasonId, team_id: team.id,
      person_id: targetPerson.id, role: "vice_captain", roster_slot: 2
    });
  }
  usedSlots.add(2);

  for (const membership of previousVices) {
    const candidates = [
      ...(alreadyOnTeam && targetOldSlot > 2 ? [targetOldSlot] : []),
      ...Array.from({ length: rosterLimit - 2 }, (_, index) => index + 3)
    ];
    const demotionSlot = candidates.find((slot) => !usedSlots.has(slot));

    if (!demotionSlot) {
      throw new Error("The roster has no open player slot for the outgoing Vice Captain.");
    }

    usedSlots.add(demotionSlot);
    updates.push({
      id: membership.id,
      role: "player",
      roster_slot: demotionSlot
    });
  }

  applyRosterMembershipChanges({ updates, additions }, { allowTransactionWindowOverride: alreadyOnTeam });
  if (!alreadyOnTeam && targetPerson.discord_id) {
    const warning = await tryAddMemberRole(interaction, targetPerson.discord_id, team.discord_role_id);
    if (warning) warnings.push(warning);
  }

  for (const membership of previousVices) {
    const demotedPerson = loadData().people.find((person) => person.id === membership.person_id);

    if (demotedPerson?.discord_id) {
      await syncLeadershipRolesForUser(
        interaction,
        demotedPerson.discord_id,
        "player",
        warnings,
        `${seasonDisplayName(loadData())} vice captain change`
      );
    }
  }

  updateSeasonTeam(seasonId, team.id, {
    vice_captain_person_ids: [targetPerson.id]
  });

  if (targetPerson.discord_id) {
    await syncLeadershipRolesForUser(
      interaction,
      targetPerson.discord_id,
      "vice_captain",
      warnings,
      `${seasonDisplayName(loadData())} vice captain change`
    );
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "vice_change",
    team_id: team.id,
    person_id: targetPerson.id,
    ...transactionActor(interaction)
  }, { custom: true });

  await refreshTrackedMessagesForTeamAfterCommit(team.id);

  return warnings;
}

async function removeViceCaptain(interaction, team, targetPerson, targetMembership, warnings = []) {
  const seasonId = currentSeasonId(loadData());
  const seasonTeam = getCurrentSeasonTeam(loadData(), team.id);

  updateRosterMembership(targetMembership.id, {
    role: "player",
    roster_slot: nextRosterSlot(
      getActiveRosterForTeam(loadData(), seasonId, team.id).filter((item) => item.id !== targetMembership.id),
      "player"
    )
  });
  updateSeasonTeam(seasonId, team.id, {
    vice_captain_person_ids: (seasonTeam?.vice_captain_person_ids || []).filter(
      (personId) => personId !== targetPerson.id
    )
  });

  if (targetPerson.discord_id) {
    await syncLeadershipRolesForUser(
      interaction,
      targetPerson.discord_id,
      "player",
      warnings,
      `${seasonDisplayName(loadData())} vice captain removal`
    );
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "vice_change",
    team_id: team.id,
    person_id: targetPerson.id,
    removed: true,
    ...transactionActor(interaction)
  }, { custom: true });

  await refreshTrackedMessagesForTeamAfterCommit(team.id);

  return warnings;
}

async function handleAvlViceAddCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = requireLeadershipContext(interaction, data, seasonId);
  const target = interaction.options.getUser("player", true);
  const { person, membership } = findActiveMembershipForUser(data, seasonId, target.id);
  if (membership?.team_id === context.team.id && membership.role === "vice_captain") {
    await interaction.reply({
      content: `${mentionUser(target.id)} is already the Vice Captain.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);
  const warnings = [];
  const targetPerson = person || ensurePersonForUser(data, target, displayNameFromUser(target));
  await applyViceChange(interaction, context.team, targetPerson, membership, warnings);
  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Made ${mentionUser(target.id)} Vice Captain for ${context.team.name}.${warningText}${sheetsWarning}`);
}

async function handleAvlViceRemoveCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = requireLeadershipContext(interaction, data, seasonId);
  const target = interaction.options.getUser("player", true);
  const { person, membership } = findActiveMembershipForUser(data, seasonId, target.id);

  if (!person || !membership || membership.team_id !== context.team.id || membership.role !== "vice_captain") {
    await interaction.reply({
      content: `${mentionUser(target.id)} is not ${context.team.name}'s Vice Captain.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (context.role === "vice_captain" && context.person.id !== person.id) {
    await interaction.reply({
      content: "Vice Captains can only remove themselves from Vice Captain.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (context.role === "vice_captain") {
    await createPendingConfirmation(interaction, {
      season_id: seasonId,
      type: "vice_change",
      action: "vice_remove",
      team_id: context.team.id,
      person_id: person.id,
      actor_person_id: context.person.id,
      requester_membership_id: context.membership.id,
      target_membership_id: membership.id
    }, "Confirm demoting yourself from Vice Captain to Player?");
    return;
  }

  await ensureEphemeralDeferred(interaction);
  const warnings = [];
  await removeViceCaptain(interaction, context.team, person, membership, warnings);
  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Removed ${mentionUser(target.id)} as Vice Captain for ${context.team.name}.${warningText}${sheetsWarning}`);
}

async function handleAvlCaptainTransferCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const context = requireCaptainContext(interaction, data, seasonId);
  const target = interaction.options.getUser("player", true);
  const makeMeVice = interaction.options.getString("makemevice") === "true";

  if (target.id === interaction.user.id) {
    await interaction.reply({
      content: "You are already the Captain.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const { person, membership } = findActiveMembershipForUser(data, seasonId, target.id);

  if (!person || !membership || membership.team_id !== context.team.id) {
    await interaction.reply({
      content: `${mentionUser(target.id)} must already be on ${context.team.name}.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await createCaptainTransferRequest(interaction, context, person, makeMeVice);
  await interaction.reply({
    content: `Sent ${mentionUser(target.id)} a captain transfer request in <#${channelIdForKind("customTransactions")}>.`,
    flags: MessageFlags.Ephemeral
  });
}

function captainTransferRequestRow(transactionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`captain_transfer:accept:${transactionId}`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`captain_transfer:deny:${transactionId}`)
      .setLabel("Deny")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`captain_transfer:revoke:${transactionId}`)
      .setLabel("Revoke")
      .setStyle(ButtonStyle.Secondary)
  );
}

function snakeTransferRequestRow(transactionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`snake_transfer:accept:${transactionId}`)
      .setLabel("Snake")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`snake_transfer:deny:${transactionId}`)
      .setLabel("Deny")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`snake_transfer:block:${transactionId}`)
      .setLabel("Block")
      .setStyle(ButtonStyle.Secondary)
  );
}

function rosterAddConsentRequestRow(transactionId) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`roster_add_consent:accept:${transactionId}`)
      .setLabel("Accept")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`roster_add_consent:deny:${transactionId}`)
      .setLabel("Deny")
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId(`roster_add_consent:revoke:${transactionId}`)
      .setLabel("Revoke")
      .setStyle(ButtonStyle.Secondary)
  );
}

function isRosterConsentRequest(transaction) {
  return transaction.type === 'transfer' || (transaction.type === 'sign' && transaction.action === 'consent_add');
}

function expireRosterRequest(transaction, reason) {
  const now = new Date().toISOString();
  return updateTransaction(transaction.id, { status: 'expired', expires_at: now, expired_reason: reason,
    responded_at: now, effective_at: now });
}

async function supersedeCorrespondingRosterRequests(replacement) {
  for (const request of loadData().transactions) {
    if (request.status === 'pending_acceptance' && request.id !== replacement.id &&
        isRosterConsentRequest(request) && request.type === replacement.type &&
        request.season_id === replacement.season_id && request.person_id === replacement.person_id &&
        request.to_team_id === replacement.to_team_id) {
      await scheduleTransactionExpiryJob(expireRosterRequest(request, 'superseded'));
    }
  }
}

async function liveRosterConsentRoleError(interaction) {
  const member = await interaction.guild.members.fetch({ user: interaction.user.id, force: true });
  if (playerStatus.hasStatusRole(member, 'Roster Locked', ROSTER_LOCKED_ROLE_ID)) return 'You are roster locked.';
  return discordRosterRoleError(member, interaction.user);
}

function rosterRequestEligibilityError(data, seasonId, transaction) {
  if (transaction.season_id !== seasonId) return 'This request belongs to an earlier season.';
  if (!areTransactionsOpen(data.state)) return transactionWindowClosedMessage(data.state);
  if (data.state?.roster_locked_discord_ids?.includes(transaction.target_user_id)) return 'The requested player is roster locked.';
  if (findRosterLockForPerson(data, seasonId, transaction.person_id)) return 'The requested player is roster locked.';
  if (data.state?.suspended_discord_ids?.includes(transaction.target_user_id)) return 'The requested player is suspended.';
  if ([transaction.from_team_id, transaction.to_team_id].some(id => id && findMatchDeadlineTeamLock(data, seasonId, id))) {
    return 'The transaction window for a team in this request has closed.';
  }
  if (getActiveRosterForTeam(data, seasonId, transaction.to_team_id).length >= (seasonId === 's5' ? 12 : MAX_ROSTER_SIZE)) {
    return "The requesting team's roster is now full.";
  }
  return null;
}

function transactionRequestExpired(transaction, now = Date.now()) {
  const expiresAt = Date.parse(transaction?.expires_at || "");
  if (transaction?.expires_on_transaction_close) {
    if (transaction.expired_by_window_close) return true;
    return Number.isFinite(expiresAt) && expiresAt <= now;
  }
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

function captainTransferAcceptanceError(
  data,
  seasonId,
  transaction,
  actingUserId,
  now = Date.now()
) {
  if (
    !transaction ||
    transaction.type !== "captain_transfer" ||
    transaction.status !== "pending_acceptance"
  ) {
    return "That captain transfer is not pending.";
  }

  if (!transaction.target_user_id || transaction.target_user_id !== actingUserId) {
    return "Only the specifically requested player can accept this captain transfer.";
  }

  if (transaction.requested_by_user_id === actingUserId) {
    return "The requesting Captain cannot accept their own transfer request.";
  }

  if (transactionRequestExpired(transaction, now)) {
    return "That captain transfer request has expired. The current Captain must create a new request.";
  }

  const scopeError = transactionTeamScopeError(data, [transaction.team_id]);

  if (scopeError) {
    return scopeError;
  }

  const team = getTeamById(data, transaction.team_id);
  const seasonTeam = getCurrentSeasonTeam(data, transaction.team_id);
  const targetPerson = data.people.find(
    (person) => person.id === transaction.person_id
  );
  const requesterPerson = data.people.find(
    (person) => person.id === transaction.requester_person_id
  );

  if (!team || !seasonTeam || seasonTeam.status !== "active") {
    return "That team is no longer active.";
  }

  if (
    !targetPerson ||
    targetPerson.discord_id !== transaction.target_user_id
  ) {
    return "The requested player identity no longer matches this captain transfer.";
  }

  if (
    !requesterPerson ||
    requesterPerson.discord_id !== transaction.requested_by_user_id ||
    requesterPerson.id !== transaction.previous_captain_person_id
  ) {
    return "The requesting Captain identity no longer matches this transfer.";
  }

  if (seasonTeam.captain_person_id !== requesterPerson.id) {
    return "The requester is no longer this team's Captain. A new transfer request is required.";
  }

  const requesterMembership = getActiveRosterMembership(
    data,
    seasonId,
    requesterPerson.id
  );
  const targetMembership = getActiveRosterMembership(
    data,
    seasonId,
    targetPerson.id
  );

  if (
    !requesterMembership ||
    requesterMembership.id !== transaction.requester_membership_id ||
    requesterMembership.team_id !== team.id ||
    requesterMembership.role !== "captain" ||
    Number(requesterMembership.roster_slot) !== 1
  ) {
    return "The requester no longer has the exact active Captain membership used to create this transfer.";
  }

  if (
    !targetMembership ||
    targetMembership.id !== transaction.target_membership_id ||
    targetMembership.team_id !== team.id
  ) {
    return "Your roster membership changed after this request was created. A new transfer request is required.";
  }

  if (
    targetMembership.role === "captain" ||
    Number(targetMembership.roster_slot) === 1 ||
    seasonTeam.captain_person_id === targetPerson.id
  ) {
    return "You are already this team's Captain.";
  }

  return null;
}

function snakeTransferAcceptanceError(
  data,
  seasonId,
  transaction,
  actingUserId,
  now = Date.now()
) {
  if (
    !transaction ||
    transaction.type !== "transfer" ||
    transaction.status !== "pending_acceptance"
  ) {
    return "That snake transaction is not pending.";
  }

  if (!transaction.target_user_id || transaction.target_user_id !== actingUserId) {
    return "Only the specifically requested player can accept this transaction.";
  }

  if (transaction.requested_by_user_id === actingUserId) {
    return "The requester cannot accept their own snake transaction.";
  }

  if (transactionRequestExpired(transaction, now)) {
    return "That snake transaction has expired. The destination team must create a new request.";
  }

  const eligibilityError = rosterRequestEligibilityError(data, seasonId, transaction);
  if (eligibilityError) return eligibilityError;

  const scopeError = transactionTeamScopeError(
    data,
    [transaction.to_team_id],
    [transaction.from_team_id]
  );

  if (scopeError) {
    return scopeError;
  }

  const blockError = teamTransactionBlockError(
    data,
    seasonId,
    transaction.to_team_id,
    actingUserId
  );

  if (blockError) {
    return blockError;
  }

  const targetPerson = data.people.find(
    (person) => person.id === transaction.person_id
  );
  const fromTeam = getTeamById(data, transaction.from_team_id);
  const toTeam = getTeamById(data, transaction.to_team_id);
  const fromSeasonTeam = getCurrentSeasonTeam(data, transaction.from_team_id);
  const toSeasonTeam = getCurrentSeasonTeam(data, transaction.to_team_id);

  if (
    !fromTeam ||
    !toTeam ||
    !targetPerson ||
    targetPerson.discord_id !== transaction.target_user_id
  ) {
    return "The requested player identity no longer matches this transaction.";
  }

  if (
    fromSeasonTeam?.status !== "active" ||
    toSeasonTeam?.status !== "active"
  ) {
    return "The source or destination team is no longer active.";
  }

  const targetMembership = getActiveRosterMembership(
    data,
    seasonId,
    targetPerson.id
  );

  if (
    !targetMembership ||
    targetMembership.id !== transaction.source_membership_id ||
    targetMembership.team_id !== transaction.from_team_id
  ) {
    return "Your roster membership changed after this request was created. A new request is required.";
  }

  if (
    (
      targetMembership.role === "captain" ||
      fromSeasonTeam.captain_person_id === targetPerson.id
    ) &&
    !isSnakeableCaptain(data, seasonId, targetPerson.id, targetMembership)
  ) {
    return "That player is a team Captain and cannot be snaked. Captaincy must be transferred first.";
  }

  const requesterContext = leadershipContextForUser(
    data,
    seasonId,
    transaction.requested_by_user_id
  );

  if (
    !requesterContext ||
    requesterContext.person.id !== transaction.requester_person_id ||
    requesterContext.membership.id !== transaction.requester_membership_id ||
    requesterContext.team.id !== transaction.to_team_id
  ) {
    return "The requester no longer leads the destination team. A new request is required.";
  }

  return null;
}

function rosterAddConsentAcceptanceError(
  data,
  seasonId,
  transaction,
  actingUserId,
  now = Date.now()
) {
  if (
    !transaction ||
    transaction.type !== "sign" ||
    transaction.action !== "consent_add" ||
    transaction.status !== "pending_acceptance"
  ) {
    return "That roster invitation is not pending.";
  }

  if (!transaction.target_user_id || transaction.target_user_id !== actingUserId) {
    return "Only the specifically invited player can accept this roster invitation.";
  }

  if (transactionRequestExpired(transaction, now)) {
    return "That roster invitation has expired. The team must create a new request.";
  }

  const eligibilityError = rosterRequestEligibilityError(data, seasonId, transaction);
  if (eligibilityError) return eligibilityError;

  const scopeError = transactionTeamScopeError(data, [transaction.to_team_id]);

  if (scopeError) {
    return scopeError;
  }

  const blockError = teamTransactionBlockError(
    data,
    seasonId,
    transaction.to_team_id,
    actingUserId
  );

  if (blockError) {
    return blockError;
  }

  const targetPerson = data.people.find(
    (person) => person.id === transaction.person_id
  );
  const toTeam = getTeamById(data, transaction.to_team_id);
  const toSeasonTeam = getCurrentSeasonTeam(data, transaction.to_team_id);

  if (
    !targetPerson ||
    targetPerson.discord_id !== transaction.target_user_id
  ) {
    return "The invited player identity no longer matches this roster invitation.";
  }

  if (!toTeam || toSeasonTeam?.status !== "active") {
    return "The requesting team is no longer active.";
  }

  if (getActiveRosterMembership(data, seasonId, targetPerson.id)) {
    return "You are already on an active roster, so this invitation can no longer be accepted.";
  }

  if (data.rosterMemberships.some(membership => membership.season_id === seasonId &&
      membership.person_id === targetPerson.id && Date.parse(membership.joined_at) >= Date.parse(transaction.created_at))) {
    return 'Your roster membership changed after the invitation was created. A new invitation is required.';
  }

  const requesterContext = leadershipContextForUser(
    data,
    seasonId,
    transaction.requested_by_user_id
  );

  if (
    !requesterContext ||
    requesterContext.person.id !== transaction.requester_person_id ||
    requesterContext.membership.id !== transaction.requester_membership_id ||
    requesterContext.team.id !== transaction.to_team_id
  ) {
    return "The requester no longer leads the destination team. A new invitation is required.";
  }

  return null;
}

function rosterAddConsentRevokeError(data, seasonId, transaction, actingUserId) {
  const leadershipContext = leadershipContextForUser(
    data,
    seasonId,
    actingUserId
  );

  if (!leadershipContext || leadershipContext.team.id !== transaction?.to_team_id) {
    return "Only a current Captain or Vice Captain of the requesting team can revoke this roster invitation.";
  }

  return null;
}

async function createCaptainTransferRequest(interaction, captainContext, targetPerson, makePreviousCaptainVice = false) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const currentCaptainContext = captainContextForUser(
    data,
    seasonId,
    interaction.user.id
  );
  const targetMembership = getActiveRosterMembership(
    data,
    seasonId,
    targetPerson.id
  );

  if (
    !currentCaptainContext ||
    currentCaptainContext.team.id !== captainContext.team.id
  ) {
    throw new Error("You are no longer the active Captain of this team.");
  }

  if (
    !targetPerson.discord_id ||
    targetPerson.discord_id === interaction.user.id ||
    !targetMembership ||
    targetMembership.team_id !== currentCaptainContext.team.id
  ) {
    throw new Error("The requested player must be another active member of your roster.");
  }

  for (const pending of data.transactions.filter(
    (transaction) =>
      transaction.type === "captain_transfer" &&
      transaction.status === "pending_acceptance" &&
      transaction.team_id === currentCaptainContext.team.id
  )) {
    if (transactionRequestExpired(pending)) {
      updateTransaction(pending.id, {
        status: "expired",
        responded_at: new Date().toISOString()
      });
    } else {
      throw new Error(
        "This team already has a pending captain transfer. Revoke or answer it before creating another."
      );
    }
  }

  const outgoingRole = makePreviousCaptainVice ? "Vice Captain" : "Player";
  const promptContent = [
    `${mentionUser(targetPerson.discord_id)}, ${mentionUser(interaction.user.id)} wants to transfer ${captainContext.team.name} captaincy to you.`,
    `Only you can accept. If accepted, the current Captain will become ${outgoingRole}. The requester can revoke this request. This request expires in 24 hours.`
  ].join("\n");
  const transaction = appendTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "captain_transfer",
    status: "pending_acceptance",
    team_id: currentCaptainContext.team.id,
    person_id: targetPerson.id,
    target_user_id: targetPerson.discord_id,
    target_membership_id: targetMembership.id,
    previous_captain_person_id: currentCaptainContext.person.id,
    requester_person_id: currentCaptainContext.person.id,
    requester_membership_id: currentCaptainContext.membership.id,
    make_previous_captain_vice: makePreviousCaptainVice,
    requested_by_user_id: interaction.user.id,
    requested_by_display: userDisplayName(interaction),
    expires_at: new Date(Date.now() + TRANSACTION_REQUEST_TTL_MS).toISOString(),
    prompt_delivery: createTransactionPromptDelivery(
      "captain_transfer",
      promptContent,
      {
        allowedUserIds: [targetPerson.discord_id, interaction.user.id]
      }
    ),
    ...transactionActor(interaction)
  });

  return queueTransactionPrompt(transaction);
}

async function handleAvlDisbandCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const context = requireCaptainContext(interaction, data, seasonId);
  const reason = getOptionString(interaction, "reason")?.trim() || null;

  await createPendingConfirmation(interaction, {
    season_id: seasonId,
    type: "team_disbanded",
    action: "disband",
    team_id: context.team.id,
    requester_membership_id: context.membership.id,
    reason
  }, `Confirm disbanding ${context.team.name}?`);
}

async function handleAvlSelfRemoveCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  await cleanupExpiredRosterLocks(interaction, data);
  const context = activeRosterContextForUser(data, seasonId, interaction.user.id);

  if (!context || !context.team || context.seasonTeam?.status !== "active") {
    await interaction.reply({
      content: "You are not on an active Season IV roster.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (context.membership.role === "captain" || context.seasonTeam.captain_person_id === context.person.id) {
    await interaction.reply({
      content: "Captains cannot self-remove; use `/avlcaptaintransfer` or `/avldisband` first.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (context.person.self_remove_disabled === true) {
    await interaction.reply({
      content: "You cannot self-remove from your Season IV team.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const lock = findRosterLockForPerson(loadData(), seasonId, context.person.id);

  if (lock) {
    await interaction.reply({
      content: rosterLockBlockMessage(loadData(), context.person, lock, "leave"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await createPendingConfirmation(interaction, {
    season_id: seasonId,
    type: "leave",
    action: "self_remove",
    team_id: context.team.id,
    person_id: context.person.id,
    requester_membership_id: context.membership.id
  }, `Confirm removing yourself from ${context.team.name}?`);
}

async function handleAvlTeamBlockCommand(interaction, blocked) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveTeamOption(interaction, data);
  const now = new Date().toISOString();

  if (blocked) {
    const permissionError = teamBlockPermissionError(
      data,
      seasonId,
      team.id,
      interaction.user.id
    );

    if (permissionError) {
      await interaction.editReply(permissionError);
      return;
    }
  }

  upsertTeamIgnore(seasonId, team.id, interaction.user.id, blocked
    ? {
        status: "blocked",
        blocked_at: now,
        unblocked_at: null
      }
    : {
        status: "unblocked",
        blocked_at: null,
        unblocked_at: now
      });

  if (!blocked) {
    await interaction.editReply(
      `Unblocked ${team.name}. It can now add you or send transfer requests to you again.`
    );
    return;
  }

  const currentData = loadData();
  const pendingRequests = (currentData.transactions || []).filter(
    (transaction) => isPendingTeamTransactionForUser(
      currentData,
      transaction,
      seasonId,
      team.id,
      interaction.user.id
    )
  );

  for (const transaction of pendingRequests) {
    updateTransaction(transaction.id, {
      status: "revoked",
      revoked_reason: "target_blocked_team",
      revoked_by_user_id: interaction.user.id,
      responded_at: now,
      effective_at: now
    });

    if (transaction.prompt_channel_id && transaction.prompt_message_id) {
      try {
        await editBotChannelMessage(
          transaction.prompt_channel_id,
          transaction.prompt_message_id,
          {
            content: `The targeted user blocked ${team.name}. This roster transaction request has been cancelled.`,
            components: [],
            allowedMentions: { parse: [] }
          },
          interaction.client
        );
      } catch (error) {
        console.warn(`Could not disable blocked-team transaction ${transaction.id}`, error);
      }
    }
  }

  await interaction.editReply(
    [
      `Blocked ${team.name}. It cannot add you or send transfer requests to you until you use \`/avlunblock\` for that team.`,
      pendingRequests.length > 0
        ? `Cancelled ${pendingRequests.length} pending request(s) from ${team.name}.`
        : null
    ].filter(Boolean).join("\n")
  );
}

async function handleAvlUpdateCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = activeRosterContextForUser(data, seasonId, interaction.user.id);
  const warnings = [];

  if (!context || !context.team) {
    await interaction.editReply("You must be on a current-season team to use `/avlupdate`.");
    return;
  }

  const previousUsername = context.person.roblox_username || null;
  const updatedPerson = await enrichPersonWithBloxlinkRoblox(interaction.user, context.person, warnings);

  if (updatedPerson.roblox_synced_at === context.person.roblox_synced_at) {
    await interaction.editReply(`Your Roblox account could not be refreshed. ${warnings.join(" ")}`);
    return;
  }
  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "username_change",
    team_id: context.team.id,
    person_id: updatedPerson.id,
    previous_roblox_username: previousUsername,
    new_roblox_username: updatedPerson.roblox_username || null,
    roblox_bust_url: updatedPerson.roblox_bust_url || null,
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  const qualifierSheetsWarning = await syncQualifierSheetMatchesWarning(
    loadData().season.id === "s4" ? loadData().matches.filter(isSeasonFourQualifierMatch) : []
  );
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(
    `Refreshed your saved Roblox account${updatedPerson.roblox_username ? `: @${updatedPerson.roblox_username}` : ""}.${warningText}${sheetsWarning}${qualifierSheetsWarning}`
  );
}

function managedPlayerRoleLabel(roleId) {
  if (roleId === config.roles.captain) {
    return "Captain role";
  }

  if (roleId === config.roles.viceCaptain) {
    return "Vice Captain role";
  }

  if (roleId === ROSTER_LOCKED_ROLE_ID) {
    return "Roster Locked role";
  }

  return "team role";
}

async function refreshPlayerManagedRoles(interaction, personId) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const projection = desiredPlayerRefreshRoleProjection(data, seasonId, personId, {
    slotRoleIds: currentTeamSlotRoleIds(data),
    captainRoleId: config.roles.captain,
    viceCaptainRoleId: config.roles.viceCaptain,
    rosterLockedRoleId: ROSTER_LOCKED_ROLE_ID,
    isRosterLocked: shouldHoldRosterLockedRole
  });

  if (!projection.discordUserId) {
    throw new Error("The selected player has no stored Discord identity.");
  }

  if (!interaction.guild) {
    throw new Error("No Discord guild is available for role reconciliation.");
  }

  const member = await interaction.guild.members.fetch(projection.discordUserId);

  const desiredRoleIds = new Set(projection.desiredRoleIds);
  const managedRoleIds = new Set([
    ...desiredRoleIds,
    ...currentTeamRoleIds(data),
    config.roles.captain,
    config.roles.viceCaptain,
    ROSTER_LOCKED_ROLE_ID
  ].filter(Boolean));
  const warnings = [];
  let added = 0;
  let removed = 0;

  for (const roleId of managedRoleIds) {
    if (data.season.id === 's5' && roleId === ROSTER_LOCKED_ROLE_ID) continue;
    const hasRole = member.roles.cache.has(roleId);
    const shouldHaveRole = desiredRoleIds.has(roleId);

    if (hasRole === shouldHaveRole) {
      continue;
    }

    const label = managedPlayerRoleLabel(roleId);

    try {
      const permissionError = await roleMutationError(interaction.guild, roleId, member);

      if (permissionError) {
        warnings.push(`Could not update the ${label} for ${mentionUser(member.id)}: ${permissionError}`);
        continue;
      }

      if (shouldHaveRole) {
        await member.roles.add(roleId, `${seasonDisplayName(data)} Council player refresh`);
        added += 1;
      } else {
        await member.roles.remove(roleId, `${seasonDisplayName(data)} Council player refresh`);
        removed += 1;
      }
    } catch (error) {
      warnings.push(`Could not update the ${label} for ${mentionUser(member.id)}: ${error.message}`);
    }
  }

  return { added, removed, projection, warnings };
}

async function handleAvlPlayerUpdateCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can refresh another player's AVL status.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const user = interaction.options.getUser("player", true);
  const member = interaction.options.getMember("player");
  const person = ensurePersonForUser(
    loadData(),
    user,
    displayNameFromUser(user, member)
  );
  const warnings = [];
  const previousRobloxId = person.roblox_user_id || null;
  const previousUsername = person.roblox_username || null;
  const refreshedPerson = await enrichPersonWithBloxlinkRoblox(user, person, warnings);

  await flushDataStore();
  const roleResult = await refreshPlayerManagedRoles(interaction, refreshedPerson.id);
  warnings.push(...roleResult.warnings);
  const sheetsWarning = await syncTeamsSheetWarning();
  const qualifierSheetsWarning = await syncQualifierSheetMatchesWarning(
    loadData().season.id === "s4" ? loadData().matches.filter(isSeasonFourQualifierMatch) : []
  );
  const latestData = loadData();
  const latestPerson = latestData.people.find((item) => item.id === refreshedPerson.id) || refreshedPerson;
  const membership = getActiveRosterMembership(
    latestData,
    currentSeasonId(latestData),
    latestPerson.id
  );
  const team = membership ? getTeamById(latestData, membership.team_id) : null;
  const identityChanged =
    previousRobloxId !== (latestPerson.roblox_user_id || null) ||
    previousUsername !== (latestPerson.roblox_username || null);
  const verificationLines = [
    config.roles.bloxlinkVerified
      ? `Bloxlink role: ${await memberHasRole(interaction, user.id, config.roles.bloxlinkVerified) ? "Present" : "Missing"}`
      : "Bloxlink role: Not configured",
    config.roles.dcVerified
      ? `Discord verified role: ${await memberHasRole(interaction, user.id, config.roles.dcVerified) ? "Present" : "Missing"}`
      : "Discord verified role: Not configured"
  ];
  const warningText = warnings.length > 0
    ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";

  await interaction.editReply(
    [
      `Refreshed ${mentionUser(user.id)} across AVL player state.`,
      `Roblox: ${latestPerson.roblox_username ? `@${latestPerson.roblox_username}` : "Not resolved"}${identityChanged ? " (updated)" : ""}`,
      `Team: ${team ? `${team.name} — ${rosterRoleLabel(membership.role)}, slot ${membership.roster_slot}` : "No active Season IV team"}`,
      `Managed roles: ${roleResult.added} added, ${roleResult.removed} removed`,
      ...verificationLines
    ].join("\n") + warningText + sheetsWarning + qualifierSheetsWarning
  );
}

async function handleAvlRosterSlotCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = activeRosterContextForUser(data, seasonId, interaction.user.id);
  const slot = interaction.options.getInteger("number", true);

  if (!context || !context.team || context.seasonTeam?.status !== "active") {
    await interaction.editReply("You are not on an active Season IV roster.");
    return;
  }

  if (context.membership.role === "captain" || context.membership.role === "vice_captain") {
    await interaction.editReply("Captains and Vice Captains cannot move themselves into player slots.");
    return;
  }

  const taken = teamRosterSlotTaken(loadData(), seasonId, context.team.id, slot, new Set([context.person.id]));

  if (taken) {
    const takenPerson = loadData().people.find((person) => person.id === taken.person_id);
    await interaction.editReply(
      `Slot ${slot} is already taken by ${takenPerson?.discord_id ? mentionUser(takenPerson.discord_id) : taken.person_id}.`
    );
    return;
  }

  updateRosterMembership(context.membership.id, {
    role: "player",
    roster_slot: slot
  });

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "roster_update",
    team_id: context.team.id,
    person_id: context.person.id,
    roster_slot: slot,
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  await interaction.editReply(`Moved you to roster slot ${slot} for ${context.team.name}.${sheetsWarning}`);
}

function resolveOptionalTeamForView(interaction, data) {
  const selectedTeam = getOptionString(interaction, "team");

  if (selectedTeam) {
    return resolveTeamOption(interaction, data);
  }

  return activeRosterContextForUser(data, currentSeasonId(data), interaction.user.id)?.team || null;
}

async function handleAvlRosterViewCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveOptionalTeamForView(interaction, data);

  if (!team) {
    await interaction.reply({
      content: "Pick a team or join a Season IV roster first.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const memberships = sortRosterMemberships(getActiveRosterForTeam(data, seasonId, team.id));
  const lines = memberships.map((membership) => rosterLine(data, membership));

  await interaction.reply({
    content: [
      `## ${team.name} roster`,
      `Roster count: **${memberships.length}/${MAX_ROSTER_SIZE}**`,
      ...(lines.length > 0 ? lines : ["No active roster members."])
    ].join("\n"),
    flags: MessageFlags.Ephemeral
  });
}

async function handleAvlTeamViewCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveOptionalTeamForView(interaction, data);

  if (!team) {
    await interaction.reply({
      content: "Pick a team or join a Season IV roster first.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const seasonTeam = requireActiveSeasonTeam(data, team.id);
  const memberships = sortRosterMemberships(getActiveRosterForTeam(data, seasonId, team.id));
  const enrollmentTransaction = teamEnrollmentTransaction(data, team.id);
  const teamHex = teamViewHex(team);
  const iconUrl = teamIconUrl(team);
  const seasonIcon = seasonIconReplyAsset();
  const enrollerName =
    enrollmentTransaction?.approved_by_display ||
    enrollmentTransaction?.requested_by_display ||
    "Unknown";
  const enrollerIcon =
    enrollmentTransaction?.approved_by_avatar_url ||
    enrollmentTransaction?.requested_by_avatar_url ||
    null;
  const timestamp =
    seasonTeam.enrolled_at ||
    enrollmentTransaction?.effective_at ||
    enrollmentTransaction?.created_at ||
    team.created_at ||
    new Date().toISOString();
  const embed = {
    author: {
      name: seasonDisplayName(data),
      ...(seasonIcon.iconUrl ? { icon_url: seasonIcon.iconUrl } : {})
    },
    title: team.name,
    color: parseHexColorInt(teamHex),
    description: [
      ...teamViewRosterLines(data, memberships, 12),
      "",
      teamViewSpreadsheetLine(data, team.id)
    ].join("\n"),
    fields: [
      {
        name: "Team",
        value: teamRoleText(team) || team.name,
        inline: true
      },
      {
        name: "Brickcolor",
        value: String(team.brick_color || "`[PENDING]`"),
        inline: true
      },
      {
        name: "Hex",
        value: teamHex,
        inline: true
      }
    ],
    footer: {
      text: `Season IV team enrolled by ${enrollerName}`,
      ...(isHttpUrl(enrollerIcon) ? { icon_url: enrollerIcon } : {})
    },
    timestamp
  };

  if (isHttpUrl(iconUrl)) {
    embed.thumbnail = { url: iconUrl };
  }

  await interaction.reply({
    embeds: [embed],
    files: seasonIcon.files,
    flags: MessageFlags.Ephemeral
  });
}

async function handleBulkTransactionCommand(interaction) {
  const addUsers = transactionOptionUsers(interaction, BULK_ADD_OPTION_NAMES);
  const removeUsers = transactionOptionUsers(interaction, BULK_REMOVE_OPTION_NAMES);

  if (addUsers.length === 0 && removeUsers.length === 0) {
    await interaction.reply({
      content: "Pick at least one add/remove option for the transaction.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const overlappingUser = addUsers.find((user) =>
    removeUsers.some((removeUser) => removeUser.id === user.id)
  );

  if (overlappingUser) {
    await interaction.reply({
      content: `${mentionUser(overlappingUser.id)} cannot be added and removed in the same transaction.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const warnings = await cleanupExpiredRosterLocks(interaction, data);
  let captainContext;

  try {
    captainContext = captainContextForUser(data, seasonId, interaction.user.id);
  } catch (error) {
    await interaction.editReply(error.message);
    return;
  }

  if (!captainContext) {
    await interaction.editReply("Only the listed Captain of an active Season IV team can use `/transaction`.");
    return;
  }

  const { team, seasonTeam } = captainContext;
  const removals = [];

  for (const user of removeUsers) {
    const person = getPersonByDiscordId(loadData(), user.id);
    const membership = person ? getActiveRosterMembership(data, seasonId, person.id) : null;

    if (!person || !membership || membership.team_id !== team.id) {
      await interaction.editReply(`${mentionUser(user.id)} is not on ${team.name}'s active roster.`);
      return;
    }

    if (seasonTeam.captain_person_id === person.id || membership.role === "captain") {
      await interaction.editReply("Captains cannot remove themselves with `/transaction`; use `/captaintransfer` or `/disbandteam` first.");
      return;
    }

    if (await rejectIfRosterLocked(interaction, loadData(), seasonId, person, "leave or be removed")) {
      return;
    }

    removals.push({ user, person, membership });
  }

  const additions = [];

  for (const user of addUsers) {
    const current = loadData();
    const existing = getPersonByDiscordId(current, user.id);
    await validateOrdinaryRosterRecruit(interaction, current, team, user, existing);
    const person = existing || ensurePersonForUser(current, user, displayNameFromUser(user));

    if (await rejectIfRosterLocked(interaction, loadData(), seasonId, person, "be added or moved")) {
      return;
    }

    const activeMembership = getActiveRosterMembership(loadData(), seasonId, person.id);

    if (activeMembership) {
      const existingTeam = getTeamById(loadData(), activeMembership.team_id);
      await interaction.editReply(
        `${mentionUser(user.id)} is already active on ${existingTeam?.name || activeMembership.team_id}. Council can use \`/roster transfer\` for manual transfers.`
      );
      return;
    }

    additions.push({ user, person });
  }

  const projectedCount = rosterCount(data, seasonId, team.id) - removals.length + additions.length;

  const rosterLimit = seasonId === "s5" ? 12 : MAX_ROSTER_SIZE;
  if (projectedCount > rosterLimit) {
    await interaction.editReply(
      `${team.name} would exceed the roster limit: ${projectedCount}/${rosterLimit}.`
    );
    return;
  }

  const summaryLines = [];

  for (const removal of removals) {
    const roleWarning = await tryRemoveMemberRole(
      interaction,
      removal.user.id,
      team.discord_role_id,
      `${seasonDisplayName(loadData())} team transaction release`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }

    closeRosterMembership(removal.membership.id, {
      status: "released"
    });

    if ((seasonTeam.vice_captain_person_ids || []).includes(removal.person.id)) {
      updateSeasonTeam(seasonId, team.id, {
        vice_captain_person_ids: (seasonTeam.vice_captain_person_ids || []).filter(
          (personId) => personId !== removal.person.id
        )
      });
    }

    if (removal.person.discord_id && (removal.membership.role === "captain" || removal.membership.role === "vice_captain")) {
      await syncLeadershipRolesForUser(
        interaction,
        removal.person.discord_id,
        "player",
        warnings,
        `${seasonDisplayName(loadData())} team transaction release`
      );
    }

    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "release",
      person_id: removal.person.id,
      from_team_id: team.id,
      roster_role: removal.membership.role,
      roster_slot: removal.membership.roster_slot || null,
      roster_count: rosterCount(loadData(), seasonId, team.id),
      roblox_bust_url: removal.person.roblox_bust_url || null,
      ...transactionActor(interaction)
    });
    summaryLines.push(`Removed ${mentionUser(removal.user.id)}.`);
  }

  for (const addition of additions) {
    const activeRoster = getActiveRosterForTeam(loadData(), seasonId, team.id);
    const slot = nextRosterSlot(activeRoster, "player");
    const role = roleForRosterSlot(slot, "player");

    addRosterMembership({
      id: newRecordId("membership"),
      season_id: seasonId,
      team_id: team.id,
      person_id: addition.person.id,
      role,
      roster_slot: slot
    });
    const roleWarning = await tryAddMemberRole(interaction, addition.user.id, team.discord_role_id);

    if (roleWarning) {
      warnings.push(roleWarning);
    }

    await appendAndPostTransaction({
      id: newRecordId("txn"),
      season_id: seasonId,
      type: "sign",
      person_id: addition.person.id,
      to_team_id: team.id,
      roster_role: role,
      roster_slot: slot,
      roster_count: rosterCount(loadData(), seasonId, team.id),
      roblox_bust_url: addition.person.roblox_bust_url || null,
      ...transactionActor(interaction)
    });
    summaryLines.push(`Added ${mentionUser(addition.user.id)} in slot ${slot}.`);
  }

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(
    [`Transaction complete for ${team.name}.`, ...summaryLines].join("\n") + warningText + sheetsWarning
  );
}

async function handleLeaveTeamCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  const warnings = await cleanupExpiredRosterLocks(interaction, data);
  const context = activeRosterContextForUser(data, seasonId, interaction.user.id);

  if (!context || !context.team || context.seasonTeam?.status !== "active") {
    await interaction.editReply("You are not on an active Season IV roster.");
    return;
  }

  if (context.seasonTeam.captain_person_id === context.person.id || context.membership.role === "captain") {
    await interaction.editReply("Captains cannot use `/leaveteam`; transfer captaincy or disband the team first.");
    return;
  }

  if (await rejectIfRosterLocked(interaction, loadData(), seasonId, context.person, "leave")) {
    return;
  }

  const roleWarning = await tryRemoveMemberRole(
    interaction,
    interaction.user.id,
    context.team.discord_role_id,
    `${seasonDisplayName(data)} team leave`
  );

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  closeRosterMembership(context.membership.id, {
    status: "left"
  });

  if ((context.seasonTeam.vice_captain_person_ids || []).includes(context.person.id)) {
    updateSeasonTeam(seasonId, context.team.id, {
      vice_captain_person_ids: (context.seasonTeam.vice_captain_person_ids || []).filter(
        (personId) => personId !== context.person.id
      )
    });
  }

  if (context.person.discord_id && (context.membership.role === "captain" || context.membership.role === "vice_captain")) {
    await syncLeadershipRolesForUser(
      interaction,
      context.person.discord_id,
      "player",
      warnings,
      `${seasonDisplayName(loadData())} roster leave`
    );
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "leave",
    person_id: context.person.id,
    from_team_id: context.team.id,
    roster_role: context.membership.role,
    roster_slot: context.membership.roster_slot || null,
    roster_count: rosterCount(loadData(), seasonId, context.team.id),
    roblox_bust_url: context.person.roblox_bust_url || null,
    ...transactionActor(interaction)
  });

  const sheetsWarning = await syncTeamsSheetWarning();
  await refreshTrackedMessagesForTeamAfterCommit(context.team.id);
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`You have left ${context.team.name}.${warningText}${sheetsWarning}`);
}

async function handleTeamUpdateCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  let captainContext;

  try {
    captainContext = captainContextForUser(data, seasonId, interaction.user.id);
  } catch (error) {
    await interaction.editReply(error.message);
    return;
  }

  if (!captainContext) {
    await interaction.editReply("Only the listed Captain of an active Season IV team can update team details.");
    return;
  }

  const nameInput = getOptionString(interaction, "name");
  const brickInput = getOptionString(interaction, "brick");
  const hexInput = getOptionString(interaction, "hex");

  if (!nameInput && !brickInput && !hexInput) {
    await interaction.editReply("Pick at least one team update option: name, brick, or hex.");
    return;
  }

  const nextFields = {};

  if (nameInput) {
    const name = normaliseTeamName(nameInput);
    assertUniqueActiveTeamName(data, seasonId, name, captainContext.team.id);
    nextFields.name = name;
  }

  if (brickInput) {
    const brick = await resolveBrickColor(brickInput);
    if (seasonId === "s5" && s5BrickInUse(data, brick, captainContext.team.id)) {
      throw new Error("That BrickColor is already used by another Season V team.");
    }
    applyTeamBrickColorFields(nextFields, brickInput, brick, hexInput);
  }

  if (hexInput && !brickInput) {
    nextFields.hex_color = normaliseHexColor(hexInput);
  }

  const previousTeam = captainContext.team;
  const updatedTeam = upsertTeam(previousTeam.id, nextFields);
  if (seasonId === "s5" && nextFields.name && nextFields.name !== previousTeam.name) {
    updateSeasonTeam("s5", updatedTeam.id, { name_status: "yellow" });
  }
  const roleWarnings = [];

  if (interaction.guild && updatedTeam.discord_role_id && (nextFields.name || nextFields.hex_color)) {
    try {
      const role = await interaction.guild.roles.fetch(updatedTeam.discord_role_id);

      if (role) {
        if (nextFields.name) {
          await role.setName(`${nextFields.name}${seasonId === "s5" && captainContext.seasonTeam.registration_status !== "enrolled" ? " (TEMP)" : ""}`, `${seasonDisplayName(data)} team update`);
        }

        if (nextFields.hex_color) {
          await role.setColor(nextFields.hex_color, `${seasonDisplayName(data)} team update`);
        }
      }
    } catch (error) {
      roleWarnings.push(`Could not update the Discord team role: ${error.message}`);
    }
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "team_update",
    team_id: updatedTeam.id,
    previous_name: previousTeam.name,
    next_name: updatedTeam.name,
    previous_brick_name: previousTeam.brick_name || null,
    next_brick_name: updatedTeam.brick_name || null,
    previous_hex_color: previousTeam.hex_color || null,
    next_hex_color: updatedTeam.hex_color || null,
    ...transactionActor(interaction)
  }, { custom: true });
  await refreshTrackedMessagesForTeamAfterCommit(updatedTeam.id);

  const sheetsWarning = await syncTeamsSheetWarning();
  if (seasonId === "s5" && nextFields.name && nextFields.name !== previousTeam.name) {
    await notifyS5NameReview(updatedTeam, captainContext.seasonTeam, interaction.user.id,
      captainContext.seasonTeam.registration_status === "enrolled"
        ? captainContext.seasonTeam.teams_approved_name || previousTeam.name : previousTeam.name);
  }
  const changes = Object.keys(nextFields).map((key) => key.replace(/_/g, " "));
  const warningText = roleWarnings.length > 0 ? `\n${roleWarnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`Updated ${updatedTeam.name}: ${changes.join(", ")}.${warningText}${sheetsWarning}`);
}

async function handleAvlTeamEditCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can edit Season IV teams.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const team = resolveOptionalTeamForView(interaction, data);

  if (!team) {
    await interaction.editReply("Pick a team to edit or join a Season IV roster first.");
    return;
  }

  const seasonTeam = requireActiveSeasonTeam(data, team.id);
  const nameInput = getOptionString(interaction, "name");
  const brickInput = getOptionString(interaction, "brick");
  const hexInput = getOptionString(interaction, "hex");
  const emojiInput = getOptionString(interaction, "emoji");
  const iconAttachment = interaction.options.getAttachment("icon");
  const slotInput = interaction.options.getInteger("slot");
  const textColorInput = getOptionString(interaction, "textcolor");

  if (!nameInput && !brickInput && !hexInput && !emojiInput && !iconAttachment && !slotInput && !textColorInput) {
    await interaction.editReply("Pick at least one team edit option.");
    return;
  }

  const nextFields = {};
  const seasonTeamFields = {};
  const warnings = [];

  if (nameInput) {
    const name = normaliseTeamName(nameInput);
    assertUniqueActiveTeamName(data, seasonId, name, team.id);
    nextFields.name = name;
  }

  if (brickInput) {
    const brick = await resolveBrickColor(brickInput);
    if (seasonId === "s5" && s5BrickInUse(data, brick, team.id)) {
      throw new Error("That BrickColor is already used by another Season V team.");
    }
    applyTeamBrickColorFields(nextFields, brickInput, brick, hexInput);
  }
  if (seasonId === "s5" && slotInput) {
    await interaction.editReply("Season V application slots cannot be moved through `/avlteamedit`.");
    return;
  }

  if (hexInput && !brickInput) {
    nextFields.hex_color = normaliseHexColor(hexInput);
  }

  if (emojiInput) {
    nextFields.emoji = canonicalGuildEmoji(await resolveTeamEmojiOption(interaction));
  }

  if (iconAttachment) {
    if (!String(iconAttachment.contentType || "").startsWith("image/")) {
      await interaction.editReply("The team icon must be an image attachment.");
      return;
    }

    try {
      Object.assign(
        nextFields,
        await archiveTeamIconForUpdate(
          { ...team, ...nextFields },
          iconAttachment,
          interaction
        )
      );
    } catch (error) {
      await interaction.editReply(`Could not archive the new team icon: ${error.message}`);
      return;
    }
  }

  if (slotInput) {
    const slotTakenRecord = activeSeasonTeamBySlot(data, seasonId, slotInput);

    if (slotTakenRecord && slotTakenRecord.team.id !== team.id) {
      await interaction.editReply(`Slot ${slotInput}/${MAX_SEASON_TEAMS} is already assigned to ${slotTakenRecord.team.name}.`);
      return;
    }

    seasonTeamFields.slot_number = slotInput;
  }

  if (textColorInput) {
    const textColor = normaliseSpreadsheetTextColor(textColorInput);

    if (!textColor) {
      await interaction.editReply("Pick either White or Black.");
      return;
    }

    nextFields.spreadsheet_text_color = textColor;
  }

  const previousTeam = team;
  let slotMigrated = false;

  if (slotInput) {
    try {
      const nextTeamPreview = {
        ...previousTeam,
        ...nextFields
      };
      const migration = await migrateTeamSlotRole(
        interaction,
        data,
        seasonId,
        previousTeam,
        seasonTeam,
        slotInput,
        nextTeamPreview
      );

      nextFields.discord_role_id = migration.roleId;
      warnings.push(...migration.warnings);
      slotMigrated = true;
    } catch (error) {
      await interaction.editReply(`Could not migrate the team slot role: ${error.message}`);
      return;
    }
  }

  const updatedTeam = Object.keys(nextFields).length > 0
    ? upsertTeam(previousTeam.id, nextFields)
    : previousTeam;
  if (seasonId === "s5" && nextFields.name && nextFields.name !== previousTeam.name) {
    updateSeasonTeam("s5", updatedTeam.id, { name_status: "yellow" });
  }
  const updatedSeasonTeam = Object.keys(seasonTeamFields).length > 0
    ? updateSeasonTeam(seasonId, previousTeam.id, seasonTeamFields)
    : seasonTeam;

  if (!slotMigrated && interaction.guild && updatedTeam.discord_role_id && (nextFields.name || nextFields.hex_color)) {
    try {
      const role = await interaction.guild.roles.fetch(updatedTeam.discord_role_id);

      if (role) {
        if (nextFields.name) {
          await role.setName(`${nextFields.name}${seasonId === "s5" && seasonTeam.registration_status !== "enrolled" ? " (TEMP)" : ""}`, `${seasonDisplayName(data)} team edit`);
        }

        if (nextFields.hex_color) {
          await role.setColor(nextFields.hex_color, `${seasonDisplayName(data)} team edit`);
        }
      }
    } catch (error) {
      warnings.push(`Could not update the Discord team role: ${error.message}`);
    }
  }

  if (areRoleIconsEnabled() && iconAttachment) {
    try {
      const iconBuffer = await fetchAttachmentBuffer(iconAttachment);
      const roleIconWarning = await trySetTeamRoleIcon(interaction, updatedTeam, iconBuffer);

      if (roleIconWarning) {
        warnings.push(roleIconWarning);
      }
    } catch (error) {
      warnings.push(`Could not download/apply the team role icon: ${error.message}`);
    }
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "team_update",
    team_id: updatedTeam.id,
    previous_name: previousTeam.name,
    next_name: updatedTeam.name,
    previous_brick_name: previousTeam.brick_name || null,
    next_brick_name: updatedTeam.brick_name || null,
    previous_hex_color: previousTeam.hex_color || null,
    next_hex_color: updatedTeam.hex_color || null,
    previous_emoji: previousTeam.emoji || null,
    next_emoji: updatedTeam.emoji || null,
    previous_icon_url: previousTeam.icon_url || null,
    next_icon_url: updatedTeam.icon_url || null,
    previous_discord_role_id: previousTeam.discord_role_id || null,
    next_discord_role_id: updatedTeam.discord_role_id || null,
    previous_slot_number: seasonTeam.slot_number || null,
    next_slot_number: updatedSeasonTeam.slot_number || null,
    previous_spreadsheet_text_color: previousTeam.spreadsheet_text_color || null,
    next_spreadsheet_text_color: updatedTeam.spreadsheet_text_color || null,
    ...transactionActor(interaction)
  }, { custom: true });
  await refreshTrackedMessagesForTeamAfterCommit(updatedTeam.id);

  if (emojiInput) {
    const latestData = loadData();
    const nativePollCount = currentSeasonNativePickemPollCount(
      latestData,
      currentSeasonMatchIdsForTeam(latestData, updatedTeam.id)
    );

    if (nativePollCount > 0) {
      warnings.push(
        `Preserved ${nativePollCount} existing native pick'em poll${nativePollCount === 1 ? "" : "s"} so no votes were lost. Future polls will use ${updatedTeam.emoji}.`
      );
    }
  }

  const sheetsWarning = await syncCurrentSeasonTeamHeadersWarning();
  if (seasonId === "s5" && nextFields.name && nextFields.name !== previousTeam.name) {
    const captain = data.people.find((person) => person.id === seasonTeam.captain_person_id);
    await notifyS5NameReview(updatedTeam, updatedSeasonTeam, captain?.discord_id || interaction.user.id,
      seasonTeam.registration_status === "enrolled" ? seasonTeam.teams_approved_name || previousTeam.name : previousTeam.name);
  }
  const changes = [
    nextFields.name ? "name" : null,
    brickInput ? "brick" : null,
    nextFields.hex_color ? "hex" : null,
    nextFields.emoji ? "emoji" : null,
    iconAttachment ? "icon" : null,
    seasonTeamFields.slot_number ? "slot" : null,
    nextFields.spreadsheet_text_color ? "text color" : null
  ].filter(Boolean);
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";

  await interaction.editReply(
    `Updated ${updatedTeam.name}: ${changes.join(", ")}.${warningText}${sheetsWarning}`
  );
}

async function handleTeamIconCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  let captainContext;

  try {
    captainContext = captainContextForUser(data, seasonId, interaction.user.id);
  } catch (error) {
    await interaction.editReply(error.message);
    return;
  }

  if (!captainContext) {
    await interaction.editReply("Only the listed Captain of an active Season IV team can update the team icon.");
    return;
  }

  const attachment = interaction.options.getAttachment("icon", true);

  if (!String(attachment.contentType || "").startsWith("image/")) {
    await interaction.editReply("The team icon must be an image attachment.");
    return;
  }

  const warnings = [];

  if (areRoleIconsEnabled() && attachment.size && attachment.size > 256 * 1024) {
    warnings.push("Discord role icons usually need small images; if the role icon fails, try an image under 256 KB.");
  }

  const previousTeam = captainContext.team;
  let archivedIcon;

  try {
    archivedIcon = await archiveTeamIconForUpdate(previousTeam, attachment, interaction);
  } catch (error) {
    await interaction.editReply(`Could not archive the new team icon: ${error.message}`);
    return;
  }

  const updatedTeam = upsertTeam(previousTeam.id, archivedIcon);

  if (areRoleIconsEnabled()) {
    try {
      const iconBuffer = await fetchAttachmentBuffer(attachment);
      const roleIconWarning = await trySetTeamRoleIcon(interaction, updatedTeam, iconBuffer);

      if (roleIconWarning) {
        warnings.push(roleIconWarning);
      }
    } catch (error) {
      warnings.push(`Could not download/apply the team role icon: ${error.message}`);
    }
  }

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "team_icon",
    team_id: updatedTeam.id,
    previous_icon_url: previousTeam.icon_url || null,
    icon_url: updatedTeam.icon_url,
    ...transactionActor(interaction)
  }, { custom: true });
  await refreshTrackedMessagesForTeamAfterCommit(updatedTeam.id);

  const warningText = warnings.length > 0
    ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";
  await interaction.editReply(`Updated ${updatedTeam.name}'s team icon.${warningText}`);
}

async function handleCaptainTransferCommand(interaction) {
  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  let captainContext;

  try {
    captainContext = captainContextForUser(data, seasonId, interaction.user.id);
  } catch (error) {
    await interaction.reply({
      content: error.message,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (!captainContext) {
    await interaction.reply({
      content: "Only the listed Captain of an active Season IV team can transfer captaincy.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const target = interaction.options.getUser("player", true);

  if (target.id === interaction.user.id) {
    await interaction.reply({
      content: "You are already the captain.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const targetPerson = getPersonByDiscordId(data, target.id);
  const targetMembership = targetPerson
    ? getActiveRosterMembership(data, seasonId, targetPerson.id)
    : null;

  if (!targetPerson || !targetMembership || targetMembership.team_id !== captainContext.team.id) {
    await interaction.reply({
      content: `${mentionUser(target.id)} must be on ${captainContext.team.name}'s active roster first.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await createCaptainTransferRequest(interaction, captainContext, targetPerson);
  await interaction.reply({
    content: `Sent ${mentionUser(target.id)} a captain transfer request in <#${channelIdForKind("customTransactions")}>.`,
    flags: MessageFlags.Ephemeral
  });
}

async function handleDisbandTeamCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data);
  let captainContext;

  try {
    captainContext = captainContextForUser(data, seasonId, interaction.user.id);
  } catch (error) {
    await interaction.editReply(error.message);
    return;
  }

  if (!captainContext) {
    await interaction.editReply("Only the listed Captain of an active Season IV team can disband their team.");
    return;
  }

  const activeMatches = data.matches.filter(
    (match) =>
      match.season_id === seasonId &&
      match.status !== "completed" &&
      (match.team_a_id === captainContext.team.id || match.team_b_id === captainContext.team.id)
  );

  if (activeMatches.length > 0) {
    await interaction.editReply(
      `${captainContext.team.name} already has current-season matches. Disband/match-status behaviour needs the later matchup format rules before I can safely remove it.`
    );
    return;
  }

  const reason = getOptionString(interaction, "reason")?.trim() || null;
  await disbandSeasonTeam(interaction, data, seasonId, captainContext.team, reason);
}

async function handleCouncilTeamDisbandCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can disband another Season IV team.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const seasonId = currentSeasonId(data);
  assertAvlTransactionsOpen(data, { allowTransactionWindowOverride: true });
  const team = resolveTeamOption(interaction, data);
  const reason = getOptionString(interaction, "reason")?.trim() || null;
  const activeMatches = data.matches.filter(
    (match) =>
      match.season_id === seasonId &&
      match.status !== "completed" &&
      (match.team_a_id === team.id || match.team_b_id === team.id)
  );

  if (activeMatches.length > 0) {
    await interaction.editReply(
      `${team.name} already has current-season matches. Disband/match-status behaviour needs the later matchup format rules before I can safely remove it.`
    );
    return;
  }

  await disbandSeasonTeam(interaction, data, seasonId, team, reason, {
    allowRosterLockOverride: true,
    allowTransactionWindowOverride: true
  });
}

function planTeamDisbandRosterUpdates(data, activeRoster, now) {
  return {
    lockedRoster: [],
    updates: activeRoster.map((membership) => ({
      id: membership.id,
      status: "disbanded",
      left_at: now
    }))
  };
}

async function cleanupDisbandedTeamRole(transaction) {
  const data = loadData();
  const team = getTeamById(data, transaction.team_id);
  const roleId = transaction.disbandment.roleId;
  if (!team || data.season.id !== transaction.season_id || team.discord_role_id !== roleId ||
      activeSeasonTeamRecords(data, data.season.id).some(({ team: activeTeam }) => activeTeam.discord_role_id === roleId)) {
    return;
  }
  const guild = activeClient.guilds.cache.get(config.discord.guildId) ||
    await activeClient.guilds.fetch(config.discord.guildId);
  const seasonTeam = getCurrentSeasonTeam(data, team.id);
  if (transaction.season_id !== "s5") {
    const warnings = await removeTeamRoleFromRoster({ guild }, data, transaction.season_id, team, "Team disbandment");
    if (warnings.length) console.warn(warnings.join("\n"));
  }
  const warning = await resetTeamSlotRole({ guild }, data, seasonTeam, team);
  if (warning) console.warn(warning);
}

async function applyTeamDisband(data, seasonId, team, reason = null, options = {}) {
  const now = new Date().toISOString();
  const seasonTeam = getCurrentSeasonTeam(data, team.id);
  const activeRoster = getActiveRosterForTeam(data, seasonId, team.id);
  const { updates } = planTeamDisbandRosterUpdates(data, activeRoster, now);
  const warnings = [];
  const disbandment = {
    roleId: team.discord_role_id || null,
    slot: seasonTeam?.teams_slot_number || seasonTeam?.slot_number || null,
    round: findMatchDeadlineTeamLock(data, seasonId, team.id)?.round_number ||
      activeRoster.find((membership) => membership.roster_lock_until_round)?.roster_lock_until_round || null,
    releasedPlayers: [],
    lockedPlayers: []
  };
  for (const membership of activeRoster) {
    const person = data.people.find((entry) => entry.id === membership.person_id);
    const username = escapeMarkdown(person?.roblox_username || person?.display_name || "Unknown");
    const player = person?.discord_id ? `${mentionUser(person.discord_id)} | ${username}` : username;
    const players = isRosterLockActive(data, membership) ? disbandment.lockedPlayers : disbandment.releasedPlayers;
    players.push(player);
  }
  applyRosterMembershipChanges({ updates }, options);
  updateSeasonTeam(seasonId, team.id, {
    status: "disbanded",
    disbanded_at: now,
    withdrawal_reason: reason,
    captain_person_id: null,
    vice_captain_person_ids: []
  });
  upsertTeam(team.id, {
    status: "former",
    disbanded_at: now
  });

  if (seasonId === "s5") {
    // Fill vacated TEAMS slots before the six/seven-team layout boundary changes.
    const enrolled = loadData().seasonTeams.filter((entry) => entry.season_id === "s5" && entry.status === "active" && entry.registration_status === "enrolled")
      .sort((a, b) => Number(a.teams_slot_number) - Number(b.teams_slot_number));
    enrolled.forEach((entry, index) => updateSeasonTeam("s5", entry.team_id, { teams_slot_number: index + 1 }));
    await flushDataStore();
    await reconcileS5TeamButtons().catch((error) => warnings.push(`Team buttons will be disabled automatically: ${error.message}`));
  }

  return { now, warnings, disbandment };
}

async function disbandSeasonTeam(interaction, data, seasonId, team, reason = null, options = {}) {
  const { warnings, disbandment } = await applyTeamDisband(
    data,
    seasonId,
    team,
    reason,
    options
  );
  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "team_disbanded",
    team_id: team.id,
    reason,
    roster_count: disbandment.lockedPlayers.length,
    disbandment,
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
  await interaction.editReply(`${team.name} has been disbanded for ${seasonDisplayName(data)}.${warningText}${sheetsWarning}`);
}

async function handleUsernameChangeCommand(interaction) {
  await ensureEphemeralDeferred(interaction);

  const username = interaction.options.getString("name", true).trim();

  if (!ROBLOX_USERNAME_PATTERN.test(username)) {
    await interaction.editReply("Roblox username must be 3-20 characters and use only letters, numbers, or underscores.");
    return;
  }

  const data = loadData();
  const seasonId = currentSeasonId(data);
  const context = activeRosterContextForUser(data, seasonId, interaction.user.id);

  if (!context || !context.team) {
    await interaction.editReply("You must be on a Season IV team to use `/usernamechange`.");
    return;
  }

  const previousUsername = context.person.roblox_username || null;
  const robloxUser = await robloxAccountByUsername(username);

  if (!robloxUser?.id) {
    await interaction.editReply(`No Roblox account was found for @${username}.`);
    return;
  }

  let verifiedId;
  try { verifiedId = await getBloxlinkRobloxId(interaction.user.id); }
  catch { /* Temporary failures leave the existing account in place. */ }
  if (!verifiedId || String(robloxUser.id) !== String(verifiedId)) {
    await interaction.editReply('That username could not be verified for your Discord account. Check your Bloxlink selection and server nickname, then try again.');
    return;
  }

  const updatedPerson = await updatePersonWithRobloxIdentity(context.person, robloxUser.id);

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "username_change",
    team_id: context.team.id,
    person_id: updatedPerson.id,
    previous_roblox_username: previousUsername,
    new_roblox_username: updatedPerson.roblox_username || username,
    roblox_bust_url: updatedPerson.roblox_bust_url || null,
    ...transactionActor(interaction)
  }, { custom: true });

  const sheetsWarning = await syncTeamsSheetWarning();
  await interaction.editReply(`Updated your stored Roblox account to @${updatedPerson.roblox_username || username}.${sheetsWarning}`);
}

async function handleTransactionCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can change the transaction status.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);
  const open = interaction.options.getString("status", true) === "open";
  const phaseData = loadData();

  if (open && transactionsPermanentlyClosed(phaseData.state)) {
    await interaction.editReply("Transactions are permanently closed for the rest of Season IV.");
    return;
  }

  const previousOpen = areTransactionsOpen(loadState());

  if (open && !isPlayoffTransactionPhase(phaseData)) {
    await clearMatchDeadlineRosterLocks(interaction, {
      seasonId: currentSeasonId(loadData()),
      actorId: interaction.user.id,
      reason: `transactions manually opened by ${userDisplayName(interaction)}`
    });
  }

  mutateState((state) => ({
    ...state,
    transactions_open: open,
    transaction_window_team_ids: [],
    transaction_window_source_team_ids: [],
    transaction_window_team_names: [],
    scoped_transaction_window_open_pending: false
  }));
  queueDataStoreAuditEvent("transactions.status_changed", interaction.user.id, {
    previous_open: previousOpen,
    transactions_open: open
  });
  if (!open) await expireWindowTransactionRequests();
  await flushDataStore();
  await sendBotChannelMessage(transactionChannelKind({}, phaseData.state), {
    content: transactionStatusAnnouncementContent(open),
    allowedMentions: { parse: [] }
  });

  const payload = {
    content: open
      ? "Transactions are now **Open**. Transaction commands and pending acceptances are enabled."
      : "Transactions are now **Closed**. All transaction commands and pending acceptances are disabled.",
    flags: MessageFlags.Ephemeral
  };

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply(payload);
  } else {
    await interaction.reply(payload);
  }
}

function currentSeasonMatchIdsForTeam(data, teamId) {
  return new Set(
    data.matches
      .filter(
        (match) =>
          match.season_id === data.season.id &&
          (match.team_a_id === teamId || match.team_b_id === teamId)
      )
      .map((match) => match.id)
  );
}

async function refreshTrackedMessagesForTeam(teamId) {
  const data = loadData();
  const affectedMatchIds = currentSeasonMatchIdsForTeam(data, teamId);

  if (affectedMatchIds.size === 0) {
    return { matched: 0, updated: 0, failures: [] };
  }

  return refreshTrackedMessages(
    (post) =>
      post.match_id &&
      affectedMatchIds.has(post.match_id) &&
      TEAM_EMOJI_REFRESH_POST_KINDS.has(post.kind)
  );
}

async function refreshTrackedMessagesForTeamAfterCommit(teamId) {
  const refresh = () => refreshTrackedMessagesForTeam(teamId);

  if (queueDataStoreAfterCommit(refresh)) {
    return null;
  }

  return refresh();
}

async function handleSetCaptains(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can set captains.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const team = resolveSetCaptainsTeam(interaction, data);
  const seasonId = currentSeasonId(data);
  const seasonTeam = requireActiveSeasonTeam(data, team.id);
  const captain = interaction.options.getUser("c", true);
  const viceCaptain = interaction.options.getUser("vc", true);
  const selectedUsers = [captain, viceCaptain];
  const selectedIds = selectedUsers.map((user) => user.id);
  const warnings = [];
  const previousLeadershipUserIds = [
    seasonTeam.captain_person_id,
    ...(seasonTeam.vice_captain_person_ids || [])
  ]
    .map((personId) => data.people.find((person) => person.id === personId)?.discord_id)
    .filter(Boolean);

  if (new Set(selectedIds).size !== selectedIds.length) {
    await interaction.editReply("Captain and Vice Captain entries must be unique.");
    return;
  }

  for (const user of selectedUsers.filter(() => team.discord_role_id)) {
    const roleWarning = await tryAddMemberRole(
      interaction,
      user.id,
      team.discord_role_id,
      `${seasonDisplayName(data)} leadership set`
    );

    if (roleWarning) {
      warnings.push(roleWarning);
    }
  }

  const captainPersonId =
    seasonTeam.captain_person_id || personIdForTeamSlot(team, "captain", seasonId);
  const viceCaptainPersonId =
    seasonTeam.vice_captain_person_ids?.[0] ||
    personIdForTeamSlot(team, "vice", seasonId);

  updatePerson(captainPersonId, {
    discord_id: captain.id,
    display_name: optionUserDisplayName(interaction, "c", captain)
  });
  updatePerson(viceCaptainPersonId, {
    discord_id: viceCaptain.id,
    display_name: optionUserDisplayName(interaction, "vc", viceCaptain)
  });

  for (const [personId, label] of [
    [captainPersonId, "Captain"],
    [viceCaptainPersonId, "Vice Captain"]
  ]) {
    const activeMembership = getActiveRosterMembership(loadData(), seasonId, personId);

    if (activeMembership && activeMembership.team_id !== team.id) {
      const existingTeam = getTeamById(loadData(), activeMembership.team_id);
      await interaction.editReply(`${label} is already rostered on ${existingTeam?.name || activeMembership.team_id}.`);
      return;
    }
  }

  for (const membership of getActiveRosterForTeam(loadData(), seasonId, team.id)) {
    if ([captainPersonId, viceCaptainPersonId].includes(membership.person_id)) {
      continue;
    }

    if (
      membership.role === "captain" ||
      membership.role === "vice_captain" ||
      Number(membership.roster_slot) === 1 ||
      Number(membership.roster_slot) === 2
    ) {
      const activeRoster = getActiveRosterForTeam(loadData(), seasonId, team.id)
        .filter((item) => item.id !== membership.id);
      updateRosterMembership(membership.id, {
        role: "player",
        roster_slot: nextRosterSlot(activeRoster, "player")
      });
    }
  }

  for (const [personId, role, slot] of [
    [captainPersonId, "captain", 1],
    [viceCaptainPersonId, "vice_captain", 2]
  ]) {
    const activeMembership = getActiveRosterMembership(loadData(), seasonId, personId);

    if (activeMembership) {
      updateRosterMembership(activeMembership.id, {
        role,
        roster_slot: slot
      });
    } else {
      if (rosterCount(loadData(), seasonId, team.id) >= MAX_ROSTER_SIZE) {
        await interaction.editReply(`${team.name}'s roster is already full at ${MAX_ROSTER_SIZE}/${MAX_ROSTER_SIZE}.`);
        return;
      }

      addRosterMembership({
        id: newRecordId("membership"),
        season_id: seasonId,
        team_id: team.id,
        person_id: personId,
        role,
        roster_slot: slot
      }, {
        allowRosterLockOverride: true,
        allowTransactionWindowOverride: true
      });
    }
  }

  upsertSeasonTeam(seasonId, team.id, {
    status: seasonTeam?.status || "active",
    initial_seed: seasonTeam?.initial_seed ?? null,
    slot_number: seasonTeam?.slot_number ?? null,
    enrolled_at: seasonTeam?.enrolled_at || new Date().toISOString(),
    captain_person_id: captainPersonId,
    vice_captain_person_ids: [viceCaptainPersonId]
  });

  for (const userId of previousLeadershipUserIds.filter((userId) => !selectedIds.includes(userId))) {
    await syncLeadershipRolesForUser(
      interaction,
      userId,
      "player",
      warnings,
      `${seasonDisplayName(data)} leadership set`
    );
  }

  await syncLeadershipRolesForUser(interaction, captain.id, "captain", warnings, `${seasonDisplayName(data)} leadership set`);
  await syncLeadershipRolesForUser(interaction, viceCaptain.id, "vice_captain", warnings, `${seasonDisplayName(data)} leadership set`);

  await appendAndPostTransaction({
    id: newRecordId("txn"),
    season_id: seasonId,
    type: "captain_change",
    team_id: team.id,
    previous_captain_person_id: seasonTeam.captain_person_id || null,
    captain_person_id: captainPersonId,
    vice_captain_person_ids: [viceCaptainPersonId],
    council_override: true,
    ...transactionActor(interaction)
  }, { custom: true });

  await refreshTrackedMessagesForTeamAfterCommit(team.id);
  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";

  await interaction.editReply(
    `Updated ${team.name} leadership to ${mentionUser(captain.id)} / ${mentionUser(viceCaptain.id)}.${warningText}${sheetsWarning}`
  );
}

async function handleSetStatus(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can change the bot status.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const data = loadData();
  const currentPresence = getPresenceConfig(data.season);
  const season = {
    ...data.season,
    bot_presence: {
      ...currentPresence,
      activity_text: interaction.options.getString("text", true).trim(),
      activity_type: normalisePresenceType(
        interaction.options.getString("type"),
        currentPresence.activity_type
      ),
      status: normalisePresenceStatus(
        interaction.options.getString("status"),
        currentPresence.status
      )
    }
  };

  saveSeason(season);
  const presence = applyClientPresence(interaction.client, season);

  await interaction.editReply(
    `Updated bot status to ${presence.status} with ${presence.activity_type.toLowerCase()} ${presence.activity_text}.`
  );
}

async function handleAvlBoostStatusCommand(interaction) {
  if (!isCouncilMember(interaction)) {
    await interaction.reply({
      content: "Only Council can change the AVL boost status.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const enabled = interaction.options.getString("status", true) === "enabled";
  const state = saveState({
    ...loadState(),
    role_icons_enabled: enabled
  });
  const behaviour = enabled
    ? "I will attempt to apply Discord role icons when team icons or slot roles are updated, and I will report any Discord failure."
    : "I will only save team icons for bot data/embeds and will skip Discord role icon updates.";

  await interaction.reply({
    content: `AVL boost status: **${roleIconStatusLabel(state)}**.\n${behaviour}`,
    flags: MessageFlags.Ephemeral
  });
}

async function handleAutocomplete(interaction) {
  const focusedOption = interaction.options.getFocused(true);
  const focused = String(focusedOption.value || "").toLowerCase();
  let choices = [];

  if (focusedOption.name === "team") {
    choices = buildTeamAutocompleteChoices();
  } else if (focusedOption.name === "brick") {
    choices = await buildBrickAutocompleteChoices(focused);
  } else {
    if (isCouncilMember(interaction)) await ensureSeasonFourQualifierRoundAvailable(2);
    choices = buildAutocompleteChoices();
  }

  choices = choices
    .filter((choice) => choice.name.toLowerCase().includes(focused))
    .slice(0, 25);

  await interaction.respond(choices);
}

async function updatePublicTransactionPrompt(interaction, title, description) {
  await updateConfirmationAfterCommit(interaction, {
    content: null, embeds: [{ title, description }], components: [], allowedMentions: { parse: [] }
  });
}

async function queueTransactionPromptOutcome(interaction, transaction, title) {
  const resolved = updateTransaction(transaction.id, {
    prompt_message_id: transaction.prompt_message_id || interaction.message?.id,
    prompt_channel_id: transaction.prompt_channel_id || interaction.channelId
  });
  await queueTransactionLog(resolved, { custom: true, editPrompt: true, title });
}

async function dismissTransactionReplyAfterCommit(interaction) {
  const dismiss = () => interaction.deleteReply?.().catch(() => null);
  if (!queueDataStoreAfterCommit(dismiss)) await dismiss();
}

async function handleCaptainTransferButton(interaction) {
  const [, action, transactionId] = String(interaction.customId || "").split(":");
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const transaction = data.transactions.find(
    (item) =>
      item.id === transactionId &&
      item.season_id === seasonId &&
      item.type === "captain_transfer"
  );

  if (!transaction) {
    await interaction.reply({
      content: "That captain transfer request no longer exists.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (transaction.status !== "pending_acceptance") {
    await interaction.reply({
      content: "That captain transfer request has already been answered.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const targetPerson = transaction.person_id
    ? data.people.find((person) => person.id === transaction.person_id)
    : null;
  const team = getTeamById(data, transaction.team_id);
  const seasonTeam = getCurrentSeasonTeam(data, transaction.team_id);

  if (!team || !seasonTeam || seasonTeam.status !== "active") {
    await interaction.reply({
      content: "That team is no longer active in the current season.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (action === "revoke") {
    if (transaction.requested_by_user_id !== interaction.user.id) {
      await interaction.reply({
        content: "Only the Captain who requested this transfer can revoke it.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const revoked = updateTransaction(transaction.id, {
      status: "revoked",
      revoked_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });
    await queueTransactionPromptOutcome(interaction, revoked, "Captain Transfer Revoked");
    await dismissTransactionReplyAfterCommit(interaction);
    return;
  }

  const targetUserId =
    transaction.target_user_id || targetPerson?.discord_id || null;

  if (!targetPerson || targetUserId !== interaction.user.id) {
    await interaction.reply({
      content: "Only the targeted player can accept or deny this captain transfer.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (action === "deny") {
    const denied = updateTransaction(transaction.id, {
      status: "denied",
      denied_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });

    await queueTransactionPromptOutcome(interaction, denied, "Captain Transfer Denied");
    await dismissTransactionReplyAfterCommit(interaction);
    return;
  }

  if (action !== "accept") {
    await interaction.reply({
      content: "Unknown captain transfer action.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const acceptanceError = captainTransferAcceptanceError(
    data,
    seasonId,
    transaction,
    interaction.user.id
  );

  if (acceptanceError) {
    const expired = transactionRequestExpired(transaction);
    updateTransaction(transaction.id, {
      status: expired ? "expired" : "revoked",
      revoked_reason: expired
        ? "request_expired"
        : "captain_transfer_validation_failed",
      responded_at: new Date().toISOString()
    });
    await updatePublicTransactionPrompt(interaction, expired ? "Request Expired" : "Request Closed", acceptanceError);
    return;
  }

  const targetMembership = getActiveRosterMembership(data, seasonId, targetPerson.id);

  if (!targetMembership || targetMembership.team_id !== team.id) {
    await interaction.reply({
      content: `You must still be on ${team.name}'s active roster to accept captaincy.`,
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const previousCaptainPersonId = transaction.previous_captain_person_id;
  const previousCaptainMembership = previousCaptainPersonId
    ? getActiveRosterMembership(data, seasonId, previousCaptainPersonId)
    : null;
  const previousCaptainPerson = previousCaptainPersonId
    ? data.people.find((person) => person.id === previousCaptainPersonId)
    : null;
  const makePreviousCaptainVice = transaction.make_previous_captain_vice === true;
  const warnings = [];
  let transferPlan;

  try {
    transferPlan = planCaptainTransferMembershipUpdates(
      getActiveRosterForTeam(data, seasonId, team.id),
      targetMembership,
      previousCaptainMembership,
      makePreviousCaptainVice
    );
    applyRosterMembershipChanges({ updates: transferPlan.updates });
  } catch (error) {
    updateTransaction(transaction.id, {
      last_acceptance_error: error.message,
      last_acceptance_attempted_at: new Date().toISOString(),
      acceptance_attempt_count: Number(transaction.acceptance_attempt_count || 0) + 1
    });
    throw error;
  }

  for (const viceMembership of transferPlan.demotedViceMemberships) {
    const demotedVicePerson = data.people.find(
      (candidate) => candidate.id === viceMembership.person_id
    );

    if (demotedVicePerson?.discord_id) {
      await syncLeadershipRolesForUser(
        interaction,
        demotedVicePerson.discord_id,
        "player",
        warnings,
        `${seasonDisplayName(data)} captain transfer`
      );
    }
  }

  updateSeasonTeam(seasonId, team.id, {
    captain_person_id: targetPerson.id,
    vice_captain_person_ids: makePreviousCaptainVice && previousCaptainPerson
      ? [previousCaptainPerson.id]
      : (seasonTeam.vice_captain_person_ids || []).filter(
          (personId) => personId !== targetPerson.id
        )
  });

  if (previousCaptainPerson?.discord_id && previousCaptainPerson.id !== targetPerson.id) {
    await syncLeadershipRolesForUser(
      interaction,
      previousCaptainPerson.discord_id,
      makePreviousCaptainVice ? "vice_captain" : "player",
      warnings,
      `${seasonDisplayName(data)} captain transfer`
    );
  }

  if (targetPerson.discord_id) {
    await syncLeadershipRolesForUser(
      interaction,
      targetPerson.discord_id,
      "captain",
      warnings,
      `${seasonDisplayName(data)} captain transfer`
    );
  }

  const accepted = updateTransaction(transaction.id, {
    status: "approved",
    accepted_by_user_id: interaction.user.id,
    captain_person_id: targetPerson.id,
    responded_at: new Date().toISOString(),
    effective_at: new Date().toISOString()
  });

  await queueTransactionPromptOutcome(interaction, accepted, "Captain Transfer Accepted");
  await refreshTrackedMessagesForTeamAfterCommit(team.id);
  const sheetsWarning = await syncTeamsSheetWarning();
  if (warnings.length || sheetsWarning) {
    await interaction.editReply([...warnings, sheetsWarning].filter(Boolean).join("\n"));
  } else {
    await dismissTransactionReplyAfterCommit(interaction);
  }
}

async function handleSnakeTransferButton(interaction) {
  const [, action, transactionId] = String(interaction.customId || "").split(":");
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const transaction = data.transactions.find(
    (item) =>
      item.id === transactionId &&
      item.season_id === seasonId &&
      item.type === "transfer" &&
      item.status === "pending_acceptance"
  );

  if (!transaction) {
    await interaction.reply({
      content: "That snake transaction is no longer pending.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const targetPerson = transaction.person_id
    ? data.people.find((person) => person.id === transaction.person_id)
    : null;
  const fromTeam = getTeamById(data, transaction.from_team_id);
  const toTeam = getTeamById(data, transaction.to_team_id);

  if (action === "revoke") {
    if (transaction.requested_by_user_id !== interaction.user.id) {
      await interaction.reply({
        content: "Only the Captain or Vice Captain who requested this snake transaction can revoke it.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const revoked = updateTransaction(transaction.id, {
      status: "revoked",
      revoked_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });
    await queueTransactionLog(revoked, {
      custom: true,
      title: "Snake Transaction Revoked"
    });
    await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} revoked the snake request for ${toTeam?.name || "the new team"}; ${targetPerson?.discord_id ? mentionUser(targetPerson.discord_id) : "the player"} stays in ${fromTeam?.name || "their current team"}.`);
    return;
  }

  const targetUserId =
    transaction.target_user_id || targetPerson?.discord_id || null;

  if (!targetPerson || targetUserId !== interaction.user.id) {
    await interaction.reply({
      content: "Only the targeted player can accept or deny this transaction.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (action === "deny" || action === "block") {
    if (action === "block") {
      const error = teamBlockPermissionError(data, seasonId, toTeam.id, interaction.user.id);
      if (error) { await interaction.reply({ content: error, flags: MessageFlags.Ephemeral }); return; }
      upsertTeamIgnore(seasonId, toTeam.id, interaction.user.id, { status: "blocked", blocked_at: new Date().toISOString(), unblocked_at: null });
    }
    const denied = updateTransaction(transaction.id, {
      status: "denied",
      blocked: action === "block",
      denied_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });

    await queueTransactionLog(denied, {
      custom: true,
      title: action === "block" ? "Snake Transaction Blocked" : "Snake Transaction Denied"
    });
    await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} has ${action === "block" ? "blocked" : "denied snaking for"} ${toTeam?.name || "the new team"} and stays in ${fromTeam?.name || "their current team"}.`);
    return;
  }

  if (action !== "accept") {
    await interaction.reply({
      content: "Unknown snake transaction action.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const acceptanceError = snakeTransferAcceptanceError(
    data,
    seasonId,
    transaction,
    interaction.user.id
  ) || await liveRosterConsentRoleError(interaction);

  if (acceptanceError) {
    expireRosterRequest(transaction, acceptanceError);
    await updatePublicTransactionPrompt(interaction, "Request Expired", acceptanceError);
    return;
  }

  const currentMembership = getActiveRosterMembership(data, seasonId, targetPerson.id);

  if (!currentMembership || currentMembership.team_id !== transaction.from_team_id) {
    await interaction.reply({
      content: "Your current roster state changed, so this transaction can no longer be accepted.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const currentSeasonTeam = getCurrentSeasonTeam(data, currentMembership.team_id);
  const snakeableCaptain = isSnakeableCaptain(
    data,
    seasonId,
    targetPerson.id,
    currentMembership
  );

  if (
    (
      currentMembership.role === "captain" ||
      currentSeasonTeam?.captain_person_id === targetPerson.id
    ) &&
    !snakeableCaptain
  ) {
    const revoked = updateTransaction(transaction.id, {
      status: "revoked",
      revoked_reason: "target_is_team_captain",
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });
    await queueTransactionLog(revoked, {
      custom: true,
      title: "Snake Transaction Revoked"
    });
    await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} is now a team captain, so this snake request was revoked. Captaincy must be transferred first.`);
    return;
  }

  const lock = findRosterLockForPerson(data, seasonId, targetPerson.id);

  if (lock) {
    await interaction.reply({
      content: rosterLockBlockMessage(data, targetPerson, lock, "move to another team"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const activeRoster = getActiveRosterForTeam(data, seasonId, toTeam.id);
  const slot = nextRosterSlot(activeRoster, "player");
  const role = roleForRosterSlot(slot, "player");
  const warnings = [];

  const removeRoleWarning = await tryRemoveMemberRole(
    interaction,
    interaction.user.id,
    fromTeam?.discord_role_id,
    `${seasonDisplayName(data)} snake transaction`
  );
  const addRoleWarning = await tryAddMemberRole(interaction, interaction.user.id, toTeam?.discord_role_id);

  if (removeRoleWarning) {
    warnings.push(removeRoleWarning);
  }

  if (addRoleWarning) {
    warnings.push(addRoleWarning);
  }

  closeRosterMembership(currentMembership.id, {
    status: "transferred"
  });
  addRosterMembership({
    id: newRecordId("membership"),
    season_id: seasonId,
    team_id: toTeam.id,
    person_id: targetPerson.id,
    role,
    roster_slot: slot
  });

  if (snakeableCaptain) {
    updateSeasonTeam(seasonId, currentMembership.team_id, {
      captain_person_id: null,
      captain_snakeable: false,
      captain_slot_text: "[ELIMINATED]"
    });
    await syncLeadershipRolesForUser(
      interaction,
      interaction.user.id,
      "player",
      warnings,
      `${seasonDisplayName(data)} eliminated-team captain snake transaction`
    );
  } else if (
    currentMembership.role === "vice_captain" ||
    (currentSeasonTeam?.vice_captain_person_ids || []).includes(targetPerson.id)
  ) {
    removePersonFromTeamLeadership(seasonId, currentMembership.team_id, targetPerson.id);
    await syncLeadershipRolesForUser(
      interaction,
      interaction.user.id,
      "player",
      warnings,
      `${seasonDisplayName(data)} snake transaction`
    );
  }

  const accepted = updateTransaction(transaction.id, {
    status: "approved",
    accepted_by_user_id: interaction.user.id,
    roster_role: role,
    roster_slot: slot,
    roster_count: rosterCount(loadData(), seasonId, toTeam.id),
    eliminated_captain_departure: snakeableCaptain,
    previous_team_captain_slot_text: snakeableCaptain ? "[ELIMINATED]" : null,
    responded_at: new Date().toISOString(),
    effective_at: new Date().toISOString()
  });

  await queueTransactionPromptOutcome(interaction, accepted, "Transaction Successful!");
  if (transactionChannelKind({ custom: false }) !== "customTransactions") {
    await queueTransactionLog(accepted, { custom: false, title: "Transaction Successful!" });
  }
  await refreshTrackedMessagesForTeamAfterCommit(currentMembership.team_id);
  await refreshTrackedMessagesForTeamAfterCommit(toTeam.id);
  const sheetsWarning = await syncTeamsSheetWarning();
  if (warnings.length || sheetsWarning) {
    await interaction.editReply([...warnings, sheetsWarning].filter(Boolean).join("\n"));
  } else {
    await dismissTransactionReplyAfterCommit(interaction);
  }
}

async function handleRosterAddConsentButton(interaction) {
  const [, action, transactionId] = String(interaction.customId || "").split(":");
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const transaction = data.transactions.find(
    (item) =>
      item.id === transactionId &&
      item.season_id === seasonId &&
      item.type === "sign" &&
      item.action === "consent_add" &&
      item.status === "pending_acceptance"
  );

  if (!transaction) {
    await interaction.reply({
      content: "That roster invitation is no longer pending.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const targetPerson = data.people.find(
    (person) => person.id === transaction.person_id
  );
  const toTeam = getTeamById(data, transaction.to_team_id);

  if (action === "revoke") {
    const revokeError = rosterAddConsentRevokeError(
      data,
      seasonId,
      transaction,
      interaction.user.id
    );

    if (revokeError) {
      await interaction.reply({
        content: revokeError,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const revoked = updateTransaction(transaction.id, {
      status: "revoked",
      revoked_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });
    await queueTransactionLog(revoked, {
      custom: true,
      title: "Roster Invitation Revoked"
    });
    await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} revoked ${targetPerson?.discord_id ? mentionUser(targetPerson.discord_id) : "the player's"} roster invitation to ${toTeam?.name || "the requesting team"}.`);
    return;
  }

  if (!targetPerson || transaction.target_user_id !== interaction.user.id) {
    await interaction.reply({
      content: "Only the targeted player can accept or deny this roster invitation.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (action === "deny") {
    const denied = updateTransaction(transaction.id, {
      status: "denied",
      denied_by_user_id: interaction.user.id,
      responded_at: new Date().toISOString(),
      effective_at: new Date().toISOString()
    });
    await queueTransactionLog(denied, {
      custom: true,
      title: "Roster Invitation Denied"
    });
    await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} denied the roster invitation to ${toTeam?.name || "the requesting team"}.`);
    return;
  }

  if (action !== "accept") {
    await interaction.reply({
      content: "Unknown roster invitation action.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const acceptanceError = rosterAddConsentAcceptanceError(
    data,
    seasonId,
    transaction,
    interaction.user.id
  ) || await liveRosterConsentRoleError(interaction);

  if (acceptanceError) {
    expireRosterRequest(transaction, acceptanceError);
    await updatePublicTransactionPrompt(interaction, "Request Expired", acceptanceError);
    return;
  }

  const warnings = [];
  const enrichedPerson = targetPerson;

  const rosterLock = findRosterLockForPerson(
    loadData(),
    seasonId,
    enrichedPerson.id
  );

  if (rosterLock) {
    await interaction.reply({
      content: rosterLockBlockMessage(loadData(), enrichedPerson, rosterLock, "be added"),
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const slot = nextRosterSlot(
    getActiveRosterForTeam(loadData(), seasonId, toTeam.id),
    "player"
  );
  const role = roleForRosterSlot(slot, "player");
  addRosterMembership({
    id: newRecordId("membership"),
    season_id: seasonId,
    team_id: toTeam.id,
    person_id: enrichedPerson.id,
    role,
    roster_slot: slot
  });

  const roleWarning = await tryAddMemberRole(
    interaction,
    interaction.user.id,
    toTeam.discord_role_id
  );

  if (roleWarning) {
    warnings.push(roleWarning);
  }

  const accepted = updateTransaction(transaction.id, {
    status: "approved",
    accepted_by_user_id: interaction.user.id,
    roster_role: role,
    roster_slot: slot,
    roster_count: rosterCount(loadData(), seasonId, toTeam.id),
    roblox_bust_url: enrichedPerson.roblox_bust_url || null,
    responded_at: new Date().toISOString(),
    effective_at: new Date().toISOString()
  });
  await queueTransactionLog(accepted, {
    custom: false,
    title: "Transaction Successful!"
  });
  const sheetsWarning = await syncTeamsSheetWarning();
  const warningText = warnings.length > 0
    ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}`
    : "";
  await updatePublicTransactionPrompt(interaction, "Transaction Update", `${mentionUser(interaction.user.id)} accepted the roster invitation and joined ${toTeam.name} in slot ${slot}.${warningText}${sheetsWarning}`);
}

async function handleAvlConfirmButton(interaction) {
  const [, decision, transactionId] = String(interaction.customId || "").split(":");
  const data = loadData();
  const seasonId = currentSeasonId(data);
  const transaction = data.transactions.find(
    (item) =>
      item.id === transactionId &&
      item.season_id === seasonId &&
      item.status === "pending_confirmation"
  );

  if (!transaction) {
    await interaction.reply({
      content: "That confirmation is no longer pending.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (transaction.requested_by_user_id !== interaction.user.id) {
    await interaction.reply({
      content: "Only the user who started this confirmation can answer it.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (decision === "cancel") {
    updateTransaction(transaction.id, {
      status: "cancelled",
      responded_at: new Date().toISOString()
    });
    await interaction.update({
      content: "Cancelled.",
      components: []
    });
    return;
  }

  if (decision !== "confirm") {
    await interaction.reply({
      content: "Unknown confirmation action.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (transactionRequestExpired(transaction)) {
    updateTransaction(transaction.id, {
      status: "expired",
      responded_at: new Date().toISOString()
    });
    await interaction.update({
      content: "That confirmation has expired.",
      components: []
    });
    return;
  }

  const team = getTeamById(data, transaction.team_id);
  const targetPerson = transaction.person_id
    ? data.people.find((person) => person.id === transaction.person_id)
    : null;
  const targetMembership = targetPerson
    ? getActiveRosterMembership(data, seasonId, targetPerson.id)
    : null;
  const permissionError = pendingConfirmationPermissionError(
    data,
    seasonId,
    transaction,
    interaction.user.id
  );

  if (permissionError) {
    updateTransaction(transaction.id, {
      status: "revoked",
      revoked_reason: "confirmation_permission_validation_failed",
      responded_at: new Date().toISOString()
    });
    await interaction.update({
      content: permissionError,
      components: []
    });
    return;
  }

  if (transaction.action === "vice_add") {
    const warnings = [];
    await applyViceChange(interaction, team, targetPerson, targetMembership, warnings);
    updateTransaction(transaction.id, { status: "approved", responded_at: new Date().toISOString() });
    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await interaction.update({ content: `Confirmed Vice Captain change for ${team.name}.${warningText}${sheetsWarning}`, components: [] });
    return;
  }

  if (transaction.action === "vice_remove") {
    const warnings = [];
    await removeViceCaptain(interaction, team, targetPerson, targetMembership, warnings);
    updateTransaction(transaction.id, { status: "approved", responded_at: new Date().toISOString() });
    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await interaction.update({ content: `Confirmed Vice Captain removal for ${team.name}.${warningText}${sheetsWarning}`, components: [] });
    return;
  }

  if (transaction.action === "disband") {
    const { now, warnings, disbandment } = await applyTeamDisband(
      data,
      seasonId,
      team,
      transaction.reason || null
    );
    const accepted = updateTransaction(transaction.id, {
      status: "approved",
      roster_count: disbandment.lockedPlayers.length,
      disbandment,
      responded_at: now,
      effective_at: now
    });
    await queueTransactionLog(accepted, { custom: true, title: "Team Disbanded" });
    const sheetsWarning = await syncTeamsSheetWarning();
    const warningText = warnings.length > 0 ? `\n${warnings.map((warning) => `Note: ${warning}`).join("\n")}` : "";
    await updateConfirmationAfterCommit(interaction, { content: `Disbanded ${team.name}.${warningText}${sheetsWarning}`, components: [] });
    return;
  }

  if (transaction.action === "self_remove") {
    const person = data.people.find((item) => item.discord_id === interaction.user.id);
    const membership = person ? getActiveRosterMembership(data, seasonId, person.id) : null;

    if (!person || !membership || membership.team_id !== team.id) {
      await interaction.reply({
        content: "You are no longer on that roster.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const lock = findRosterLockForPerson(data, seasonId, person.id);

    if (lock) {
      await interaction.reply({
        content: rosterLockBlockMessage(data, person, lock, "leave"),
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const removal = await removeMembershipFromTeamRoster(interaction, team, person, membership, {
      status: "left",
      type: "leave"
    });

    if (!removal) {
      return;
    }

    const selfRemovedAt = new Date().toISOString();
    updatePerson(person.id, {
      requires_roster_add_consent: true,
      roster_consent_season_id: seasonId,
      last_self_removed_at: selfRemovedAt
    });
    updateTransaction(transaction.id, { status: "approved", responded_at: selfRemovedAt });
    const sheetsWarning = await syncTeamsSheetWarning();
    await interaction.update({
      content: [
        "# Self Removal Successful!",
        `${mentionUser(interaction.user.id)} has removed themselves from ${team.name}.${sheetsWarning}`,
        "You can use `/avlblock` to stop a specific team from adding you or sending transfer requests to you, and `/avlunblock` to allow that team again."
      ].join("\n"),
      components: []
    });
    return;
  }

  updateTransaction(transaction.id, {
    status: "revoked",
    revoked_reason: "unknown_confirmation_action",
    responded_at: new Date().toISOString()
  });
  await interaction.update({
    content: "This confirmation action is not permitted.",
    components: []
  });
}

async function handleRescheduleButton(interaction) {
  const [, action, requestId] = String(interaction.customId || "").split(":");
  const data = loadData();
  const request = getRescheduleRequestById(data, requestId);

  if (!request) {
    await interaction.reply({
      content: "That reschedule request no longer exists.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (request.status !== "pending") {
    await interaction.reply({
      content: "That reschedule request is no longer pending.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const match = data.matches.find(
    (item) => item.id === request.match_id && item.season_id === data.season.id
  );

  if (!match) {
    await interaction.reply({
      content: "That request belongs to an inactive season and can no longer be changed.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  if (match.status === "completed") {
    await interaction.reply({
      content: "Completed matches cannot be rescheduled.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  const isAdmin = isCouncilOrAdmin(interaction);
  const requesterAllowed = isAdmin || canManageRescheduleAsTeam(
    data,
    request,
    interaction.user.id,
    request.requester_team_id
  );
  const opposingAllowed = isAdmin || canManageRescheduleAsTeam(
    data,
    request,
    interaction.user.id,
    request.opposing_team_id
  );

  if (action === "accept" || action === "deny") {
    if (action === "accept" && request.requester_user_id === interaction.user.id && !isAdmin) {
      await interaction.reply({
        content: "You cannot accept your own reschedule request.",
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (!opposingAllowed) {
      await interaction.reply({
        content: rescheduleButtonPermissionMessage(action),
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  } else if (action === "revoke") {
    if (!requesterAllowed) {
      await interaction.reply({
        content: rescheduleButtonPermissionMessage(action),
        flags: MessageFlags.Ephemeral
      });
      return;
    }
  } else {
    await interaction.reply({
      content: "Unknown reschedule action.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  await ensureEphemeralDeferred(interaction);

  const trackedPost = getTrackedPost(data.state, (post) => post.kind === "reschedule_request" && post.request_id === request.id);

  if (isRescheduleCutoffReached(request.old_timestamp)) {
    const expired = upsertRescheduleRequest(request.id, {
      status: "expired",
      responded_at: new Date().toISOString(),
      cancelled_reason: "The one-hour cutoff before the original match was reached."
    });

    if (trackedPost) {
      await disableRescheduleRequestMessage(trackedPost, expired);
    }

    await interaction.editReply(
      "That reschedule request expired at the one-hour cutoff before the original match."
    );
    return;
  }

  if (action === "accept") {
    if ((match.start_timestamp || null) !== (request.old_timestamp || null)) {
      upsertRescheduleRequest(request.id, {
        status: "cancelled",
        ...rescheduleResponderFields(data, request, interaction, request.opposing_team_id),
        cancelled_reason: "The match time changed after this request was created."
      });

      if (trackedPost) {
        await disableRescheduleRequestMessage(
          trackedPost,
          getRescheduleRequestById(loadData(), request.id)
        );
      }

      await interaction.editReply("Cannot accept this reschedule request because the match time has changed since it was created.");
      return;
    }

    const timeError = rescheduleTimeError(
      request.new_timestamp,
      Math.floor(Date.now() / 1000),
      request.deadline_timestamp || rescheduleDeadlineForMatch(match)
    );

    if (timeError) {
      upsertRescheduleRequest(request.id, {
        status: "expired",
        ...rescheduleResponderFields(data, request, interaction, request.opposing_team_id)
      });

      if (trackedPost) {
        await disableRescheduleRequestMessage(
          trackedPost,
          getRescheduleRequestById(loadData(), request.id)
        );
      }

      await interaction.editReply(`Cannot accept this reschedule request. ${timeError}`);
      return;
    }

    const assignmentsBefore = loadData().assignments.filter((assignment) => assignment.match_id === match.id);
    const removalLines = removedAssignmentLines(loadData(), assignmentsBefore);

    clearAllAssignmentsForMatch(match.id);
    resetRemindersForRescheduledMatch(match.id, request.new_timestamp);
    updateMatch(match.id, {
      start_timestamp: request.new_timestamp,
      status: "scheduled",
      ...(isSeasonFourQualifierMatch(match)
        ? {
            [QUALIFIER_SCHEDULE_SYNC_TIMESTAMP_FIELD]: request.new_timestamp,
            [QUALIFIER_SCHEDULE_RESCHEDULED_FIELD]: true
          }
        : {}),
      ...(isSeasonFourPlayoffMatch(match)
        ? {
            [PLAYOFF_SCHEDULE_SYNC_TIMESTAMP_FIELD]: request.new_timestamp,
            [PLAYOFF_SCHEDULE_RESCHEDULED_FIELD]: true
          }
        : {})
    });
    upsertRescheduleRequest(request.id, {
      status: "accepted",
      ...rescheduleResponderFields(data, request, interaction, request.opposing_team_id)
    });
    await cancelOtherPendingRescheduleRequests(match.id, request.id, interaction.user.id);

    const sheetsWarning = await syncQualifierSheetMatchWarning(match.id, {
      includeSchedule: true
    });

    if (trackedPost) {
      await disableRescheduleRequestMessage(
        trackedPost,
        getRescheduleRequestById(loadData(), request.id)
      );
    }

    await upsertMatchupPost(match.id);
    await refreshPickemSchedule(match.id);
    const updateDelivery = await postUpdate(
      match.id,
      ["Match has been rescheduled to a new time", ...removalLines],
      rescheduleRemovalNoteLines(removalLines)
    );

    await interaction.editReply(
      `${confirmedUpdateReply(
        `accepted the reschedule request for ${match.reference_id}`,
        updateDelivery
      )}${sheetsWarning}`
    );
    return;
  }

  if (action === "deny") {
    upsertRescheduleRequest(request.id, {
      status: "denied",
      ...rescheduleResponderFields(data, request, interaction, request.opposing_team_id)
    });

    if (trackedPost) {
      await disableRescheduleRequestMessage(
        trackedPost,
        getRescheduleRequestById(loadData(), request.id)
      );
    }

    await interaction.editReply(`Confirmed — denied the reschedule request for ${match.reference_id}.`);
    return;
  }

  upsertRescheduleRequest(request.id, {
    status: "revoked",
    ...rescheduleResponderFields(data, request, interaction, request.requester_team_id)
  });

  if (trackedPost) {
    await disableRescheduleRequestMessage(
      trackedPost,
      getRescheduleRequestById(loadData(), request.id)
    );
  }

  await interaction.editReply(`Confirmed — revoked the reschedule request for ${match.reference_id}.`);
}

function localTimeParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(date);

  const lookup = {};

  for (const part of parts) {
    lookup[part.type] = part.value;
  }

  return {
    year: Number(lookup.year),
    month: Number(lookup.month),
    day: Number(lookup.day),
    weekday: lookup.weekday,
    hour: Number(lookup.hour),
    minute: Number(lookup.minute)
  };
}

function isSameDateInTimeZone(dateA, dateB, timeZone) {
  const a = currentDateKey(dateA, timeZone);
  const b = currentDateKey(dateB, timeZone);
  return a === b;
}

function sortByTimestamp(matches) {
  return [...matches].sort((left, right) => (left.start_timestamp || 0) - (right.start_timestamp || 0));
}

async function processPlayoffAutoJobs() {
  return roundReleaseReminderMutex.run("round-release", processPlayoffAutoJobsUnlocked);
}

async function processPlayoffAutoJobsUnlocked() {
  retireAutomatedPlayoffPublicationJobs();
  syncPlayoffBracket();
  const dueJobs = getDuePlayoffAutoJobs(new Date());

  for (const job of dueJobs) {
    try {
      if (job.season_id !== loadData().season.id) {
        markPlayoffAutoJob(job.key, "completed", { completed_reason: "archived_season" });
        continue;
      }
      const target = {
        season_id: job.season_id,
        stage_type: job.stage_type,
        round_number: job.round_number
      };

      if (isRoundCommenced(loadState(), target)) {
        completeRoundReleaseReminder(target);
        continue;
      }

      const requestedRound = job.stage_type === "grand_finals"
        ? Number(job.round_number) + 3
        : Number(job.round_number);
      const requestedStage = job.stage_type === "grand_finals" ? "playoffs" : job.stage_type;
      const sourceLabel = job.source_stage_type === "grand_finals"
        ? `Grand Finals ${job.source_round_number}`
        : `${String(job.source_stage_type || "round").replace(/^./, (letter) => letter.toUpperCase())} Round ${job.source_round_number}`;
      const channel = await fetchTextChannelById(config.channels.controlPanel, "control panel");
      const embed = new EmbedBuilder().setColor(0x38db9e).setTitle(`${sourceLabel} complete · next round ready`)
        .setDescription([
          `**Next:** ${requestedStage} round ${requestedRound}`,
          `**Transactions:** ${loadState().transactions_open ? "Open" : "Closed"}`,
          `**Matches prepared:** ${getRoundMatches(requestedStage, requestedRound).length}`,
          "Council can review the matchups and commence the round below."
        ].join("\n"));
      const components = [new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`round:commence:${job.season_id}:${requestedStage}:${requestedRound}`)
          .setLabel("Commence").setStyle(ButtonStyle.Success)
      )];
      let controlMessage = job.control_message_id && await channel.messages.fetch(job.control_message_id).catch(() => null);
      if (controlMessage) await controlMessage.edit({ embeds: [embed], components });
      else controlMessage = await channel.send({
        content: `<@${config.roundReleaseReminder.userId}>`, embeds: [embed], components,
        allowedMentions: { users: [config.roundReleaseReminder.userId] }
      });
      markPlayoffAutoJob(job.key, "pending", {
        control_message_id: controlMessage.id,
        reminder_count: job.control_message_id ? Number(job.reminder_count || 0) : 1,
        last_reminded_at: new Date().toISOString(),
        run_at: new Date(Date.now() + config.roundReleaseReminder.intervalMs).toISOString()
      });
    } catch (error) {
      console.error(`Round-release reminder job ${job.key} failed.`);
      console.error(error);
      markPlayoffAutoJob(job.key, "pending", {
        failed_at: new Date().toISOString(),
        error_message: error.message,
        attempt_count: Number(job.attempt_count || 0) + 1,
        run_at: new Date(Date.now() + 30000).toISOString()
      });
    }
  }

  await flushDataStore();
}

function isUnknownDiscordResource(error) {
  return [10003, 10008].includes(Number(error?.code));
}

async function completeClaimedJob(job) {
  const completed = await completeJob(job.id, job.claimToken);

  if (!completed) {
    throw new Error(`Scheduled job ${job.id} lost its claim before completion.`);
  }

  return completed;
}

async function retryClaimedJob(job, error, delayMs = DEFAULT_JOB_RETRY_MS) {
  const retried = await retryJobAfter(job.id, job.claimToken, error, delayMs);

  if (!retried) {
    console.error(`Scheduled job ${job.id} lost its claim before retry could be recorded.`);
  } else if (retried.status === "failed") {
    console.error(
      `Scheduled job ${job.id} was dead-lettered after ${retried.attempts} attempts: ${retried.lastError}`
    );
  }

  return retried;
}

async function reconcileTransactionLogJobs() {
  for (const transaction of loadData().transactions) {
    const delivery = firstOpenTransactionLogDelivery(transaction);

    if (delivery) {
      await scheduleTransactionLogJob(transaction, delivery);
    }
  }
}

function updateTransactionLogDelivery(transactionId, deliveryId, nextFields) {
  const transaction = loadData().transactions.find(
    (candidate) => candidate.id === transactionId
  );

  if (!transaction) {
    return null;
  }

  const deliveries = transaction.transaction_log_deliveries || [];
  const index = deliveries.findIndex((delivery) => delivery.id === deliveryId);

  if (index < 0) {
    return null;
  }

  const nextDelivery = {
    ...deliveries[index],
    ...nextFields
  };
  const nextDeliveries = [...deliveries];
  nextDeliveries[index] = nextDelivery;
  const updatedTransaction = updateTransaction(transaction.id, {
    transaction_log_deliveries: nextDeliveries
  });

  return { delivery: nextDelivery, transaction: updatedTransaction };
}

async function reconcileHistoricalTransactionNames() {
  const lease = transactionGate.tryAcquire();
  if (!lease) return;
  try {
    let attempted = 0;
    const data = loadData();
    for (const transaction of data.transactions.filter((entry) => entry.season_id === "s5")) {
      for (const delivery of transaction.transaction_log_deliveries || []) {
        if (delivery.status !== "delivered" || !delivery.message_id || !delivery.rendered_payload?.embeds) continue;
        const names = historicalTransactionRoleNames(data, transaction, delivery);
        const options = { onlyRoleIds: new Set(names.keys()) };
        const stored = rewriteTransactionEmbeds(delivery.rendered_payload.embeds, names, options);
        if (!stored.replacements) continue;
        if (attempted++ >= 5) return;
        try {
          const channel = await activeClient.channels.fetch(delivery.channel_id);
          const message = await channel.messages.fetch(delivery.message_id).catch((error) => {
            if (Number(error.code) === 10008) return null;
            throw error;
          });
          if (message) {
            const change = rewriteTransactionEmbeds(message.embeds.map((embed) => embed.toJSON()), names, options);
            if (change.replacements) {
              const payload = { embeds: change.embeds.map(writableEmbed), allowedMentions: { parse: [] } };
              if (message.webhookId) {
                const webhook = await activeClient.fetchWebhook(message.webhookId);
                await webhook.editMessage(message.id, payload);
              } else if (message.author.id === activeClient.user.id) await message.edit(payload);
              else throw new Error("Transaction message is not owned by AVL.");
            }
          }
          updateTransactionLogDelivery(transaction.id, delivery.id, {
            rendered_payload: { ...delivery.rendered_payload, embeds: stored.embeds }
          });
          await flushDataStore();
        } catch (error) {
          console.error(`Could not freeze historical transaction names for ${transaction.id}; retrying next poll.`, error);
        }
      }
    }
  } finally {
    lease.release();
  }
}

async function processTransactionLogJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    const jobs = await claimDueJobs(
      TRANSACTION_LOG_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      const transactionId = job.payload.transaction_id;
      const deliveryId = job.payload.delivery_id;

      try {
        const transaction = loadData().transactions.find(
          (candidate) => candidate.id === transactionId
        );
      const delivery = (transaction?.transaction_log_deliveries || []).find(
        (candidate) => candidate.id === deliveryId
      );
      const firstOpenDelivery = transaction
        ? firstOpenTransactionLogDelivery(transaction)
        : null;

      if (!transaction || !delivery) {
        await completeClaimedJob(job);
        continue;
      }

      if (!["pending", "sending"].includes(delivery.status)) {
        // A failed terminal-state flush can leave the in-memory document ahead
        // of PostgreSQL. Prove that state durable before retiring its job.
        await flushDataStore();
        await completeClaimedJob(job);
        continue;
      }

      if (firstOpenDelivery?.id !== delivery.id) {
        await retryClaimedJob(
          job,
          new Error("An earlier transaction log delivery is still pending."),
          1000
        );
        continue;
      }

      const options = storedTransactionLogOptions(delivery.options);
      const snapshot = delivery.transaction_snapshot || transaction;
      if ((snapshot.type === "team_enrollment" && snapshot.season_id === "s5") ||
          (snapshot.type === "captain_transfer" && snapshot.prompt_delivery && !options.editPrompt &&
            ["pending_acceptance", "approved", "denied", "revoked"].includes(snapshot.status))) {
        updateTransactionLogDelivery(transaction.id, delivery.id, { status: "cancelled", last_error: null });
        await flushDataStore();
        await completeClaimedJob(job);
        continue;
      }
      const prepared = delivery.rendered_payload
        ? {
            kind: transactionChannelKind(options),
            payload: delivery.rendered_payload
          }
        : await prepareTransactionLogMessage(
            snapshot,
            options
          );

      if (!options.editPrompt && !snapshot.disbandment && !config.webhooks[prepared.kind]) {
        throw new Error(`Missing webhook URL for ${prepared.kind}.`);
      }

      let message;
      if (options.editPrompt) {
        const { prompt_message_id: id, prompt_channel_id: channelId } = snapshot;
        try {
          message = await editBotChannelMessage(channelId, id, {
            content: null, embeds: prepared.payload.embeds, components: [], allowedMentions: { parse: [] }
          });
        } catch (error) {
          if (!isUnknownDiscordResource(error)) throw error;
          updateTransactionLogDelivery(transaction.id, delivery.id, { status: "cancelled", last_error: error.message });
          await flushDataStore();
          await completeClaimedJob(job);
          continue;
        }
      } else if (snapshot.disbandment && delivery.message_id) {
        message = { id: delivery.message_id, channelId: delivery.channel_id };
      } else {
        const deliveryResult = await deliverTransactionLogMessage(delivery, {
          findExisting: () => findExistingTransactionLogMessage(
            prepared.kind, prepared.payload, delivery.attempted_at, Boolean(snapshot.disbandment)
          ),
          beforeSend: async () => {
            const sendingUpdate = updateTransactionLogDelivery(transaction.id, delivery.id, {
              status: "sending",
              kind: prepared.kind,
              rendered_payload: prepared.payload,
              attempt_count: Number(delivery.attempt_count || 0) + 1,
              attempted_at: new Date().toISOString()
            });
            if (!sendingUpdate) {
              throw new Error(`Transaction ${transaction.id} delivery ${delivery.id} disappeared before send.`);
            }
            await flushDataStore();
          },
          send: () => {
            if (snapshot.disbandment) {
              const { content, embeds, allowedMentions } = prepared.payload;
              return sendBotChannelMessage(prepared.kind, {
                content, embeds, allowedMentions, nonce: delivery.id.slice(-24), enforceNonce: true
              });
            }
            return sendWebhookMessage(prepared.kind, prepared.payload);
          }
        });
        message = deliveryResult.message;
      }

      if (!message?.id) {
        throw new Error(
          `Transaction ${transaction.id} delivery ${delivery.id} returned no Discord message.`
        );
      }

      if (snapshot.disbandment) {
        const channelId = message.channelId || channelIdForKind(prepared.kind);
        if (!delivery.message_id) {
          updateTransactionLogDelivery(transaction.id, delivery.id, {
            message_id: message.id, channel_id: channelId
          });
          await flushDataStore();
        }
        if (snapshot.disbandment.roleId) {
          await editBotChannelMessage(channelId, message.id, { content: null, allowedMentions: { parse: [] } })
            .catch((error) => { if (!isUnknownDiscordResource(error)) throw error; });
          await cleanupDisbandedTeamRole(snapshot);
        }
        await scheduleAffectedDiscordRoleSyncJobs(transaction);
      }
      if (prepared.kind !== 'customTransactions') {
        const helper = await reconcileTransactionHelper({ channel: await fetchBotChannel(prepared.kind),
          webhook: getWebhookClient(prepared.kind), latestTransactionId: message.id,
          previousHelperId: loadState().transaction_helpers?.[prepared.kind]?.message_id });
        saveState({ ...loadState(), transaction_helpers: { ...loadState().transaction_helpers,
          [prepared.kind]: { message_id: helper.id, transaction_message_id: message.id } } });
      }

      const deliveredUpdate = updateTransactionLogDelivery(transaction.id, delivery.id, {
        status: "delivered",
        delivered_at: new Date().toISOString(),
        last_error: null,
        rendered_payload: prepared.payload,
        message_id: message.id,
        channel_id: message.channelId || channelIdForKind(prepared.kind)
      });

      if (!deliveredUpdate) {
        throw new Error(
          `Transaction ${transaction.id} delivery ${delivery.id} disappeared after send.`
        );
      }

      await flushDataStore();
      await completeClaimedJob(job);

      const latestTransaction = loadData().transactions.find(
        (candidate) => candidate.id === transactionId
      );
      const nextDelivery = latestTransaction
        ? firstOpenTransactionLogDelivery(latestTransaction)
        : null;

      if (nextDelivery) {
        try {
          await scheduleTransactionLogJob(latestTransaction, nextDelivery);
        } catch (error) {
          console.error(
            `Could not immediately schedule transaction log ${latestTransaction.id}/${nextDelivery.id}; reconciliation will retry.`
          );
          console.error(error);
        }
      }
      } catch (error) {
        const current = loadData().transactions.find(
          (candidate) => candidate.id === transactionId
        );
      const currentDelivery = (current?.transaction_log_deliveries || []).find(
        (candidate) => candidate.id === deliveryId
      );

      if (currentDelivery && ["pending", "sending"].includes(currentDelivery.status)) {
        updateTransactionLogDelivery(current.id, currentDelivery.id, {
          last_error: String(error?.message || error).slice(0, 1000)
        });
        await flushDataStore().catch((flushError) => {
          console.error(`Could not persist transaction log failure for ${transactionId}.`);
          console.error(flushError);
        });
      }

        console.error(`Transaction log job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      lease.release();
    }
  }
}

async function reconcileDiscordRoleSyncJobs(options = {}) {
  const data = loadData();
  const forcedDueAt = options.force === true ? new Date() : null;

  for (const person of data.people) {
    if (person.discord_id) {
      await scheduleDiscordRoleSyncJob(
        person.id,
        data,
        forcedDueAt,
        { ensureOnly: options.force !== true }
      );
    }
  }
}

async function scheduleDiscordRoleSyncForUser(discordUserId) {
  const data = loadData();
  const person = data.people.find((candidate) => candidate.discord_id === discordUserId);

  if (person) {
    await scheduleDiscordRoleSyncJob(person.id, data, new Date());
  }
}

async function processDiscordRoleSyncJob(job) {
  const personId = job.payload.person_id;
  return discordRoleSyncMutex.run(personId, async () => {
    try {
      await transactionGate.runQueued(async () => {
        if (!activeClient) {
          throw new Error("Discord client is not ready for role reconciliation.");
        }

        const data = loadData();
        const seasonId = currentSeasonId(data);
        const currentRevision = roleProjectionRevision(data, seasonId, personId);

        if (job.payload.revision !== currentRevision) {
          await completeClaimedJob(job);
          return;
        }

        const projection = desiredPlayerRefreshRoleProjection(data, seasonId, personId, {
          slotRoleIds: currentTeamSlotRoleIds(data),
          captainRoleId: config.roles.captain,
          viceCaptainRoleId: config.roles.viceCaptain,
          rosterLockedRoleId: ROSTER_LOCKED_ROLE_ID,
          isRosterLocked: shouldHoldRosterLockedRole
        });

        if (!projection.discordUserId) {
          await completeClaimedJob(job);
          return;
        }

        const guild = activeClient.guilds.cache.get(config.discord.guildId) ||
          await activeClient.guilds.fetch(config.discord.guildId);
        let member;

        try {
          member = await guild.members.fetch(projection.discordUserId);
        } catch (error) {
          if (Number(error?.code) === 10007) {
            await completeClaimedJob(job);
            return;
          }

          throw error;
        }

        const desiredRoleIds = new Set(projection.desiredRoleIds);
        const managedRoleIds = new Set([
          ...desiredRoleIds,
          ...currentTeamRoleIds(data),
          config.roles.captain,
          config.roles.viceCaptain,
          ROSTER_LOCKED_ROLE_ID
        ].filter(Boolean));

        for (const transaction of data.transactions) {
          if (transaction.disbandment?.roleId && firstOpenTransactionLogDelivery(transaction)) {
            // The role must still have its members when the disband notice pings it.
            managedRoleIds.delete(transaction.disbandment.roleId);
          }
        }

        for (const roleId of managedRoleIds) {
          if (data.season.id === 's5' && roleId === ROSTER_LOCKED_ROLE_ID) continue;
          // Championship roles outlive the archived roster that earned them.
          if (data.season.roster_archive?.archived_at &&
              data.oceRings.some((ring) => String(ring.role_id) === String(roleId)) &&
              member.roles.cache.has(roleId)) {
            continue;
          }
          const hasRole = member.roles.cache.has(roleId);
          const shouldHaveRole = desiredRoleIds.has(roleId);

          if (hasRole === shouldHaveRole) {
            continue;
          }

          const permissionError = await roleMutationError(guild, roleId, member);

          if (permissionError) {
            const error = new Error(permissionError);
            error.retryDelayMs = DISCORD_ROLE_PERMISSION_RETRY_MS;
            throw error;
          }

          if (shouldHaveRole) {
            await member.roles.add(roleId, `${seasonDisplayName(data)} PostgreSQL role reconciliation`);
          } else {
            await member.roles.remove(roleId, `${seasonDisplayName(data)} PostgreSQL role reconciliation`);
          }
        }

        const latestData = loadData();
        const latestRevision = roleProjectionRevision(
          latestData,
          currentSeasonId(latestData),
          personId
        );

        if (latestRevision !== currentRevision) {
          await scheduleDiscordRoleSyncJob(personId, latestData);
        }

        await completeClaimedJob(job);
      });
    } catch (error) {
      console.error(`Discord role sync job ${job.id} failed.`);
      console.error(error);
      await retryClaimedJob(job, error, error.retryDelayMs || DEFAULT_JOB_RETRY_MS);
    }
  });
}

async function processDiscordRoleSyncJobs(now = new Date()) {
  const jobs = await claimDueJobs(
    DISCORD_ROLE_SYNC_JOB_TYPE,
    isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
  );
  await Promise.allSettled(jobs.map(processDiscordRoleSyncJob));
}

const TRANSACTIONS_OPEN_MESSAGE_CONTENT = "```\nTRANSACTIONS OPEN\n```";
const TRANSACTIONS_CLOSED_MESSAGE_CONTENT = "```\nTRANSACTIONS CLOSED\n```";
const TRANSACTIONS_PERMANENTLY_CLOSED_MESSAGE_CONTENT = "```\nTRANSACTIONS PERMANENTLY CLOSED\n```";

function scopedTransactionOpenMessageContent(teamNames) {
  const names = (teamNames || [])
    .map((name) => String(name || "").trim().toUpperCase())
    .filter(Boolean);

  if (names.length === 0) {
    throw new TypeError("A scoped transaction opening requires at least one team name.");
  }

  return `\`\`\`\nTRANSACTIONS OPEN FOR ${names.join(" AND ")}\n\`\`\``;
}

function transactionStatusAnnouncementContent(open) {
  return open
    ? TRANSACTIONS_OPEN_MESSAGE_CONTENT
    : TRANSACTIONS_CLOSED_MESSAGE_CONTENT;
}

async function reconcileScopedTransactionWindowOpening(now = new Date()) {
  const data = loadData();
  const state = data.state;

  if (transactionsPermanentlyClosed(state)) {
    return false;
  }

  if (state?.scoped_transaction_window_open_pending !== true) {
    return false;
  }

  const nowTimestamp = Math.floor(now.getTime() / 1000);
  const eligibleTeamIds = scopedTransactionTeamIds(state).filter((teamId) =>
    !findMatchDeadlineTeamLock(data, currentSeasonId(data), teamId) &&
    data.matches.some((match) =>
      match.season_id === currentSeasonId(data) &&
      match.stage_type === "playoffs" &&
      match.status === "scheduled" &&
      Number(match.start_timestamp) > nowTimestamp &&
      (match.team_a_id === teamId || match.team_b_id === teamId)
    )
  );
  const teamNames = eligibleTeamIds.map((teamId) => {
    const team = getTeamById(data, teamId);

    if (!team) {
      throw new Error(`Could not resolve scoped transaction team ${teamId}.`);
    }

    return team.name;
  });

  if (eligibleTeamIds.length === 0) {
    mutateState((currentState) => ({
      ...currentState,
      transactions_open: false,
      transaction_window_team_ids: [],
      transaction_window_source_team_ids: [],
      transaction_window_team_names: [],
      scoped_transaction_window_open_pending: false
    }));
    queueDataStoreAuditEvent("transactions.scoped_open_suppressed", null, {
      reason: "no scoped team has a future scheduled playoff match"
    });
    await flushDataStore();
    return false;
  }

  const content = scopedTransactionOpenMessageContent(teamNames);
  await upsertTrackedBotPost({
    kind: "scoped_transactions_open",
    uniqueKeys: ["kind"],
    channelKind: transactionChannelKind({}, state),
    content,
    allowedMentions: { parse: [] },
    extra: {
      team_ids: eligibleTeamIds,
      requested_at: state.scoped_transaction_window_requested_at || null
    }
  });
  await flushDataStore();
  mutateState((currentState) => ({
    ...currentState,
    transactions_open: true,
    transactions_open_at: null,
    transaction_window_team_ids: eligibleTeamIds,
    transaction_window_team_names: teamNames,
    scoped_transaction_window_open_pending: false
  }));
  queueDataStoreAuditEvent("transactions.status_changed", null, {
    transactions_open: true,
    transaction_window_team_ids: eligibleTeamIds,
    transaction_window_team_names: teamNames,
    reason: "scoped playoff transaction window opened"
  });
  await flushDataStore();
  return true;
}

async function recoverTransactionOpenAnnouncement(job) {
  const extra = {
    stage_type: job.payload.stage_type,
    round_number: job.payload.round_number
  };
  const existing = findTrackedPostByKeys(
    loadState(),
    ["kind", "stage_type", "round_number"],
    { kind: "transactions_open", ...extra }
  );

  if (existing?.message_id) {
    return existing;
  }

  const channel = await fetchBotChannel("transactions");
  const messages = await channel.messages.fetch({ limit: 100 });
  const scheduledAt = Date.parse(job.payload.scheduled_open_at || job.dueAt || "");
  const cutoff = Number.isFinite(scheduledAt)
    ? scheduledAt - 10 * 60 * 1000
    : Date.now() - 10 * 60 * 1000;
  const recovered = [...messages.values()]
    .filter((message) =>
      message.author?.id === activeClient?.user?.id &&
      message.content === TRANSACTIONS_OPEN_MESSAGE_CONTENT &&
      Number(message.createdTimestamp || 0) >= cutoff
    )
    .sort((left, right) => Number(right.createdTimestamp || 0) - Number(left.createdTimestamp || 0))[0];

  if (!recovered) {
    return null;
  }

  const record = {
    kind: "transactions_open",
    match_id: null,
    webhook_kind: null,
    message_id: recovered.id,
    channel_id: recovered.channelId || channel.id,
    guild_id: recovered.guildId || config.discord.guildId || null,
    attachment_signature: createMessageAttachmentSignature(),
    payload_signature: createMessagePayloadSignature({
      content: TRANSACTIONS_OPEN_MESSAGE_CONTENT
    }),
    ...extra
  };
  upsertStatePost(record, ["kind", "stage_type", "round_number"]);
  return record;
}

async function processTransactionOpenJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    await refreshAllDataStoreDocuments();
    const jobs = await claimDueJobs(
      TRANSACTION_OPEN_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      try {
        const data = loadData();
        if (!String(job.id).startsWith(`transactions.open:${data.season.id}:`)) {
          await completeClaimedJob(job);
          continue;
        }
        if (transactionsPermanentlyClosed(data.state) || !transactionsAllowedAfterRoundCommencement({ stage_type: job.payload.stage_type })) {
          if (areTransactionsOpen(data.state)) {
            mutateState((state) => ({
              ...state,
              transactions_open: false,
              transactions_open_at: null,
              transaction_window_team_ids: [],
              transaction_window_source_team_ids: [],
              transaction_window_team_names: [],
              scoped_transaction_window_open_pending: false
            }));
            queueDataStoreAuditEvent("transactions.status_changed", null, {
              previous_open: true,
              transactions_open: false,
              reason: "suppressed transaction opening job for a closed season phase",
              job_id: job.id
            });
            await flushDataStore();
          }
          await completeClaimedJob(job);
          continue;
        }

        await recoverTransactionOpenAnnouncement(job);
        await upsertTrackedBotPost({
          kind: "transactions_open",
          uniqueKeys: ["kind", "stage_type", "round_number"],
          channelKind: transactionChannelKind(),
          content: TRANSACTIONS_OPEN_MESSAGE_CONTENT,
          allowedMentions: { parse: [] },
          extra: {
            stage_type: job.payload.stage_type,
            round_number: job.payload.round_number
          }
        });
        await flushDataStore();
        mutateState((state) => ({
          ...state,
          transactions_open: true,
          transactions_open_at: null,
          transaction_window_team_ids: [],
          transaction_window_source_team_ids: [],
          transaction_window_team_names: [],
          scoped_transaction_window_open_pending: false
        }));
        queueDataStoreAuditEvent("transactions.status_changed", null, {
          transactions_open: true,
          opened_after_stage: job.payload.stage_type,
          opened_after_round: job.payload.round_number
        });
        await flushDataStore();
        await completeClaimedJob(job);
      } catch (error) {
        console.error(`Transaction opening job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      lease.release();
    }
  }
}

async function reconcileQualifierTransactionLockJobs() {
  for (const job of qualifierTransactionLockSchedule(loadData())) {
    await upsertScheduledJob(job);
  }
}

async function applyQualifierTransactionLockJob(job) {
  const data = loadData();
  const match = data.matches.find((candidate) => candidate.id === job.payload.match_id);

  if (!match || match.season_id !== data.season.id || match.status !== "scheduled") {
    await completeClaimedJob(job);
    return;
  }

  if (Number(match.start_timestamp) !== Number(job.payload.scheduled_start_timestamp)) {
    const replacement = qualifierTransactionLockSchedule(data).find(
      (candidate) => candidate.payload.match_id === match.id
    );
    await completeClaimedJob(job);

    if (replacement) {
      await upsertScheduledJob(replacement);
    }
    return;
  }

  const teamIds = [match.team_a_id, match.team_b_id];
  const teams = teamIds.map((teamId) => getTeamById(data, teamId));

  if (teams.some((team) => !team)) {
    throw new Error(`Could not resolve both teams for transaction closure ${match.id}.`);
  }

  const memberships = teamIds.flatMap((teamId) =>
    getActiveRosterForTeam(data, match.season_id, teamId)
  );

  if (memberships.length === 0) {
    throw new Error(`Transaction closure ${match.id} found no active roster members.`);
  }

  const lockedAt = new Date().toISOString();
  mutateState((state) => {
    const teamIdSet = new Set(teamIds);
    const closedWindowState = closeScopedTransactionsForTeams(state, teamIds);
    const remainingScopedTeamIds = scopedTransactionTeamIds(closedWindowState);
    const existing = (state.match_deadline_team_locks || []).filter(
      (lock) => lock.season_id !== match.season_id || !teamIdSet.has(lock.team_id)
    );
    const locks = teamIds.map((teamId) => ({
      season_id: match.season_id,
      team_id: teamId,
      match_id: match.id,
      stage_type: match.stage_type,
      round_number: Number(match.round_number),
      locked_at: lockedAt,
      source: "match_deadline"
    }));
    return {
      ...state,
      ...closedWindowState,
      transaction_window_team_ids: remainingScopedTeamIds,
      transaction_window_team_names: remainingScopedTeamIds
        .map((teamId) => getTeamById(data, teamId)?.name)
        .filter(Boolean),
      match_deadline_team_locks: [...existing, ...locks]
    };
  });
  const remainingScopedTeamIds = scopedTransactionTeamIds(loadState());
  await expireWindowTransactionRequests(teamIds);
  queueDataStoreAuditEvent("transactions.match_closed", null, {
    match_id: match.id,
    team_ids: teamIds,
    scheduled_start_timestamp: Number(match.start_timestamp),
    locked_membership_count: memberships.length,
    remaining_transaction_window_team_ids: remainingScopedTeamIds
  });
  await flushDataStore();

  await upsertTrackedBotPost({
    kind: match.stage_type === "playoffs"
      ? "playoff_transactions_closed"
      : "qualifier_transactions_closed",
    matchId: match.id,
    uniqueKeys: ["kind", "match_id"],
    channelKind: "transactions",
    content: qualifierTransactionLockMessageContent(teams.map((team) => team.name)),
    allowedMentions: { parse: [] },
    extra: {
      scheduled_start_timestamp: Number(match.start_timestamp),
      team_ids: teamIds
    }
  });
  await flushDataStore();
  await completeClaimedJob(job);

  console.log(
    `Closed transactions for ${teams.map((team) => team.name).join(" and ")} (${match.id}); protected ${memberships.length} roster membership(s).`
  );
}

async function processQualifierTransactionLockJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    await refreshAllDataStoreDocuments();
    const jobs = await claimDueJobs(
      QUALIFIER_TRANSACTION_LOCK_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      try {
        await applyQualifierTransactionLockJob(job);
      } catch (error) {
        console.error(`Qualifier transaction closure job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      lease.release();
    }
  }
}

async function processApplicationDeleteJobs(now = new Date()) {
  const jobs = await claimDueJobs(
    APPLICATION_DELETE_JOB_TYPE,
    isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
  );

  for (const job of jobs) {
    try {
      if (!activeClient) {
        throw new Error("Discord client is not ready for application deletion.");
      }

      let channel = null;

      try {
        channel = await activeClient.channels.fetch(job.payload.channel_id);
      } catch (error) {
        if (!isUnknownDiscordResource(error)) {
          throw error;
        }
      }

      if (channel && (channel.guildId !== config.discord.guildId ||
          channel.type !== ChannelType.GuildText || !job.payload.owner_id ||
          applicationOwnerIdFromTopic(channel.topic) !== job.payload.owner_id)) {
        console.warn(`Skipped application deletion for channel ${channel.id}: guild, type or applicant changed.`);
        await completeClaimedJob(job);
        continue;
      }
      if (channel) {
        try {
          await channel.delete(
            `Application closed by ${job.payload.closed_by_tag || "an AVL user"}`
          );
        } catch (error) {
          if (!isUnknownDiscordResource(error)) {
            throw error;
          }
        }
      }

      saveApplicationCloseLog(job.payload, new Date().toISOString());
      if (s5Application(job.payload.channel_id)) {
        updateS5Application(job.payload.channel_id, { status: "closed", closed_at: new Date().toISOString() });
      }
      await flushDataStore();
      await completeClaimedJob(job);
    } catch (error) {
      console.error(`Application delete job ${job.id} failed.`);
      console.error(error);
      await retryClaimedJob(job, error);
    }
  }
}

async function handlePickupsQueueMessage(candidate) {
  if (!candidate || candidate.guildId !== config.discord.guildId) {
    return;
  }

  const message = candidate.partial ? await candidate.fetch() : candidate;
  if (message.author?.id !== config.pickups.neatQueueBotId ||
      message.channel?.parentId !== config.pickups.categoryId ||
      !/^queue-\d+$/.test(message.channel.name || "")) {
    return;
  }

  const vote = isPickupsCaptainVote(message);
  const parsed = vote ? null : parsePickupsTeams(message);
  if (!vote && !parsed) return;

  await pickupsQueueMutex.run(message.id, async () => {
    if (vote) {
      const previous = getTrackedPost(loadState(), (post) =>
        post.kind === "pickups_vote_setup" && post.source_message_id === message.id
      );
      if (previous?.format_version === 3 && previous.message_id) return;

      const queueNumber = Number(message.channel.name.match(/^queue-(\d+)$/)[1]);
      const content = renderPickupsVoteSetup(
        queueNumber, message.url, config.pickups.hostRoleId
      );
      let output = previous?.message_id
        ? await message.channel.messages.fetch(previous.message_id).catch(() => null)
        : null;
      if (!output) {
        const recent = await message.channel.messages.fetch({ limit: 100 });
        output = recent.find((item) =>
          item.author?.id === activeClient?.user?.id && (item.content?.includes(`Source: ${message.url}`) ||
            item.content?.startsWith(`## Queue #${queueNumber} setup\n`))
        ) || null;
      }
      if (output) {
        if (output.content !== content) {
          await output.edit({ content, allowedMentions: { parse: [] } });
        }
      } else {
        output = await message.channel.send({
          content,
          allowedMentions: { roles: [config.pickups.hostRoleId] }
        });
      }

      upsertStatePost({
        kind: "pickups_vote_setup",
        format_version: 3,
        source_message_id: message.id,
        queue_number: queueNumber,
        channel_id: message.channelId,
        message_id: output.id
      }, ["kind", "source_message_id"]);
      await flushDataStore();
      return;
    }

    const previous = getTrackedPost(loadState(), (post) =>
      post.kind === "pickups_team_command" && post.source_message_id === message.id
    );
    const teamSignature = JSON.stringify(parsed.teams);
    if (previous?.format_version === 4 && previous?.team_signature === teamSignature &&
        previous.message_id) return;

    // Query Bloxlink and Roblox before generating each new/changed roster.
    // Never use a saved username or Discord nickname for a changed linked account.
    const { usernames, accounts } = await refreshPickupsAccounts(
      parsed.teams, getBloxlinkRobloxId, getRobloxUserInfo
    );
    await transactionGate.runQueued(async () => {
      const people = loadData().people;
      for (const [discordId, identity] of Object.entries(accounts)) {
        const person = people.find(person => person.discord_id === discordId);
        if (person) updatePerson(person.id, { ...identity, roblox_ownership_verified_at: identity.roblox_synced_at,
          roblox_bust_url: String(person.roblox_user_id) === identity.roblox_user_id ? person.roblox_bust_url : null,
          roblox_profile_url: `https://www.roblox.com/users/${identity.roblox_user_id}/profile` });
      }
      await flushDataStore();
    });
    const result = buildPickupsTeamCommand(parsed.teams, usernames);
    if (!result.command) return;
    const sourceSignature = JSON.stringify({ teams: parsed.teams, usernames });
    if (previous?.format_version === 4 && previous?.source_signature === sourceSignature && previous.message_id) return;
    const content = renderPickupsTeamCommand(parsed.queueNumber, result.command, message.url, config.pickups.hostRoleId);
    let output = null;
    if (previous?.message_id) {
      output = await message.channel.messages.fetch(previous.message_id).catch(() => null);
    }
    if (!output) {
      const recent = await message.channel.messages.fetch({ limit: 100 });
      output = recent.find((item) =>
        item.author?.id === activeClient?.user?.id && (item.content?.includes(`Source: ${message.url}`) ||
          item.content?.startsWith(`## Queue #${parsed.queueNumber} teams\n`))
      ) || null;
    }
    if (output) {
      if (output.content !== content) await output.edit({ content, allowedMentions: { parse: [] } });
    } else {
      output = await message.channel.send({ content, allowedMentions: { roles: [config.pickups.hostRoleId] } });
    }

    upsertStatePost({
      kind: "pickups_team_command",
      format_version: 4,
      source_message_id: message.id,
      team_signature: teamSignature,
      source_signature: sourceSignature,
      unverified_ids: [],
      accounts,
      queue_number: parsed.queueNumber,
      channel_id: message.channelId,
      message_id: output.id
    }, ["kind", "source_message_id"]);
    await flushDataStore();
  });
}

async function discoverPickupsQueueMessages() {
  if (!activeClient || !config.pickups.categoryId) return;
  const guild = await activeClient.guilds.fetch(config.discord.guildId);
  const channels = await guild.channels.fetch();
  const queueChannels = channels.filter((channel) =>
    channel?.parentId === config.pickups.categoryId && /^queue-\d+$/.test(channel.name || "")
  );
  for (const channel of queueChannels.values()) {
    const messages = await channel.messages.fetch({ limit: 100 });
    const post = messages.find((message) =>
      message.author?.id === config.pickups.neatQueueBotId && parsePickupsTeams(message)
    );
    if (post) {
      await handlePickupsQueueMessage(post);
    } else {
      const vote = messages.find((message) =>
        message.author?.id === config.pickups.neatQueueBotId && isPickupsCaptainVote(message)
      );
      if (vote) await handlePickupsQueueMessage(vote);
    }
  }
}

async function saveChannelHeaderJob(id, fields) {
  await transactionGate.runQueued(async () => {
    const state = loadState();
    saveState({ ...state, channel_header_jobs: { ...state.channel_header_jobs,
      [id]: { ...state.channel_header_jobs?.[id], ...fields } } });
    await flushDataStore();
  });
}

async function processChannelHeaders() {
  if (!activeClient) return;
  await channelIntroductionReview.resume(activeClient);
  for (const [id, job] of Object.entries(loadState().channel_header_jobs || {})) {
    if (job.status === 'complete' || job.status === 'cancelled') continue;
    try {
      const channel = await activeClient.channels.fetch(id);
      if (!channel || channel.guildId !== config.discord.guildId) { await saveChannelHeaderJob(id, { status: 'cancelled' }); continue; }
      if (channelHeaders.isNeatQueueChannel(channel, config.pickups)) {
        await saveChannelHeaderJob(id, { status: 'cancelled', reason: 'neatqueue_channel' });
        continue;
      }
      if (['pending', 'review_preparing'].includes(job.status)) {
        await channelIntroductionReview.prepare(channel, activeClient);
        continue;
      }
      if (!['approved', 'publishing', 'pinning'].includes(job.status)) continue;
      if (!job.approved_by || job.approved_revision !== job.revision) throw new Error('Channel introduction approval is missing or stale.');
      await saveChannelHeaderJob(id, { status: 'publishing' });
      const archive = await fetchBotChannel('teamIcons');
      const archivedId = loadState().channel_header_avatar_message_id;
      let spike;
      if (archivedId) {
        try { spike = await archive.messages.fetch({ message: archivedId, force: true }); }
        catch (error) { if (Number(error.code) !== 10008) throw error; }
      }
      if (!spike) {
        const recent = await archive.messages.fetch({ limit: 100 });
        spike = [...recent.values()].find((message) => message.author.id === activeClient.user.id && message.content === 'AVL channel header identity: vectorspike');
      }
      if (!spike) spike = await archive.send({ content: 'AVL channel header identity: vectorspike',
        files: [path.join(channelHeaders.ROOT, 'vectorspike.png')], allowedMentions: { parse: [] } });
      if (archivedId !== spike.id) await transactionGate.runQueued(async () => {
        saveState({ ...loadState(), channel_header_avatar_message_id: spike.id });
        await flushDataStore();
      });
      await channelHeaders.provisionChannel(channel, loadData().season, { name: job.name,
        description: job.description === '**Full description will be edited later.**'
          ? channelHeaders.NEW_CHANNEL_DESCRIPTION : job.description,
        avatarUrl: spike.attachments.first().url,
        pinDescription: true,
        checkpoint: (fields) => saveChannelHeaderJob(id, fields) });
    } catch (error) {
      await saveChannelHeaderJob(id, { last_error: error.message,
        ...(Number(error.code) === 10003 ? { status: 'cancelled' } : {}) });
      console.warn(`Channel header setup ${id} will retry`, error);
    }
  }
}

function startBackgroundWorkers() {
  roleColourRecovery = createRoleColourRecovery({
    rest: activeClient.rest, guildId: config.discord.guildId,
    loadData, loadState, saveState, flushDataStore
  });
  roleColourWorker = createPollingWorker({
    name: "Original role colour recovery",
    intervalMs: 60 * 1000,
    run: () => roleColourRecovery.reconcile()
  });
  memberCountWorker = createMemberCountWorker(
    activeClient, config.discord.guildId, config.channels.allMembers
  );
  let ringAccessCleaned = false;
  ringRoleWorker = createPollingWorker({
    name: "Ring role trophy names",
    intervalMs: 5 * 60 * 1000,
    run: async () => {
      await syncRingRoleNames(activeClient.rest, config.discord.guildId, loadData().oceRings);
      if (!ringAccessCleaned) {
        const guild = await activeClient.guilds.fetch(config.discord.guildId);

        ringAccessCleaned = true;
      }
    }
  });
  const identityRetryAfter = new Map();
  const workers = [
    createPollingWorker({
      name: "Roster identity enrichment",
      intervalMs: 30_000,
      run: async () => {
        if (!config.bloxlink.apiKey || !config.bloxlink.guildId) return;
        const data = loadData();
        const active = new Set(data.rosterMemberships.filter(m => m.season_id === data.season.id &&
          m.status === "active").map(m => m.person_id));
        const candidates = data.people.filter(person => active.has(person.id) && person.discord_id &&
          (!person.roblox_user_id || !person.roblox_synced_at || !(Date.parse(person.roblox_ownership_verified_at) > Date.now() - 6 * 60 * 60_000)) &&
          (identityRetryAfter.get(person.id) || 0) <= Date.now()).slice(0, 4);
        await Promise.all(candidates.map(async person => {
          identityRetryAfter.set(person.id, Date.now() + 10 * 60_000);
          try {
            const robloxId = await getBloxlinkRobloxId(person.discord_id);
            if (!robloxId) return;
            const nickname = cachedRobloxNickname(person.discord_id);
            const fields = await fetchRobloxIdentity(person, robloxId);
            await transactionGate.runQueued(async () => {
              const latest = loadData().people.find(candidate => candidate.id === person.id);
              if (latest?.discord_id !== person.discord_id || latest.roblox_synced_at !== person.roblox_synced_at ||
                  cachedRobloxNickname(person.discord_id) !== nickname) return;
              updatePerson(person.id, fields);
              await flushDataStore();
            });
            identityRetryAfter.delete(person.id);
          } catch (error) {
            console.warn(`${person.id} roster identity will retry`, error);
          }
        }));
      }
    }),
    createPollingWorker({
      name: "AVL member role reconciliation", intervalMs: 2 * 60_000,
      run: () => memberRoles.reconcile(activeClient.guilds.cache.get(config.discord.guildId))
    }),
    createPollingWorker({
      name: "AVL giveaways", intervalMs: 5_000,
      run: () => giveaways.reconcile(activeClient.guilds.cache.get(config.discord.guildId))
    }),
    roleColourWorker,
    memberCountWorker,
    ringRoleWorker,
    createPollingWorker({
      name: "Season V team emoji and role icon worker",
      intervalMs: 60 * 60 * 1000,
      run: async () => {
        const guild = await activeClient.guilds.fetch(config.discord.guildId);
        const warnings = await transactionGate.runQueued(() => syncS5TeamBranding(guild));
        warnings.forEach((warning) => console.warn(warning));
      }
    }),
    createPollingWorker({
      name: "Pickups queue discovery worker",
      intervalMs: PICKUPS_QUEUE_DISCOVERY_POLL_MS,
      run: () => discoverPickupsQueueMessages()
    }),
    createPollingWorker({
      name: "Reminder worker",
      intervalMs: config.reminderPollMs,
      run: (now) => postDueReminders(now)
    }),
    createPollingWorker({
      name: "Pick'em release discovery worker",
      intervalMs: config.reminderPollMs,
      run: (now) => scheduleReleasedPickems(now)
    }),
    createPollingWorker({
      name: "Pick'em closure discovery worker",
      intervalMs: config.reminderPollMs,
      run: () => reconcilePickemCloseJobs()
    }),
    createPollingWorker({
      name: "Pick'em closure worker",
      intervalMs: PICKEM_CLOSE_POLL_MS,
      run: (now) => processPickemPollClosures(now)
    }),
    createPollingWorker({
      name: "Pick'em reminder discovery worker",
      intervalMs: config.reminderPollMs,
      run: () => reconcilePickemReminderJobs()
    }),
    createPollingWorker({
      name: "Pick'em reminder worker",
      intervalMs: PICKEM_CLOSE_POLL_MS,
      run: (now) => processPickemReminderJobs(now)
    }),
    createPollingWorker({
      name: "Transaction expiry worker",
      intervalMs: TRANSACTION_EXPIRE_POLL_MS,
      run: async (now) => {
        await transactionGate.runQueued(reconcileTransactionExpiryJobs);
        await processTransactionExpiryJobs(now);
      }
    }),
    createPollingWorker({
      name: "Transaction prompt worker",
      intervalMs: TRANSACTION_PROMPT_POLL_MS,
      run: async (now) => {
        await reconcileTransactionPromptJobs();
        await processTransactionPromptJobs(now);
      }
    }),
    createPollingWorker({
      name: "Transaction log worker",
      intervalMs: TRANSACTION_LOG_POLL_MS,
      run: async (now) => {
        await reconcileTransactionLogJobs();
        await processTransactionLogJobs(now);
        await reconcileHistoricalTransactionNames();
        if (!loadState().custom_transaction_helper_removed_v1) {
          await reconcileTransactionHelper({ channel: await fetchBotChannel('customTransactions'),
            webhook: getWebhookClient('customTransactions'), latestTransactionId: '0',
            previousHelperId: loadState().transaction_helpers?.customTransactions?.message_id, enabled: false });
          mutateState(state => ({ ...state, custom_transaction_helper_removed_v1: true }));
          await flushDataStore();
        }
      }
    }),
    createPollingWorker({
      name: "Discord role job discovery worker",
      intervalMs: DISCORD_ROLE_DISCOVERY_POLL_MS,
      run: () => reconcileDiscordRoleSyncJobs()
    }),
    createPollingWorker({
      name: "Discord role reconciliation worker",
      intervalMs: DISCORD_ROLE_SYNC_POLL_MS,
      run: (now) => processDiscordRoleSyncJobs(now)
    }),
    createPollingWorker({
      name: "League matchup captain-state reconciliation worker",
      intervalMs: CAPTAIN_STATE_RECONCILE_POLL_MS,
      run: () => reconcileLeagueMatchupCaptainState()
    }),
    createPollingWorker({
      name: "Transaction opening worker",
      intervalMs: SHORT_JOB_POLL_MS,
      run: (now) => processTransactionOpenJobs(now)
    }),
    createPollingWorker({
      name: "Qualifier transaction closure worker",
      intervalMs: QUALIFIER_TRANSACTION_LOCK_POLL_MS,
      run: async (now) => {
        await reconcileQualifierTransactionLockJobs();
        await processQualifierTransactionLockJobs(now);
      }
    }),
    createPollingWorker({
      name: "Result builder worker",
      intervalMs: RESULT_BUILDER_JOB_POLL_MS,
      run: async (now) => {
        await resultBuilderMutex.run("workflow", reconcileResultBuilderJobs);
        await processResultBuilderJobs(now);
      }
    }),
    createPollingWorker({
      name: "Qualifier sheet synchronization worker",
      intervalMs: QUALIFIER_SHEET_SYNC_POLL_MS,
      run: async (now) => {
        await qualifierSheetSyncService.reconcile();
        const result = await qualifierSheetSyncService.processDue(now);

        for (const failure of result.failures) {
          console.error(
            `Google Sheets QUALIFIERS sync job ${failure.jobId} failed; it will retry.`
          );
          console.error(failure.error);
        }
      }
    }),
    createPollingWorker({
      name: "Playoff sheet synchronization worker",
      intervalMs: PLAYOFF_SHEET_SYNC_POLL_MS,
      run: async (now) => {
        await playoffSheetSyncService.reconcile();
        const result = await playoffSheetSyncService.processDue(now);

        for (const failure of result.failures) {
          console.error(
            `Google Sheets PLAYOFFS sync job ${failure.jobId} failed; it will retry.`
          );
          console.error(failure.error);
        }
      }
    }),
    createPollingWorker({
      name: "Reschedule publication worker",
      intervalMs: SHORT_JOB_POLL_MS,
      run: async (now) => {
        await reconcileReschedulePublishJobs();
        await processReschedulePublishJobs(now);
      }
    }),
    createPollingWorker({
      name: "Reschedule expiry worker",
      intervalMs: SHORT_JOB_POLL_MS,
      run: async (now) => {
        await reconcileRescheduleExpiryJobs();
        await processRescheduleExpiryJobs(now);
      }
    }),
    createPollingWorker({
      name: "Application deletion worker",
      intervalMs: SHORT_JOB_POLL_MS,
      run: (now) => transactionGate.runQueued(async () => {
        await reconcileS5SubmittedApplications();
        await processApplicationDeleteJobs(now);
      })
    }),
    createPollingWorker({
      name: "Playoff automation worker",
      intervalMs: config.reminderPollMs,
      run: () => processPlayoffAutoJobs()
    }),
    createPollingWorker({
      name: "Boost tally worker",
      intervalMs: 24 * 60 * 60 * 1000,
      run: () => {
        const guild = activeClient?.guilds.cache.get(config.discord.guildId);
        return guild ? reconcileCurrentBoosts(guild) : null;
      }
    }),
    createPollingWorker({
      name: "Control panel transaction status worker",
      intervalMs: config.reminderPollMs,
      run: () => syncControlTransactionStatus()
    }),
    createPollingWorker({
      name: "AVL channel header recovery worker",
      intervalMs: 30 * 1000,
      run: processChannelHeaders
    }),
    createPollingWorker({
      name: "Season V webhook branding worker",
      intervalMs: 6 * 60 * 60 * 1000,
      run: async () => {
        if (loadData().season.id !== "s5" || !activeClient) return;
        const webhooks = await syncSeasonFiveWebhooks({
          rest: activeClient.rest, guildId: config.discord.guildId, apply: true
        });
        if (webhooks.length) console.log(`Synchronized ${webhooks.length} Season V webhook identities.`);
      }
    }),
    createPollingWorker({
      name: "Season V name review recovery worker",
      intervalMs: 60 * 60 * 1000,
      run: () => transactionGate.runQueued(() => reconcilePendingS5NameReviews())
    }),
    createPollingWorker({
      name: "Season V eligibility recovery worker",
      intervalMs: 60 * 1000,
      run: () => transactionGate.runQueued(() =>
        reconcileS5Eligibility(activeClient?.guilds.cache.get(config.discord.guildId)))
    }),
    createPollingWorker({
      name: "Season V sheet and team control recovery worker",
      intervalMs: 30 * 1000,
      run: async () => {
        const guild = activeClient?.guilds.cache.get(config.discord.guildId);
        if (!guild || loadData().season.id !== "s5") return;
        await transactionGate.runQueued(async () => {
        await reconcileS5TeamButtons().catch((error) => console.warn(`Season V button cleanup will retry`, error));
        if (loadState().s5_launch?.status === "running" && loadState().s5_launch?.requested_at) {
          await s5LaunchService().run(guild, loadState().s5_launch.requested_by)
            .catch((error) => console.warn(`Season V launch paused`, error));
        }
        await syncS5LaunchControl(guild).catch((error) => console.warn(`Season V launch control will retry`, error));
        await getS5SheetSyncService().reconcile();
        });
        await getS5SheetSyncService().processDue();
      }
    })
  ];

  activeBackgroundWorkers = workers;

  for (const worker of workers) {
    worker.start();
  }

  return workers;
}

function trackClientTask(label, task) {
  if (shuttingDown || !acceptingClientEvents) {
    return;
  }

  activeEventTasks += 1;
  Promise.resolve()
    .then(task)
    .catch((error) => {
      console.error(label);
      console.error(error);
    })
    .finally(() => {
      activeEventTasks -= 1;
    });
}

async function stop() {
  channelIntroductionReview.stop();
  discordAssistant.stop();
  acceptingClientEvents = false;
  shuttingDown = true;

  for (const worker of activeBackgroundWorkers) {
    worker.stop();
  }

  for (const timer of [
    updateQueueTimer,
    resultQueueTimer,
    vodQueueTimer,
    statsQueueTimer,
    pickemQueueTimer
  ]) {
    if (timer) {
      clearTimeout(timer);
    }
  }

  updateQueueTimer = null;
  resultQueueTimer = null;
  vodQueueTimer = null;
  statsQueueTimer = null;
  pickemQueueTimer = null;
  cachedGuildMembers = null;
  cachedGuildMembersAt = 0;

  const client = activeClient;
  activeClient = null;
  client?.destroy();

  const deadline = Date.now() + 30000;

  while (
    activeStartupTask !== null ||
    activeEventTasks > 0 ||
    activeBackgroundWorkers.some((worker) => worker.running) ||
    updateQueueRunning ||
    resultQueueRunning ||
    vodQueueRunning ||
    statsQueueRunning ||
    pickemQueueRunning ||
    applicationMutationLocks.size > 0 ||
    transactionGate.busy
  ) {
    if (Date.now() >= deadline) {
      throw new Error("Timed out waiting for active bot work to stop.");
    }

    await sleep(50);
  }

  activeBackgroundWorkers = [];
}

async function handleSerializedApplicationButton(interaction, handler) {
  const lockKey = interaction.customId === APPLICATION_OPEN_CUSTOM_ID
    ? `${interaction.guildId}:open`
    : `${interaction.guildId}:${interaction.channelId}`;

  if (applicationMutationLocks.has(lockKey)) {
    await interaction.reply({
      content: "That application action is already being processed.",
      flags: MessageFlags.Ephemeral
    });
    return;
  }

  applicationMutationLocks.add(lockKey);

  try {
    await handler(interaction);
  } catch (error) {
    console.error(`Application action ${interaction.customId} failed`, error);
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply(error.message).catch(() => null);
    } else {
      await interaction.reply({ content: error.message, flags: MessageFlags.Ephemeral }).catch(() => null);
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      applicationMutationLocks.delete(lockKey);
    }
  }
}

function transactionPromptKind(transaction) {
  if (transaction?.type === "captain_transfer") {
    return "captain_transfer";
  }

  if (transaction?.type === "transfer") {
    return "snake_transfer";
  }

  if (transaction?.type === "sign" && transaction.action === "consent_add") {
    return "roster_add_consent";
  }

  return null;
}

function transactionPromptContent(data, transaction) {
  const kind = transactionPromptKind(transaction);
  const teamText = (team) => transactionTeamReference(team, transaction.season_id || data.season.id, { bold: false });
  const person = transaction.person_id
    ? data.people.find((candidate) => candidate.id === transaction.person_id)
    : null;
  const targetUserId = transaction.target_user_id || person?.discord_id || null;

  if (!targetUserId) {
    return null;
  }

  if (kind === "snake_transfer") {
    const fromTeam = getTeamById(data, transaction.from_team_id);
    const toTeam = getTeamById(data, transaction.to_team_id);
    return `${mentionUser(targetUserId)}, ${teamText(toTeam) || "the requesting team"} wants to add you from ${teamText(fromTeam) || "your current team"}. Only you can accept or deny; the requester can revoke. This request expires when transactions close.`;
  }

  if (kind === "roster_add_consent") {
    const toTeam = getTeamById(data, transaction.to_team_id);
    return `${mentionUser(targetUserId)}, ${teamText(toTeam) || "the requesting team"} wants to add you. Because you previously removed yourself from a team, only you can accept or deny this invitation; a current Captain or Vice Captain of ${teamText(toTeam) || "the requesting team"} can revoke it. This request expires when transactions close.`;
  }

  if (kind === "captain_transfer") {
    const team = getTeamById(data, transaction.team_id);
    const requesterUserId = transaction.requested_by_user_id;

    if (!requesterUserId) {
      return null;
    }

    const outgoingRole = transaction.make_previous_captain_vice
      ? "Vice Captain"
      : "Player";
    return [
      `${mentionUser(targetUserId)}, ${mentionUser(requesterUserId)} wants to transfer ${teamText(team) || "the team"} captaincy to you.`,
      `Only you can accept. If accepted, the current Captain will become ${outgoingRole}. The requester can revoke this request. This request expires in 24 hours.`
    ].join("\n");
  }

  return null;
}

function createTransactionPromptDelivery(kind, content, options = {}) {
  const requestedAt = new Date(
    options.requestedAt || new Date()
  );

  if (!TRANSACTION_PROMPT_KINDS.has(kind)) {
    throw new Error(`Unsupported transaction prompt kind: ${kind}`);
  }

  if (!String(content || "").trim()) {
    throw new Error(`Transaction prompt ${kind} requires content.`);
  }

  if (!Number.isFinite(requestedAt.getTime())) {
    throw new Error(`Transaction prompt ${kind} has an invalid request time.`);
  }

  return {
    id: options.id || `prompt_${randomUUID()}`,
    kind,
    status: options.status || "pending",
    requested_at: requestedAt.toISOString(),
    content,
    allowed_user_ids: [...new Set(
      (options.allowedUserIds || [])
        .map((userId) => normaliseId(userId))
        .filter(Boolean)
    )]
  };
}

function transactionPromptAllowedMentions(transaction, delivery) {
  const userIds = [...new Set([
    ...(delivery.allowed_user_ids || []),
    transaction.target_user_id,
    transaction.requested_by_user_id
  ].map((userId) => normaliseId(userId)).filter(Boolean))];

  return {
    parse: [],
    users: userIds
  };
}

function transactionPromptRow(kind, transactionId) {
  if (kind === "captain_transfer") {
    return captainTransferRequestRow(transactionId);
  }

  if (kind === "snake_transfer") {
    return snakeTransferRequestRow(transactionId);
  }

  if (kind === "roster_add_consent") {
    return rosterAddConsentRequestRow(transactionId);
  }

  throw new Error(`Unsupported transaction prompt kind: ${kind}`);
}

function updateTransactionPromptDelivery(transactionId, deliveryId, nextFields) {
  const transaction = loadData().transactions.find(
    (candidate) => candidate.id === transactionId
  );

  if (!transaction || transaction.prompt_delivery?.id !== deliveryId) {
    return null;
  }

  return updateTransaction(transaction.id, {
    prompt_delivery: {
      ...transaction.prompt_delivery,
      ...nextFields
    }
  });
}

async function scheduleTransactionPromptJob(transaction, options = {}) {
  const delivery = transaction?.prompt_delivery;

  if (!transaction?.id || !delivery?.id) {
    return null;
  }

  const requestedAt = new Date(delivery.requested_at || "");

  if (!Number.isFinite(requestedAt.getTime())) {
    throw new Error(
      `Transaction ${transaction.id} prompt ${delivery.id} has no valid request time.`
    );
  }

  const persistJob = options.ensureOnly ? ensureScheduledJob : upsertScheduledJob;
  return persistJob({
    id: transactionPromptJobId(transaction.id, delivery.id),
    type: TRANSACTION_PROMPT_JOB_TYPE,
    dueAt: requestedAt,
    payload: {
      transaction_id: transaction.id,
      delivery_id: delivery.id
    }
  });
}

async function queueTransactionPrompt(transaction) {
  // The prompt payload must be durable before any Discord delivery can begin.
  await flushDataStore();
  const current = loadData().transactions.find(
    (candidate) => candidate.id === transaction.id
  ) || transaction;

  try {
    await scheduleTransactionPromptJob(current);
  } catch (error) {
    console.error(
      `Could not immediately schedule transaction prompt ${current.id}; reconciliation will retry.`
    );
    console.error(error);
  }

  try {
    await scheduleTransactionExpiryJob(current);
  } catch (error) {
    console.error(
      `Could not immediately schedule transaction expiry ${current.id}; reconciliation will retry.`
    );
    console.error(error);
  }

  return current;
}

async function reconcileTransactionPromptJobs() {
  const openingData = loadData();
  let changed = false;

  for (const transaction of openingData.transactions) {
    if (
      transaction.status !== "pending_acceptance" ||
      transaction.prompt_delivery ||
      !transactionPromptKind(transaction)
    ) {
      continue;
    }

    const content = transactionPromptContent(openingData, transaction);

    if (!content) {
      console.error(
        `Cannot reconstruct transaction prompt ${transaction.id}; target identity is missing.`
      );
      continue;
    }

    let delivery;

    try {
      delivery = createTransactionPromptDelivery(
        transactionPromptKind(transaction),
        content,
        {
          requestedAt: transaction.created_at || new Date(),
          allowedUserIds: [
            transaction.target_user_id,
            transaction.requested_by_user_id
          ],
          ...(transaction.prompt_message_id
            ? { status: "delivered" }
            : {})
        }
      );
    } catch (error) {
      console.error(`Cannot reconstruct transaction prompt ${transaction.id}.`);
      console.error(error);
      continue;
    }

    updateTransaction(transaction.id, {
      prompt_delivery: {
        ...delivery,
        ...(transaction.prompt_message_id
          ? {
              message_id: transaction.prompt_message_id,
              channel_id:
                transaction.prompt_channel_id ||
                channelIdForKind("customTransactions"),
              delivered_at:
                transaction.updated_at || transaction.created_at || new Date().toISOString()
            }
          : {})
      }
    });
    changed = true;
  }

  if (changed) {
    await flushDataStore();
  }

  for (const transaction of loadData().transactions) {
    if (isOpenTransactionPromptDelivery(transaction.prompt_delivery)) {
      try {
        await scheduleTransactionPromptJob(transaction, { ensureOnly: true });
      } catch (error) {
        console.error(
          `Could not reconcile transaction prompt job ${transaction.id}.`
        );
        console.error(error);
      }
    }
  }
}

async function findExistingTransactionPromptMessage(transaction, delivery) {
  const channel = await fetchBotChannel("customTransactions");
  const matches = message => message?.author?.id === activeClient.user.id &&
    messageHasTransactionPrompt(message, delivery.kind, transaction.id);
  const messageId = transaction.prompt_message_id || delivery.message_id;
  if (messageId) {
    const existing = await withNetworkTimeout(channel.messages.fetch(messageId), 'Transaction prompt recovery').catch(error => {
      if (!isUnknownDiscordResource(error)) throw error;
      return null;
    });
    if (matches(existing)) return existing;
  }
  const messages = await withNetworkTimeout(
    channel.messages.fetch({ limit: 100 }),
    `Transaction prompt ${transaction.id} delivery reconciliation`
  );

  return [...messages.values()].find(matches) || null;
}

async function disableRecoveredTransactionPrompt(message, transactionId) {
  if (!message) {
    return;
  }

  await withNetworkTimeout(
    message.edit({ components: [] }),
    `Disable transaction prompt ${transactionId}`
  );
}

async function processTransactionPromptJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    const jobs = await claimDueJobs(
      TRANSACTION_PROMPT_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      const transactionId = job.payload.transaction_id;
      const deliveryId = job.payload.delivery_id;

      try {
        let transaction = loadData().transactions.find(
          (candidate) => candidate.id === transactionId
        );
        let delivery = transaction?.prompt_delivery;

        if (
          !transaction ||
          delivery?.id !== deliveryId ||
          !isOpenTransactionPromptDelivery(delivery)
        ) {
          await completeClaimedJob(job);
          continue;
        }

        const requestExpired = transactionRequestExpired(transaction);

        if (
          transaction.status !== "pending_acceptance" ||
          requestExpired
        ) {
          const message = await findExistingTransactionPromptMessage(
            transaction,
            delivery
          );

          if (message) {
            await disableRecoveredTransactionPrompt(message, transaction.id);
          }

          if (requestExpired && transaction.status === "pending_acceptance") {
            transaction = updateTransaction(transaction.id, {
              status: "expired",
              responded_at: new Date().toISOString(),
              effective_at: new Date().toISOString()
            });
          }

          updateTransactionPromptDelivery(transaction.id, delivery.id, {
            status: "cancelled",
            cancelled_at: new Date().toISOString(),
            last_error: null,
            ...(message?.id
              ? {
                  message_id: message.id,
                  channel_id:
                    message.channelId || channelIdForKind("customTransactions")
                }
              : {})
          });
          await flushDataStore();
          await completeClaimedJob(job);
          continue;
        }

        if (!areTransactionsOpen(loadState())) {
          await retryClaimedJob(
            job,
            new Error("Transactions are closed; prompt delivery is waiting."),
            5000
          );
          continue;
        }

        transaction = updateTransactionPromptDelivery(
          transaction.id,
          delivery.id,
          {
            status: "sending",
            attempt_count: Number(delivery.attempt_count || 0) + 1,
            attempted_at: new Date().toISOString(),
            last_error: null
          }
        );
        delivery = transaction.prompt_delivery;
        await flushDataStore();

        let message = await findExistingTransactionPromptMessage(
          transaction,
          delivery
        );

        if (!message || delivery.refresh_presentation) {
          const data = loadData();
          const promptTeam = getTeamById(data, transaction.to_team_id || transaction.team_id);
          const iconUrl = promptTeam?.icon_archive_message_id
            ? await resolveArchivedTeamIconUrl(promptTeam, activeClient, { preserveQuery: true, requireArchive: true }).catch(() => null)
            : null;
          const payload = {
            ...transactionPromptPayload(data, transaction, { iconUrl }),
            components: [transactionPromptRow(delivery.kind, transaction.id)],
            allowedMentions: message ? { parse: [] } : transactionPromptAllowedMentions(transaction, delivery)
          };
          message = message ? await message.edit(payload) : await sendBotChannelMessage("customTransactions", payload);
        }

        const deliveredAt = new Date();
        const latestTransaction = loadData().transactions.find(
          (candidate) => candidate.id === transaction.id
        );
        const mustDisable =
          latestTransaction?.status !== "pending_acceptance" ||
          transactionRequestExpired(latestTransaction, deliveredAt.getTime()) ||
          !areTransactionsOpen(loadState());

        if (mustDisable) {
          await disableRecoveredTransactionPrompt(message, transaction.id);
        }

        const finalTransaction =
          latestTransaction?.status === "pending_acceptance" &&
          transactionRequestExpired(latestTransaction, deliveredAt.getTime())
            ? updateTransaction(latestTransaction.id, {
                status: "expired",
                responded_at: deliveredAt.toISOString(),
                effective_at: deliveredAt.toISOString()
              })
            : latestTransaction;

        updateTransaction(finalTransaction.id, {
          prompt_message_id: message.id,
          prompt_channel_id:
            message.channelId || channelIdForKind("customTransactions"),
          prompt_delivery: {
            ...finalTransaction.prompt_delivery,
            status: mustDisable ? "cancelled" : "delivered",
            refresh_presentation: false,
            ...(mustDisable
              ? { cancelled_at: deliveredAt.toISOString() }
              : { delivered_at: deliveredAt.toISOString() }),
            message_id: message.id,
            channel_id:
              message.channelId || channelIdForKind("customTransactions"),
            last_error: null
          }
        });
        await flushDataStore();
        await completeClaimedJob(job);
      } catch (error) {
        const current = loadData().transactions.find(
          (candidate) => candidate.id === transactionId
        );
        const delivery = current?.prompt_delivery;

        if (
          delivery?.id === deliveryId &&
          isOpenTransactionPromptDelivery(delivery)
        ) {
          updateTransactionPromptDelivery(current.id, delivery.id, {
            status: "pending",
            last_error: String(error?.message || error).slice(0, 1000)
          });
          await flushDataStore().catch((flushError) => {
            console.error(
              `Could not persist transaction prompt failure for ${transactionId}.`
            );
            console.error(flushError);
          });
        }

        console.error(`Transaction prompt job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error, 1000);
      }
    }
  } finally {
    lease.release();
  }
}

function transactionExpiryJobId(transactionId) {
  return `transaction.expire:${transactionId}`;
}

async function scheduleTransactionExpiryJob(transaction, options = {}) {
  if (transaction?.expires_on_transaction_close && !transaction.expires_at && !transaction.expired_by_window_close) return null;
  const requestedExpiry = new Date(transaction?.expires_at || "");
  const expiresAt = Number.isFinite(requestedExpiry.getTime())
    ? requestedExpiry
    : new Date(0);

  if (!transaction?.id) {
    return null;
  }

  const persistJob = options.ensureOnly ? ensureScheduledJob : upsertScheduledJob;
  return persistJob({
    id: transactionExpiryJobId(transaction.id),
    type: TRANSACTION_EXPIRE_JOB_TYPE,
    dueAt: expiresAt,
    payload: { transaction_id: transaction.id }
  });
}

async function expireWindowTransactionRequests(teamIds = null) {
  const now = new Date().toISOString();
  for (const transaction of loadData().transactions) {
    if (transaction.status !== "pending_acceptance" || (!transaction.expires_on_transaction_close && !isRosterConsentRequest(transaction))) continue;
    if (teamIds && !teamIds.some((id) => [transaction.from_team_id, transaction.to_team_id].includes(id))) continue;
    const expired = updateTransaction(transaction.id, { status: "expired", expires_at: now, expires_on_transaction_close: true,
      expired_by_window_close: true, responded_at: now, effective_at: now });
    await scheduleTransactionExpiryJob(expired);
  }
  await flushDataStore();
}

async function reconcileTransactionExpiryJobs() {
  const data = loadData();
  for (let transaction of data.transactions) {
    if (transaction.status !== 'pending_acceptance' || !isRosterConsentRequest(transaction)) continue;
    if (!transaction.expires_on_transaction_close) {
      // Convert still-pending legacy invitations away from their old 24-hour deadline.
      const kind = transactionPromptKind(transaction);
      const content = transactionPromptContent(data, transaction);
      const delivery = content && createTransactionPromptDelivery(kind, content, {
        allowedUserIds: [transaction.target_user_id, transaction.requested_by_user_id]
      });
      transaction = updateTransaction(transaction.id, {
        expires_on_transaction_close: true,
        expires_at: transactionWindowExpiry(data, data.state, [transaction.from_team_id, transaction.to_team_id]),
        ...(delivery ? { prompt_delivery: { ...delivery, refresh_presentation: true,
          message_id: transaction.prompt_message_id || transaction.prompt_delivery?.message_id || null } } : {})
      });
    }
    if (!areTransactionsOpen(data.state)) continue;
    const validate = transaction.type === 'transfer' ? snakeTransferAcceptanceError : rosterAddConsentAcceptanceError;
    const reason = validate(data, currentSeasonId(data), transaction, transaction.target_user_id);
    if (reason) await scheduleTransactionExpiryJob(expireRosterRequest(transaction, reason));
  }
  await flushDataStore();
  if (!areTransactionsOpen(loadState())) await expireWindowTransactionRequests();
  for (const transaction of loadData().transactions) {
    if (
      ["pending_acceptance", "pending_confirmation"].includes(transaction.status) ||
      (
        transaction.status === "expired" &&
        transaction.prompt_channel_id &&
        transaction.prompt_message_id
      )
    ) {
      await scheduleTransactionExpiryJob(transaction, { ensureOnly: true });
    }
  }
}

function reschedulePublishJobId(requestId) {
  return `reschedule.publish:${requestId}`;
}

async function scheduleReschedulePublishJob(request, options = {}) {
  if (!request?.id) {
    return null;
  }

  const requestedAt = new Date(
    request.delivery_requested_at || request.created_at || request.updated_at
  );

  if (!Number.isFinite(requestedAt.getTime())) {
    throw new Error(`Reschedule request ${request.id} has no valid delivery time.`);
  }

  const persistJob = options.ensureOnly ? ensureScheduledJob : upsertScheduledJob;
  return persistJob({
    id: reschedulePublishJobId(request.id),
    type: RESCHEDULE_PUBLISH_JOB_TYPE,
    dueAt: requestedAt,
    payload: { request_id: request.id }
  });
}

async function reconcileReschedulePublishJobs() {
  for (const request of loadData().reschedules) {
    if (
      request.status === "pending" &&
      ["pending", "sending"].includes(request.delivery_status)
    ) {
      await scheduleReschedulePublishJob(request, { ensureOnly: true });
    }
  }
}

function messageHasRescheduleRequestButton(message, requestId) {
  const expectedId = `reschedule:accept:${requestId}`;

  return (message?.components || []).some((row) =>
    (row.components || []).some((component) =>
      (component.customId || component.data?.custom_id) === expectedId
    )
  );
}

async function findExistingRescheduleRequestMessage(requestId) {
  const channel = await fetchBotChannel("reschedules");
  const messages = await withNetworkTimeout(
    channel.messages.fetch({ limit: 100 }),
    "Reschedule delivery reconciliation"
  );

  return [...messages.values()].find((message) =>
    messageHasRescheduleRequestButton(message, requestId)
  ) || null;
}

async function processReschedulePublishJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    const jobs = await claimDueJobs(
      RESCHEDULE_PUBLISH_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      const requestId = job.payload.request_id;

      try {
      const data = loadData();
      const request = data.reschedules.find((candidate) => candidate.id === requestId);

      if (
        !request ||
        request.status !== "pending" ||
        !["pending", "sending"].includes(request.delivery_status)
      ) {
        await completeClaimedJob(job);
        continue;
      }

      if (isRescheduleCutoffReached(request.old_timestamp, new Date())) {
        upsertRescheduleRequest(request.id, {
          status: "expired",
          delivery_status: "cancelled",
          responded_at: new Date().toISOString()
        });
        await flushDataStore();
        await completeClaimedJob(job);
        continue;
      }

      const match = data.matches.find((candidate) => candidate.id === request.match_id);

      if (!match) {
        throw new Error(`Reschedule request ${request.id} references a missing match.`);
      }

      upsertRescheduleRequest(request.id, {
        delivery_status: "sending",
        delivery_attempt_count: Number(request.delivery_attempt_count || 0) + 1,
        delivery_attempted_at: new Date().toISOString()
      });
      await flushDataStore();

      const trackedPost = getTrackedPost(
        loadState(),
        (post) => post.kind === "reschedule_request" && post.request_id === request.id
      );
      let message = trackedPost
        ? {
            id: trackedPost.message_id,
            channelId: trackedPost.channel_id,
            guildId: trackedPost.guild_id
          }
        : await findExistingRescheduleRequestMessage(request.id);

      if (!message) {
        const latestData = loadData();
        const latestRequest = latestData.reschedules.find(
          (candidate) => candidate.id === request.id
        );
        message = await sendBotChannelMessage(
          "reschedules",
          createPayload(
            renderRescheduleRequest(latestData, match, latestRequest, {
              plainTeamNames: latestData.state.season_messages_frozen
            }),
            { components: rescheduleButtons(request.id, false) }
          )
        );
      }

      upsertStatePost(
        {
          kind: "reschedule_request",
          match_id: match.id,
          webhook_kind: null,
          message_id: message.id,
          channel_id: message.channelId || getRequiredChannelId("reschedules"),
          guild_id: message.guildId || config.discord.guildId || null,
          request_id: request.id
        },
        ["kind", "request_id"]
      );
      await flushDataStore();

      let currentRequest = loadData().reschedules.find(
        (candidate) => candidate.id === request.id
      );

      if (
        currentRequest?.status === "pending" &&
        isRescheduleCutoffReached(currentRequest.old_timestamp, new Date())
      ) {
        currentRequest = upsertRescheduleRequest(currentRequest.id, {
          status: "expired",
          responded_at: new Date().toISOString()
        });
      }

      if (currentRequest?.status !== "pending") {
        const latestData = loadData();
        await editBotChannelMessage(
          message.channelId || getRequiredChannelId("reschedules"),
          message.id,
          createPayload(
            renderRescheduleRequest(latestData, match, currentRequest, {
              plainTeamNames: latestData.state.season_messages_frozen
            }),
            { components: rescheduleButtons(request.id, true) }
          )
        );
      }

      upsertRescheduleRequest(request.id, {
        delivery_status: "delivered",
        delivery_delivered_at: new Date().toISOString(),
        delivery_last_error: null
      });
      await flushDataStore();
      await completeClaimedJob(job);
      } catch (error) {
        const current = loadData().reschedules.find(
          (candidate) => candidate.id === requestId
        );

        if (current?.status === "pending") {
          upsertRescheduleRequest(current.id, {
            delivery_status: "pending",
            delivery_last_error: String(error?.message || error).slice(0, 1000)
          });
          await flushDataStore().catch((flushError) => {
            console.error(`Could not persist reschedule delivery failure for ${requestId}.`);
            console.error(flushError);
          });
        }

        console.error(`Reschedule publish job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    lease.release();
  }
}

function rescheduleExpiryJobId(requestId) {
  return `reschedule.expire:${requestId}`;
}

async function scheduleRescheduleExpiryJob(request, options = {}) {
  const expiresAt = rescheduleCutoffDate(request?.old_timestamp) || new Date(0);

  if (!request?.id) {
    return null;
  }

  const persistJob = options.ensureOnly ? ensureScheduledJob : upsertScheduledJob;
  return persistJob({
    id: rescheduleExpiryJobId(request.id),
    type: RESCHEDULE_EXPIRE_JOB_TYPE,
    dueAt: expiresAt,
    payload: { request_id: request.id }
  });
}

async function reconcileRescheduleExpiryJobs() {
  for (const request of loadData().reschedules) {
    if (
      ["pending", "expired"].includes(request.status) &&
      request.old_timestamp
    ) {
      await scheduleRescheduleExpiryJob(request, { ensureOnly: true });
    }
  }
}

async function disableExpiredTransactionPrompt(transaction) {
  if (!transaction.prompt_channel_id || !transaction.prompt_message_id) {
    return;
  }

  const channel = await fetchTextChannelById(
    transaction.prompt_channel_id,
    "transaction prompt channel"
  );
  const message = await channel.messages.fetch(transaction.prompt_message_id);
  await message.edit({ components: [] });
}

async function processTransactionExpiryJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    const jobs = await claimDueJobs(
      TRANSACTION_EXPIRE_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      const processedAt = job.lockedAt || now;

      try {
        const transaction = loadData().transactions.find(
          (candidate) => candidate.id === job.payload.transaction_id
        );

        if (
          !transaction ||
          !["pending_acceptance", "pending_confirmation", "expired"].includes(
            transaction.status
          )
        ) {
          await completeClaimedJob(job);
          continue;
        }

        if (transaction.status === 'pending_acceptance' && transaction.expires_on_transaction_close &&
            !transaction.expires_at && !transaction.expired_by_window_close) {
          // A legacy expiry job can survive migration to an unscheduled close.
          await completeClaimedJob(job);
          continue;
        }
        const currentExpiresAt = Date.parse(transaction.expires_at || "");

        if (
          transaction.status !== "expired" &&
          Number.isFinite(currentExpiresAt) &&
          currentExpiresAt > processedAt.getTime()
        ) {
          await scheduleTransactionExpiryJob(transaction);
          continue;
        }

        const expired = transaction.status === "expired"
          ? transaction
          : updateTransaction(transaction.id, {
              status: "expired",
              responded_at: processedAt.toISOString(),
              effective_at: processedAt.toISOString()
            });

        await flushDataStore();

        try {
          await disableExpiredTransactionPrompt(expired);
        } catch (error) {
          if (!isUnknownDiscordResource(error)) {
            throw error;
          }
        }

        await completeClaimedJob(job);
      } catch (error) {
        console.error(`Transaction expiry job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      lease.release();
    }
  }
}

async function processRescheduleExpiryJobs(now = new Date()) {
  const lease = transactionGate.tryAcquire();

  if (!lease) {
    return;
  }

  try {
    const jobs = await claimDueJobs(
      RESCHEDULE_EXPIRE_JOB_TYPE,
      isPostgresBackendEnabled() ? { limit: 1 } : { now, limit: 1 }
    );

    for (const job of jobs) {
      const processedAt = job.lockedAt || now;

      try {
        const request = getRescheduleRequestById(
          loadData(),
          job.payload.request_id
        );

        if (!request || !["pending", "expired"].includes(request.status)) {
          await completeClaimedJob(job);
          continue;
        }

        const currentExpiresAt = rescheduleCutoffDate(request.old_timestamp)?.getTime() || 0;

        if (
          request.status !== "expired" &&
          Number.isFinite(currentExpiresAt) &&
          currentExpiresAt > processedAt.getTime()
        ) {
          await scheduleRescheduleExpiryJob(request);
          continue;
        }

        const expired = request.status === "expired"
          ? request
          : upsertRescheduleRequest(request.id, {
              status: "expired",
              responded_at: processedAt.toISOString(),
              cancelled_reason: "The one-hour cutoff before the original match was reached."
            });
        const trackedPost = getTrackedPost(
          loadState(),
          (post) =>
            post.kind === "reschedule_request" &&
            post.request_id === request.id
        );

        await flushDataStore();

        if (trackedPost) {
          try {
            await disableRescheduleRequestMessage(trackedPost, expired);
          } catch (error) {
            if (!isUnknownDiscordResource(error)) {
              throw error;
            }
          }
        }

        await completeClaimedJob(job);
      } catch (error) {
        console.error(`Reschedule expiry job ${job.id} failed.`);
        console.error(error);
        await retryClaimedJob(job, error);
      }
    }
  } finally {
    try {
      await flushDataStore();
    } finally {
      lease.release();
    }
  }
}

function rosterButtonActorError(interaction) {
  const [kind, action, id, extra] = String(interaction.customId).split(':');
  if (!id || extra !== undefined) return 'That request is no longer available.';
  const request = loadRosterRequest(kind, id);
  const actor = interaction.user.id;
  if (kind === 'reschedule') {
    if (request?.status !== 'pending') return 'That reschedule request is no longer pending.';
    if (!['accept', 'deny', 'revoke'].includes(action)) return 'Unknown reschedule action.';
    if (isCouncilOrAdmin(interaction)) return null;
    if (action === 'accept' && request.requester_user_id === actor) return 'You cannot accept your own reschedule request.';
    const teamId = action === 'revoke' ? request.requester_team_id : request.opposing_team_id;
    return teamId && canManageRescheduleAsTeam(loadRosterAccessData(), request, actor, teamId)
      ? null : rescheduleButtonPermissionMessage(action);
  }
  if (kind === 'avl_confirm') {
    if (request?.status !== 'pending_confirmation') return 'That confirmation is no longer pending.';
    return ['confirm', 'cancel'].includes(action) && request.requested_by_user_id === actor
      ? null : 'Only the user who started this confirmation can answer it.';
  }
  if (request?.status !== 'pending_acceptance' || transactionPromptKind(request) !== kind) return 'That request is no longer pending.';
  if (action === 'revoke') {
    if (kind === 'roster_add_consent') {
      const data = loadRosterAccessData();
      return rosterAddConsentRevokeError(data, currentSeasonId(data), request, actor);
    }
    return request.requested_by_user_id === actor ? null : 'Only the requester can revoke this request.';
  }
  if (!['accept', 'deny'].includes(action) && !(kind === 'snake_transfer' && action === 'block')) return 'Unknown request action.';
  const target = request.target_user_id ||
    (kind !== 'roster_add_consent' && loadRosterAccessData().people.find(person => person.id === request.person_id)?.discord_id);
  return target === actor ? null : 'Only the requested player can answer this request.';
}

const rosterCommandAccess = new Map([
  ...['avladd', 'avlsnake', 'avlremove', 'avlroster', 'avlviceadd', 'avlrviceremove', 'avlviceremove', 'reschedule'].map(name => [name, 'leadership']),
  ...['avlcaptaintransfer', 'avldisband', 'transaction', 'teamupdate', 'teamicon', 'captaintransfer', 'disbandteam'].map(name => [name, 'captain']),
  ...['avlselfremove', 'avlupdate', 'avlrosterslot', 'leaveteam', 'usernamechange'].map(name => [name, 'roster'])
]);

function rosterCommandActorError(interaction) {
  const access = rosterCommandAccess.get(interaction.commandName);
  if (!access || (interaction.commandName === 'reschedule' && isCouncilOrAdmin(interaction))) return null;
  const data = loadRosterAccessData();
  const seasonId = currentSeasonId(data);
  const userId = interaction.user.id;
  if (access === 'captain') return captainContextForUser(data, seasonId, userId) ? null : 'Only your team’s Captain can use this command.';
  if (access === 'leadership') return leadershipContextForUser(data, seasonId, userId) ? null : 'Only your team’s Captain or Vice Captain can use this command.';
  return activeRosterContextForUser(data, seasonId, userId)?.team ? null : 'You must be on a current-season team to use this command.';
}

async function handleSerializedTransactionButton(interaction, handler) {
  const denied = rosterButtonActorError(interaction);
  if (denied) return interaction.reply({ content: denied, flags: MessageFlags.Ephemeral });
  if (String(interaction.customId || "").startsWith("avl_confirm:")) {
    // Confirmations are ephemeral. Defer their source update before queueing,
    // database refreshes, Discord role operations, or spreadsheet work.
    await acknowledgeConfirmationButton(interaction);
  } else {
    await ensureEphemeralDeferred(interaction);
  }
  await transactionGate.runQueued(async () => {
    adaptQueuedInteraction(interaction);

    try {
      await refreshAllDataStoreDocuments();
      const [, , confirmationTransactionId] = String(interaction.customId || "").split(":");
      const confirmationTransaction = confirmationTransactionId
        ? loadData().transactions.find((item) => item.id === confirmationTransactionId)
        : null;
      const mutatesTransaction = isTransactionConfirmation(
        interaction.customId,
        confirmationTransaction?.action || null
      );
      const confirmationScopeError = confirmationTransaction
        ? transactionTeamScopeError(
            loadData(),
            [confirmationTransaction.team_id, confirmationTransaction.to_team_id],
            [confirmationTransaction.from_team_id]
          )
        : null;

      if (
        mutatesTransaction &&
        (
          transactionGate.closureRequested ||
          !areTransactionsOpen(loadState()) ||
          confirmationScopeError
        )
      ) {
        await interaction.reply({
          content: confirmationScopeError ||
            "AVL transactions are currently **Closed**. This transaction cannot be accepted or confirmed.",
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const executeHandler = () => handler(interaction);

      if (String(interaction.customId || "").startsWith("reschedule:")) {
        await executeHandler();
      } else {
        await runDataStoreUnitOfWork(executeHandler, {
          documentNames: TRANSACTION_BUSINESS_DOCUMENT_NAMES
        });
      }
    } catch (error) {
      console.error(`Transaction response ${interaction.customId} failed.`);
      console.error(error);

      const content = `Transaction response failed: ${safeErrorMessage(error)}`;

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(content).catch(() => null);
      } else {
        await interaction.reply({
          content,
          flags: MessageFlags.Ephemeral
        }).catch(() => null);
      }
    } finally {
      await flushDataStore();
    }
  }, {
    onWait: () => ensureEphemeralDeferred(interaction)
  });
}

async function handleInteraction(interaction) {
  if (await channelIntroductionReview.handleInteraction(interaction)) return;
  if (
    !interaction.guildId || interaction.guildId !== config.discord.guildId
  ) {
    if (interaction.isAutocomplete()) {
      await interaction.respond([]);
    } else {
      await interaction.reply({
        content: "This command can only be used in the configured AVL server.",
        flags: MessageFlags.Ephemeral
      });
    }
    return;
  }

  if (interaction.isAutocomplete()) {
    await handleAutocomplete(interaction);
    return;
  }

  if (interaction.isModalSubmit() && interaction.customId === applicationModal.SUBMIT_ID) {
    await submitS5ApplicationModal(interaction);
    return;
  }

  if (interaction.isButton()) {
    if (interaction.customId.startsWith(JOIN_PREFIX)) {
      await giveaways.handleButton(interaction);
      return;
    }
    if (String(interaction.customId || "").startsWith("round:commence:")) {
      await handleRoundCommenceButton(interaction);
      return;
    }
    if (String(interaction.customId || "").startsWith(S5_APPLICATION_PREFIX)) {
      await handleS5ApplicationButton(interaction);
      return;
    }
    if (String(interaction.customId || "").startsWith("result_builder_sim:")) {
      await handleResultBuilderSimulationButton(interaction);
      return;
    }

    if (String(interaction.customId || "").startsWith("result_builder:")) {
      await handleResultBuilderButton(interaction);
      return;
    }

    if (String(interaction.customId || "").startsWith("app:")) {
      if (interaction.customId === APPLICATION_OPEN_CUSTOM_ID) {
        await handleSerializedApplicationButton(
          interaction,
          handleApplicationOpenButton
        );
        return;
      }

      if (interaction.customId === APPLICATION_CANCEL_CUSTOM_ID) {
        await handleSerializedApplicationButton(
          interaction,
          handleApplicationCancelButton
        );
        return;
      }
    }

    if (String(interaction.customId || "").startsWith("reschedule:")) {
      await handleSerializedTransactionButton(interaction, handleRescheduleButton);
      return;
    }

    if (String(interaction.customId || "").startsWith("captain_transfer:")) {
      await handleSerializedTransactionButton(
        interaction,
        handleCaptainTransferButton
      );
      return;
    }

    if (String(interaction.customId || "").startsWith("snake_transfer:")) {
      await handleSerializedTransactionButton(
        interaction,
        handleSnakeTransferButton
      );
      return;
    }

    if (String(interaction.customId || "").startsWith("roster_add_consent:")) {
      await handleSerializedTransactionButton(
        interaction,
        handleRosterAddConsentButton
      );
      return;
    }

    if (String(interaction.customId || "").startsWith("avl_confirm:")) {
      await handleSerializedTransactionButton(
        interaction,
        handleAvlConfirmButton
      );
      return;
    }
    return;
  }

  if (!interaction.isChatInputCommand()) {
    return;
  }

  if (interaction.commandName === "giveaway") {
    await giveaways.handleCommand(interaction);
    return;
  }

  const requiresTransactionLock =
    isTransactionMutationCommand(interaction.commandName) ||
    interaction.commandName === "transactions" ||
    [
      "rosterlockrefresh",
      "avlblock",
      "avlunblock",
      "customupdate",
      "commence",
      "avlcommence",
      "results",
      "resultsedit",
      "reschedule",
      "forcesched"
    ].includes(
      interaction.commandName
    );
  const isResultBuilderCommand = [
    "setlink",
    "resultofficials",
    "resultmvps"
  ].includes(interaction.commandName);
  const isClosingTransactions =
    interaction.commandName === "transactions" &&
    interaction.options.getString("status") === "closed" &&
    isCouncilMember(interaction);

  const executeCommand = async () => {
    adaptQueuedInteraction(interaction);
    if (COUNCIL_MAINTENANCE_COMMANDS.has(interaction.commandName) && !isCouncilMember(interaction)) {
      await ensureEphemeralDeferred(interaction);
      return interaction.editReply("Only Council can use this league management command.");
    }

    try {
    if (requiresTransactionLock) {
      await refreshAllDataStoreDocuments();
    }

    if (
      isTransactionWindowCommand(interaction.commandName) &&
      !isCouncilAdministrativeTransactionBypass(
        interaction.commandName,
        isCouncilMember(interaction)
      )
    ) {
      const transactionData = loadData();
      const actorPerson = getPersonByDiscordId(transactionData, interaction.user.id);
      const actorMembership = actorPerson
        ? getActiveRosterMembership(
            transactionData,
            currentSeasonId(transactionData),
            actorPerson.id
          )
        : null;
      const scopeError = scopedTransactionTeamIds(transactionData.state).length > 0 &&
        !actorMembership
        ? transactionTeamScopeMessage(transactionData)
        : transactionTeamScopeError(
            transactionData,
            [actorMembership?.team_id]
          );
      const rejection = transactionGate.closureRequested ||
        !areTransactionsOpen(transactionData.state)
        ? transactionWindowClosedMessage(transactionData.state)
        : scopeError;

      if (rejection) {
        await interaction.reply({
          content: rejection,
          flags: MessageFlags.Ephemeral
        });
        return;
      }
    }

    const dispatchCommand = async () => {

    if (
      isResultBuilderSimulationOfficialsChannel(interaction.channelId) &&
      ["setlink", "resultofficials", "resultmvps"].includes(interaction.commandName)
    ) {
      await handleResultBuilderSimulationCommand(interaction);
      return;
    }

    if (["commence", "avlcommence"].includes(interaction.commandName)) {
      await handleCommence(interaction);
      return;
    }

    if (interaction.commandName === "preview") {
      await handlePreview(interaction);
      return;
    }

    if (interaction.commandName === "previewtransactions") {
      await handlePreviewTransactionsCommand(interaction);
      return;
    }

    if (interaction.commandName === "evilping") {
      await handleEvilPingCommand(interaction);
      return;
    }

    if (interaction.commandName === "claim") {
      await handleClaim(interaction);
      return;
    }

    if (interaction.commandName === "unclaim") {
      await handleUnclaim(interaction);
      return;
    }

    if (interaction.commandName === "setlink") {
      await handleSetLink(interaction);
      return;
    }

    if (interaction.commandName === "resultofficials") {
      await handleResultOfficials(interaction);
      return;
    }

    if (interaction.commandName === "resultmvps") {
      await handleResultMvps(interaction);
      return;
    }

    if (interaction.commandName === "results") {
      await handleResults(interaction);
      return;
    }

    if (interaction.commandName === "resultsedit") {
      await handleResultsEdit(interaction);
      return;
    }

    if (interaction.commandName === "vod") {
      await handleVod(interaction);
      return;
    }

    if (interaction.commandName === "stats") {
      await handleStats(interaction);
      return;
    }

    if (interaction.commandName === "customupdate") {
      await handleCustomUpdate(interaction);
      return;
    }

    if (interaction.commandName === "pickemsview") {
      await handlePickemsView(interaction);
      return;
    }

    if (interaction.commandName === "pickemsgfx") {
      await handlePickemsGfx(interaction);
      return;
    }

    if (interaction.commandName === "reschedule") {
      await handleReschedule(interaction);
      return;
    }

    if (interaction.commandName === "forcesched") {
      await handleForceSched(interaction);
      return;
    }

    if (interaction.commandName === "avlcaptains") {
      await handleAvlCaptainsCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlbooststatus") {
      await handleAvlBoostStatusCommand(interaction);
      return;
    }

    if (interaction.commandName === "cteam") {
      await handleCreateTeamCommand(interaction);
      return;
    }

    if (interaction.commandName === "ringrole") {
      await handleRingRoleCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlteamedit") {
      await handleAvlTeamEditCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlforceroster") {
      await handleAvlForceRosterCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlforceadd") {
      await handleAvlForceAddCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlforceremove") {
      await handleAvlForceRemoveCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlrosterunlock") {
      await handleAvlRosterUnlockCommand(interaction);
      return;
    }

    if (interaction.commandName === "rosterlockrefresh") {
      await handleRosterLockRefreshCommand(interaction);
      return;
    }

    if (interaction.commandName === "avldisbandteam") {
      await handleCouncilTeamDisbandCommand(interaction);
      return;
    }

    if (["avladd", "avlsnake"].includes(interaction.commandName)) {
      await handleAvlAddCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlremove") {
      await handleAvlRemoveCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlroster") {
      await handleAvlRosterCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlviceadd") {
      await handleAvlViceAddCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlrviceremove" || interaction.commandName === "avlviceremove") {
      await handleAvlViceRemoveCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlcaptaintransfer") {
      await handleAvlCaptainTransferCommand(interaction);
      return;
    }

    if (interaction.commandName === "avldisband") {
      await handleAvlDisbandCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlupdate") {
      await handleAvlUpdateCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlplayerupdate") {
      await handleAvlPlayerUpdateCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlrosterslot") {
      await handleAvlRosterSlotCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlselfremove") {
      await handleAvlSelfRemoveCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlblock") {
      await handleAvlTeamBlockCommand(interaction, true);
      return;
    }

    if (interaction.commandName === "avlunblock") {
      await handleAvlTeamBlockCommand(interaction, false);
      return;
    }

    if (interaction.commandName === "avlteamlist") {
      await handleTeamListCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlrosterview") {
      await handleAvlRosterViewCommand(interaction);
      return;
    }

    if (interaction.commandName === "avlteamview") {
      await handleAvlTeamViewCommand(interaction);
      return;
    }

    if (interaction.commandName === "sendapp") {
      await handleSendAppCommand(interaction);
      return;
    }

    if (interaction.commandName === "setapp") {
      await handleSetAppCommand(interaction);
      return;
    }

    if (interaction.commandName === "s4applogs") {
      await handleS4AppLogsCommand(interaction);
      return;
    }

    if (interaction.commandName === "team") {
      await handleTeamCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamlist") {
      await handleTeamListCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamusernames") {
      await handleTeamUsernamesCommand(interaction);
      return;
    }

    if (interaction.commandName === "teaminfo") {
      await handleTeamInfoCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamignore") {
      await handleTeamIgnoreCommand(interaction);
      return;
    }

    if (interaction.commandName === "roster") {
      await handleRosterCommand(interaction);
      return;
    }

    if (interaction.commandName === "transaction") {
      await handleBulkTransactionCommand(interaction);
      return;
    }

    if (interaction.commandName === "transactions") {
      await handleTransactionCommand(interaction);
      return;
    }

    if (interaction.commandName === "leaveteam") {
      await handleLeaveTeamCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamupdate") {
      await handleTeamUpdateCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamicon") {
      await handleTeamIconCommand(interaction);
      return;
    }

    if (interaction.commandName === "captaintransfer") {
      await handleCaptainTransferCommand(interaction);
      return;
    }

    if (interaction.commandName === "disbandteam") {
      await handleDisbandTeamCommand(interaction);
      return;
    }

    if (interaction.commandName === "teamdisband") {
      await handleCouncilTeamDisbandCommand(interaction);
      return;
    }

    if (interaction.commandName === "usernamechange") {
      await handleUsernameChangeCommand(interaction);
      return;
    }

    if (interaction.commandName === "setcaptains") {
      await handleSetCaptains(interaction);
      return;
    }

    if (interaction.commandName === "setstatus") {
      await handleSetStatus(interaction);
      return;
    }
    };

    if (isTransactionMutationCommand(interaction.commandName)) {
      await runDataStoreUnitOfWork(dispatchCommand, {
        documentNames: interaction.commandName === "avlrosterunlock"
          ? [...TRANSACTION_BUSINESS_DOCUMENT_NAMES, "state"]
          : TRANSACTION_BUSINESS_DOCUMENT_NAMES
      });
    } else {
      await dispatchCommand();
    }
    } catch (error) {
      console.error(`Command ${interaction.commandName} failed.`);
      console.error(error);

      const content = `Command failed: ${safeErrorMessage(error)}`;

      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(content);
        return;
      }

      await interaction.reply({
        content,
        flags: MessageFlags.Ephemeral
      });
    } finally {
      try {
        await flushDataStore();
      } catch (error) {
        if (interaction.deferred || interaction.replied) {
          await interaction.editReply(
            `The command ran, but its PostgreSQL state could not be safely committed: ${error.message}`
          ).catch(() => null);
        }
        throw error;
      }
    }
  };

  if (isClosingTransactions) {
    await transactionGate.runClosure(executeCommand, {
      onWait: async () => {
        if (!interaction.deferred && !interaction.replied) {
          await ensureEphemeralDeferred(interaction);
        }
      }
    });
    return;
  }

  if (isResultBuilderCommand) {
    const lockKey = isResultBuilderSimulationOfficialsChannel(interaction.channelId)
      ? "simulation"
      : "workflow";
    await resultBuilderMutex.run(lockKey, async () => {
      await refreshAllDataStoreDocuments();
      await executeCommand();
    });
    return;
  }

  if (!requiresTransactionLock) {
    await executeCommand();
    return;
  }

  const actorError = rosterCommandActorError(interaction);
  if (actorError) return interaction.reply({ content: actorError, flags: MessageFlags.Ephemeral });
  await transactionGate.runQueued(executeCommand, {
    onWait: () => ensureEphemeralDeferred(interaction)
  });
}

async function start() {
  if (!config.discord.token) {
    throw new Error("Missing DISCORD_TOKEN in .env");
  }

  acceptingClientEvents = false;
  shuttingDown = false;

  assertDistinctConfiguredRoles();

  if (!await acquireRuntimeLock()) {
    throw new Error("Another AVL bot runtime currently owns the PostgreSQL writer lock.");
  }

  const transition = planSeasonFiveTransition(loadDataStoreDocuments());
  if (transition.changed) {
    saveDataStoreDocuments({ season: transition.documents.season, state: transition.documents.state, people: transition.documents.people });
    queueDataStoreAuditEvent("season.five_started", null, { previous_season_id: "s4", season_id: "s5" });
    await flushDataStore();
  }

  reconcileSeasonLifecycleState();
  await flushDataStore();

  if (loadData().season.id === "s4") {
    const qualifierImport = await reconcileSeasonFourQualifierRoundsFromSheet();

    for (const failure of qualifierImport.failures) {
      console.warn(
        `Could not reconcile Season IV Qualifier Round ${failure.roundNumber} from Google Sheets.`
      );
      console.warn(failure.error);
    }

    const playoffImport = await reconcileSeasonFourPlayoffRoundOneFromSheet();

    if (playoffImport.failure) {
      console.warn("Could not reconcile Season IV Playoff Round I from Google Sheets.");
      console.warn(playoffImport.failure);
    }
  }

  reconcileSeasonLifecycleState();
  await flushDataStore();

  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.GuildMessagePolls,
      GatewayIntentBits.GuildMessageReactions,
      GatewayIntentBits.MessageContent
    ],
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User, Partials.Poll, Partials.PollAnswer],
    rest: { timeout: NETWORK_REQUEST_TIMEOUT_MS }
  });
  activeClient = client;

  const readyInitialization = new Promise((resolve, reject) => {
    client.once("clientReady", () => {
      const initializationTask = Promise.resolve().then(async () => {
        console.log(`Logged in as ${client.user.tag}`);
        const guild = await assertGuildRoleConfiguration(client);
        await reconcileCurrentBoosts(guild).catch((error) => console.warn(`Could not reconcile boost history`, error));
        if (loadData().season.id === "s5") {
          const warning = await syncS5ApplicationsWarning();
          if (warning) console.warn(warning.trim());
        }
        await syncControlTransactionStatus().catch((error) => console.warn(`Could not post transaction status`, error));
        await syncS5LaunchControl(guild).catch((error) => console.warn(`Could not post Season V launch control`, error));
        await reconcilePendingS5NameReviews().catch((error) => console.warn(`Could not reconcile Season V name reviews`, error));
        const archivedPanel = loadState().archived_application_panel_s4;
        if (archivedPanel) await editApplicationPanel(archivedPanel, false).catch((error) =>
          console.warn(`Could not disable the archived Season IV application panel`, error));
        assertActiveSeasonTeamRoleMappings();
        const { season } = loadData();
        applyClientPresence(client, season);

        await migrateLegacyRoundCommencements();
        await reconcilePickemCloseJobs();
        await reconcilePickemReminderJobs();
        await reconcileTransactionExpiryJobs();
        await reconcileTransactionPromptJobs();
        await reconcileTransactionLogJobs();
        await reconcileQualifierTransactionLockJobs();
        await reconcileScopedTransactionWindowOpening();
        await reconcileResultBuilderJobs();
        const identityResult = await refreshQualifierStaffIdentities();

        for (const warning of identityResult.warnings) {
          console.warn(warning);
        }

        await flushDataStore();
        await qualifierSheetSyncService.reconcile();
        const qualifierSyncResult = await qualifierSheetSyncService.processDue();

        for (const failure of qualifierSyncResult.failures) {
          console.warn(
            `Could not immediately synchronize qualifier match ${failure.matchId}; the durable job will retry.`
          );
          console.warn(failure.error);
        }
        await playoffSheetSyncService.reconcile();
        const playoffSyncResult = await playoffSheetSyncService.processDue();

        for (const failure of playoffSyncResult.failures) {
          console.warn(
            `Could not immediately synchronize playoff match ${failure.matchId}; the durable job will retry.`
          );
          console.warn(failure.error);
        }
        const teamHeaderSheetsWarning = await syncCurrentSeasonTeamHeadersWarning();
        const rosterSheetsWarning = await syncTeamsSheetWarning();

        if (teamHeaderSheetsWarning) {
          console.warn(teamHeaderSheetsWarning.trim());
        }
        if (rosterSheetsWarning) {
          console.warn(rosterSheetsWarning.trim());
        }
        try {
          const rosterLockResult = await refreshRosterLocksFromSpreadsheet({ guild }, loadData());
          console.log(
            `Reconciled ${rosterLockResult.locked} roster lock(s) from the TEAMS sheet and active match deadlines.`
          );
          for (const warning of rosterLockResult.warnings) {
            console.warn(`Roster lock reconciliation: ${warning}`);
          }
        } catch (error) {
          console.warn("Could not reconcile roster locks during startup; /rosterlockrefresh remains available.");
          console.warn(error);
        }
        await reconcileReschedulePublishJobs();
        await reconcileRescheduleExpiryJobs();
        await reconcileTrackedLeaguePublications();
        await reconcileDiscordRoleSyncJobs({ force: true });
        try {
          const asset = await ensureResultBuilderSettingsAsset();
          console.log(`Recorder settings reference is available as message ${asset.message_id}.`);
        } catch (error) {
          console.warn("Could not reconcile the Recorder settings reference asset; setup messages will use text-only checks until the next restart.");
          console.warn(error);
        }
        try {
          const migration = await migrateResultBuilderEmbedTemplateAssets();
          if (migration.archived > 0) {
            console.log(`Archived ${migration.archived} existing result-builder embed image(s) in #assets.`);
          }
          for (const failure of migration.failures) {
            console.warn(`Could not archive ${failure.templateKey} ${failure.field}; the original URL remains active.`);
            console.warn(failure.error);
          }
        } catch (error) {
          console.warn("Could not migrate existing result-builder embed images into #assets; startup will retry.");
          console.warn(error);
        }
        await registerCommands(client);
        try {
          const simulation = await beginResultBuilderSimulation();
          if (simulation) {
            console.log(`Result-builder simulation ${simulation.run_id} is ${simulation.status}.`);
          }
        } catch (error) {
          console.warn("Could not start the configured result-builder simulation.");
          console.warn(error);
        }
        try {
          const restoredMatchIds = await restorePendingResultBuilderPreviews();
          if (restoredMatchIds.length > 0) {
            console.log(`Restored pending result preview(s): ${restoredMatchIds.join(", ")}.`);
          }
        } catch (error) {
          console.warn("Could not restore pending result-builder previews; startup will retry next deployment.");
          console.warn(error);
        }

        if (shuttingDown || activeClient !== client) {
          throw new Error("AVL bot startup was cancelled during shutdown.");
        }

        scheduleUpdateQueue();
        scheduleResultQueue();
        scheduleVodQueue();
        scheduleStatsQueue();
        schedulePickemQueue();
        startBackgroundWorkers();

        await discordAssistant.recover(client);
        acceptingClientEvents = true;
        console.log("AVL bot is ready to accept commands.");

      });

      activeStartupTask = initializationTask;
      initializationTask.then(
        () => {
          if (activeStartupTask === initializationTask) {
            activeStartupTask = null;
          }

          resolve();
        },
        (error) => {
          if (activeStartupTask === initializationTask) {
            activeStartupTask = null;
          }

          reject(error);
        }
      );
    });
  });

  client.on("interactionCreate", (interaction) => {
    if (!interaction.guildId || interaction.guildId !== config.discord.guildId) return;
    trackClientTask(
      "Unhandled interaction error.",
      async () => {
        if (await rejectUnauthorizedCommand(interaction)) return;
        if (await discordAssistant.handleInteraction(interaction)) return;
        const kind = interaction.isChatInputCommand() ? "slash" : interaction.isContextMenuCommand?.() ? "context" : null;
        try {
          await handleInteraction(interaction);
        } finally {
          if (kind) trackClientTask("Command usage recording failed.", () => recordCommandUsage(commandEvent(interaction, kind)));
        }
      }
    );
  });

  client.on("messageCreate", (message) => {
    if (!message.guildId || message.guildId !== config.discord.guildId) return;
    trackClientTask(
      "Unhandled message workflow error.",
      async () => {
        if (await channelIntroductionReview.handleMessage(message)) return;
        if (!message.author?.bot && isRingCheckChannel(message.channelId) &&
            String(message.content || "").toLowerCase() === RING_CHECK_TRIGGER) {
          trackClientTask("Command usage recording failed.", () => recordCommandUsage(commandEvent(message, "message")));
        }
        await Promise.all([
          addAutomaticMessageReactions(
            message,
            config.automaticMessageReactions.channelIds
          ),
          handleResultBuilderMessage(message),
          handleResultBuilderSimulationMessage(message),
          handleRingCheckMessage(message),
          handlePickupsQueueMessage(message),
          discordAssistant.handle(message)
        ]);
        await handleS5ApplicationMessage(message);
      }
    );
  });

  client.on("messageUpdate", (_oldMessage, newMessage) => {
    if (!newMessage.guildId || newMessage.guildId !== config.discord.guildId) return;
    trackClientTask(
      "Failed to refresh a pickups team command.",
      () => handlePickupsQueueMessage(newMessage)
    );
  });

  client.on("messagePollVoteAdd", (pollAnswer, userId) => {
    trackClientTask(
      "Failed to persist a pick'em vote addition.",
      () => handlePickemVoteChange(pollAnswer, userId, true)
    );
  });

  client.on("messagePollVoteRemove", (pollAnswer, userId) => {
    trackClientTask(
      "Failed to persist a pick'em vote removal.",
      () => handlePickemVoteChange(pollAnswer, userId, false)
    );
  });

  client.on("messageReactionAdd", (reaction, user) => {
    trackClientTask("Failed to add an AVL reaction role.", () => memberRoles.handleReaction(reaction, user, true));
  });
  client.on("messageReactionRemove", (reaction, user) => {
    trackClientTask("Failed to remove an AVL reaction role.", () => memberRoles.handleReaction(reaction, user, false));
  });

  client.on("guildMemberAdd", (member) => {
    if (member.guild.id !== config.discord.guildId) return;
    if (cachedGuildMembers) cachedGuildMembers.set(member.id, member);
    trackClientTask("Failed to update the all-members channel.", () => memberCountWorker?.tick());
    trackClientTask(
      "Failed to reconcile a joining member.",
      async () => {
        await updateDiscordPlayerStatus(member);
        await scheduleDiscordRoleSyncForUser(member.id);
        await syncRosterAvailabilityColors();
        await reconcileLeagueMatchupCaptainState();
      }
    );
  });

  client.on("guildMemberRemove", (member) => {
    if (member.guild.id !== config.discord.guildId) return;
    cachedGuildMembers?.delete(member.id);
    trackClientTask("Failed to update the all-members channel.", () => memberCountWorker?.tick());
    trackClientTask(
      "Failed to reconcile a departing member.",
      async () => {
        await updateDiscordPlayerStatus(member, false);
        await syncRosterAvailabilityColors();
        await reconcileLeagueMatchupCaptainState();
      }
    );
  });

  client.on("guildUpdate", (_previous, guild) => {
    if (guild.id === config.discord.guildId) {
      trackClientTask("Failed to restore original role colours.", () => roleColourWorker?.tick());
      trackClientTask("Failed to sync ring trophy names.", () => ringRoleWorker?.tick());
    }
    if (guild.id === config.discord.guildId && guild.features.includes("ROLE_ICONS")) {
      trackClientTask("Failed to apply Season V team role icons.", async () => {
        (await syncS5TeamBranding(guild)).forEach((warning) => console.warn(warning));
      });
    }
  });

  client.on("roleUpdate", (previous, role) => {
    if (role.guild.id !== config.discord.guildId || !roleColourRecovery) return;
    if (previous.color === role.color && JSON.stringify(previous.colors) === JSON.stringify(role.colors)) return;
    trackClientTask("Failed to back up role colours.", async () => {
      await roleColourRecovery.observe(previous, role);
      await roleColourWorker?.tick();
    });
  });

  client.on("roleCreate", (role) => {
    if (role.guild.id === config.discord.guildId) {
      trackClientTask("Failed to back up a new role colour.", () => roleColourWorker?.tick());
    }
  });

  client.on("channelCreate", (channel) => {
    if (channel.guildId !== config.discord.guildId || ![ChannelType.GuildText, ChannelType.GuildAnnouncement].includes(channel.type)) return;
    if (channelHeaders.isNeatQueueChannel(channel, config.pickups)) return;
    // Temporary application tickets have their own introduction workflow.
    if (/^AVL (S5 )?application/i.test(channel.topic || '')) return;
    trackClientTask('Failed to queue channel header.', () => saveChannelHeaderJob(channel.id, {
      status: 'pending', name: channel.name, description: channelHeaders.NEW_CHANNEL_DESCRIPTION, created_at: new Date().toISOString()
    }));
  });
  client.on("guildMemberUpdate", (previous, member) => {
    if (member.guild.id === config.bloxlink.guildId && previous.nickname !== member.nickname) {
      trackClientTask("Failed to queue Roblox identity verification.", () => transactionGate.runQueued(async () => {
        const person = loadData().people.find(candidate => candidate.discord_id === member.id);
        if (person) {
          updatePerson(person.id, { roblox_synced_at: null, roblox_ownership_verified_at: null });
          await flushDataStore();
        }
      }));
    }
    if (previous.roles.cache.size !== member.roles.cache.size ||
        !previous.roles.cache.every(role => member.roles.cache.has(role.id))) {
      trackClientTask("Failed to record AVL sticky roles.", () => memberRoles.observe(previous, member));
    }
    trackClientTask("Failed to update boost history.", () => reconcileMemberBoost(member));
    const statusRoles = value => [playerStatus.hasStatusRole(value, 'Suspended'), playerStatus.hasStatusRole(value, 'Roster Locked'),
      value.roles.cache.has(config.roles.bloxlinkVerified), value.roles.cache.has(config.roles.dcVerified)].join(',');
    if (member.guild.id === config.discord.guildId && statusRoles(previous) !== statusRoles(member)) {
      trackClientTask('Failed to refresh player eligibility.', () => updateDiscordPlayerStatus(member));
    }
    const profileRoles = (value) => JSON.stringify(countryRoleLocation(value));
    if (member.guild.id === config.discord.guildId && profileRoles(previous) !== profileRoles(member)) {
      trackClientTask("Failed to queue country/timezone spreadsheet refresh.", () => transactionGate.runQueued(async () => {
        const state = loadState();
        // Capture the old role before a removal, then let the new selection win.
        const previousProfiles = countryProfiles(state, new Map([[previous.id, previous]]));
        const profiles = countryProfiles({ ...state, player_country_profiles: previousProfiles }, new Map([[member.id, member]]));
        saveState({ ...state, player_country_profiles: profiles, s5_profile_revision: (state.s5_profile_revision || 0) + 1 });
        await flushDataStore();
      }));
    }
  });

  try {
    await client.login(config.discord.token);
    await readyInitialization;
  } catch (error) {
    try {
      await stop();
    } catch (stopError) {
      throw new AggregateError(
        [error, stopError],
        "AVL bot startup failed and its runtime work could not be fully stopped."
      );
    }

    throw error;
  }

  return client;
}

/*
 * Startup initialization is awaited above so a role/job configuration failure
 * returns control to index.js, which releases the runtime lock and retries.
 */

module.exports = {
  matchScoreAuthority,
  saveResultBuilderSimulationEmbedTemplate,
  resultBuilderSimulationEditorRows,
  currentPublicationMatch,
  publicationLinkMatches,
  resultBuilderMatchSetupRoster,
  acknowledgeConfirmationButton,
  adaptQueuedInteraction,
  buildResultPayloadFromInteraction,
  archivePickemGfxDraft,
  buildEvilPingMessages,
  captainContextForUser,
  captainTransferAcceptanceError,
  canonicalGuildEmoji,
  createCommands,
  currentSeasonNativePickemPollCount,
  sampleblueBrandingEmojiRepairPlan,
  followingThursdayDeadline,
  hasLaterRoundCommenced,
  hasCurrentSeasonQualifierRound,
  findMatchDeadlineTeamLock,
  isAllStarsMatch,
  isSampleblueCustomUpdatePost,
  leadershipPresencePlan,
  mergePickemGfxMetadata,
  nativePickemSafetyDeadline,
  pendingConfirmationPermissionError,
  planCaptainTransferMembershipUpdates,
  planForcedRosterPlacements,
  planMatchDeadlineTeamLockBackfill,
  planMatchDeadlineRosterUnlock,
  planSpreadsheetRosterLockRefresh,
  planTeamDisbandRosterUpdates,
  pickemGfxFile,
  pickemAnnouncementPayload,
  pickemPollPayload,
  pickemReleaseSchedule,
  pickemReminderMessage,
  pickemReminderReply,
  pickemReminderSchedule,
  pickemPreviewPayloads,
  postUpdate,
  processPickemPollClosures,
  processPickemReminderJobs,
  processPickemQueue,
  processQualifierTransactionLockJobs,
  processResultQueue,
  processUpdateQueue,
  replaceMatchVodLabels,
  replaceSampleblueEmojiPlaceholders,
  sampleblueMessageRepairPayload,
  repairLegacySampleblueMessages,
  resultBuilderLeadershipSummary,
  resultBuilderScoreDescription,
  resultBuilderMatchLinkContent,
  resultBuilderMatchLinkPromptDescription,
  resultBuilderQuoterUsername,
  resultBuilderResultWithCurrentOfficials,
  refreshedMatchLinkNotice,
  scorePromptRow,
  mapCleanupDescription,
  manualSetupCommandLines,
  matchCommandDescriptions,
  teamColourThumbnailOptions,
  firstSubBoxDescription,
  secondSubBoxDescription,
  finalSetupChecksDescription,
  preMatchPlayerInspectionDescription,
  matchRulesQuickCheckDescription,
  refreshLeagueStateAndPosts,
  resolveArchivedPickemGfx,
  resolvePickemGfxFile,
  refreshTrackedMessages,
  rosterAddConsentAcceptanceError,
  rosterAddConsentRevokeError,
  rosterMembershipMutationPolicyError,
  isRoundCommenced,
  isPendingTeamTransactionForUser,
  roundCommencementRecord,
  roundMutationMode,
  scopedTransactionOpenMessageContent,
  selectableMatchChoices,
  snakeTransferAcceptanceError,
  selectGuildEmoji,
  storedPickemGfx,
  start,
  stop,
  sendRoundPickemPreview,
  teamBlockPermissionError,
  teamTransactionBlockError,
  transactionOpeningAlreadyPublished,
  transactionChannelKind,
  transactionRequestExpired,
  transactionStatusAnnouncementContent,
  transactionsPermanentlyClosed,
  permanentTransactionClosureCommences,
  transactionTeamScopeError,
  updateConfirmationAfterCommit,
  upsertMatchupPost,
  validatedYoutubeUrl,
  validateClaimRoleSet
};
