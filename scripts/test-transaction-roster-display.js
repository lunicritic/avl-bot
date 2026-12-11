const assert = require("assert/strict");
const fs = require("fs");
const vm = require("vm");
const acorn = require("acorn");
const { rewriteSeasonFiveRosterEmbeds, isSeasonFiveTransactionMessage } = require("../src/transaction-roster-display");

const original = [{ title: "Transaction Successful!", description: "Player joined a team.", timestamp: "2026-10-11T00:00:00Z",
  footer: { text: "Transaction made by Captain" }, fields: [
    { name: "Username", value: "player13/13" }, { name: "Roster", value: "6/13", inline: true },
    { name: "Other", value: "13/13" }
  ] }];
const snapshot = structuredClone(original);
const result = rewriteSeasonFiveRosterEmbeds(original);
assert.equal(result.replacements, 1);
assert.equal(result.embeds[0].fields[1].value, "6/12");
assert.equal(result.embeds[0].fields[0].value, "player13/13");
assert.equal(result.embeds[0].fields[2].value, "13/13");
assert.equal(result.embeds[0].timestamp, original[0].timestamp);
assert.deepEqual(result.embeds[0].footer, original[0].footer);
assert.deepEqual(original, snapshot);
assert.equal(rewriteSeasonFiveRosterEmbeds(result.embeds).replacements, 0);
const scope = { messageIds: new Set(["known"]), spreadsheetId: "s5-sheet" };
assert.ok(isSeasonFiveTransactionMessage({ id: "known", embeds: [] }, scope));
assert.ok(isSeasonFiveTransactionMessage({ id: "legacy", embeds: [{ description: "https://docs.google.com/spreadsheets/d/s5-sheet/edit" }] }, scope));
assert.equal(isSeasonFiveTransactionMessage({ id: "s4", embeds: [{ description: "https://docs.google.com/spreadsheets/d/s4-sheet/edit" }] }, scope), false);

const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
const handler = acorn.parse(source, { ecmaVersion: "latest" }).body.find((entry) => entry.id?.name === "transactionEmbedPayload");
const context = vm.createContext({ transactionPrimaryTeam: () => null, transactionPerson: () => null,
  transactionDescription: () => "Description", transactionRobloxProfileLine: () => null,
  transactionSpreadsheetLine: () => "Sheet", MAX_ROSTER_SIZE: 13, teamIconUrl: () => null,
  isHttpUrl: () => false, parseHexColorInt: () => 0, seasonDisplayName: () => "AVL", allowedMentions: () => ({ parse: [] }) });
vm.runInContext(source.slice(handler.start, handler.end), context);
const render = (currentSeason, transactionSeason) => context.transactionEmbedPayload({ season: { id: currentSeason } },
  { type: "sign", season_id: transactionSeason, roster_count: 6 }).embeds[0].fields.find((field) => field.name === "Roster").value;
assert.equal(render("s5", "s5"), "6/12");
assert.equal(render("s5", undefined), "6/12");
assert.equal(render("s5", "s4"), "6/13", "historical Season IV output keeps its original limit");
assert.equal(render("s4", "s4"), "6/13");
console.log("Season V transaction roster display tests passed.");
