const { PermissionFlagsBits } = require("discord.js");
const { createKeyedMutex } = require("./keyed-mutex");

const OFFICIAL_ACCESS = { ViewChannel: true, SendMessages: true, ReadMessageHistory: true, EmbedLinks: true, AttachFiles: true };
const LINK_ACCESS = { ViewChannel: true, ReadMessageHistory: true, SendMessages: false };

function fieldsFor(kind) {
  return kind === "officials" ? OFFICIAL_ACCESS : LINK_ACCESS;
}

function idsFor(kind) {
  return kind === "officials" ? ["permission_official_ids", "preflight_permission_ids"] : ["match_link_permission_ids"];
}

function managedPanelIds(builder, kind, channelId) {
  const ids = idsFor(kind).flatMap(field => builder?.[field] || []);
  for (const entry of Object.values(builder?.panel_access || {})) {
    if (entry.kind === kind && (!channelId || entry.channel_id === channelId)) ids.push(entry.id);
  }
  return new Set(ids);
}

function hasManagedPanelAccess(builder) {
  return Boolean(builder?.panel_cleanup_pending || Object.keys(builder?.panel_access || {}).length ||
    [...idsFor('officials'), ...idsFor('links')].some(field => builder?.[field]?.length));
}

function assertPanelOverwrites(channel, knownIds, allowedIds) {
  const everyone = channel.permissionOverwrites.cache.get(channel.guildId);
  if (!everyone?.deny.has(PermissionFlagsBits.ViewChannel, false)) {
    throw Error('The private match room needs an explicit View Channel denial for everyone.');
  }
  for (const overwrite of channel.permissionOverwrites.cache.values()) {
    if (overwrite.id === channel.client.user.id || !overwrite.allow.has(PermissionFlagsBits.ViewChannel, false)) continue;
    if (!knownIds.has(overwrite.id) || !allowedIds.has(overwrite.id)) {
      throw Error('The private match room has a standing or outdated audience. Review its View Channel overwrites.');
    }
  }
}

function currentBits(overwrite, fields) {
  return Object.fromEntries(Object.keys(fields).map(key => [key,
    overwrite?.allow.has(PermissionFlagsBits[key], false) ? true :
    overwrite?.deny.has(PermissionFlagsBits[key], false) ? false : null]));
}

function createPanelAccess({ read, save, guildId, verifyGrant, verifyRevoke }) {
  const mutex = createKeyedMutex();
  const fresh = async channel => {
    const current = await channel.guild.channels.fetch(channel.id, { force: true });
    if (!current || current.guildId !== guildId || !current.permissionOverwrites) {
      throw new Error("The match panel channel could not be verified in the configured guild.");
    }
    return current;
  };
  const keyOf = (channel, id) => channel.id + ":" + id;

  async function grant(matchId, channel, kind, id, type, reason) {
    if (id === guildId) throw new Error("The everyone role cannot receive private match access.");
    await mutex.run(matchId, async () => {
      channel = await fresh(channel);
      if (verifyGrant) verifyGrant(matchId, channel, kind, id, type);
      const builder = read(matchId);
      const key = keyOf(channel, id);
      const ledger = { ...builder.panel_access };
      const current = channel.permissionOverwrites.cache.get(id);
      const fields = fieldsFor(kind);
      if (ledger[key]?.revoking || builder.panel_cleanup_pending) throw new Error("Match panel access cleanup is pending.");
      if (!ledger[key]) {
        // Older builds tracked IDs but did not retain the permissions before the grant.
        const legacy = idsFor(kind).some(field => builder[field]?.includes(id));
        const previous = currentBits(current, fields);
        if (legacy) for (const k of Object.keys(previous)) if (previous[k] === fields[k]) previous[k] = null;
        ledger[key] = { channel_id: channel.id, kind, id, type, previous, grant_pending: true };
        await save(matchId, { panel_access: ledger });
      }
      const bits = currentBits(current, fields);
      if (Object.keys(fields).some(field => fields[field] !== bits[field])) {
        if (!ledger[key].grant_pending) {
          ledger[key] = { ...ledger[key], grant_pending: true };
          await save(matchId, { panel_access: ledger });
        }
        await channel.permissionOverwrites.edit(id, fields, { type, reason });
      }
      if (ledger[key].grant_pending) {
        ledger[key] = { ...ledger[key], grant_pending: false };
        await save(matchId, { panel_access: ledger });
      }
    });
  }

  async function revoke(matchId, channel, kind, id, reason) {
    await mutex.run(matchId, async () => {
      const builder = read(matchId);
      const key = keyOf(channel, id);
      const ledger = { ...builder.panel_access };
      if (!ledger[key] && !idsFor(kind).some(field => builder[field]?.includes(id))) return;
      const entry = { ...(ledger[key] || { id, kind, channel_id: channel.id }) };
      entry.revoking = true;
      ledger[key] = entry;
      await save(matchId, { panel_access: ledger });
      channel = await fresh(channel);
      const current = channel.permissionOverwrites.cache.get(id);
      if (current) {
        if (verifyRevoke) verifyRevoke(matchId, channel, kind, id);
        const fields = fieldsFor(kind);
        const bits = currentBits(current, fields);
        // Keep administrator edits made since the grant and all unrelated permission bits.
        const patch = Object.fromEntries(Object.keys(fields)
          .filter(k => bits[k] === fields[k] && bits[k] !== (entry.previous?.[k] ?? null))
          .map(k => [k, entry.previous?.[k] ?? null]));
        if (Object.keys(patch).length) {
          const clearMask = Object.entries(patch).reduce((mask, [k, v]) => v === null ? mask | PermissionFlagsBits[k] : mask, 0n);
          const remaining = (current.allow.bitfield | current.deny.bitfield) & ~clearMask;
          if (remaining === 0n && Object.values(patch).every(v => v === null)) {
            await channel.permissionOverwrites.delete(id, reason);
          } else await channel.permissionOverwrites.edit(id, patch, { type: current.type, reason });
        }
      }
      const latest = read(matchId);
      const next = { ...latest.panel_access };
      delete next[key];
      await save(matchId, { panel_access: next, ...Object.fromEntries(idsFor(kind).map(field =>
        [field, (latest[field] || []).filter(target => target !== id)])) });
    });
  }
  return { grant, revoke };
}

// Anchor the message in a verified channel before sending private content. A moved
// webhook can only misdeliver the empty marker; a Discord message cannot move channels.
async function publishPanelWebhook({ channel, guildId, hookId, findHook, existingId, createMarker, edit, payload, remember, verifyAudience }) {
  if (!channel?.id || channel.guildId !== guildId) throw new Error("Invalid private match channel.");
  const hook = await findHook(hookId);
  if (hook?.id !== hookId || hook.channelId !== channel.id || hook.guildId !== guildId) {
    throw new Error("The private match webhook does not belong to the configured channel.");
  }
  const messageId = existingId || (await createMarker()).id;
  const marker = await channel.messages.fetch({ message: messageId, force: true });
  if (marker?.channelId !== channel.id || marker.webhookId !== hookId || marker.id !== messageId) {
    throw new Error("The private match message could not be verified.");
  }
  if (!existingId) await remember(messageId);
  if (verifyAudience) await verifyAudience();
  return edit(messageId, payload);
}

module.exports = { createPanelAccess, publishPanelWebhook, managedPanelIds, hasManagedPanelAccess, assertPanelOverwrites };
