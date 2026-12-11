const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/post-season-banner.js --channel-id=ID --category-id=ID --webhook-name=NAME --banner=PNG --icon=PNG [--apply]"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config({ quiet: true });
const db = require("../src/database");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const { Client } = require("discord.js");
const config = require("../src/config");

const CHANNEL_ID = adminOption("channel-id");
const CATEGORY_ID = adminOption("category-id");
const WEBHOOK_NAME = adminOption("webhook-name");
const BANNER_PATH = path.resolve(adminOption("banner"));
const ICON_PATH = path.resolve(adminOption("icon"));
const BANNER_FILE_NAME = path.basename(BANNER_PATH);
const AVATAR_SIZE = 512;
const MESSAGE_PAGE_LIMIT = 100;
const MAX_MESSAGE_PAGES = 50;

function nameKey(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

async function webhookAvatar() {
  // Webhook avatars render at 128 px; downscale the 4096 px source so the
  // create/update payload stays small while keeping the season icon.
  const image = await sharp(ICON_PATH)
    .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: "inside", withoutEnlargement: true })
    .png()
    .toBuffer();
  return `data:image/png;base64,${image.toString("base64")}`;
}

function attachmentsOf(message) {
  if (Array.isArray(message.attachments)) return message.attachments;
  return [...(message.attachments?.values?.() || [])];
}

function bannerAttachment(message) {
  return attachmentsOf(message).find((attachment) => attachment.name === BANNER_FILE_NAME) || null;
}

function isBannerMessage(message, webhookId) {
  if (!bannerAttachment(message)) return false;
  // A webhook can be recreated between runs, so accept the dedicated
  // identity by name as well as by webhook ID.
  return (webhookId && message.webhookId === webhookId) ||
    message.author?.username === WEBHOOK_NAME;
}

async function findExistingBanner(channel, webhookId) {
  let before;
  let messagesScanned = 0;
  for (let page = 0; page < MAX_MESSAGE_PAGES; page++) {
    const batch = await channel.messages.fetch({
      limit: MESSAGE_PAGE_LIMIT,
      ...(before ? { before } : {})
    });
    for (const message of batch.values()) {
      if (isBannerMessage(message, webhookId)) {
        return { message, complete: true, messagesScanned };
      }
    }
    messagesScanned += batch.size;
    if (batch.size < MESSAGE_PAGE_LIMIT) return { message: null, complete: true, messagesScanned };
    before = batch.last().id;
  }
  return { message: null, complete: false, messagesScanned };
}

function verifyBannerMessage(message, webhookId) {
  const attachments = attachmentsOf(message);
  if (message.content?.trim()) throw new Error(`Banner message ${message.id} contains text.`);
  if ((message.embeds || []).length) throw new Error(`Banner message ${message.id} contains embeds.`);
  if (attachments.length !== 1 || attachments[0].name !== BANNER_FILE_NAME) {
    throw new Error(`Banner message ${message.id} does not contain exactly ${BANNER_FILE_NAME}.`);
  }
  if (webhookId && message.webhookId !== webhookId) {
    throw new Error(`Banner message ${message.id} was not sent by webhook ${webhookId}.`);
  }
  if (message.author?.username !== WEBHOOK_NAME) {
    throw new Error(`Banner message ${message.id} does not use the ${WEBHOOK_NAME} identity.`);
  }
}

async function fetchChannel(client, channelId, label) {
  try {
    return await client.channels.fetch(channelId, { force: true });
  } catch (error) {
    throw new Error(`Could not fetch ${label} ${channelId}: ${error.message}`);
  }
}

async function main() {
  const apply = process.argv.includes("--apply");

  if (!config.discord.token) {
    throw new Error("Missing DISCORD_TOKEN for the season updates banner.");
  }
  for (const [label, file] of [["banner", BANNER_PATH], ["icon", ICON_PATH]]) {
    if (!fs.existsSync(file)) throw new Error(`Missing season ${label} asset: ${file}`);
  }

  // An intent-free client only reads the target channel, its category, and the
  // channel's webhooks. It does not start the bot runtime or its workers.
  const client = new Client({ intents: [], rest: { retries: 0 } });
  try {
    if (apply && (!db.isPostgresBackendEnabled() ||
        !await db.acquireRuntimeLock("league:season-banner:" + CHANNEL_ID))) {
      throw new Error("Apply requires PostgreSQL and an exclusive banner-operation lock.");
    }
    const ready = new Promise((resolve) => client.once("clientReady", resolve));
    await client.login(config.discord.token);
    await ready;

    const channel = await fetchChannel(client, CHANNEL_ID, "updates channel");
    const category = await fetchChannel(client, CATEGORY_ID, "BOT category");
    if (!channel?.isTextBased?.()) throw new Error(`Channel ${CHANNEL_ID} is not a text channel.`);
    if (!config.discord.guildId || channel.guildId !== config.discord.guildId || category.guildId !== config.discord.guildId) {
      throw new Error(`Channel ${CHANNEL_ID} is outside guild ${config.discord.guildId}.`);
    }
    if (channel.parentId !== CATEGORY_ID) {
      throw new Error(`Channel ${CHANNEL_ID} is not in category ${CATEGORY_ID}.`);
    }
    const hooks = [...(await channel.fetchWebhooks()).values()];
    const dedicated = hooks.find((hook) => hook.name === WEBHOOK_NAME &&
      hook.owner?.id === client.user.id);
    let webhook = dedicated;
    const scan = await findExistingBanner(channel, webhook?.id);
    if (!scan.complete) {
      throw new Error(`Scanned ${scan.messagesScanned} messages without reaching the start of ${channel.name}; refusing to risk a duplicate post.`);
    }

    const summary = {
      mode: apply ? "apply" : "preview",
      channel: { id: channel.id, name: channel.name, parentId: category.id, parentName: category.name },
      webhook: { id: webhook?.id || null, name: WEBHOOK_NAME, action: scan.message ? "reuse" : webhook ? "equip-icon" : "create" },
      banner: { fileName: BANNER_FILE_NAME, messageId: scan.message?.id || null },
      messagesScanned: scan.messagesScanned
    };

    if (scan.message) {
      if (!webhook || scan.message.webhookId !== webhook.id) {
        throw new Error("A matching historical post exists but its webhook ownership cannot be verified.");
      }
      verifyBannerMessage(scan.message, webhook.id);
      console.log(JSON.stringify({ ...summary, result: "already-posted" }, null, 2));
      return;
    }
    if (!apply) {
      console.log(JSON.stringify({ ...summary, result: "would-post" }, null, 2));
      return;
    }

    const avatar = await webhookAvatar();
    webhook = webhook
      ? await webhook.edit({ avatar, reason: "Equip the season icon" })
      : await channel.createWebhook({ name: WEBHOOK_NAME, avatar, reason: "season updates banner" });
    if (!webhook.token || !webhook.avatar) throw new Error("Dedicated webhook is missing its token or avatar.");
    summary.webhook.id = webhook.id;

    let message;
    try {
      message = await webhook.send({
        files: [{ attachment: BANNER_PATH, name: BANNER_FILE_NAME }],
        allowedMentions: { parse: [] }
      });
    } catch (error) {
      // Discord can accept a post before its acknowledgement is lost.
      const recovered = await findExistingBanner(channel, webhook.id);
      if (!recovered.complete || !recovered.message) throw error;
      message = recovered.message;
      summary.recovered = true;
    }

    const posted = await channel.messages.fetch(message.id, { force: true });
    verifyBannerMessage(posted, webhook.id);
    console.log(JSON.stringify({ ...summary, result: "posted",
      banner: { ...summary.banner, messageId: posted.id } }, null, 2));
  } finally {
    client.destroy();
    if (apply) await db.closePool();
  }
}

main().catch((error) => {
  adminLogger.error(`Could not post the season updates banner: ${adminError(error)}`);
  process.exitCode = 1;
});
