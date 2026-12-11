process.env.FORMAT_REVIEW_CHANNEL_ID = "10000000000000027";
const assert = require("assert");
const { Collection } = require("discord.js");
const { scanFormats, buildFormatCatalog } = require("../src/format-catalog");
const { CHANNEL_ID, PREFIX, reviewPayloads, synchronizeReviews, handleReviewValidation } = require("../src/superdump");

async function main() {
  const original = 'async function denied(interaction) { await interaction.reply({content: "Only Council can do this.", flags: 64}); }';
  const before = scanFormats(original, "src/example.js");
  const after = scanFormats(original.replace("Only Council can do this.", "Council approval is required."), "src/example.js");
  assert.equal(before[0].id, after[0].id, "Editing wording keeps the review message identity");
  assert.equal(before[0].payload.content, "Only Council can do this.");
  const colored = scanFormats('const RESULT_BUILDER_COLORS = {primary: 0xffdbb7, warning: 0xff9900}; function guide() {return resultBuilderEmbed("Guide", "Setup details", {color: RESULT_BUILDER_COLORS.warning, fields: [{name:"Court",value:"Alpha"}]});}', "src/colors.js");
  assert.equal(colored.find((entry) => entry.label.includes("builder-embed")).payload.embeds[0].color, 0xff9900);
  assert.equal(colored.find((entry) => entry.label.includes("builder-embed")).payload.embeds[0].fields[0].value, "Alpha");
  const catalog = await buildFormatCatalog();
  assert.equal(new Set(catalog.map((entry) => entry.id)).size, catalog.length);
  assert(catalog.some((entry) => entry.label.includes("renderRescheduleRequest · denied")));
  assert(catalog.some((entry) => entry.id === "s5-application-panel"));
  assert(catalog.some((entry) => entry.payload.flags === 32768));
  const confirmation = reviewPayloads(catalog.find((entry) => entry.id === "s5-application-confirm"))[0].payload;
  assert(confirmation.components.flatMap((row) => row.components || []).some((button) => button.label === "Submit" && button.disabled));
  assert(catalog.some((entry) => entry.label.includes("builder-embed")));
  assert(catalog.some((entry) => entry.payload.files?.length));
  const pollSample = catalog.find((entry) => entry.id === "sample-native-pickem-poll");
  assert.equal(pollSample.payload.embeds[0].title, "Who's winning?");
  assert(pollSample.payload.embeds[0].description.includes("Alpha"));
  for (const entry of catalog) for (const { payload } of reviewPayloads(entry)) {
    assert((payload.content || "").length <= 2000, entry.label);
    assert.deepEqual(payload.allowedMentions, { parse: [] });
    assert.equal(payload.components.at(-1).components[0].style, 3);
    assert.equal(payload.components.at(-1).components[0].label, "Validate");
  }
  const records = new Map();
  const messages = new Collection();
  let sends = 0; let edits = 0; let deletes = 0;
  const storage = { async get(id) { return records.get(id) || {}; }, async save(id, record) { records.set(id, record); },
    async list() { return [...records].map(([format_id, record]) => ({ format_id, ...record })); } };
  const channel = { client: { user: { id: "bot" } }, messages: { async fetch(options) {
    if (typeof options === "string") {
      if (!messages.has(options)) throw Object.assign(new Error("deleted"), { code: 10008 });
      return messages.get(options);
    }
    return messages;
  } }, async send(payload) {
    const id = String(++sends);
    const message = { id, author: { id: "bot" }, components: payload.components,
      async edit(next) { edits++; this.components = next.components; },
      async delete() { deletes++; messages.delete(id); } };
    messages.set(id, message); return message;
  } };
  await synchronizeReviews(channel, before, storage);
  await synchronizeReviews(channel, before, storage);
  assert.equal(sends, 1);
  await synchronizeReviews(channel, after, storage);
  assert.equal(sends, 1); assert.equal(edits, 1);
  const interaction = { channelId: CHANNEL_ID, customId: PREFIX + before[0].id, user: { id: "reviewer" }, message: messages.get("1"),
    async reply() { this.denied = true; }, async deferUpdate() { this.deferred = true; } };
  await handleReviewValidation(interaction, () => false, storage);
  assert(interaction.denied); assert.equal(deletes, 0);
  await handleReviewValidation(interaction, () => true, storage);
  assert(interaction.deferred); assert.equal(deletes, 1);
  assert.equal(records.get(before[0].id).validated_by, "reviewer");
  await synchronizeReviews(channel, after, storage);
  assert.equal(sends, 1, "Validated previews stay deleted across restart/sync");
  // Recover a delivered message after its record write was lost.
  records.clear();
  await synchronizeReviews(channel, before, storage);
  records.clear();
  await synchronizeReviews(channel, before, storage);
  assert.equal(sends, 2, "Recover sends without posting duplicate formats");
  await synchronizeReviews(channel, [], storage);
  assert.equal(messages.size, 0, "Retired source formats are removed from the review channel");
  // A live gateway can validate between the publisher's SELECT and INSERT.
  const racingStorage = { async get() { return {}; }, async save(_id, record) { return { ...record, validated_at: "2026-10-09T00:00:00Z" }; } };
  await synchronizeReviews(channel, before, racingStorage);
  assert.equal(messages.size, 0, "Concurrent validation deletes a just-published copy");
  const parts = reviewPayloads({ ...before[0], payload: { content: "x".repeat(5000) } });
  assert.equal(parts.map((part) => part.payload.content.split("\n").at(-1)).join(""), "x".repeat(5000));
  console.log(`Format review tests passed; validated ${catalog.length} catalog entries.`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
