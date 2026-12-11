const assert = require("assert/strict");
const { rewriteTransactionEmbeds, writableEmbed, boldTeamName, historicalTransactionRoleNames } = require("../src/transaction-team-names");
const original = { title: "Transaction Successful!", author: { name: "DemoClub13", icon_url: "https://example.com/icon", proxy_icon_url: "proxy" },
  description: "<@123> joined <@&456>", fields: [{ name: "Team", value: "<@&456>", inline: true }],
  footer: { text: "Transaction made by captain" }, timestamp: "2026-07-01T00:00:00Z", color: 123,
  thumbnail: { url: "https://example.com/icon", width: 128 } };
const snapshot = structuredClone(original);
const result = rewriteTransactionEmbeds([original], new Map([["456", "Reused slot name"]]));
assert.equal(result.replacements, 2);
assert.equal(result.embeds[0].fields[0].value, "**DemoClub13**");
assert.equal(result.embeds[0].description, "<@123> joined DemoClub13");
assert.deepEqual(original, snapshot);
assert.equal(result.embeds[0].timestamp, snapshot.timestamp);
assert.deepEqual(result.embeds[0].footer, snapshot.footer);
assert.equal(rewriteTransactionEmbeds(result.embeds).replacements, 0);
assert.deepEqual(rewriteTransactionEmbeds([{ description: "<@&789>" }]).unresolved, ["789"]);
assert.equal(writableEmbed(result.embeds[0]).author.proxy_icon_url, undefined);
assert.equal(writableEmbed(result.embeds[0]).thumbnail.width, undefined);
assert.equal(boldTeamName("A*B"), "**A\\*B**");
assert.equal(rewriteTransactionEmbeds([original], new Map([["456", "Season V team"]]), {
  preserveRoleIds: new Set(["456"])
}).embeds[0].description, "<@123> joined DemoClub13", "descriptions use historical plain team names");
console.log("Historical transaction team-name replacement tests passed.");

const history = { teams: [{ id: "t", name: "New name", discord_role_id: "456", status: "active" }], seasonTeams: [], transactions: [
  { team_id: "t", season_id: "s5", type: "team_update", previous_name: "Old name", next_name: "New name", created_at: "2026-10-11T02:00:00Z" }
] };
const transaction = { season_id: "s5", created_at: "2026-10-11T01:00:00Z" };
const rolesToFreeze = historicalTransactionRoleNames(history, transaction, {});
assert.equal(rolesToFreeze.get("456"), "Old name");
assert.equal(historicalTransactionRoleNames(history, transaction, { requested_at: "2026-10-11T03:00:00Z" }).size, 0,
  "new transactions after a rename keep the live team role");
history.teams[0].status = "former";
assert.equal(historicalTransactionRoleNames(history, transaction, { requested_at: "2026-10-11T03:00:00Z" }).get("456"), "New name");
assert.equal(historicalTransactionRoleNames(history, { ...transaction, season_id: "s4" }, {}).size, 0);
const filtered = rewriteTransactionEmbeds([{ author: { name: "Other team" },
  description: "<@&456> to <@&789>", fields: [{ name: "Team", value: "<@&789>" }] }], rolesToFreeze, { onlyRoleIds: new Set(["456"]) });
assert.equal(filtered.embeds[0].description, "Old name to <@&789>");
assert.equal(filtered.embeds[0].fields[0].value, "<@&789>");

(async () => {
  const fs = require("fs"), vm = require("vm"), acorn = require("acorn");
  const { createTransactionGate } = require("../src/transaction-gate");
  const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
  const handler = acorn.parse(source, { ecmaVersion: "latest" }).body.find((node) => node.id?.name === "reconcileHistoricalTransactionNames");
  const delivery = { id: "log", status: "delivered", channel_id: "channel", message_id: "message", rendered_payload: { embeds: [original] } };
  const record = { ...transaction, id: "transaction", transaction_log_deliveries: [delivery] };
  const data = { ...history, transactions: [record, ...history.transactions] };
  const gate = createTransactionGate();
  let edits = 0, failures = 0, fail = true;
  const message = { id: "message", author: { id: "bot" }, embeds: [{ toJSON: () => original }],
    edit: async (payload) => {
      if (fail) throw new Error("Transient Discord failure");
      edits++;
      assert.equal(payload.embeds[0].fields[0].value, "**DemoClub13**");
      assert.equal(payload.allowedMentions.parse.length, 0);
    }
  };
  const context = vm.createContext({ transactionGate: gate, loadData: () => data,
    historicalTransactionRoleNames, rewriteTransactionEmbeds, writableEmbed,
    activeClient: { user: { id: "bot" }, channels: { fetch: async () => ({ messages: { fetch: async () => message } }) } },
    updateTransactionLogDelivery: (_id, _deliveryId, fields) => Object.assign(delivery, fields),
    flushDataStore: async () => {}, console: { error: () => failures++ } });
  vm.runInContext(source.slice(handler.start, handler.end), context);
  await context.reconcileHistoricalTransactionNames();
  assert.equal(failures, 1);
  assert.equal(delivery.rendered_payload.embeds[0].fields[0].value, "<@&456>", "failed edits remain retryable");
  fail = false;
  await context.reconcileHistoricalTransactionNames();
  assert.equal(edits, 1);
  assert.equal(delivery.rendered_payload.embeds[0].fields[0].value, "**DemoClub13**");
  await context.reconcileHistoricalTransactionNames();
  assert.equal(edits, 1, "completed repairs are idempotent");
  const lease = gate.tryAcquire(); assert(lease, "reconciliation releases the transaction gate"); lease.release();
})().catch((error) => { console.error(error); process.exitCode = 1; });
