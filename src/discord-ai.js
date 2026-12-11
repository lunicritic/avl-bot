const { MODEL, EFFORT } = require('./ai-contract');
const { footerLabel } = require('./ai-routing');
const { CHANNEL_ID } = require("./ai-contract");
const { redact, redactJson } = require('./sensitive-text');
const { logger: console } = require('./safe-logger');

const NO_MENTIONS = { parse: [], repliedUser: false };
const INTERRUPTED = "I restarted before finishing that request. Please mention me again to retry.";

function loadingMessage(timestamp) {
  return `-# ⏳ <t:${Math.floor(timestamp / 1000)}:R>...`;
}

function suppressLinkPreviews(text) {
  return text.replace(/https?:\/\/[^\s<>`"']+/gi, (match, offset, source) => {
    let url = match, suffix = "";
    while (url) {
      const last = url.at(-1), opening = { ")": "(", "]": "[", "}": "{" }[last];
      if (/[.,!?;:]/.test(last) || (opening && url.split(last).length > url.split(opening).length)) {
        suffix = last + suffix; url = url.slice(0, -1);
      } else break;
    }
    if (source[offset - 1] === "<" && source[offset + match.length] === ">") return match;
    return `<${url}>${suffix}`;
  });
}

function messagePayload(content) {
  return { content: suppressLinkPreviews(content), allowedMentions: NO_MENTIONS, flags: 4 }; // SuppressEmbeds
}

// Discord rejects placeholder strings in URL-only fields. Withhold that staged
// response instead of leaving a credential-bearing receipt retrying forever.
function safeDeliveryPayload(payload, env) {
  const clean = redactJson(payload, env);
  if (/"(?:url|icon_url)"\s*:\s*"[^"]*\[REDACTED/.test(JSON.stringify(clean))) return messagePayload('A private link was withheld from this AI response.');
  return clean;
}

function answerMessages(text, seconds, selection = { model: MODEL, effort: EFFORT }) {
  // Keep code fences valid across Discord's 2000-character message limit.
  const chunks = [];
  let current = "", fence = null;
  for (const original of suppressLinkPreviews(text).split("\n")) {
    const parts = [];
    let remaining = original;
    while (remaining.length > 1750) {
      const length = /[\uD800-\uDBFF]/.test(remaining[1749]) ? 1749 : 1750;
      parts.push(remaining.slice(0, length)); remaining = remaining.slice(length);
    }
    parts.push(remaining);
    for (const line of parts) {
      if (current.length + line.length + 1 > 1850) {
        chunks.push(current.trimEnd() + (fence !== null ? "\n```" : ""));
        current = fence !== null ? `\`\`\`${fence}\n` : "";
      }
      current += line + "\n";
      if (line.startsWith("```")) fence = fence === null ? line.slice(3).trim().slice(0, 30) : null;
    }
  }
  current = current.trimEnd();
  if (fence !== null) current += "\n```";
  const footer = `-# ${footerLabel(selection)} • Thought for ${Math.max(1, Math.round(seconds))}s`;
  if (current.length + footer.length + 2 > 2000) { chunks.push(current); current = ""; }
  chunks.push((current ? current + "\n\n" : "") + footer);
  return chunks;
}

function errorMessage(error) {
  if (["TimeoutError", "AbortError"].includes(error.name)) return "An AI connection request timed out. Please mention me again to retry.";
  if (["sign_in_required", "plan_permission_required"].includes(error.message)) return "The ChatGPT connection needs to be reconnected before I can answer.";
  if (["subscription_limit", "rate_limit"].includes(error.message)) return "The AI connection has reached its current usage limit. Please try again later.";
  return "I couldn't finish that request. Please mention me again to retry.";
}

function createDiscordAssistant({ guildId, allowedUserIds = [], authorize, authorizeActor, enabled, answer, loadState, saveState,
  flushDataStore, serializeState, runtimeInfo, clock = Date.now, log = console.log, env = process.env }) {
  const users = new Set(allowedUserIds);
  const canUse = authorize || (event => users.has(event.user?.id || event.author?.id));
  const busy = new Set();
  const controllers = new Set();
  const active = new Map();
  const persist = (updater) => serializeState(async () => {
    const state = loadState();
    const ai = state.discord_ai || { conversations: {}, requests: {} };
    updater(ai);
    const keep = Object.entries(ai.requests).sort((a, b) => b[1].started - a[1].started).slice(0, 100);
    ai.requests = Object.fromEntries(keep);
    // Histories expire after 30 days and are bounded independently of messages.
    ai.conversations = Object.fromEntries(Object.entries(ai.conversations)
      .filter(([, c]) => clock() - c.updated < 30 * 86400000).sort((a, b) => b[1].updated - a[1].updated).slice(0, 30));
    saveState({ ...state, discord_ai: ai });
    await flushDataStore();
  });

  async function canDeliver(id) {
    if (!authorizeActor) return true;
    const entry = loadState().discord_ai?.requests?.[id];
    if (entry?.actorId && await authorizeActor(entry.actorId)) return true;
    await persist(ai => {
      ai.requests[id].status = "cancelled";
      delete ai.requests[id].parts;
    });
    return false;
  }

  async function deliver(channel, id) {
    if (!await canDeliver(id)) return;
    const request = loadState().discord_ai.requests[id];
    // A deleted status is expected after a restart between deletion and sending.
    await channel.messages.delete(request.replyId).catch(error => { if (error.code !== 10008) throw error; });
    for (let i = request.delivered || 0; i < request.parts.length; i++) {
      if (i > (request.delivered || 0) && !await canDeliver(id)) return;
      const payload = request.deliveryVersion === 3 ? safeDeliveryPayload(request.parts[i], env) : messagePayload(redact(request.parts[i], env));
      await channel.send({ ...payload, nonce: `${id}-${i}`, enforceNonce: true });
      await persist(ai => { ai.requests[id].delivered = i + 1; });
    }
    await persist(ai => { const entry = ai.requests[id]; entry.status = entry.finalStatus || "completed"; delete entry.parts; });
  }

  async function finish(channel, id, parts, finalStatus = "completed") {
    await persist(ai => { ai.requests[id] = { ...ai.requests[id], status: "delivering", deliveryVersion: 2, parts, delivered: 0, finalStatus }; });
    await deliver(channel, id);
  }

  async function handle(message) {
    if (!enabled || message.author?.bot || message.webhookId || message.guildId !== guildId ||
      message.channelId !== CHANNEL_ID || !canUse(message) ||
      !message.client?.user?.id || !new RegExp(`<@!?${message.client.user.id}>`).test(message.content || "")) return false;
    const key = `${message.channelId}:${message.author.id}`;
    const prompt = (message.content || "").replace(new RegExp(`<@!?${message.client.user.id}>`, "g"), "").trim();
    if (loadState().discord_ai?.requests?.[message.id]) return true;
    const reply = (content) => message.channel.send(messagePayload(content));
    if (/^(stop|cancel)$/i.test(prompt)) {
      active.get(key)?.abort();
      await reply(active.has(key) ? 'Stopping the current request. Completed actions are retained.' : 'There is no running request to stop.');
      return true;
    }
    if (busy.has(key) || busy.size >= 2) { await reply("I'm still answering a request. Please try again when it finishes."); return true; }
    if (!prompt) { await reply("Mention me with a question about the bot, its source, or its message formats."); return true; }
    const now = clock();
    busy.add(key);
    const controller = new AbortController();
    controllers.add(controller);
    active.set(key, controller);
    let loading;
    try {
      loading = await reply(loadingMessage(message.createdTimestamp || now));
      await persist(ai => { ai.requests[message.id] = { status: "pending", actorId: message.author.id, started: now, channelId: message.channelId, replyId: loading.id }; });
      if (/^(reset|new chat)$/i.test(prompt)) {
        await persist(ai => { delete ai.conversations[key]; });
        await finish(message.channel, message.id, ["Started a fresh conversation. Mention me with your next question."]);
        return true;
      }
      const previous = loadState().discord_ai?.conversations?.[key];
      const history = previous && now - previous.updated < 30 * 86400000 ? redactJson(previous.messages, env) : [];
      const attachments = [...(message.attachments?.values?.() || [])].map(a => ({ name: a.name, url: a.url, contentType: a.contentType, size: a.size }));
      const userMessage = { role: "user", content: redact(prompt + (attachments.length ? '\nAttachment metadata (contents not inspected): ' + JSON.stringify(attachments) : ''), env) };
      const result = await answer([...history, userMessage], controller.signal, { actorId: message.author.id, channelId: message.channelId, requestId: message.id });
      if (!await canDeliver(message.id)) return true;
      const clean = redact(result.text, env);
      const text = clean;
      const selection = { model: result.model || MODEL, effort: result.effort || EFFORT };
      let parts = answerMessages(text, (clock() - now) / 1000, selection), deliveryVersion = 2;
      if (result.messages?.length) {
        parts = result.messages.map(p => safeDeliveryPayload(p, env)); deliveryVersion = 3;
        const footer = `-# ${footerLabel(selection)} • Thought for ${Math.max(1, Math.round((clock() - now) / 1000))}s`;
        const last = parts.at(-1);
        if ((last.content?.length || 0) + footer.length + 2 <= 2000) last.content = (last.content ? last.content + '\n\n' : '') + footer;
        else parts.push(messagePayload(footer));
      }
      // Persist the response before Discord delivery so a restart can recover it
      // without consuming another model request.
      await persist(ai => {
        const memory = deliveryVersion === 3 ? JSON.stringify(parts) : text;
        ai.conversations[key] = { updated: clock(), messages: [...history, userMessage, { role: "assistant", content: memory.length > 24000 ? memory.slice(0,23800) + '\n[Conversation memory shortened; full answer was delivered.]' : memory }].slice(-16) };
        ai.controls = Object.fromEntries(Object.entries({ ...(ai.controls || {}), ...redactJson(result.controls || {}, env) }).filter(([,v]) => clock() - v.created < 7*86400000));
        ai.requests[message.id] = { ...ai.requests[message.id], status: "delivering", deliveryVersion, parts, delivered: 0 };
      });
      await deliver(message.channel, message.id);
      log(JSON.stringify({ event: "discord_ai_completed", requestId: message.id, elapsedMs: clock() - now, toolCalls: result.toolCalls, model: result.model, effort: result.effort, selections: result.selections?.map(({ model, effort }) => ({ model, effort })) }));
    } catch (error) {
      const receipt = loadState().discord_ai?.requests?.[message.id];
      // Keep a completed model response for startup delivery recovery.
      if (receipt?.status !== "delivering") {
        if (receipt) await finish(message.channel, message.id, [controller.signal.aborted ? 'Request stopped. Any actions already completed remain in effect.' : errorMessage(error)], "failed").catch(() => {});
        else if (loading) {
          await loading.delete().catch(() => {});
          await reply(errorMessage(error)).catch(() => {});
        }
      }
      log(JSON.stringify({ event: "discord_ai_failed", requestId: message.id, code: error.name === "TimeoutError" ? "timeout" : "request_failed" }));
    } finally { busy.delete(key); controllers.delete(controller); active.delete(key); }
    return true;
  }

  async function recover(client) {
    if (!enabled) return;
    const previous = loadState().discord_ai;
    if (previous && JSON.stringify(redactJson(previous, env)) !== JSON.stringify(previous)) {
      await persist(ai => Object.assign(ai, redactJson(ai, env)));
    }
    log(JSON.stringify({ event: "discord_ai_ready", channelId: CHANNEL_ID, allowedUsers: users.size }));
    if (runtimeInfo) {
      try { log(JSON.stringify({ event: 'ai_agent_runtime', ...await runtimeInfo() })); }
      catch { log(JSON.stringify({ event: 'ai_agent_runtime', diagnostic: 'unavailable' })); }
    }
    for (const [id, request] of Object.entries(loadState().discord_ai?.requests || {})) {
      if (!["pending", "delivering"].includes(request.status) || request.channelId !== CHANNEL_ID) continue;
      try {
        if (!await canDeliver(id)) continue;
        const channel = await client.channels.fetch(request.channelId);
        if (channel.guildId !== guildId) continue;
        if (request.status === "pending") {
          await finish(channel, id, [INTERRUPTED], "interrupted");
          continue;
        }
        if ([2,3].includes(request.deliveryVersion)) {
          await deliver(channel, id);
          continue;
        }
        // Finish pre-upgrade deliveries in their original format, preserving
        // any first answer chunk already written into the old status message.
        const reply = await channel.messages.fetch(request.replyId);
        for (let i = request.delivered || 0; i < request.parts.length; i++) {
          const payload = messagePayload(redact(request.parts[i], env));
          if (i === 0) await reply.edit(payload);
          else await channel.send({ ...payload, nonce: `${id}-${i}`, enforceNonce: true });
          await persist(ai => { ai.requests[id].delivered = i + 1; });
        }
        await persist(ai => { ai.requests[id].status = "completed"; delete ai.requests[id].parts; });
      } catch { log(JSON.stringify({ event: "discord_ai_recovery_failed", requestId: id })); }
    }
  }
  async function handleInteraction(interaction) {
    if (!interaction.customId?.startsWith('avlai:')) return false;
    if (!enabled || interaction.guildId !== guildId || interaction.channelId !== CHANNEL_ID || !canUse(interaction)) {
      await interaction.reply({ content: "This control is unavailable for this user.", flags: 64 }); return true;
    }
    const record = loadState().discord_ai?.controls?.[interaction.customId];
    if (record?.actorId !== interaction.user.id || record?.channelId !== interaction.channelId || clock() - record?.created > 7*86400000) {
      await interaction.reply({ content: 'This control is unavailable for this user or has expired.', flags: 64 }); return true;
    }
    if (record.modal && interaction.isButton()) { await interaction.showModal(redactJson(record.modal, env)); return true; }
    let values;
    if (interaction.isModalSubmit()) {
      if (!record.modal) { await interaction.reply({ content: 'This form has expired.', flags: 64 }); return true; }
      values = Object.fromEntries(record.modal.components.flatMap(row => row.components).map(f => [f.custom_id, interaction.fields.getTextInputValue(f.custom_id)]));
    } else if (interaction.isStringSelectMenu()) {
      if (!record.options || interaction.values.some(v => !record.options.some(o => o.value === v))) { await interaction.reply({ content: 'Invalid selection.', flags: 64 }); return true; }
      values = interaction.values;
    } else if (!interaction.isButton()) return true;
    await interaction.deferUpdate();
    const prompt = `I selected the control "${record.label}" from your response to request ${record.requestId}. Control purpose: ${record.instruction}.${values ? '\nMy submitted values: ' + JSON.stringify(values) : ''}`;
    await handle({ id: interaction.id, author: interaction.user, member: interaction.member, guild: interaction.guild, guildId, channelId: interaction.channelId,
      channel: interaction.channel, client: interaction.client, createdTimestamp: interaction.createdTimestamp,
      content: `<@${interaction.client.user.id}> ${prompt}` });
    return true;
  }
  return { handle, handleInteraction, recover, stop: () => { for (const controller of controllers) controller.abort(); } };
}
module.exports = { createDiscordAssistant, loadingMessage, answerMessages, errorMessage, suppressLinkPreviews };
