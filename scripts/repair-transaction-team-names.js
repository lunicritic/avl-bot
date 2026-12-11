const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/repair-transaction-team-names.js [--apply] (stored league documents and configured transaction channels)"); process.exit(0); }
require("dotenv").config({ quiet: true });
const fs = require("fs");
const os = require("os");
const path = require("path");
const { REST, Routes, WebhookClient } = require("discord.js");
const config = require("../src/config");
const { initDataStore, loadData } = require("../src/data");
const { closePool } = require("../src/database");
const { rewriteTransactionEmbeds, writableEmbed } = require("../src/transaction-team-names");

async function main() {
  const apply = process.argv.includes("--apply");
  await initDataStore({ ensureSchema: false });
  const data = loadData();
  const seasonFiveTeams = new Set(data.seasonTeams.filter((team) => team.season_id === data.season.id && team.status === "active").map((team) => team.team_id));
  const preserveRoleIds = new Set(data.teams.filter((team) => seasonFiveTeams.has(team.id)).map((team) => team.discord_role_id));
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const me = await rest.get(Routes.user("@me"));
  const roles = await rest.get(Routes.guildRoles(config.discord.guildId));
  const roleNames = new Map();
  for (const team of data.teams) {
    const sameRole = data.teams.filter((entry) => entry.discord_role_id === team.discord_role_id);
    if (team.discord_role_id && new Set(sameRole.map((entry) => entry.name)).size === 1) roleNames.set(team.discord_role_id, team.name);
  }
  // Historical author names still override this fallback for reused team slots.
  for (const role of roles) if (data.teams.some((team) => team.discord_role_id === role.id)) roleNames.set(role.id, role.name.replace(/ \(TEMP\)$/, ""));
  const hooks = new Map();
  for (const kind of ["transactions", "customTransactions"]) {
    if (config.webhooks[kind]) { const hook = new WebhookClient({ url: config.webhooks[kind] }); hooks.set(hook.id, hook); }
  }
  // Older transaction messages can belong to an earlier webhook in the same channel.
  for (const hook of await rest.get(Routes.guildWebhooks(config.discord.guildId))) {
    if (hook.token && hook.user?.id === me.id && !hooks.has(hook.id)) hooks.set(hook.id, new WebhookClient({ id: hook.id, token: hook.token }));
  }
  const backupDir = apply ? fs.mkdtempSync(path.join(os.tmpdir(), "league-transaction-names-")) : null;
  const report = { apply, scanned: 0, changed: 0, edited: 0, replacements: 0, unresolved: [], uneditable: [], failures: [], backupDir };
  for (const channelId of new Set([config.channels.transactions, config.channels.customTransactions].filter(Boolean))) {
    let before;
    do {
      const query = new URLSearchParams({ limit: "100", ...(before ? { before } : {}) });
      const messages = await rest.get(Routes.channelMessages(channelId), { query });
      if (!messages.length) break;
      for (const message of messages) {
        report.scanned += 1;
        const change = rewriteTransactionEmbeds(message.embeds || [], roleNames, { preserveRoleIds });
        if (change.unresolved.length) report.unresolved.push({ channelId, id: message.id, roles: change.unresolved, embeds: message.embeds });
        if (!change.replacements) continue;
        report.changed += 1;
        report.replacements += change.replacements;
        const hook = message.webhook_id && hooks.get(message.webhook_id);
        if (!hook && (message.webhook_id || message.author.id !== me.id)) {
          report.uneditable.push({ channelId, id: message.id, webhookId: message.webhook_id || null }); continue;
        }
        if (apply) fs.appendFileSync(path.join(backupDir, "messages.jsonl"), JSON.stringify({ channelId, message, proposed: change.embeds }) + "\n");
        if (!apply) continue;
        try {
          const payload = { embeds: change.embeds.map(writableEmbed), allowedMentions: { parse: [] } };
          if (hook) await hook.editMessage(message.id, payload);
          else await rest.patch(Routes.channelMessage(channelId, message.id), { body: { embeds: payload.embeds, allowed_mentions: { parse: [] } } });
          const verified = await rest.get(Routes.channelMessage(channelId, message.id));
          if (rewriteTransactionEmbeds(verified.embeds || [], roleNames, { preserveRoleIds }).replacements) throw new Error("Historical role mentions remain after edit.");
          report.edited += 1;
        } catch (error) { report.failures.push({ id: message.id, error: adminError(error) }); }
      }
      before = messages.at(-1).id;
      console.log(JSON.stringify({ progress: report.scanned, changed: report.changed, edited: report.edited }));
    } while (before);
  }
  if (apply) fs.writeFileSync(path.join(backupDir, "report.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ ...report, unresolved: report.unresolved.map(({ embeds, ...entry }) => entry) }, null, 2));
  for (const hook of hooks.values()) hook.destroy();
  if (report.unresolved.length || report.uneditable.length || report.failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(adminError(error)); process.exitCode = 1; }).finally(closePool);
