const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const {
  activeResultBuilders, resultBuilderForMatch, resultBuilderSchedule
} = require("../src/result-builder");
const {
  ensureScheduledJob, upsertScheduledJob, claimDueJobs, retryJobAfter
} = require("../src/job-store");
const {
  matchCommandDescriptions, teamColourThumbnailOptions
} = require("../src/bot");

const source = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
function functionSource(start, end) {
  return source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
}

async function main() {
  const match = {
    id: "workflow-test", reference_id: "S5 R1 M1", season_id: "s5",
    status: "scheduled", start_timestamp: Math.floor(Date.now() / 1000) - 60,
    team_a_id: "a", team_b_id: "b"
  };
  let builder;
  const data = { season: { id: "s5" }, matches: [match], state: {} };
  const messages = [];
  let scoreAttempts = 0;
  let failScore = false;
  const context = vm.createContext({
    Date, Number, Boolean, Error, config: { discord: { guildId: "guild" } },
    RESULT_BUILDER_COLORS: { success: 1, warning: 2 },
    loadData: () => data, loadState: () => data.state,
    resultBuilderForMatch: () => builder,
    getResultForMatch: () => null,
    resultBuilderOfficialsChannelId: () => "officials",
    startResultBuilder: async () => { throw new Error("Unexpected startup"); },
    updateResultBuilder: (_id, fields) => (builder = { ...builder, ...fields }),
    resultBuilderEmbed: (title, description) => ({ title, description }),
    sendResultBuilderMessage: async (_id, embed, _components, options) => {
      const message = { id: String(messages.length + 1), embed, options };
      messages.push(message);
      if (options?.trackAsLastMessage !== false) builder.last_message_id = message.id;
      return message;
    },
    flushDataStore: async () => {},
    postScorePrompt: async () => {
      scoreAttempts += 1;
      if (failScore) { failScore = false; throw new Error("Discord temporarily unavailable"); }
      builder.score_prompt_message_id = "score";
    }
  });
  vm.runInContext(functionSource("async function commenceReadyResultBuilder(", "function resultBuilderRosterFields("), context);

  builder = { status: "awaiting_recorder_lighting_checks", last_message_id: "lighting", match_link: "server" };
  await context.commenceResultBuilder(match.id);
  assert.strictEqual(builder.status, "awaiting_recorder_lighting_checks");
  assert.strictEqual(builder.last_message_id, "lighting");
  assert.ok(builder.scheduled_start_reached_at);
  assert.strictEqual(scoreAttempts, 0);
  assert.match(messages[0].embed.description, /Return to the current setup step/);
  assert.match(messages[0].embed.description, /guild\/officials\/lighting/);
  await context.commenceResultBuilder(match.id);
  assert.strictEqual(messages.length, 1, "Pending setup must not spam notices on every retry");

  builder.status = "ready";
  builder.setup_confirmed_at = new Date().toISOString();
  await context.commenceReadyResultBuilder(match);
  assert.strictEqual(builder.status, "awaiting_score");
  assert.ok(builder.match_commenced_at);
  assert.strictEqual(scoreAttempts, 1);
  await context.commenceResultBuilder(match.id);
  assert.strictEqual(scoreAttempts, 1, "A completed commencement is idempotent");

  builder = { status: "ready", match_link: "server", setup_confirmed_at: "confirmed" };
  const beforeFailure = messages.length;
  failScore = true;
  await assert.rejects(context.commenceResultBuilder(match.id), /temporarily unavailable/);
  assert.ok(builder.match_commenced_message_id);
  assert.ok(!builder.match_commenced_at);
  await context.commenceResultBuilder(match.id);
  assert.ok(builder.match_commenced_at);
  assert.strictEqual(messages.length - beforeFailure, 2, "Retrying score creation must reuse both notices");

  builder = { status: "awaiting_link", setup_confirmed_at: "confirmed" };
  await context.commenceResultBuilder(match.id);
  assert.ok(!builder.match_commenced_at, "An OCE link is still required for play");
  builder.match_link = "server";
  await context.commenceReadyResultBuilder(match);
  assert.ok(builder.match_commenced_at, "A late link must open scoring immediately");

  builder = { status: "ready", setup_confirmed_at: "confirmed", match_link: "server" };
  match.start_timestamp = Math.floor(Date.now() / 1000) + 600;
  await context.commenceReadyResultBuilder(match);
  assert.ok(!builder.match_commenced_at, "Setup must not commence an early match");
  await context.commenceResultBuilder(match.id);
  assert.ok(!builder.scheduled_start_reached_at);

  // Exercise reconciliation against the real memory job store to catch the
  // retry deadline being replaced by the original schedule every polling tick.
  match.start_timestamp = Math.floor(Date.now() / 1000) - 60;
  data.state.result_builders = [];
  Object.assign(context, {
    activeResultBuilders, resultBuilderSchedule, ensureScheduledJob, upsertScheduledJob,
    hasManagedPanelAccess: require("../src/result-builder-access").hasManagedPanelAccess, resultBuilderReconcileRetryAfter: new Map(),
    resultBuilderOfficials: () => ({ main_referee: "ref" }),
    isAllStarsMatch: () => false, isByeMatch: () => false,
    resetResultBuilderForScheduleChange: async () => {}
  });
  vm.runInContext(functionSource("async function reconcileResultBuilderJobs(", "async function processResultBuilderJob("), context);
  await context.reconcileResultBuilderJobs();
  const [job] = await claimDueJobs("result-builder.commence", { now: new Date(), limit: 10 });
  assert.ok(job);
  await retryJobAfter(job.id, job.claimToken, "Waiting for setup", 60000);
  await context.reconcileResultBuilderJobs();
  assert.strictEqual((await claimDueJobs("result-builder.commence", { now: new Date(), limit: 10 })).length, 0);
  match.start_timestamp = Math.floor(Date.now() / 1000) - 30;
  await context.reconcileResultBuilderJobs();
  const [rescheduled] = await claimDueJobs("result-builder.commence", { now: new Date(), limit: 10 });
  assert.strictEqual(rescheduled.payload.scheduled_start_timestamp, match.start_timestamp);

  // One inaccessible match may keep its own slot quarantined. The following
  // match must still finish recovery and receive its scheduled jobs this pass.
  const blocked = { ...match, id: "unavailable" };
  data.matches.push(blocked);
  data.state.result_builders = [
    { match_id: blocked.id, panel_cleanup_pending: true },
    { match_id: "old-panel", panel_cleanup_pending: true }
  ];
  const cleanup = [], scheduled = [], issues = [];
  Object.assign(context, {
    currentPublicationMatch: (snapshot, id) => snapshot.matches.find(item => item.id === id),
    cleanupResultBuilderPermissions: async id => {
      cleanup.push(id);
      if (id === blocked.id) throw Error("Discord unavailable");
    },
    console: { warn: (...args) => issues.push(args) },
    ensureScheduledJob: async entry => { scheduled.push(entry); return entry; }
  });
  await context.reconcileResultBuilderJobs();
  assert.deepStrictEqual(cleanup, [blocked.id, "old-panel"]);
  assert.strictEqual(issues.length, 1);
  assert.ok(data.state.result_builders[0].panel_cleanup_pending);
  assert.ok(scheduled.length > 0 && scheduled.every(entry => entry.payload.match_id === match.id));

  await context.reconcileResultBuilderJobs();
  assert.equal(cleanup.filter(id => id === blocked.id).length, 1, 'an inaccessible room backs off between gateway attempts');
  const stale = { match_id: match.id, status: 'awaiting_score', panel_official_reconcile_pending: false };
  data.state.result_builders = [stale];
  const reconciled = [];
  let drift = true;
  context.resultBuilderAudiencePlan = () => ({ changed: drift });
  context.reconcileResultBuilderOfficials = async id => { reconciled.push(id); drift = false; };
  await context.reconcileResultBuilderJobs();
  await context.reconcileResultBuilderJobs();
  assert.deepStrictEqual(reconciled, [match.id], 'startup finds stale assignments without a pending flag and skips steady-state gateway work');
  stale.status = 'completed';
  stale.completed_at = new Date(Date.now() - 600_000).toISOString();
  context.RESULT_BUILDER_HIDE_DELAY_MS = 300_000;
  await context.reconcileResultBuilderJobs();
  assert(cleanup.includes(match.id), 'a missed completion-hide job still revokes access');

  for (const hex of ["#A61B1B", "#09C9CF"]) {
    const options = teamColourThumbnailOptions({ name: "Team", hex_color: hex });
    assert.strictEqual(options.thumbnail, `attachment://${options.files[0].name}`);
    assert.ok(options.files[0].attachment.length > 0);
  }
  const longRoster = "run unff all && " + Array.from({ length: 70 }, (_, i) =>
    `team Player${i} "A Long Team Name That Exercises The Discord Embed Limit"`).join(" && ");
  const commandBlocks = matchCommandDescriptions([longRoster]);
  assert.ok(commandBlocks.length > 1);
  assert.ok(commandBlocks.every((block) => block.length < 4096 && block.startsWith("```\nrun ")));
  assert.strictEqual((commandBlocks.join("\n").match(/team Player\d+/g) || []).length, 70);
  assert.doesNotMatch(source, /autohotkey\.com|Ctrl\+K|Download the attached replacement macro/);
  const linkRelease = functionSource("async function releaseResultBuilderMatchLink(", "async function updateReleasedMatchLink(");
  assert.strictEqual((linkRelease.match(/trackAsLastMessage: false/g) || []).length, 2);
  console.log("Officials workflow commencement, retry, and thumbnail tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
