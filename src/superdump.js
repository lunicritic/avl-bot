const { createHash } = require("crypto");
const { isPostgresBackendEnabled, query } = require("./database");
const { loadState, mutateState, flushDataStore } = require("./data");
const { buildFormatCatalog } = require("./format-catalog");
const { createKeyedMutex } = require("./keyed-mutex");
const { EmbedBuilder } = require("discord.js");
const { Client: DatabaseClient } = require("pg");
const fs = require("fs");

const CHANNEL_ID = process.env.FORMAT_REVIEW_CHANNEL_ID || null;
const PREFIX = "format_validate:";
const mutex = createKeyedMutex();

const store = {
  async list() {
    if (isPostgresBackendEnabled()) return (await query("SELECT * FROM league_format_reviews WHERE channel_id = $1", [CHANNEL_ID])).rows;
    return Object.entries(loadState().format_reviews || {}).map(([format_id, record]) => ({ format_id, ...record }));
  },
  async get(id) {
    if (isPostgresBackendEnabled()) {
      return (await query("SELECT * FROM league_format_reviews WHERE channel_id = $1 AND format_id = $2", [CHANNEL_ID, id])).rows[0] || {};
    }
    return loadState().format_reviews?.[id] || {};
  },
  async save(id, record) {
    if (isPostgresBackendEnabled()) {
      const result = await query(`INSERT INTO league_format_reviews (channel_id, format_id, message_id, revision, validated_by, validated_at)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (channel_id, format_id) DO UPDATE SET
        message_id = EXCLUDED.message_id, revision = EXCLUDED.revision,
        validated_by = COALESCE(league_format_reviews.validated_by, EXCLUDED.validated_by),
        validated_at = COALESCE(league_format_reviews.validated_at, EXCLUDED.validated_at)
        RETURNING *`,
      [CHANNEL_ID, id, record.message_id || null, record.revision || null, record.validated_by || null, record.validated_at || null]);
      return result.rows[0];
    } else {
      mutateState((state) => {
        const previous = state.format_reviews?.[id];
        (state.format_reviews ||= {})[id] = { ...record,
          validated_by: previous?.validated_by || record.validated_by,
          validated_at: previous?.validated_at || record.validated_at };
      });
      await flushDataStore();
      return loadState().format_reviews[id];
    }
  }
};

function reviewPayloads(entry) {
  const header = `-# Format \`${entry.id}\` · ${entry.label}\n-# ${entry.source} · Sample values in [brackets]; template branches use /\n`;
  const validateRow = (id) => ({ type: 1, components: [{ type: 2, style: 3, label: "Validate", custom_id: PREFIX + id }] });
  if (Number(entry.payload.flags) & 32768) {
    const components = structuredClone(entry.payload.components);
    function disable(component) {
      if ([2, 3, 5, 6, 7, 8].includes(component.type)) component.disabled = true;
      (component.components || []).forEach(disable);
      if (component.accessory) disable(component.accessory);
    }
    components.forEach(disable);
    return [{ id: entry.id, payload: { flags: 32768, allowedMentions: { parse: [] },
      components: [{ type: 10, content: header }, ...components, validateRow(entry.id)],
      ...(entry.payload.files?.length ? { files: entry.payload.files } : {}) } }];
  }
  const original = String(entry.payload.content || "");
  const chunks = original.match(/[\s\S]{1,1600}/gu) || [""];
  return chunks.map((content, index) => {
    const id = index ? `${entry.id}-${index}` : entry.id;
    return { id, payload: {
      content: header + (chunks.length > 1 ? `-# Part ${index + 1}/${chunks.length}\n` : "") + content,
      ...(index === 0 && entry.payload.embeds?.length ? { embeds: entry.payload.embeds.map(sampleEmbed) } : {}),
      ...(index === 0 && entry.payload.files?.length ? { files: entry.payload.files } : {}),
      allowedMentions: { parse: [] },
      components: [
        ...(index === 0 ? (entry.payload.components || []).slice(0, 4).map((row, rowIndex) => ({ type: 1, components: row.components.slice(0, 5).map((button, buttonIndex) => ({ type: 2,
          style: [1, 2, 3, 4].includes(button.style) ? button.style : 2, label: String(button.label || "[button label]").slice(0, 80),
          custom_id: `format_sample:${id}:${rowIndex}:${buttonIndex}`, disabled: true })) })).filter((row) => row.components.length) : []),
        validateRow(id)
      ]
    } };
  });
}

function sampleEmbed(original) {
  const embed = { ...original };
  if (!Number.isInteger(embed.color)) delete embed.color;
  if (embed.timestamp && !Number.isFinite(Date.parse(embed.timestamp))) delete embed.timestamp;
  for (const key of ["thumbnail", "image"]) {
    if (!/^https?:\/\//.test(embed[key]?.url || "")) delete embed[key];
  }
  for (const key of ["footer", "author"]) {
    if (embed[key]) {
      embed[key] = { ...embed[key] };
      for (const urlKey of ["url", "icon_url"]) {
        if (!/^https?:\/\//.test(embed[key][urlKey] || "")) delete embed[key][urlKey];
      }
    }
  }
  if (embed.url && !/^https?:\/\//.test(embed.url)) delete embed.url;
  // Fail before publishing if a newly added renderer exceeds Discord's limits.
  return new EmbedBuilder(embed).toJSON();
}

async function synchronizeReviews(channel, catalog = buildFormatCatalog(), storage = store, progress = () => {}, shouldContinue = () => true) {
  catalog = await catalog;
  // Review maintenance has its own lock and tables, separate from league writers.
  let lock;
  if (storage === store && isPostgresBackendEnabled()) {
    lock = new DatabaseClient({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 15000, query_timeout: 15000 });
    let lockError;
    lock.on("error", (error) => { lockError = error; });
    try {
      await lock.connect();
      const result = await lock.query("SELECT pg_try_advisory_lock(hashtext($1)) AS acquired", [`avl-format-review:${CHANNEL_ID}`]);
      if (!result.rows[0].acquired) { await lock.end(); return { busy: true }; }
    } catch (error) { await lock.end(); throw error; }
    const callerContinue = shouldContinue;
    shouldContinue = () => { if (lockError) throw lockError; return callerContinue(); };
  }
  try {
    return await synchronizeUnlocked(channel, catalog, storage, progress, shouldContinue);
  } finally {
    if (lock) await lock.end();
  }
}

async function synchronizeUnlocked(channel, catalog, storage, progress, shouldContinue) {
  let sent = 0; let edited = 0; let validated = 0;
  // Recover sends whose database write was interrupted, without duplicating them.
  const recent = new Map();
  let before;
  for (;;) {
    if (!shouldContinue()) return { sent, edited, validated, cancelled: true };
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (!batch.size) break;
    for (const message of batch.values()) {
      const buttons = (message.components || []).flatMap((row) => row.components || []);
      const button = buttons.find((item) => (item.customId || item.custom_id || "").startsWith(PREFIX));
      const id = button?.customId || button?.custom_id;
      if (id?.startsWith(PREFIX) && (message.author?.id === channel.client?.user?.id || channel.reviewAuthorId === message.author?.id)) recent.set(id.slice(PREFIX.length), message);
    }
    before = batch.last().id;
    if (batch.size < 100) break;
  }
  for (const entry of catalog) {
    if (!shouldContinue()) return { sent, edited, validated, cancelled: true };
    for (const { id, payload } of reviewPayloads(entry)) {
      await mutex.run(id, async () => {
        const record = await storage.get(id);
        let message = recent.get(id);
        if (!message && record.message_id) {
          try { message = await channel.messages.fetch(record.message_id); }
          catch (error) { if (Number(error.code) !== 10008) throw error; }
        }
        if (record.validated_at) {
          if (message) await message.delete();
          validated++; return;
        }
        const revision = createHash("sha256").update(JSON.stringify(payload, (key, value) =>
          key === "attachment" ? createHash("sha256").update(value?.type === "Buffer" ? Buffer.from(value.data) : fs.readFileSync(value)).digest("hex") : value)).digest("hex");
        if (!message) { message = await channel.send(payload); sent++; }
        else if (record.revision !== revision) {
          try { await message.edit(payload); edited++; }
          catch (error) {
            if (Number(error.code) !== 10008) throw error;
            if ((await storage.get(id)).validated_at) { validated++; return; }
            message = await channel.send(payload); sent++;
          }
        }
        if (record.message_id !== message.id || record.revision !== revision) {
          const saved = await storage.save(id, { ...record, message_id: message.id, revision });
          // A reviewer may validate through the live gateway while a REST
          // publisher is waiting on Discord. Never let its older record undo that.
          if (saved?.validated_at) {
            try { await message.delete(); }
            catch (error) { if (Number(error.code) !== 10008) throw error; }
            validated++;
          }
        }
      });
    }
    progress({ sent, edited, validated });
  }
  const activeIds = new Set(catalog.flatMap(reviewPayloads).map((entry) => entry.id));
  let retired = 0;
  for (const old of await storage.list?.() || []) {
    if (!shouldContinue()) return { sent, edited, validated, retired, cancelled: true };
    if (activeIds.has(old.format_id) || !old.message_id) continue;
    await mutex.run(old.format_id, async () => {
      const record = await storage.get(old.format_id);
      let message = recent.get(old.format_id);
      if (!message && record.message_id) {
        try { message = await channel.messages.fetch(record.message_id); }
        catch (error) { if (Number(error.code) !== 10008) throw error; }
      }
      if (message) await message.delete();
      await storage.save(old.format_id, { ...record, message_id: null, revision: null });
      retired++;
    });
  }
  return { sent, edited, validated, retired, formats: catalog.length };
}

async function handleReviewValidation(interaction, isCouncil, storage = store) {
  if (!String(interaction.customId || "").startsWith(PREFIX)) return false;
  if (interaction.channelId !== CHANNEL_ID || !isCouncil(interaction)) {
    await interaction.reply({ content: "Only Council can validate formats in the superdump channel.", flags: 64 });
    return true;
  }
  await interaction.deferUpdate();
  const id = interaction.customId.slice(PREFIX.length);
  await mutex.run(id, async () => {
    const record = await storage.get(id);
    if (record.message_id !== interaction.message.id) throw new Error("This review control does not match its recorded message.");
    await storage.save(id, { ...record, message_id: interaction.message.id, validated_by: interaction.user.id, validated_at: new Date().toISOString() });
    try { await interaction.message.delete(); }
    catch (error) { if (Number(error.code) !== 10008) throw error; }
  });
  return true;
}

module.exports = { CHANNEL_ID, PREFIX, reviewPayloads, synchronizeReviews, handleReviewValidation };
