const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/repair-s5-transaction-rosters.js [--apply] (configured Season V transaction message projections)"); process.exit(0); }
require("dotenv").config({ quiet: true, path: process.env.AVL_ENV_FILE || ".env" });
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const { REST, Routes, WebhookClient } = require("discord.js");
const config = require("../src/config");
const { writableEmbed } = require("../src/transaction-team-names");
const { rewriteSeasonFiveRosterEmbeds, isSeasonFiveTransactionMessage } = require("../src/transaction-roster-display");

async function main() {
  const apply = process.argv.includes("--apply");
  const db = new Client({ connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 15000, query_timeout: 15000, options: "-c default_transaction_read_only=on" });
  let documents;
  try {
    await db.connect();
    documents = Object.fromEntries((await db.query("SELECT name, data FROM league_documents WHERE name IN ('season', 'transactions')"))
      .rows.map((row) => [row.name, row.data]));
  } finally { await db.end(); }
  if (documents.season?.id !== "s5") throw new Error("This repair requires Season V to be the active season.");
  const startedAt = Date.parse(documents.season.started_at);
  if (!Number.isFinite(startedAt)) throw new Error("Season V has no valid start date.");
  const messageIds = new Set(documents.transactions.filter((entry) => entry.season_id === "s5")
    .flatMap((entry) => (entry.transaction_log_deliveries || []).map((delivery) => delivery.message_id)).filter(Boolean));
  const channels = [config.channels.transactions, config.channels.customTransactions];
  if (channels.some((id) => !id)) throw new Error("Both transaction channels must be configured.");
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const me = await rest.get(Routes.user("@me"));
  const hooks = new Map((await rest.get(Routes.guildWebhooks(config.discord.guildId)))
    .filter((hook) => hook.token && hook.user?.id === me.id && channels.includes(hook.channel_id))
    .map((hook) => [hook.id, new WebhookClient({ id: hook.id, token: hook.token })]));
  const backupDir = path.join(config.rootDir, "backups", `s5-roster-display-${Date.now()}`);
  if (apply) fs.mkdirSync(backupDir, { recursive: true });
  const report = { apply, scanned: 0, seasonFive: 0, changed: 0, edited: 0, uneditable: [], failures: [], backupDir };
  try {
    for (const channelId of new Set(channels)) {
      let before;
      while (true) {
        const messages = await rest.get(Routes.channelMessages(channelId), {
          query: new URLSearchParams({ limit: "100", ...(before ? { before } : {}) })
        });
        if (!messages.length) break;
        for (const message of messages) {
          report.scanned += 1;
          if (!isSeasonFiveTransactionMessage(message, { messageIds, spreadsheetId: config.googleSheets.season5SpreadsheetId })) continue;
          report.seasonFive += 1;
          const change = rewriteSeasonFiveRosterEmbeds(message.embeds || []);
          if (!change.replacements) continue;
          report.changed += 1;
          const hook = message.webhook_id && hooks.get(message.webhook_id);
          if (!hook && (message.webhook_id || message.author.id !== me.id)) {
            report.uneditable.push({ channelId, messageId: message.id }); continue;
          }
          if (apply) fs.appendFileSync(path.join(backupDir, "messages.jsonl"), JSON.stringify({ channelId, message, proposed: change.embeds }) + "\n");
          if (!apply) continue;
          try {
            const embeds = change.embeds.map(writableEmbed);
            if (hook) await hook.editMessage(message.id, { embeds, allowedMentions: { parse: [] } });
            else await rest.patch(Routes.channelMessage(channelId, message.id), { body: { embeds, allowed_mentions: { parse: [] } } });
            const verified = await rest.get(Routes.channelMessage(channelId, message.id));
            if (rewriteSeasonFiveRosterEmbeds(verified.embeds || []).replacements) throw new Error("Roster denominator did not update.");
            report.edited += 1;
            if (report.edited % 25 === 0) console.log(JSON.stringify({ progress: report.edited, changed: report.changed }));
          } catch (error) { report.failures.push({ channelId, messageId: message.id, error: adminError(error) }); }
        }
        console.log(JSON.stringify({ channelId, scanned: report.scanned, changed: report.changed, edited: report.edited }));
        before = messages.at(-1).id;
        if (Date.parse(messages.at(-1).timestamp) < startedAt) break;
      }
    }
  } finally { for (const hook of hooks.values()) hook.destroy(); }
  if (apply) fs.writeFileSync(path.join(backupDir, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (report.uneditable.length || report.failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(adminError(error)); process.exitCode = 1; });
