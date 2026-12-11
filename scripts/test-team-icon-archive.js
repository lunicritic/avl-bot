process.env.TEAM_ICONS_CHANNEL_ID = "10000049057839327";
const assert = require("assert");

const {
  archiveTeamIconAttachment,
  archiveMessageContent,
  archivedAttachment,
  canonicalDiscordAttachmentUrl,
  isArchiveMessageNotEditable,
  isDiscordAttachmentUrl,
  originalAttachmentUrl,
  resolveArchivedTeamIconUrl
} = require("../src/team-icon-archive");
const config = require("../src/config");

assert.strictEqual(config.channels.teamIcons, "10000049057839327");

const signedUrl = "https://cdn.discordapp.com/attachments/123/456/team.png?ex=abc&is=def&hm=ghi";
const canonicalUrl = "https://cdn.discordapp.com/attachments/123/456/team.png";

assert.strictEqual(isDiscordAttachmentUrl(signedUrl), true);
assert.strictEqual(originalAttachmentUrl("https://media.discordapp.net/attachments/123/456/team.png?format=jpeg&width=128&height=128&quality=lossy&ex=abc&is=def&hm=ghi"), signedUrl);
assert.strictEqual(
  isDiscordAttachmentUrl("https://cdn.discordapp.com/ephemeral-attachments/123/456/team.png"),
  true
);
assert.strictEqual(isDiscordAttachmentUrl("https://example.com/team.png"), false);
assert.strictEqual(canonicalDiscordAttachmentUrl(signedUrl), canonicalUrl);
assert.strictEqual(
  isArchiveMessageNotEditable({ code: 50005, message: "Cannot edit a message authored by another user" }),
  true
);
assert.strictEqual(
  canonicalDiscordAttachmentUrl("https://example.com/team.png?version=1"),
  "https://example.com/team.png?version=1"
);

const exactAttachment = { id: "456", name: "team.png", url: signedUrl, contentType: "image/png" };
const collection = new Map([[exactAttachment.id, exactAttachment]]);
collection.find = (predicate) => [...collection.values()].find(predicate);
collection.first = () => [...collection.values()][0];
const message = { attachments: collection };

assert.strictEqual(
  archivedAttachment(message, { icon_archive_attachment_id: "456" }),
  exactAttachment
);

const fakeClient = {
  channels: {
    fetch: async (channelId) => {
      assert.strictEqual(channelId, "channel-1");
      return {
        messages: {
          fetch: async (options) => {
            assert.deepStrictEqual(options, { message: "message-1", force: true, cache: false });
            return message;
          }
        }
      };
    }
  }
};

(async () => {
  const sharp = require("sharp");
  const png = await sharp({ create: { width: 16, height: 16, channels: 4,
    background: { r: 255, g: 0, b: 0, alpha: 0.25 } } }).png().toBuffer();
  let uploaded;
  await archiveTeamIconAttachment({ team: { id: "transparent" },
    attachment: { url: signedUrl, name: "team.png", contentType: "image/png" },
    fetchBuffer: async () => png,
    webhook: { send: async (payload) => {
      uploaded = payload.files[0].attachment;
      return { id: "transparent-message", channelId: "archive", attachments: [{ id: "png", url: signedUrl, name: payload.files[0].name }] };
    } }
  });
  assert.deepStrictEqual(uploaded, png, "archiving must preserve original PNG bytes and alpha");
  assert.strictEqual((await sharp(uploaded).metadata()).hasAlpha, true);
  assert.strictEqual(
    await resolveArchivedTeamIconUrl({
      id: "team-test",
      icon_url: "https://example.com/fallback.png",
      icon_archive_channel_id: "channel-1",
      icon_archive_message_id: "message-1",
      icon_archive_attachment_id: "456"
    }, fakeClient),
    canonicalUrl
  );
  assert.strictEqual(
    await resolveArchivedTeamIconUrl({
      id: "team-test",
      icon_url: canonicalUrl,
      icon_archive_channel_id: "channel-1",
      icon_archive_message_id: "message-1",
      icon_archive_attachment_id: "456"
    }, fakeClient, { preserveQuery: true, requireArchive: true }),
    signedUrl,
    "the sheet must receive a fresh signed archive URL"
  );
  await assert.rejects(
    resolveArchivedTeamIconUrl({ id: "missing", icon_url: canonicalUrl }, fakeClient, { preserveQuery: true, requireArchive: true }),
    /Archived icon is missing/
  );

  const archiveAttachment = {
    id: "archive-attachment",
    name: "team-test-icon-deadbeef.png",
    url: "https://cdn.discordapp.com/attachments/archive/archive-attachment/team-test-icon-deadbeef.png?ex=signed",
    contentType: "image/png",
    size: 3
  };
  const archiveMessage = {
    id: "archive-message",
    channelId: "archive-channel",
    createdAt: new Date("2026-08-11T00:00:00.000Z"),
    attachments: new Map([[archiveAttachment.id, archiveAttachment]])
  };
  archiveMessage.attachments.find = (predicate) => [...archiveMessage.attachments.values()].find(predicate);
  archiveMessage.attachments.first = () => [...archiveMessage.attachments.values()][0];
  let uploads = 0;
  const archiveClient = {
    channels: {
      fetch: async (channelId) => {
        assert.strictEqual(channelId, "archive-channel");
        return {
          send: async (payload) => {
            uploads += 1;
            assert.strictEqual(payload.files[0].attachment.toString(), "icon");
            return archiveMessage;
          }
        };
      }
    }
  };
  const team = { id: "team-test" };
  const source = { url: "https://example.com/icon.png", name: "icon.png", contentType: "image/png", size: 3 };
  const archived = await archiveTeamIconAttachment({
    team,
    attachment: source,
    client: archiveClient,
    channelId: "archive-channel",
    fetchBuffer: async () => Buffer.from("icon")
  });
  assert.strictEqual(uploads, 1);
  assert.strictEqual(archived.icon_url, "https://cdn.discordapp.com/attachments/archive/archive-attachment/team-test-icon-deadbeef.png");
  assert.strictEqual(archived.icon_archive_message_id, "archive-message");
  const recovered = await archiveTeamIconAttachment({
    team: { ...team, ...archived },
    attachment: source,
    client: archiveClient,
    channelId: "archive-channel",
    fetchBuffer: async () => Buffer.from("icon")
  });
  assert.strictEqual(uploads, 1, "the persisted source hash must prevent duplicate archive uploads");
  assert.strictEqual(recovered.icon_url, archived.icon_url);

  const sampleblueAttachment = {
    id: "sampleblue-attachment",
    name: "team_s4_demo_18-icon-sampleblue.png",
    url: "https://cdn.discordapp.com/attachments/archive/sampleblue-attachment/team_s4_demo_18-icon-sampleblue.png?ex=signed",
    contentType: "image/png",
    size: 6
  };
  const sampleblueMessage = {
    id: "10001095895580996",
    channelId: "10000049057839327",
    editedAt: new Date("2026-08-11T01:00:00.000Z"),
    // WebhookClient.editMessage returns an API-style attachment array rather
    // than the Collection returned by cached channel messages.
    attachments: [sampleblueAttachment]
  };
  let editPayload = null;
  let sends = 0;
  const archiveWebhook = {
    editMessage: async (messageId, payload) => {
      assert.strictEqual(messageId, "10001095895580996");
      editPayload = payload;
      return sampleblueMessage;
    },
    send: async () => {
      sends += 1;
      return sampleblueMessage;
    }
  };
  const sampleblueArchive = await archiveTeamIconAttachment({
    team: {
      id: "team_s4_demo_18",
      name: "Sampleblue",
      icon_archive_channel_id: "10000049057839327",
      icon_archive_message_id: "10001095895580996",
      icon_archive_attachment_id: "10000688704510112",
      icon_archive_filename: "s4-sampleteam-team-icon.png"
    },
    attachment: {
      url: "https://example.com/sampleblue.png",
      name: "sampleblue.png",
      contentType: "image/png",
      size: 6
    },
    webhook: archiveWebhook,
    fetchBuffer: async () => Buffer.from("sampleblue")
  });

  assert.strictEqual(sends, 0, "the Sampleteam archive record must be edited, not duplicated");
  assert.deepStrictEqual(editPayload.attachments, []);
  assert.match(editPayload.content, /Sampleblue/);
  assert.strictEqual(editPayload.content, archiveMessageContent(
    { id: "team_s4_demo_18", name: "Sampleblue" },
    sampleblueArchive.icon_archive_source_hash
  ));
  assert.strictEqual(sampleblueArchive.icon_archive_message_id, "10001095895580996");
  assert.strictEqual(
    sampleblueArchive.icon_url,
    "https://cdn.discordapp.com/attachments/archive/sampleblue-attachment/team_s4_demo_18-icon-sampleblue.png"
  );

  const replacementAttachment = {
    id: "sampleblue-replacement-attachment",
    name: "team_s4_demo_18-icon-replacement.png",
    url: "https://cdn.discordapp.com/attachments/archive/sampleblue-replacement-attachment/team_s4_demo_18-icon-replacement.png?ex=signed",
    contentType: "image/png",
    size: 7
  };
  const replacementMessage = {
    id: "sampleblue-current-message",
    channelId: "10000049057839327",
    createdAt: new Date("2026-08-12T01:00:00.000Z"),
    attachments: [replacementAttachment]
  };
  let legacyEdits = 0;
  let legacyBotEdits = 0;
  let replacementSends = 0;
  const nonEditableError = Object.assign(
    new Error("Cannot edit a message authored by another user"),
    { code: 50005 }
  );
  const legacyWebhook = {
    editMessage: async () => {
      legacyEdits += 1;
      throw nonEditableError;
    },
    send: async (payload) => {
      replacementSends += 1;
      assert.match(payload.content, /Sampleblue/);
      return replacementMessage;
    }
  };
  const legacyClient = {
    channels: {
      fetch: async () => ({
        messages: {
          edit: async () => {
            legacyBotEdits += 1;
            throw nonEditableError;
          }
        }
      })
    }
  };
  const replacementArchive = await archiveTeamIconAttachment({
    team: {
      id: "team_s4_demo_18",
      name: "Sampleblue",
      icon_archive_channel_id: "10000049057839327",
      icon_archive_message_id: "10001095895580996",
      icon_archive_attachment_id: "legacy-attachment"
    },
    attachment: {
      url: "https://example.com/sampleblue-replacement.png",
      name: "sampleblue-replacement.png",
      contentType: "image/png",
      size: 7
    },
    client: legacyClient,
    channelId: "10000049057839327",
    webhook: legacyWebhook,
    fetchBuffer: async () => Buffer.from("sampleblue-replacement")
  });

  assert.strictEqual(legacyEdits, 1, "a legacy archive is attempted once before replacement");
  assert.strictEqual(legacyBotEdits, 1, "the normal bot path may attempt its own legacy message before replacement");
  assert.strictEqual(replacementSends, 1, "an uneditable legacy archive must be replaced through the valid webhook");
  assert.strictEqual(replacementArchive.icon_archive_message_id, "sampleblue-current-message");
  assert.strictEqual(replacementArchive.icon_archive_attachment_id, "sampleblue-replacement-attachment");
  assert.strictEqual(
    replacementArchive.icon_url,
    "https://cdn.discordapp.com/attachments/archive/sampleblue-replacement-attachment/team_s4_demo_18-icon-replacement.png"
  );

  console.log("Team icon archive URL tests passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
