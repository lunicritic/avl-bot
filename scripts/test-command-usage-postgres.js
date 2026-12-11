// Explicit integration check; temp tables keep production command history untouched.
require("dotenv").config({ quiet: true });
const assert = require("assert");
const { Client } = require("pg");
const { ensureSchema, closePool } = require("../src/database");
const { recordCommandUsage } = require("../src/command-usage");

async function main() {
  await ensureSchema();
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("BEGIN");
    await client.query("CREATE TEMP TABLE league_command_usage (LIKE public.league_command_usage INCLUDING ALL) ON COMMIT DROP");
    await client.query("CREATE TEMP TABLE league_command_counts (LIKE public.league_command_counts INCLUDING ALL) ON COMMIT DROP");
    const execute = (sql, params) => client.query(sql, params);
    const event = { id: "test-1", kind: "slash", command: "roster add", userId: "user-a", guildId: "guild-a", channelId: "channel-a", sentAt: "2026-10-09T03:00:00Z" };
    await recordCommandUsage(event, execute);
    await recordCommandUsage(event, execute);
    await recordCommandUsage({ ...event, id: "test-2", userId: "user-b" }, execute);
    await recordCommandUsage({ ...event, id: "test-3", command: "claim" }, execute);
    const events = await client.query("SELECT * FROM league_command_usage ORDER BY discord_event_id");
    assert.equal(events.rows.length, 3);
    assert.equal(events.rows[0].sent_at.toISOString(), "2026-10-09T03:00:00.000Z");
    const counts = (await client.query("SELECT * FROM league_command_counts")).rows;
    const count = (user, command) => Number(counts.find((row) => row.user_id === user && row.command_name === command)?.usage_count);
    assert.equal(count("", ""), 3);
    assert.equal(count("", "roster add"), 2);
    assert.equal(count("user-a", ""), 2);
    assert.equal(count("user-a", "roster add"), 1);
    console.log("PostgreSQL event deduplication and all four counter scopes passed (temporary tables only).");
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; }).finally(() => closePool());
