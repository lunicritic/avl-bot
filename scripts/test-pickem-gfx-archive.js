process.env.PICKEMS_GFX_ARCHIVE_CHANNEL_ID = "10000028279154222";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const config = require("../src/config");

const {
  archivePickemGfxDraft,
  pickemAnnouncementPayload,
  pickemPreviewPayloads,
  resolveArchivedPickemGfx,
  resolvePickemGfxFile,
  sendRoundPickemPreview,
  storedPickemGfx
} = require("../src/bot");

const ARCHIVE_CHANNEL_ID = "10000028279154222";
const sourceAttachment = {
  url: "https://cdn.discordapp.com/ephemeral-attachments/original/submitted-gfx.png?ex=temporary",
  name: "submitted-gfx.png",
  contentType: "image/png",
  description: "Submitted match graphic"
};
const archivedAttachment = {
  id: "archived-attachment",
  name: "s4-q-r2-m1-gfx.png",
  contentType: "image/png",
  description: "Accessible archived graphic",
  url: "https://example.invalid/asset/4.png"
};
const match = {
  id: "s4-q-r2-m1",
  reference_id: "S4-Q-R2-M1",
  season_id: "s4",
  stage_type: "qualifiers",
  round_number: 2,
  match_number: 1,
  team_a_id: "team-a",
  team_b_id: "team-b",
  start_timestamp: 1_800_000_000,
  status: "scheduled"
};
const baseData = {
  season: { id: "s4", league_name: "AVL", season_roman: "IV" },
  teams: [
    { id: "team-a", name: "Alpha", emoji: ":alpha:" },
    { id: "team-b", name: "Bravo", emoji: ":bravo:" }
  ],
  matches: [match],
  assignments: [],
  results: [],
  seasonTeams: [],
  people: [],
  state: { posts: [] }
};

assert.strictEqual(config.channels.pickemGfxArchive, ARCHIVE_CHANNEL_ID);
assert.notStrictEqual(
  config.channels.pickemGfxArchive,
  config.channels.teamIcons,
  "Pick'em GFX must not fall back to the team-icons archive channel"
);

(async () => {
  let webhookPayload = null;
  const webhook = {
    send: async (payload) => {
      webhookPayload = payload;
      return {
        id: "archive-message",
        channelId: ARCHIVE_CHANNEL_ID,
        attachments: new Map([[archivedAttachment.id, archivedAttachment]])
      };
    }
  };

  const archived = await archivePickemGfxDraft(match, sourceAttachment, "Accessible archived graphic", {
    channelId: ARCHIVE_CHANNEL_ID,
    webhook
  });

  assert.ok(webhookPayload, "the dedicated Pick'em GFX webhook must receive the archive upload");
  assert.strictEqual(webhookPayload.files[0].attachment, sourceAttachment.url);
  assert.strictEqual(webhookPayload.files[0].description, "Accessible archived graphic");
  assert.strictEqual(archived.archive_channel_id, ARCHIVE_CHANNEL_ID);
  assert.strictEqual(archived.archive_message_id, "archive-message");
  assert.strictEqual(archived.archive_attachment_id, "archived-attachment");
  assert.strictEqual(archived.archive_webhook_kind, "pickemGfxArchive");
  assert.strictEqual(
    archived.url,
    archivedAttachment.url,
    "the persisted archive URL must retain Discord's signed query parameters"
  );
  assert.notStrictEqual(archived.url, sourceAttachment.url, "the original interaction URL must not be persisted");

  await assert.rejects(
    archivePickemGfxDraft(match, sourceAttachment, null, {
      channelId: ARCHIVE_CHANNEL_ID,
      webhook: {
        send: async () => ({
          id: "wrong-channel-message",
          channelId: "team-icons-channel",
          attachments: new Map([[archivedAttachment.id, archivedAttachment]])
        })
      }
    }),
    /unexpected channel/
  );
  await assert.rejects(
    archivePickemGfxDraft(match, sourceAttachment, null, {
      channelId: ARCHIVE_CHANNEL_ID,
      webhook: { send: async () => ({ id: "empty", channelId: ARCHIVE_CHANNEL_ID, attachments: new Map() }) }
    }),
    /did not retain an attachment/
  );
  await assert.rejects(
    archivePickemGfxDraft(match, sourceAttachment, null, {
      channelId: ARCHIVE_CHANNEL_ID,
      webhook: { send: async () => { throw new Error("Discord archive unavailable"); } }
    }),
    /Could not archive Pick'em GFX: Discord archive unavailable/
  );
  await assert.rejects(
    archivePickemGfxDraft(match, sourceAttachment, null, {
      channelId: ARCHIVE_CHANNEL_ID,
      webhook: {}
    }),
    /Missing PICKEMS_GFX_ARCHIVE_WEBHOOK_URL/
  );

  const persistedData = JSON.parse(JSON.stringify({
    ...baseData,
    state: {
      posts: [{ kind: "pickem_gfx_draft", match_id: match.id, pickem_gfx: archived }]
    }
  }));
  assert.deepStrictEqual(
    storedPickemGfx(persistedData, match.id),
    archived,
    "a restarted process must read the persisted draft rather than an in-memory submission"
  );

  const publication = pickemAnnouncementPayload(persistedData, match);
  assert.strictEqual(publication.files[0].attachment, archived.url);
  assert.ok(!publication.files[0].attachment.includes("ephemeral-attachments"));

  const freshArchivedAttachment = {
    ...archivedAttachment,
    url: "https://example.invalid/asset/3.png"
  };
  const archiveClient = {
    channels: {
      fetch: async (channelId) => {
        assert.strictEqual(channelId, ARCHIVE_CHANNEL_ID);
        return {
          isTextBased: () => true,
          messages: {
            fetch: async (messageId) => {
              assert.strictEqual(messageId, "archive-message");
              return {
                attachments: new Map([[freshArchivedAttachment.id, freshArchivedAttachment]])
              };
            }
          }
        };
      }
    }
  };
  const resolved = await resolveArchivedPickemGfx(archived, { client: archiveClient });
  assert.strictEqual(
    resolved.url,
    freshArchivedAttachment.url,
    "preview/publication must refresh the URL from the durable archive message"
  );
  assert.strictEqual(
    (await resolveArchivedPickemGfx({ ...archived, url: null, archive_url: null }, {
      client: archiveClient
    })).url,
    freshArchivedAttachment.url,
    "archive message metadata must remain sufficient after an old CDN URL expires"
  );
  const validImageResponse = {
    ok: true,
    status: 200,
    headers: { get: (name) => name === "content-type" ? "image/png" : null },
    arrayBuffer: async () => Uint8Array.from([137, 80, 78, 71]).buffer
  };
  const resolvedFile = await resolvePickemGfxFile(archived, {
    client: archiveClient,
    fetchFn: async (url) => {
      assert.strictEqual(url, freshArchivedAttachment.url);
      return validImageResponse;
    }
  });
  assert.ok(Buffer.isBuffer(resolvedFile.attachment));
  assert.strictEqual(resolvedFile.attachment.length, 4);
  assert.strictEqual(resolvedFile.name, freshArchivedAttachment.name);
  await assert.rejects(
    resolvePickemGfxFile(archived, {
      client: archiveClient,
      fetchFn: async () => ({
        ok: false,
        status: 404,
        headers: { get: () => "text/plain" },
        arrayBuffer: async () => Uint8Array.from([1]).buffer
      })
    }),
    /HTTP 404/,
    "an expired Discord response must never be reattached as Pick'em GFX"
  );
  await assert.rejects(
    resolvePickemGfxFile(archived, {
      client: archiveClient,
      fetchFn: async () => ({
        ok: true,
        status: 200,
        headers: { get: () => "text/plain;charset=UTF-8" },
        arrayBuffer: async () => Uint8Array.from([1]).buffer
      })
    }),
    /did not return an image/,
    "a successful non-image error body must never be reattached as Pick'em GFX"
  );

  const previewStateBefore = JSON.stringify(persistedData.state);
  const previews = pickemPreviewPayloads(
    persistedData,
    [match],
    new Date("2026-08-12T00:00:00.000Z")
  );
  assert.deepStrictEqual(
    previews.map((item) => item.kind),
    ["pickem_announcement", "pickem_poll", "pickem_close_notice"],
    "preview must include the Pick'em announcement, native poll, and close notice"
  );
  assert.strictEqual(previews[0].files[0].attachment, archived.url);
  assert.deepStrictEqual(
    previews[1].poll.answers.map((answer) => answer.text),
    ["Alpha", "Bravo"],
    "preview polls must use the real Pick'em team options"
  );
  assert.strictEqual(JSON.stringify(persistedData.state), previewStateBefore, "preview must not mutate Pick'em state");

  const previewMessages = [];
  await sendRoundPickemPreview([match], {
    data: persistedData,
    send: async (payload) => previewMessages.push(payload),
    resolveFile: async () => resolvedFile,
    now: new Date("2026-08-12T00:00:00.000Z")
  });
  assert.strictEqual(previewMessages.length, 3);
  assert.ok(Buffer.isBuffer(previewMessages[0].files[0].attachment));
  assert.ok(previewMessages[1].poll, "preview must send an actual Discord poll message");
  assert.strictEqual(previewMessages[2].content, previews[2].content);
  assert.strictEqual(JSON.stringify(persistedData.state), previewStateBefore, "sending preview messages must not mutate Pick'em state");

  const noGfxPayload = pickemAnnouncementPayload(baseData, match);
  assert.strictEqual(noGfxPayload.files, undefined, "Pick'ems without GFX must keep the no-GFX payload");

  const noGfxPreviewMessages = [];
  await sendRoundPickemPreview([match], {
    data: baseData,
    send: async (payload) => noGfxPreviewMessages.push(payload),
    now: new Date("2026-08-12T00:00:00.000Z")
  });
  assert.strictEqual(noGfxPreviewMessages[0].files, undefined, "no-GFX previews must not attach a placeholder file");
  assert.ok(noGfxPreviewMessages[1].poll);

  const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
  const previewSenderSource = botSource.slice(
    botSource.indexOf("async function sendRoundPickemPreview"),
    botSource.indexOf("function hasTrackedRoundScaffold")
  );
  assert.match(previewSenderSource, /sendBotChannelMessage\("formatting"/);
  assert.doesNotMatch(previewSenderSource, /postPreviewMessage/);
  const publicSenderSource = botSource.slice(
    botSource.indexOf("async function postPickemBundle"),
    botSource.indexOf("function schedulePickemQueue")
  );
  assert.match(publicSenderSource, /await resolvePickemGfxFile\(gfxDraft\)/);
  const refreshSource = botSource.slice(
    botSource.indexOf("async function upsertPickemScheduleMessages"),
    botSource.indexOf("function storedPickemGfx")
  );
  assert.match(refreshSource, /await resolvePickemGfxFile\(gfx\)/);
  assert.match(refreshSource, /pickem_gfx: gfx/);

  console.log("Pick'em GFX archive and preview tests passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
