const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const acorn = require("acorn");
const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
const declarations = acorn.parse(source, { ecmaVersion: "latest" }).body;
const names = ["reconcileTrackedLeaguePublications", "publicationLinkMatches", "currentPublicationMatch",
  "upsertLeagueVodPost", "upsertLeagueStatsPost"];
const code = declarations.filter(n => n.type === "FunctionDeclaration" && names.includes(n.id.name))
  .map(n => source.slice(n.start, n.end)).join("\n");

async function run() {
  const data = { season: { id: "s5" }, matches: [{ id: "past", season_id: "s2" },
    { id: "current", season_id: "s5" }], results: ["past", "current"].map(match_id => ({
      match_id, vod_url: "https://www.youtube.com/watch?v=nRPibwJue34", stats_url: "https://docs.google.com/spreadsheets/d/abc"
    })) };
  const queued = [], recovered = [];
  let history;
  const context = vm.createContext({ URL, console: { warn() {} }, loadData: () => data, loadState: () => ({}),
    config: { webhooks: { vods: true, stats: true } }, getTrackedPost: () => null,
    getWebhookClient: () => ({ id: "webhook" }), fetchBotChannel: async () => ({ messages: { fetch: async () => {
      if (!history) throw Error("Discord unavailable");
      return history;
    } } }), enqueueLeaguePublication: (...args) => queued.push(args),
    renderLeagueVodPost: () => "vod", renderLeagueStatsPost: () => "stats",
    getResultForMatch: (d,id) => d.results.find(r => r.match_id === id),
    upsertTrackedWebhookPost: async options => options, buildWebhookRecord: options => options,
    createMessageAttachmentSignature: () => "", createMessagePayloadSignature: () => "",
    upsertStatePost: record => recovered.push(record), flushDataStore: async () => {} });
  vm.runInContext(code, context);
  await context.reconcileTrackedLeaguePublications();
  assert.equal(queued.length, 0, "unavailable history must not queue any replacement");
  history = [{ webhookId: "webhook", content: "https://youtu.be/nRPibwJue34" }];
  await context.reconcileTrackedLeaguePublications();
  assert.deepEqual(queued, [["stats", "current", true]]);
  assert.deepEqual(recovered.map(r => [r.kind,r.matchId]), [["vod", "current"]]);
  for (const publish of [context.upsertLeagueVodPost, context.upsertLeagueStatsPost]) {
    assert.equal((await publish("current", { recovery: true })).allowedMentions.parse.length, 0);
    assert((await publish("current")).allowedMentions.parse.includes("everyone"));
  }
  console.log("Startup publication recovery, history lookup and notification tests passed.");
}
run().catch(error => { console.error(error); process.exitCode = 1; });
