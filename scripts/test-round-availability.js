const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  createCommands,
  followingThursdayDeadline,
  hasCurrentSeasonQualifierRound,
  hasLaterRoundCommenced,
  isRoundCommenced,
  nativePickemSafetyDeadline,
  pickemReleaseSchedule,
  pickemReminderMessage,
  pickemReminderReply,
  pickemReminderSchedule,
  roundCommencementRecord,
  roundMutationMode,
  scopedTransactionOpenMessageContent,
  selectableMatchChoices,
  transactionStatusAnnouncementContent
} = require("../src/bot");
const { findMatchByReference } = require("../src/data");

assert.strictEqual(
  transactionStatusAnnouncementContent(true),
  "```\nTRANSACTIONS OPEN\n```"
);
assert.strictEqual(
  transactionStatusAnnouncementContent(false),
  "```\nTRANSACTIONS CLOSED\n```"
);
assert.strictEqual(
  scopedTransactionOpenMessageContent(["DemoClub14", "Example United"]),
  "```\nTRANSACTIONS OPEN FOR DEMOCLUB14 AND EXAMPLE UNITED\n```"
);

const roundTwoMatch = {
  id: "s4-q-r2-m1",
  reference_id: "S4-Q-R2-M1",
  season_id: "s4",
  stage_type: "qualifiers",
  round_number: 2,
  match_number: 1,
  team_a_id: "alpha",
  team_b_id: "bravo",
  status: "scheduled",
  start_timestamp: 1_800_000_000
};
const allStarsMatch = {
  id: "s4-as-m1",
  reference_id: "S4-AS-M1",
  season_id: "s4",
  stage_type: "all_stars",
  round_number: 1,
  match_number: 1,
  team_a_id: "alpha",
  team_b_id: "bravo",
  result_message_id: "historical-result-message",
  status: "completed"
};
const data = {
  season: { id: "s4" },
  teams: [
    { id: "alpha", name: "Alpha" },
    { id: "bravo", name: "Bravo" }
  ],
  matches: [
    {
      ...roundTwoMatch,
      id: "s4-q-r1-m1",
      reference_id: "S4-Q-R1-M1",
      round_number: 1
    },
    roundTwoMatch,
    { ...roundTwoMatch, id: "s4-q-r2-m2", reference_id: "S4-Q-R2-M2", match_number: 2 },
    { ...roundTwoMatch, id: "s4-q-r2-m3", reference_id: "S4-Q-R2-M3", match_number: 3 },
    { ...roundTwoMatch, id: "s4-q-r2-m4", reference_id: "S4-Q-R2-M4", match_number: 4 },
    allStarsMatch
  ]
};

assert.deepStrictEqual(
  selectableMatchChoices(data).map((choice) => choice.value),
  ["S4-Q-R1-M1", "S4-Q-R2-M1", "S4-Q-R2-M2", "S4-Q-R2-M3", "S4-Q-R2-M4"],
  "All Stars matches must be hidden while Round II is selectable before commencement"
);
assert.deepStrictEqual(
  selectableMatchChoices(data, { includeAllStars: true }).map((choice) => choice.value),
  ["S4-Q-R1-M1", "S4-Q-R2-M1", "S4-Q-R2-M2", "S4-Q-R2-M3", "S4-Q-R2-M4", "S4-AS-M1"],
  "the temporary All Stars retirement must be reversible without rebuilding match data"
);
assert.strictEqual(allStarsMatch.result_message_id, "historical-result-message");
assert.strictEqual(data.matches.includes(allStarsMatch), true);
assert.strictEqual(findMatchByReference(data, "S4-Q-R2-M4").id, "s4-q-r2-m4");

const restartedData = JSON.parse(JSON.stringify(data));
assert.deepStrictEqual(
  selectableMatchChoices(restartedData).map((choice) => choice.value),
  ["S4-Q-R1-M1", "S4-Q-R2-M1", "S4-Q-R2-M2", "S4-Q-R2-M3", "S4-Q-R2-M4"],
  "persisted Round II matches must remain selectable after restart"
);
assert.strictEqual(
  hasCurrentSeasonQualifierRound({
    season: { id: "s4" },
    matches: [{ ...roundTwoMatch, season_id: "s3" }]
  }, 2),
  false,
  "a historical Season III Round II must not suppress Season IV preload"
);
assert.strictEqual(hasCurrentSeasonQualifierRound(data, 2), true);

for (const commandName of ["pickemsgfx", "pickemsview", "claim"]) {
  const command = createCommands().find((candidate) => candidate.name === commandName).toJSON();
  const idOption = command.options.find((option) => option.name === "id");
  assert.strictEqual(idOption.autocomplete, true, `${commandName} must use shared match autocomplete`);
}

const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
assert.match(
  botSource,
  /async function handleAutocomplete[\s\S]*?if \(isCouncilMember\(interaction\)\) await ensureSeasonFourQualifierRoundAvailable\(2\);[\s\S]*?buildAutocompleteChoices\(\)/,
  "only Council autocomplete may prepare the missing Round II registry; ordinary members read prepared choices"
);
assert.match(
  botSource,
  /await acquireRuntimeLock\(\)[\s\S]*?await reconcileSeasonFourQualifierRoundsFromSheet\(\);[\s\S]*?const client = new Client/,
  "startup must reconcile all qualifier rounds after acquiring writer ownership and before starting Discord"
);
assert.match(
  botSource,
  /for \(const roundNumber of \[1, 2, 3\]\)/,
  "startup reconciliation must include Qualifier Round III"
);
assert.match(
  botSource,
  /async function handleCommence[\s\S]*?\[1, 2, 3\]\.includes\(round\)[\s\S]*?await importSeasonFourQualifierRound\(round\)/,
  "commencing Qualifier Round III must import its current spreadsheet matchups first"
);
assert.match(
  botSource,
  /async function handlePreview[\s\S]*?\[1, 2, 3\]\.includes\(round\)[\s\S]*?await readSeasonFourQualifierRound\(round\)[\s\S]*?buildSeasonFourQualifierRoundImport/,
  "previewing Qualifier Round III must render the latest spreadsheet matchups"
);
const previewHandlerSource = botSource.slice(
  botSource.indexOf("async function handlePreview"),
  botSource.indexOf("async function handlePreviewTransactionsCommand")
);
assert.doesNotMatch(
  previewHandlerSource,
  /matches\.length === 0 &&/,
  "qualifier previews must not retain stale persisted matchups when the sheet has changed"
);

const uncommencedState = { commenced_rounds: [] };
assert.strictEqual(isRoundCommenced(uncommencedState, roundTwoMatch), false);
assert.strictEqual(roundMutationMode(uncommencedState, roundTwoMatch, true), "silent");
assert.strictEqual(roundMutationMode(uncommencedState, roundTwoMatch, false), "denied");

const commencedState = {
  commenced_rounds: [{
    ...roundCommencementRecord(roundTwoMatch),
    commenced_at: "2026-08-12T00:00:00.000Z"
  }]
};
const reloadedState = JSON.parse(JSON.stringify(commencedState));
assert.strictEqual(isRoundCommenced(reloadedState, roundTwoMatch), true);
assert.strictEqual(roundMutationMode(reloadedState, roundTwoMatch, true), "public");
assert.strictEqual(roundMutationMode(reloadedState, roundTwoMatch, false), "public");

const editBoundaryState = {
  commenced_rounds: [
    { season_id: "s4", stage_type: "all_stars", round_number: 1 },
    { season_id: "s3", stage_type: "playoffs", round_number: 3 }
  ]
};
assert.strictEqual(
  hasLaterRoundCommenced(editBoundaryState, roundTwoMatch),
  false,
  "auxiliary stages and other seasons must not lock result edits"
);
assert.strictEqual(
  hasLaterRoundCommenced({
    commenced_rounds: [{ season_id: "s4", stage_type: "Qualifiers", round_number: 3 }]
  }, roundTwoMatch),
  true,
  "the next competitive round must lock referee result edits even when stage casing differs"
);
assert.strictEqual(
  hasLaterRoundCommenced({
    commenced_rounds: [{ season_id: "s4", stage_type: "playoffs", round_number: 1 }]
  }, roundTwoMatch),
  true,
  "the next competitive stage must lock referee result edits"
);

const resultsEditSource = botSource.slice(
  botSource.indexOf("async function handleResultsEdit"),
  botSource.indexOf("async function handleVod")
);
assert.match(
  resultsEditSource,
  /await upsertResultPost\(match\.id\)/,
  "/resultsedit must update the existing result post"
);
assert.doesNotMatch(
  resultsEditSource,
  /postUpdate|postResultUpdate|queueMatchUpdate|enqueueResultPost/,
  "/resultsedit must never publish or queue a result update notice"
);
assert.doesNotMatch(
  botSource,
  /postResultUpdate|renderResultUpdatePost|# RESULT UPDATE/,
  "result, VOD, and stat edits must not retain public result-update functionality"
);
assert.match(
  botSource,
  /pending_vods[\s\S]*?pending_stats[\s\S]*?scheduleVodQueue\(\)[\s\S]*?scheduleStatsQueue\(\)/,
  "VODs and stats must use persistent paced publication queues"
);
assert.match(
  botSource,
  /webhookKind: "vods"[\s\S]*?allowedMentions: \{ parse: \["everyone", "users"\] \}/,
  "league VOD posts must allow the @everyone notification"
);

assert.match(
  botSource,
  /const ROUND_HEADER_CHANNELS = \[[\s\S]*?"pickems",[\s\S]*?"updates",[\s\S]*?"reminders",[\s\S]*?"results",[\s\S]*?"transactions",[\s\S]*?"reschedules"[\s\S]*?\]/,
  "legacy operational header jobs must remain identifiable for cancellation"
);
const roundHeaderListSource = botSource.slice(
  botSource.indexOf("const ROUND_HEADER_CHANNELS"),
  botSource.indexOf("const RESCHEDULE_PUBLISH_JOB_TYPE")
);
assert.doesNotMatch(
  roundHeaderListSource,
  /customTransactions/,
  "the base operational header list must retain the transactions channel as its routing decision point"
);
const immediateCommencementSource = botSource.slice(
  botSource.indexOf("async function commenceRoundImmediately"),
  botSource.indexOf("async function handleCommence")
);
assert.match(
  immediateCommencementSource,
  /markRoundCommenced\(matches\[0\]\)[\s\S]*?await flushDataStore\(\)[\s\S]*?const immediate = \{ throttleMs: 0 \};[\s\S]*?await retireLegacyRoundPublicationJobs\(matches\[0\]\)[\s\S]*?await commenceRoundMatchupBlock\(matches, loadData\(\), immediate\)[\s\S]*?await upsertRoundHeaders\(matches\[0\], matches, immediate\)/,
  "full rounds must publish the complete operational header set and start the Pick'em workflow"
);
assert.match(
  immediateCommencementSource,
  /upsertRoundHeaders/,
  "commencement must restore operational round headers"
);
const matchupPublicationSource = botSource.slice(
  botSource.indexOf("async function upsertRoundIntroPost"),
  botSource.indexOf("async function upsertResultPost")
);
assert.doesNotMatch(
  matchupPublicationSource,
  /public_post_gap_ms/,
  "#league-matchups blocks must never inherit the shared eight-minute publication gap"
);
assert.match(
  matchupPublicationSource,
  /kind: "round_intro"[\s\S]*?throttleMs: 0[\s\S]*?kind: "matchup"[\s\S]*?throttleMs: 0/,
  "round matchup messages and cards must publish as one immediate operation"
);
const commenceHandlerSource = botSource.slice(
  botSource.indexOf("async function handleCommence"),
  botSource.indexOf("async function handlePreview")
);
assert.match(
  commenceHandlerSource,
  /isSeasonFourQualifierFullRound && \[2, 3\]\.includes\(round\)[\s\S]*?await commenceRoundImmediately\(matches\)/,
  "Qualifier Round III must use immediate full-round publication"
);
assert.match(
  commenceHandlerSource,
  /round === 2 &&[\s\S]*?!transactionOpeningAlreadyPublished/,
  "only Qualifier Round II must close transactions before its opening announcement"
);
const roundHeaderSource = botSource.slice(
  botSource.indexOf("async function upsertRoundHeaders"),
  botSource.indexOf("function roundCommencementRecord")
);
assert.match(
  roundHeaderSource,
  /configuredKind === "transactions"[\s\S]*?transactionsPermanentlyClosed\(\)[\s\S]*?await upsertRoundHeaderPost\(kind, sampleMatch, options\)[\s\S]*?configuredKind === "pickems"[\s\S]*?scheduleRoundPickems\([\s\S]*?configuredKind === "transactions"[\s\S]*?await openTransactionsAfterRoundHeader\(sampleMatch\)/,
  "the Pick'em queue and immediate transaction boundary must follow their respective headers"
);
const pickemScheduleSource = botSource.slice(
  botSource.indexOf("function scheduleRoundPickems"),
  botSource.indexOf("function scheduleReleasedPickems")
);
assert.match(
  pickemScheduleSource,
  /pickemReleaseSchedule\(eligibleMatches, now\)/,
  "M1 must release eight minutes after its header and later Pick'ems must retain eight-minute spacing"
);
const transactionOpenSource = botSource.slice(
  botSource.indexOf("async function openTransactionsAfterRoundHeader"),
  botSource.indexOf("function transactionOpeningAlreadyPublished")
);
assert.match(
  transactionOpenSource,
  /upsertTrackedBotPost\([\s\S]*?TRANSACTIONS_OPEN_MESSAGE_CONTENT[\s\S]*?await flushDataStore\(\)[\s\S]*?transactions_open: true/,
  "the bot-authored opening message must be accepted before transactions become open"
);
assert.match(
  transactionOpenSource,
  /permanentTransactionClosureCommences\(match\)[\s\S]*?TRANSACTIONS_PERMANENTLY_CLOSED_MESSAGE_CONTENT[\s\S]*?transactions_permanently_closed: true[\s\S]*?return false/,
  "Playoff Round III must permanently close transactions after its transaction header"
);
assert.match(
  transactionOpenSource,
  /!transactionsAllowedAfterRoundCommencement\(match\)[\s\S]*?TRANSACTIONS_CLOSED_MESSAGE_CONTENT[\s\S]*?transactions_open: false[\s\S]*?return false/,
  "season conclusion must announce and persist a closed transaction boundary"
);
assert.doesNotMatch(
  transactionOpenSource,
  /setTimeout|PICKEM_POST_GAP_MS|public_post_gap_ms|ensureScheduledJob/,
  "transaction opening must have no delayed job or eight-minute wait"
);
const manualTransactionStatusSource = botSource.slice(
  botSource.indexOf("async function handleTransactionCommand"),
  botSource.indexOf("function currentSeasonMatchIdsForTeam")
);
assert.doesNotMatch(
  manualTransactionStatusSource,
  /Transactions cannot be opened/,
  "playoff transaction availability must be controlled by the global window and permanent team locks"
);
assert.match(
  manualTransactionStatusSource,
  /transactionsPermanentlyClosed\(phaseData\.state\)[\s\S]*?await flushDataStore\(\)[\s\S]*?sendBotChannelMessage\(transactionChannelKind\(\{}, phaseData\.state\),[\s\S]*?transactionStatusAnnouncementContent\(open\)/,
  "permanent closure must block reopening and route later status notices to #custom-transactions"
);
assert.match(
  manualTransactionStatusSource,
  /if \(open && !isPlayoffTransactionPhase\(phaseData\)\) \{[\s\S]*?clearMatchDeadlineRosterLocks[\s\S]*?mutateState\(\(state\) => \(\{[\s\S]*?transactions_open: open,[\s\S]*?transaction_window_team_ids: \[\]/,
  "manual transaction opening must preserve permanent playoff match-deadline locks"
);
const qualifierClosureSource = botSource.slice(
  botSource.indexOf("async function applyQualifierTransactionLockJob"),
  botSource.indexOf("async function processQualifierTransactionLockJobs")
);
assert.doesNotMatch(
  qualifierClosureSource,
  /tryAddMemberRole[\s\S]*?ROSTER_LOCKED_ROLE_ID/,
  "a team transaction deadline must not override spreadsheet-authoritative roster-lock roles"
);
assert.doesNotMatch(
  botSource,
  /ROUND_PUBLICATION_JOB_TYPE|scheduleRoundTwoCommencement|processRoundPublicationJobs/,
  "immediate Round II infrastructure must not be put back into a shared staggered publication queue"
);
assert.match(
  botSource,
  /async function retireLegacyRoundPublicationJobs[\s\S]*?cancelJob\(jobId\)/,
  "an idempotent corrected commencement must retire only obsolete legacy round-publication jobs"
);
const playoffAutoWorkerSource = botSource.slice(
  botSource.indexOf("async function processPlayoffAutoJobs"),
  botSource.indexOf("function isUnknownDiscordResource")
);
assert.doesNotMatch(
  playoffAutoWorkerSource,
  /upsertRoundHeaders|commenceRoundMatches/,
  "round-completion automation must not publish headers or commence matchups"
);
assert.match(
  playoffAutoWorkerSource,
  /config\.channels\.controlPanel[\s\S]*?round:commence:[\s\S]*?control_message_id/,
  "round completion must keep one control-panel commencement message"
);
const roundTwoReleaseSource = botSource.slice(
  botSource.indexOf("async function runSeasonFourPlayoffRoundTwoMatchupRelease"),
  botSource.indexOf("function currentSampleblueTeam")
);
assert.match(
  roundTwoReleaseSource,
  /importSeasonFourPlayoffRound\(2\)[\s\S]*?rebuildRoundMatchupBlock\(matches, \{ throttleMs: 0 \}\)/,
  "the deployment action must read the Round II spreadsheet and rebuild its header and matchups immediately"
);
assert.doesNotMatch(
  roundTwoReleaseSource,
  /upsertRoundHeaders/,
  "the deployment action must not repost headers in the other operational channels"
);
assert.match(
  roundTwoReleaseSource,
  /for \(const match of matches\) \{[\s\S]*?await refreshPickemSchedule\(match\.id\)[\s\S]*?scheduleReleasedPickems\(new Date\(\)\)/,
  "the deployment action must reconcile existing and pending Pick'em schedules"
);

const queueStart = new Date("2026-08-12T04:00:00.000Z");
const releaseSchedule = pickemReleaseSchedule(data.matches.slice(1, 5), queueStart);
assert.deepStrictEqual(
  releaseSchedule.map((entry) => entry.scheduledAt.toISOString()),
  [
    "2026-08-12T04:08:00.000Z",
    "2026-08-12T04:16:00.000Z",
    "2026-08-12T04:24:00.000Z",
    "2026-08-12T04:32:00.000Z"
  ]
);
assert.strictEqual(
  pickemReminderMessage(60),
  "||@everyone||\n\n## Poll closes in **1 hour**!\nVote now!"
);
assert.strictEqual(
  pickemReminderMessage(10),
  "||@everyone||\n\n## Poll closes in **10 minutes**!\nVote now!"
);
assert.deepStrictEqual(
  pickemReminderReply({ message_id: "10000505999481794" }),
  {
    messageReference: "10000505999481794",
    failIfNotExists: true
  },
  "a timed reminder must reply to its tracked native Pick'em poll"
);
assert.throws(
  () => pickemReminderReply({}),
  /tracked Pick'em poll message/,
  "a reminder must not silently post without its linked poll"
);
const reminderMatch = {
  id: "s4-q-r2-m1",
  start_timestamp: Date.parse("2026-08-15T10:00:00.000Z") / 1000
};
assert.deepStrictEqual(
  pickemReminderSchedule(reminderMatch, new Date("2026-08-15T08:00:00.000Z"))
    .map((entry) => [entry.leadMinutes, entry.dueAt.toISOString()]),
  [
    [60, "2026-08-15T09:00:00.000Z"],
    [10, "2026-08-15T09:50:00.000Z"]
  ]
);
assert.strictEqual(
  nativePickemSafetyDeadline(reminderMatch),
  followingThursdayDeadline(reminderMatch.start_timestamp),
  "the native poll safety duration must reach Thursday 9 PM after the match"
);
assert.match(
  botSource,
  /PICKEM_REMINDER_JOB_TYPE = "pickem\.reminder"[\s\S]*?name: "Pick'em reminder worker"/,
  "Pick'em reminders must use their own durable job type and polling worker"
);
assert.match(
  botSource,
  /PICKEM_CLOSE_POLL_MS = 1000;[\s\S]*?PICKEM_CLOSE_RETRY_MS = 1000;/,
  "Pick'em closure checks and transient retries must run once per second"
);
assert.match(
  botSource,
  /async function processPickemPollClosures\(now = new Date\(\)\) \{[\s\S]*?await reconcileDuePickemCloseJobs\(now\);[\s\S]*?claimDueJobs\(/,
  "the close worker must restore a missing or cancelled due job before claiming closures"
);
assert.match(
  botSource,
  /async function reconcileDuePickemCloseJobs[\s\S]*?match\.start_timestamp \* 1000 <= dueAt[\s\S]*?await schedulePickemCloseJob\(match\)/,
  "due-job recovery must only reschedule unclosed polls once their deadline arrives"
);
assert.doesNotMatch(
  pickemScheduleSource,
  /getWebhookCooldown|setWebhookCooldown|PICKEM_COOLDOWN_KEY/,
  "the paced Pick'em queue must not be coupled to unrelated webhook cooldowns"
);

console.log("Round availability and commencement-boundary tests passed.");
