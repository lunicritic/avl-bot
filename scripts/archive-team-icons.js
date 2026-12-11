const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/archive-team-icons.js --manifest=FILE [--apply] (JSON with seasonId, seasonName and teams array of teamId/icon paths relative to assets, optional banner image path)"); process.exit(0); }
function adminOption(name) {
  const prefix = "--" + name + "=";
  const arg = process.argv.slice(2).find(v => v.startsWith(prefix));
  if (!arg || !arg.slice(prefix.length).trim()) throw Error("Missing --" + name + "=VALUE (see --help).");
  return arg.slice(prefix.length);
}
require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { WebhookClient } = require("discord.js");

const config = require("../src/config");
const {
  flushDataStore,
  initDataStore,
  loadData,
  updateTeam
} = require("../src/data");
const { acquireRuntimeLock, closePool } = require("../src/database");
const { canonicalDiscordAttachmentUrl } = require("../src/team-icon-archive");

const ROOT_DIR = path.join(__dirname, "..");
const DEFAULT_DELAY_MS = 8 * 60 * 1000;
const EXPECTED_CHANNEL_ID = process.env.TEAM_ICONS_CHANNEL_ID;
const STATE_PATH = path.join(config.dataDir, "team-icon-archive-job.json");
const SEPARATOR = "⎯".repeat(44);
function optionValue(name) {
  const prefix = `--${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument ? argument.slice(prefix.length) : null;
}

function delayMs() {
  const raw = optionValue("delay-ms") || process.env.TEAM_ICON_ARCHIVE_DELAY_MS;

  if (raw === null || raw === undefined || raw === "") {
    return DEFAULT_DELAY_MS;
  }

  const value = Number(raw);

  if (!Number.isFinite(value) || value < 0) {
    throw new Error("--delay-ms must be a non-negative number.");
  }

  return value;
}

function readState() {
  if (!fs.existsSync(STATE_PATH)) {
    return { completed: {} };
  }

  const parsed = JSON.parse(fs.readFileSync(STATE_PATH, "utf8"));
  return {
    ...parsed,
    completed: parsed.completed && typeof parsed.completed === "object"
      ? parsed.completed
      : {}
  };
}

function writeState(state) {
  fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
  fs.writeFileSync(STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, "utf8");
}

function personFor(data, personId) {
  return data.people.find((person) => person.id === personId) || null;
}

function slugify(value) {
  return String(value || "team")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

function teamRecord(data, seasonTeam) {
  const team = data.teams.find((item) => item.id === seasonTeam.team_id);

  if (!team) {
    throw new Error(`Missing team ${seasonTeam.team_id}.`);
  }

  const captain = personFor(data, seasonTeam.captain_person_id || team.captain_person_id);

  if (!captain?.discord_id) {
    throw new Error(`Missing Discord captain for ${team.name}.`);
  }

  if (!team.emoji) {
    throw new Error(`Missing named emoji for ${team.name}.`);
  }

  return { captain, seasonTeam, team };
}

function makeItem(data, seasonId, seasonName, record, iconDirectory, iconFile) {
  const iconPath = path.join(ROOT_DIR, "assets", iconDirectory, iconFile);

  if (!fs.existsSync(iconPath)) {
    throw new Error(`Missing icon asset ${iconPath}.`);
  }

  const archiveFileName = `${seasonId}-${slugify(record.team.name)}-team-icon${path.extname(iconFile).toLowerCase()}`;

  return {
    kind: "team",
    key: `${seasonId}:${record.team.id}`,
    label: record.team.name,
    seasonId,
    seasonName,
    username: `AVL ${seasonName}`,

    team: record.team,
    captain: record.captain,
    iconPath,
    archiveFileName,
    content: [
      `## ${seasonName} Team`,
      `Team: ${record.team.emoji} **${record.team.name}**`,
      `Captain: <@${record.captain.discord_id}>`,
      SEPARATOR
    ].join("\n")
  };
}

function buildItems(data) {
  const spec = JSON.parse(fs.readFileSync(adminOption("manifest"), "utf8"));
  if (!/^[a-z0-9_-]+$/i.test(spec.seasonId) || !spec.seasonName || !Array.isArray(spec.teams) || !spec.teams.length) {
    throw Error("Manifest needs seasonId, seasonName and at least one team.");
  }
  if (new Set(spec.teams.map(t => t.teamId)).size !== spec.teams.length) throw Error("Duplicate team in manifest.");
  const assets = fs.realpathSync(path.join(ROOT_DIR, "assets"));
  function assetPath(icon) {
    if (typeof icon !== "string" || path.isAbsolute(icon) || !/\.(png|webp|jpe?g)$/i.test(icon)) throw Error("Expected a relative image path.");
    const file = fs.realpathSync(path.resolve(assets, icon));
    const rel = path.relative(assets, file);
    if (rel.startsWith("..") || path.isAbsolute(rel)) throw Error("Icon must belong to the configured assets directory.");
    return rel;
  }
  const items = spec.teams.map(entry => {
    const rel = assetPath(entry.icon);
    const st = data.seasonTeams.find(t => t.season_id === spec.seasonId && t.team_id === entry.teamId);
    if (!st) throw Error("Manifest team is not registered for this season.");
    return makeItem(data, spec.seasonId, spec.seasonName, teamRecord(data, st), path.dirname(rel), path.basename(rel));
  });
  if (spec.banner) {
    const rel = assetPath(spec.banner);
    items.unshift({ kind: "banner", key: spec.seasonId + ":banner", label: spec.seasonName + " banner",
      seasonId: spec.seasonId, seasonName: spec.seasonName, username: spec.seasonName,
      iconPath: path.join(assets, rel), archiveFileName: spec.seasonId + "-banner" + path.extname(rel), content: "" });
  }
  return items;
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function attachmentName(attachment) {
  return attachment?.name || attachment?.filename || null;
}

function attachmentContentType(attachment) {
  return attachment?.contentType || attachment?.content_type || null;
}

function messageAttachments(message) {
  if (Array.isArray(message?.attachments)) {
    return message.attachments;
  }

  if (message?.attachments?.values) {
    return [...message.attachments.values()];
  }

  return [];
}

function attachmentFromMessage(message, fileName) {
  const attachments = messageAttachments(message);
  return attachments.find((attachment) => attachmentName(attachment) === fileName) ||
    attachments[0] ||
    null;
}

async function verifyWebhook(webhookUrl) {
  const response = await fetch(webhookUrl);

  if (!response.ok) {
    throw new Error(`Could not inspect team icon webhook (HTTP ${response.status}).`);
  }

  const details = await response.json();

  if (String(details.channel_id) !== String(EXPECTED_CHANNEL_ID)) {
    throw new Error(
      `Team icon webhook targets channel ${details.channel_id}, expected ${EXPECTED_CHANNEL_ID}.`
    );
  }

  return details;
}

async function fetchExistingArchiveMessages(webhookId) {
  if (!config.discord.token) {
    throw new Error("DISCORD_TOKEN is required for duplicate-safe archive recovery.");
  }

  const response = await fetch(
    `https://discord.com/api/v10/channels/${EXPECTED_CHANNEL_ID}/messages?limit=100`,
    { headers: { Authorization: `Bot ${config.discord.token}` } }
  );

  if (!response.ok) {
    throw new Error(`Could not inspect existing archive messages (HTTP ${response.status}).`);
  }

  const messages = await response.json();
  return messages.filter((message) => String(message.webhook_id || "") === String(webhookId));
}

function recoverExistingItem(messages, item) {
  return messages.find((message) =>
    message.content === item.content &&
    messageAttachments(message).some(
      (attachment) => attachmentName(attachment) === item.archiveFileName
    )
  ) || null;
}

async function postItem(webhook, item) {
  const message = await webhook.send({
    username: item.username,
    avatarURL: item.avatarURL,
    content: item.content,
    files: [{ attachment: item.iconPath, name: item.archiveFileName }],
    allowedMentions: { parse: [] }
  });
  const attachment = attachmentFromMessage(message, item.archiveFileName);

  if (!attachment?.id || !attachment.url) {
    throw new Error(`Discord did not return the uploaded attachment for ${item.label}.`);
  }

  return { attachment, message };
}

async function recordCompletedItem(state, item, message, attachment) {
  const completedAt = message.timestamp || new Date().toISOString();
  const channelId = message.channelId || message.channel_id || EXPECTED_CHANNEL_ID;
  const fileName = attachmentName(attachment) || item.archiveFileName;

  if (item.kind === "team" && item.seasonId === loadData().season.id) {
    updateTeam(item.team.id, {
      icon_url: canonicalDiscordAttachmentUrl(attachment.url),
      icon_attachment_name: fileName,
      icon_content_type: attachmentContentType(attachment) || "image/png",
      icon_size: attachment.size || fs.statSync(item.iconPath).size,
      icon_archive_channel_id: channelId,
      icon_archive_message_id: message.id,
      icon_archive_attachment_id: attachment.id,
      icon_archive_filename: fileName,
      icon_archive_updated_at: completedAt
    });
    await flushDataStore();
  }

  state.completed[item.key] = {
    season_id: item.seasonId,
    team_id: item.team?.id || null,
    channel_id: channelId,
    message_id: message.id,
    attachment_id: attachment.id,
    attachment_url: canonicalDiscordAttachmentUrl(attachment.url),
    completed_at: completedAt
  };
  state.updated_at = new Date().toISOString();
  writeState(state);
  return completedAt;
}

async function main() {
  const webhookUrl = process.env.TEAM_ICONS_WEBHOOK_URL;
  const dryRun = !process.argv.includes("--apply");
  const gap = delayMs();

  if (!dryRun && (!webhookUrl || !EXPECTED_CHANNEL_ID)) {
    throw new Error("TEAM_ICONS_WEBHOOK_URL and TEAM_ICONS_CHANNEL_ID are required.");
  }

  if (!dryRun && !(await acquireRuntimeLock())) {
    throw new Error(
      "Cannot run the team icon archive while another AVL bot runtime owns the PostgreSQL writer lock."
    );
  }

  await initDataStore({ ensureSchema: !dryRun });
  const items = buildItems(loadData());
  const state = readState();
  const pending = items.filter((item) => !state.completed[item.key]);

  console.log(`Team icon archive plan: ${items.length} total, ${pending.length} pending.`);
  items.forEach((item, index) => {
    console.log(`${index + 1}. ${item.seasonName}: ${item.label} (${item.archiveFileName})`);
  });

  if (dryRun || pending.length === 0) {
    return;
  }

  const webhook = new WebhookClient({ url: webhookUrl });
  const webhookDetails = await verifyWebhook(webhookUrl);
  const existingMessages = await fetchExistingArchiveMessages(webhookDetails.id);
  let previousCompletedAt = null;

  for (const item of items) {
    const completed = state.completed[item.key];

    if (completed) {
      previousCompletedAt = completed.completed_at || previousCompletedAt;
      continue;
    }

    const recoveredMessage = recoverExistingItem(existingMessages, item);

    if (recoveredMessage) {
      const recoveredAttachment = attachmentFromMessage(recoveredMessage, item.archiveFileName);
      previousCompletedAt = await recordCompletedItem(
        state,
        item,
        recoveredMessage,
        recoveredAttachment
      );
      console.log(`Recovered ${item.seasonName}: ${item.label} (${recoveredMessage.id}).`);
      continue;
    }

    if (previousCompletedAt && gap > 0) {
      const remainingGap = Math.max(
        0,
        new Date(previousCompletedAt).getTime() + gap - Date.now()
      );

      if (remainingGap > 0) {
        console.log(`Waiting ${remainingGap} ms before ${item.label}.`);
        await wait(remainingGap);
      }
    }

    const { attachment, message } = await postItem(webhook, item);
    previousCompletedAt = await recordCompletedItem(state, item, message, attachment);
    console.log(`Posted ${item.seasonName}: ${item.label} (${message.id}).`);
  }

  console.log("Team icon archive job completed.");
}

main()
  .catch((error) => {
    adminLogger.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await flushDataStore().catch(() => {});
    await closePool().catch(() => {});
  });
