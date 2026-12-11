const { logger: console } = require('./safe-logger');
const { createHash } = require("crypto");
const path = require("path");

function isDiscordAttachmentUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return ["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname) &&
      ["/attachments/", "/ephemeral-attachments/"].some((prefix) => url.pathname.startsWith(prefix));
  } catch {
    return false;
  }
}

function canonicalDiscordAttachmentUrl(value) {
  if (!isDiscordAttachmentUrl(value)) {
    return value || null;
  }

  const url = new URL(value);
  url.search = "";
  url.hash = "";
  return url.toString();
}

function originalAttachmentUrl(value) {
  if (!isDiscordAttachmentUrl(value)) return value;
  const url = new URL(value);
  url.hostname = "cdn.discordapp.com";
  // Keep Discord's signature, but never request a resized/re-encoded preview.
  for (const key of ["format", "width", "height", "quality"]) url.searchParams.delete(key);
  return url.toString();
}

function archivedAttachment(message, team) {
  if (!message?.attachments) {
    return null;
  }

  const attachments = message.attachments;
  const values = Array.isArray(attachments)
    ? attachments
    : [...attachments.values()];
  const find = (predicate) =>
    (typeof attachments.find === "function" ? attachments.find(predicate) : null) ||
    values.find(predicate) ||
    null;
  const first = () =>
    (typeof attachments.first === "function" ? attachments.first() : null) ||
    values[0] ||
    null;

  if (team?.icon_archive_attachment_id) {
    const exact =
      (typeof attachments.get === "function" && attachments.get(team.icon_archive_attachment_id)) ||
      values.find((attachment) => attachment.id === team.icon_archive_attachment_id);

    if (exact) {
      return exact;
    }
  }

  if (team?.icon_archive_filename) {
    const named = find(
      (attachment) => attachment.name === team.icon_archive_filename
    );

    if (named) {
      return named;
    }
  }

  return find(
    (attachment) => String(attachment.contentType || "").startsWith("image/")
  ) || first();
}

async function resolveArchivedTeamIconUrl(team, client, options = {}) {
  const formatUrl = options.preserveQuery ? (value) => value || null : canonicalDiscordAttachmentUrl;
  const fallback = formatUrl(
    team?.icon_url || team?.logo_url || team?.thumbnail_url || null
  );

  if (!client || !team?.icon_archive_channel_id || !team?.icon_archive_message_id) {
    if (options.requireArchive) throw new Error(`Archived icon is missing for ${team?.name || team?.id || "team"}.`);
    return fallback;
  }

  try {
    const channel = await client.channels.fetch(team.icon_archive_channel_id);

    if (!channel?.messages?.fetch) {
      if (options.requireArchive) throw new Error("The team icon archive channel is unavailable.");
      return fallback;
    }

    const message = await fetchFreshArchiveMessage(channel, team.icon_archive_message_id);
    const attachment = archivedAttachment(message, team);
    if (options.requireArchive && !attachment?.url) throw new Error("The archived team icon attachment is missing.");
    return formatUrl(attachment?.url) || fallback;
  } catch (error) {
    if (options.requireArchive) throw error;
    console.error(`Could not refresh archived icon for ${team.id || team.name || "team"}.`);
    console.error(error);
    return fallback;
  }
}

function fetchFreshArchiveMessage(channel, messageId) {
  // Signed attachment URLs expire even while the message remains in discord.js's cache.
  return channel.messages.fetch({ message: messageId, force: true, cache: false });
}

function archiveFileName(team, attachment, sourceHash) {
  const extension = path.extname(String(attachment?.name || "")).toLowerCase() || ".png";
  return `${String(team?.id || "team").replace(/[^a-z0-9_-]/gi, "-")}-icon-${sourceHash.slice(0, 16)}${extension}`;
}

function archiveMessageContent(team, sourceHash) {
  const name = String(team?.name || team?.id || "team").trim();
  return `Team icon archive: ${name} (${team.id}, ${sourceHash})`;
}

function isUnknownArchiveMessage(error) {
  return Number(error?.code) === 10008 ||
    String(error?.message || "").toLowerCase().includes("unknown message");
}

function isArchiveMessageNotEditable(error) {
  const message = String(error?.message || "").toLowerCase();
  return Number(error?.code) === 50005 ||
    message.includes("cannot edit a message authored by another user") ||
    message.includes("cannot edit this message");
}

function canFallBackToNewArchiveMessage(error) {
  return isUnknownArchiveMessage(error) || isArchiveMessageNotEditable(error);
}

async function archiveTeamIconAttachment({
  team,
  attachment,
  client,
  channelId,
  webhook,
  fetchBuffer
}) {
  if (!team?.id) {
    throw new Error("A team is required to archive a team icon.");
  }

  if (!attachment?.url || typeof fetchBuffer !== "function") {
    throw new Error("A readable team icon attachment is required.");
  }

  if (!webhook && (!client?.channels?.fetch || !channelId)) {
    throw new Error("The private team-icon archive channel is not configured.");
  }

  const buffer = await fetchBuffer(attachment);
  const sourceHash = createHash("sha256").update(buffer).digest("hex");

  if (
    team.icon_archive_source_hash === sourceHash &&
    team.icon_archive_channel_id &&
    team.icon_archive_message_id &&
    team.icon_archive_attachment_id &&
    team.icon_url
  ) {
    return {
      icon_url: canonicalDiscordAttachmentUrl(team.icon_url),
      icon_attachment_name: team.icon_attachment_name || attachment.name || null,
      icon_content_type: team.icon_content_type || attachment.contentType || null,
      icon_size: team.icon_size || attachment.size || buffer.length,
      icon_archive_channel_id: team.icon_archive_channel_id,
      icon_archive_message_id: team.icon_archive_message_id,
      icon_archive_attachment_id: team.icon_archive_attachment_id,
      icon_archive_filename: team.icon_archive_filename || team.icon_attachment_name || attachment.name || null,
      icon_archive_source_hash: sourceHash,
      icon_archive_updated_at: team.icon_archive_updated_at || new Date().toISOString()
    };
  }

  const fileName = archiveFileName(team, attachment, sourceHash);
  const payload = {
    content: archiveMessageContent(team, sourceHash),
    files: [{ attachment: buffer, name: fileName }],
    allowedMentions: { parse: [] }
  };
  let message = null;

  if (team.icon_archive_message_id && webhook?.editMessage) {
    try {
      message = await webhook.editMessage(team.icon_archive_message_id, {
        ...payload,
        attachments: []
      });
    } catch (error) {
      if (!canFallBackToNewArchiveMessage(error)) {
        throw error;
      }
    }
  }

  if (!message && team.icon_archive_message_id && client?.channels?.fetch && channelId) {
    try {
      const channel = await client.channels.fetch(channelId);

      if (!channel?.messages?.edit) {
        throw new Error("The configured private team-icon archive channel is not text-based.");
      }

      message = await channel.messages.edit(team.icon_archive_message_id, {
        ...payload,
        attachments: []
      });
    } catch (error) {
      if (!canFallBackToNewArchiveMessage(error)) {
        throw error;
      }
    }
  }

  if (!message && webhook?.send) {
    message = await webhook.send(payload);
  }

  if (!message) {
    const channel = await client.channels.fetch(channelId);

    if (!channel?.send) {
      throw new Error("The configured private team-icon archive channel is not text-based.");
    }

    message = await channel.send(payload);
  }
  const archived = archivedAttachment(message, { icon_archive_filename: fileName });

  if (!archived?.id || !archived.url) {
    throw new Error("Discord did not return the archived team icon attachment.");
  }

  return {
    icon_url: canonicalDiscordAttachmentUrl(archived.url),
    icon_attachment_name: archived.name || fileName,
    icon_content_type: archived.contentType || attachment.contentType || null,
    icon_size: archived.size || attachment.size || buffer.length,
    icon_archive_channel_id: message.channelId || message.channel_id || channelId,
    icon_archive_message_id: message.id,
    icon_archive_attachment_id: archived.id,
    icon_archive_filename: archived.name || fileName,
    icon_archive_source_hash: sourceHash,
    icon_archive_updated_at:
      message.editedAt?.toISOString?.() ||
      message.editedTimestamp ||
      message.createdAt?.toISOString?.() ||
      message.timestamp ||
      new Date().toISOString()
  };
}

module.exports = {
  archiveFileName,
  archiveMessageContent,
  archiveTeamIconAttachment,
  archivedAttachment,
  fetchFreshArchiveMessage,
  isArchiveMessageNotEditable,
  canonicalDiscordAttachmentUrl,
  isDiscordAttachmentUrl,
  originalAttachmentUrl,
  resolveArchivedTeamIconUrl
};
