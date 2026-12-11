const assert = require("assert/strict");
const { teamsLayoutPlan } = require("../src/season-five-teams-layout");
const { teamRoleOrderPlan } = require("../src/season-five-role-order");
const { nameReviewPayload } = require("../src/season-five-name-review");
const { transactionPromptPayload, transactionWindowExpiry } = require("../src/transaction-prompt-presentation");
const { TRANSACTION_HELP, reconcileTransactionHelper } = require("../src/transaction-helper");
const { historicalEmojiIds, cleanupTeamEmojis } = require("../src/season-five-branding");
const { COUNTRY_FLAG_OPTIONS } = require("../src/country-flag-options");
const { flagFileForRole } = require("../src/country-flags");
const { transactionTeamReference, rewriteTransactionEmbeds } = require("../src/transaction-team-names");
const { createCommands, transactionRequestExpired, sampleblueMessageRepairPayload } = require("../src/bot");
const fs = require("fs"), vm = require("vm"), acorn = require("acorn");

async function testWorkflowHandlers() {
  const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
  const names = new Set(["handleSnakeTransferButton", "updatePublicTransactionPrompt", "expireWindowTransactionRequests", "fetchRobloxIdentity", "updatePersonWithRobloxIdentity"]);
  const functions = acorn.parse(source, { ecmaVersion: "latest" }).body.filter((node) => node.type === "FunctionDeclaration" && names.has(node.id.name));
  const pending = { id: "request", type: "transfer", season_id: "s5", status: "pending_acceptance", person_id: "player", target_user_id: "target", from_team_id: "from", to_team_id: "to", expires_on_transaction_close: true };
  const data = { transactions: [pending], people: [{ id: "player", discord_id: "target" }], teams: [{ id: "from", name: "From" }, { id: "to", name: "To" }] };
  const blocks = [], logs = [], expiries = [], promptUpdates = [];
  const context = vm.createContext({ console, loadData: () => data, currentSeasonId: () => "s5",
    getTeamById: (_data, id) => data.teams.find((team) => team.id === id), MessageFlags: { Ephemeral: 64 },
    updateTransaction: (id, fields) => Object.assign(data.transactions.find((entry) => entry.id === id), fields),
    teamBlockPermissionError: () => null, upsertTeamIgnore: (...args) => blocks.push(args),
    queueTransactionLog: async (transaction, options) => logs.push({ transaction, options }), mentionUser: (id) => `<@${id}>`,
    updateConfirmationAfterCommit: async (_interaction, payload) => promptUpdates.push(payload),
    flushDataStore: async () => {}, scheduleTransactionExpiryJob: async (transaction) => expiries.push(transaction.id),
    getRobloxUserInfo: async () => ({ id: 123, name: "renamed", displayName: "Player" }),
    getRobloxAvatarBustUrl: async () => { throw new Error("Thumbnail temporarily unavailable"); },
    updatePerson: (id, fields) => ({ id, ...fields }) });
  vm.runInContext(functions.map((node) => source.slice(node.start, node.end)).join("\n"), context);
  const interaction = (id) => ({ user: { id }, customId: "snake_transfer:block:request", reply: async () => {}, update: async () => {} });
  await context.handleSnakeTransferButton(interaction("outsider"));
  assert.equal(blocks.length, 0, "an unrelated user cannot block a team for the target");
  assert.equal(pending.status, "pending_acceptance");
  await context.handleSnakeTransferButton(interaction("target"));
  assert.equal(blocks.length, 1); assert.equal(pending.status, "denied"); assert(pending.blocked);
  assert(logs[0].options.custom); assert.equal(logs[0].options.title, "Snake Transaction Blocked");
  assert.equal(promptUpdates[0].content, null);
  assert.match(promptUpdates[0].embeds[0].description, /has blocked To and stays in From/);
  pending.status = "pending_acceptance";
  data.transactions.push({ ...pending, id: "unrelated", from_team_id: "other", to_team_id: "elsewhere" });
  await context.expireWindowTransactionRequests(["to"]);
  assert.equal(pending.status, "expired"); assert(pending.expired_by_window_close);
  assert.equal(data.transactions[1].status, "pending_acceptance"); assert.deepEqual(expiries, ["request"]);
  const refreshed = await context.updatePersonWithRobloxIdentity({ id: "player" }, "123");
  assert.equal(refreshed.roblox_username, "renamed", "thumbnail failures must not discard a successful identity refresh");
}

async function main() {
  await testWorkflowHandlers();
  const snakeCommand = createCommands().find((command) => command.name === "avlsnake").toJSON();
  assert(snakeCommand.options.find((option) => option.name === "player" && option.required));
  assert.equal(transactionRequestExpired({ expires_on_transaction_close: true, expires_at: null }), false);
  assert.equal(transactionRequestExpired({ expires_on_transaction_close: true, expired_by_window_close: true }), true);
  const repaired = sampleblueMessageRepairPayload({ content: "Round 4", embeds: [{ description: ":sampleblue: versus Team", fields: [{ name: "Team", value: "<:sampleblue:123>" }] }] }, "<:sampleblue:456>");
  assert.equal(repaired.embeds[0].description, "<:sampleblue:456> versus Team");
  assert.equal(repaired.embeds[0].fields[0].value, "<:sampleblue:456>");
  assert.equal(repaired.content, undefined, "retain unrelated content");
  assert.equal(sampleblueMessageRepairPayload(repaired, "<:sampleblue:456>"), null);
  const rows = new Map([7, 5, 6, 8].map((slot, index) => [slot, { row: 34, col: 3 + index * 12 }]));
  const six = teamsLayoutPlan(rows, 123, 6);
  assert.equal(six.requests.length, 0);
  const seven = teamsLayoutPlan(rows, 123, 7);
  assert.equal(seven.rows.get(5).col, 3);
  assert.equal(seven.rows.get(6).col, 15);
  assert.equal(seven.rows.get(7).col, 27);
  assert.equal(seven.rows.get(8).col, 39);
  assert.equal(seven.requests.filter((r) => r.copyPaste).length, 4);
  assert.equal(seven.requests.at(-1).deleteSheet.sheetId, 2147483000);
  assert.equal(teamsLayoutPlan(seven.rows, 123, 8).requests.length, 0);
  assert.equal(teamsLayoutPlan(seven.rows, 123, 8).styleRequests.length, 0, "ordinary refresh preserves occupied block formatting");
  assert.equal(seven.styleRequests.length, 2, "only slots 7/8 change palette");
  assert.deepEqual(teamsLayoutPlan(seven.rows, 123, 6).rows, rows);
  // Simulate cyclic block copies: each entire block keeps its own roster and merges.
  let cells = new Map([["123:3", "team7"], ["123:15", "team5"], ["123:27", "team6"], ["123:39", "team8"]]);
  for (const request of seven.requests) if (request.copyPaste) {
    const { source, destination } = request.copyPaste;
    cells.set(`${destination.sheetId}:${destination.startColumnIndex + 1}`, cells.get(`${source.sheetId}:${source.startColumnIndex + 1}`));
  }
  assert.deepEqual([3, 15, 27, 39].map((col) => cells.get(`123:${col}`)), ["team5", "team6", "team7", "team8"]);
  const team = { id: "t", name: "CEDAR", discord_role_id: "200", hex_color: "#FFE600", status: "active" };
  const data = { season: { id: "s5" }, teams: [team, { id: "i", discord_role_id: "100", name: "Maple" }], seasonTeams: [
    { season_id: "s5", team_id: "t", registration_status: "enrolled", teams_slot_number: 1, slot_number: 2, status: "active" },
    { season_id: "s5", team_id: "i", registration_status: "enrolled", teams_slot_number: 2, slot_number: 1, status: "active" }
  ], matches: [] };
  assert.deepEqual(teamRoleOrderPlan(data, new Map([["200", { id: "200", position: 10 }], ["100", { id: "100", position: 11 }]]), { position: 12 }),
    [{ role: "200", position: 11 }, { role: "100", position: 10 }]);
  assert.equal(transactionTeamReference(team, "s5", { bold: false }), "CEDAR");
  assert.equal(transactionTeamReference(team, "s5"), "<@&200>");
  const rewritten = rewriteTransactionEmbeds([{ author: { name: "CEDAR" }, description: "Joined <@&200>", fields: [{ name: "Team", value: "<@&200>" }] }], new Map([["200", "CEDAR"]]), { preserveRoleIds: new Set(["200"]) });
  assert.equal(rewritten.embeds[0].description, "Joined CEDAR"); assert.equal(rewritten.embeds[0].fields[0].value, "<@&200>");
  const review = nameReviewPayload({ team, seasonTeam: { slot_number: 2 }, captainId: "123", moderatorRoleId: "456", review: {
    id: "r", name: "CEDAR", status: "validate", reviewed_by: "mod", reviewed_by_display: "Moderator", reviewed_at: "2026-10-22T00:00:00Z"
  }, iconUrl: "https://example.com/icon.png" });
  assert.equal(review.embeds[0].color, 0xFFE600); assert.equal(review.embeds[0].footer.text, "Approved by Moderator");
  assert(review.components[0].components.every((button) => button.disabled)); assert.deepEqual(review.allowedMentions.parse, []);
  const transaction = { type: "transfer", target_user_id: "123", requested_by_user_id: "456", from_team_id: "i", to_team_id: "t", expires_on_transaction_close: true };
  const prompt = transactionPromptPayload(data, transaction);
  assert.equal(prompt.content, "<@123>"); assert.equal(prompt.embeds[0].title, "Snake?");
  assert.match(prompt.embeds[0].description, /Leave Maple and join CEDAR/);
  assert.match(prompt.embeds[0].description, /time not yet scheduled/);
  assert.equal(transactionWindowExpiry(data, {}, ["t"]), null);
  const now = Date.now(); data.matches.push({ id: "m", season_id: "s5", stage_type: "qualifiers", status: "scheduled", start_timestamp: Math.floor(now / 1000) + 7200, team_a_id: "t", team_b_id: "i" });
  assert.equal(Date.parse(transactionWindowExpiry(data, {}, ["t"], now)), (data.matches[0].start_timestamp - 3600) * 1000);
  assert.equal(COUNTRY_FLAG_OPTIONS.length, 50); assert.equal(COUNTRY_FLAG_OPTIONS.at(-1).emoji, "🌐");
  assert(COUNTRY_FLAG_OPTIONS.every((option) => flagFileForRole(option.emoji)));
  let messages = new Map(), sends = 0, deletes = 0;
  const channel = { id: "c", messages: { fetch: async (arg) => typeof arg === "string" ? messages.get(arg) : messages } };
  const webhook = { id: "hook", send: async () => { sends++; const message = { id: "102", webhookId: "hook", content: TRANSACTION_HELP }; messages.set(message.id, message); return message; },
    deleteMessage: async (id) => { deletes++; messages.delete(id); } };
  messages.set("90", { id: "90", webhookId: "hook", content: TRANSACTION_HELP });
  messages.set("91", { id: "91", webhookId: "another-hook", content: TRANSACTION_HELP });
  await reconcileTransactionHelper({ channel, webhook, latestTransactionId: "101" });
  assert.equal(sends, 1); assert.equal(deletes, 1); assert(messages.has("91"));
  // Discord accepted the send, then the process died before persisting its ID.
  await reconcileTransactionHelper({ channel, webhook, latestTransactionId: "101" }); assert.equal(sends, 1);
  const history = { teams: [], matches: [{ status: "completed", team_branding: { team_a: { emoji: "<:old:42>" } } }] };
  assert(historicalEmojiIds(history).has("42"));
  const removed = [];
  await cleanupTeamEmojis({ team: { status: "former", application_emoji_id: "42", retired_emoji_ids: ["43"] }, data: history,
    guild: { emojis: { fetch: async (id) => ({ delete: async () => removed.push(id) }) } }, save: async () => {} });
  assert.deepEqual(removed, ["43"]);
  console.log("S5 layout reversal, role slots, review panels, consent prompts, helper recovery, flags and emoji history tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
