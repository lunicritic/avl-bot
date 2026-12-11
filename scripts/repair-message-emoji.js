const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/repair-message-emoji.js --emoji=NAME [--apply] (scans configured league channels and rewrites matching placeholders)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config({ quiet: true });
const fs = require("fs"), path = require("path");
const { REST, Routes } = require("discord.js");
const config = require("../src/config");
function emojiRepairPayload(message, emojiText) {
  const name = /^<a?:(\w+):\d+>$/.exec(emojiText)?.[1];
  if (!name) throw Error("Expected a canonical guild emoji mention.");
  const emojiPattern = new RegExp(String.raw`<a?:${name}:\d+>|\\?:${name}:`, "gi");
  const replace = (value) => {
    if (typeof value === "string") return value.replace(emojiPattern, emojiText);
    if (Array.isArray(value)) return value.map(replace);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replace(item)]));
    return value;
  };
  const payload = {};
  for (const key of ["content", "embeds", "components"]) {
    const original = key === "content" ? String(message.content || "")
      : (message[key] || []).map((item) => item.toJSON ? item.toJSON() : item);
    const updated = replace(original);
    if (JSON.stringify(original) !== JSON.stringify(updated)) payload[key] = updated;
  }
  return Object.keys(payload).length ? { ...payload, allowedMentions: { parse: [] } } : null;
}

const { writableEmbed } = require("../src/transaction-team-names");

async function main() {
  const emojiName = adminOption("emoji");
  if (!/^[a-zA-Z0-9_]{2,32}$/.test(emojiName)) throw Error("Invalid guild emoji name.");
  const apply = process.argv.includes("--apply");
  const rest = new REST({ version: "10" }).setToken(config.discord.token);
  const [me, emojis, hooks] = await Promise.all([rest.get(Routes.user("@me")), rest.get(Routes.guildEmojis(config.discord.guildId)), rest.get(Routes.guildWebhooks(config.discord.guildId))]);
  const emoji = emojis.filter((item) => item.name.toLowerCase() === emojiName.toLowerCase()).sort((a, b) => BigInt(a.id) > BigInt(b.id) ? -1 : 1)[0];
  if (!emoji) throw new Error("The selected emoji is unavailable in this guild.");
  const mention = `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
  const backup = path.join(config.rootDir, "backups", `emoji-repair-${Date.now()}.jsonl`);
  if (apply) fs.mkdirSync(path.dirname(backup), { recursive: true });
  const channels = new Set(["matchups", "updates", "results", "vods", "stats", "reminders", "pickems", "reschedules"].map((kind) => config.channels[kind]).filter(Boolean));
  let scanned = 0, updated = 0;
  for (const channelId of channels) {
    let before;
    while (true) {
      const batch = await rest.get(Routes.channelMessages(channelId), { query: new URLSearchParams({ limit: "100", ...(before ? { before } : {}) }) });
      for (const message of batch) {
        scanned++;
        const hook = hooks.find((item) => item.id === message.webhook_id && item.token && item.user?.id === me.id);
        if (!hook && (message.webhook_id || message.author.id !== me.id)) continue;
        const payload = emojiRepairPayload(message, mention);
        if (!payload) continue;
        const { allowedMentions, ...body } = payload;
        body.allowed_mentions = { parse: [] };
        if (body.embeds) body.embeds = body.embeds.map(writableEmbed);
        if (apply) fs.appendFileSync(backup, JSON.stringify({ message, proposed: body }) + "\n");
        if (apply) {
          await rest.patch(hook ? Routes.webhookMessage(hook.id, hook.token, message.id) : Routes.channelMessage(channelId, message.id), { body, ...(hook ? { auth: false } : {}) });
          const check = await rest.get(Routes.channelMessage(channelId, message.id));
          if (emojiRepairPayload(check, mention)) throw new Error(`Guild emoji repair verification failed: ${message.id}`);
        }
        updated++;
      }
      if (batch.length < 100) break;
      before = batch.at(-1).id;
    }
    console.log(JSON.stringify({ channelId, scanned, updated }));
  }
  console.log(JSON.stringify({ apply, scanned, updated, backup }));
}
main().catch((error) => { console.error(adminError(error)); process.exitCode = 1; });
