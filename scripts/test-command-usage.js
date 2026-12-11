const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { commandEvent, recordCommandUsage } = require("../src/command-usage");

async function main() {
  const event = commandEvent({ id: "123", user: { id: "456" }, guildId: "789", channelId: "012",
    createdTimestamp: Date.parse("2026-10-09T03:00:00Z"), commandName: "roster", options: { data: [
      { type: 2, name: "manage", options: [{ type: 1, name: "add", options: [{ type: 3, name: "private", value: "do not store" }] }] }
    ] } });
  assert.equal(event.command, "roster manage add");
  assert.equal(event.sentAt, "2026-10-09T03:00:00.000Z");
  assert.equal(event.userId, "456");
  assert(!JSON.stringify(event).includes("do not store"));
  let statement; let parameters;
  await recordCommandUsage(event, async (sql, params) => { statement = sql; parameters = params; });
  assert(statement.includes("ON CONFLICT (discord_event_id) DO NOTHING RETURNING"));
  assert(statement.includes("CROSS JOIN LATERAL"));
  assert(statement.includes("league_command_counts.usage_count + 1"));
  assert.deepEqual(parameters, ["123", "slash", "roster manage add", "456", "789", "012", event.sentAt]);
  await assert.rejects(() => recordCommandUsage({}), /Incomplete/);
  await assert.rejects(() => recordCommandUsage(event, async () => { throw new Error("database offline"); }), /database offline/);
  const bot = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
  const dispatch = bot.slice(bot.indexOf('client.on("interactionCreate"'));
  assert(dispatch.indexOf("recordCommandUsage") > dispatch.indexOf("await handleInteraction"), "Access checks and command handling precede usage recording");
  assert(bot.includes('commandEvent(message, "message")'), "Track the ring check text command");
  console.log("Command usage capture and atomic counter tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
