const fs = require("fs");
const path = require("path");
const { Routes } = require("discord.js");

const WEBHOOK_NAME = "AVL Season V";
const AVATAR_PATH = path.join(__dirname, "..", "assets", "season-v", "AVL_S5_WEBHOOK.png");

function seasonFiveWebhookPayload(payload) {
  // Use the webhook's uploaded avatar rather than a stale season URL override.
  const { avatarURL: _avatarURL, ...message } = payload;
  return { ...message, username: WEBHOOK_NAME };
}

async function syncSeasonFiveWebhooks({ rest, guildId, apply = false }) {
  if (!guildId) throw new Error("Missing DISCORD_GUILD_ID for webhook branding.");
  const webhooks = await rest.get(Routes.guildWebhooks(guildId));
  const targets = webhooks.filter((webhook) => /^AVL Season (IV|V)$/i.test(webhook.name || "") &&
    (webhook.name !== WEBHOOK_NAME || !webhook.avatar));
  const avatar = `data:image/png;base64,${fs.readFileSync(AVATAR_PATH).toString("base64")}`;
  const updated = [];
  for (const webhook of targets) {
    if (apply) {
      await rest.patch(Routes.webhook(webhook.id), { body: { name: WEBHOOK_NAME, avatar } });
    }
    updated.push({ id: webhook.id, previousName: webhook.name, name: WEBHOOK_NAME });
  }
  return updated;
}

module.exports = { WEBHOOK_NAME, AVATAR_PATH, seasonFiveWebhookPayload, syncSeasonFiveWebhooks };
