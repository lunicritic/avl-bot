const { logger: console, safeErrorMessage } = require('./safe-logger');
const { AuditLogEvent, Routes } = require("discord.js");
const { createKeyedMutex } = require("./keyed-mutex");
const { maySelfAssignRole } = require("./self-service-roles");

const ids = (text) => (text || "").split(",").map(x => x.trim()).filter(Boolean);
const BORDER_ROLE_IDS = ids(process.env.BORDER_ROLE_IDS);
const LEGACY_END = process.env.LEGACY_END_ROLE_ID || null;
const STAFF_ROLE_IDS = ids(process.env.STICKY_STAFF_ROLE_IDS);
const ROLES_CHANNEL = process.env.REACTION_ROLES_CHANNEL_ID || null;
// Message ID -> emoji -> role ID. An unset mapping disables reaction roles.
const PANELS = JSON.parse(process.env.REACTION_ROLE_PANELS_JSON || "{}");

function stickyRoles(roles, rings, excluded = []) {
  const legacy = roles.get(BORDER_ROLE_IDS[1]);
  const end = roles.get(LEGACY_END);
  const ids = new Set([...STAFF_ROLE_IDS, ...rings.map(ring => String(ring.role_id))]);
  if (legacy && end) {
    for (const role of roles.values()) {
      if (role.position < legacy.position && role.position > end.position && !role.managed) ids.add(role.id);
    }
  }
  // Exclusions also apply to roles selected by hierarchy, historical rings or a prior snapshot.
  for (const id of excluded) if (id) ids.delete(id);
  for (const role of roles.values()) {
    if (["moderator", "event manager"].includes(role.name?.trim().toLowerCase())) ids.delete(role.id);
  }
  return ids;
}

function applyBorderOptOuts(entries, exclusions) {
  for (const entry of entries) {
    if (!entry.user_id || entry.user_id !== entry.target_id) continue;
    const removed = entry.changes?.find(change => change.key === "$remove")?.new_value || [];
    const borders = removed.filter(role => BORDER_ROLE_IDS.includes(role.id)).map(role => role.id);
    if (!borders.length) continue;
    exclusions[entry.target_id] = [...new Set([...(exclusions[entry.target_id] || []), ...borders])].sort();
  }
}

function createMemberRoles({ guildId, read, write, getRings, fetchMembers,
  getProtectedRoleIds, getProtectedChannelIds, excluded = [], now = Date.now }) {
  const mutex = createKeyedMutex();
  const guildSnapshots = new WeakMap();

  // Reuse the Gateway-maintained collections after confirming their completeness over REST.
  // Coalesce both the initial fetch and later refreshes, including bursts on different panels.
  async function guildRoleSnapshot(guild) {
    if (guild.available === false || guild.client.isReady?.() === false) return null;
    let snapshot = guildSnapshots.get(guild);
    if (snapshot?.pending) return snapshot.pending;
    if (snapshot && now() < snapshot.expires &&
        snapshot.roleIds.every(id => guild.roles.cache.has(id)) &&
        snapshot.channelIds.every(id => guild.channels.cache.has(id))) {
      return { roles: guild.roles.cache, channels: guild.channels.cache };
    }
    snapshot = {};
    guildSnapshots.set(guild, snapshot);
    snapshot.pending = Promise.all([guild.roles.fetch(), guild.channels.fetch()]).then(([roles, channels]) => {
      snapshot.roleIds = [...roles.keys()];
      snapshot.channelIds = [...channels.keys()];
      snapshot.expires = now() + 30_000;
      snapshot.pending = null;
      return { roles, channels };
    }).catch(error => {
      guildSnapshots.delete(guild);
      throw error;
    });
    return snapshot.pending;
  }

  function selfServicePolicy() {
    return {
      protectedRoleIds: new Set([...getProtectedRoleIds(), ...STAFF_ROLE_IDS, ...excluded,
        ...getRings().map(ring => String(ring.role_id))]),
      protectedChannelIds: getProtectedChannelIds()
    };
  }

  async function handleReaction(reaction, user, enabled) {
    const { message, emoji } = reaction;
    const roleId = PANELS[message.id]?.[emoji.name?.replace(/\uFE0F/g, "")];
    if (!roleId || user.bot || message.channelId !== ROLES_CHANNEL) return;
    const guild = message.guild || message.client.guilds.cache.get(guildId);
    if (guild?.id !== guildId) return;
    await mutex.run(`reaction:${user.id}:${roleId}`, async () => {
      const member = await guild.members.fetch(user.id).catch(error => {
        if (Number(error.code) === 10007) return null;
        throw error;
      });
      if (!member || member.user.bot) return;
      const current = await guildRoleSnapshot(guild);
      if (!current) return;
      const role = current.roles.get(roleId), channels = current.channels;
      if (!maySelfAssignRole({ guildId, role, channels, mode: "reaction", ...selfServicePolicy() })) return;
      await member.roles[enabled ? "add" : "remove"](roleId, "AVL reaction roles");
    });
  }

  async function observe(previous, member) {
    if (member.guild.id !== guildId || member.user.bot) return;
    const tracked = stickyRoles(member.guild.roles.cache, getRings(), excluded);
    if (![...tracked].some(id => previous.roles.cache.has(id) !== member.roles.cache.has(id))) return;
    const key = member.id;
    await mutex.run("members", async () => {
      const records = read().members || {};
      const prior = records[key];
      if (!prior || prior.joined !== member.joinedTimestamp) return;
      const roles = [...member.roles.cache.keys()].filter(id => tracked.has(id)).sort();
      if (JSON.stringify(roles) === JSON.stringify(prior.roles)) return;
      await write(current => ({ ...current, members: { ...current.members, [key]: { ...prior, roles } } }));
    });
  }

  async function readOptOuts(guild) {
    const state = read();
    const exclusions = { ...state.border_opt_outs };
    let before;
    let newest;
    for (;;) {
      const query = new URLSearchParams({ action_type: String(AuditLogEvent.MemberRoleUpdate), limit: "100" });
      if (before) query.set("before", before);
      const result = await guild.client.rest.get(Routes.guildAuditLog(guild.id), { query });
      const entries = result.audit_log_entries;
      const recent = state.audit_cursor
        ? entries.filter(entry => BigInt(entry.id) > BigInt(state.audit_cursor))
        : entries;
      if (!recent.length) break;
      applyBorderOptOuts(recent, exclusions);
      newest ||= recent[0].id;
      before = entries.at(-1).id;
      if (recent.length < entries.length) break;
      if (entries.length < 100) break;
    }
    return { exclusions, newest };
  }

  async function reconcile(guild) {
    if (guild?.id !== guildId) return;
    await mutex.run("members", async () => {
      const currentRoles = await guildRoleSnapshot(guild);
      if (!currentRoles) return;
      const { roles } = currentRoles;
      const members = await fetchMembers(guild.client);
      const tracked = stickyRoles(roles, getRings(), excluded);
      const { exclusions, newest } = await readOptOuts(guild);
      const previous = read();
      const snapshots = { ...previous.members };
      for (const member of members.values()) {
        // Let the verification bots finish their initial join processing first.
        if (member.user.bot || !member.joinedTimestamp || now() - member.joinedTimestamp < 30_000) continue;
        const saved = snapshots[member.id];
        const rejoined = saved && saved.joined !== member.joinedTimestamp;
        const missing = rejoined ? saved.roles.filter(id => !BORDER_ROLE_IDS.includes(id) &&
          roles.has(id) && tracked.has(id) && !member.roles.cache.has(id)) : [];
        const borders = BORDER_ROLE_IDS.filter(id =>
          !member.roles.cache.has(id) && !exclusions[member.id]?.includes(id));
        const sticky = new Set([...member.roles.cache.keys()].filter(id => tracked.has(id)));
        let retry = false;
        for (const id of [...missing, ...borders]) {
          try {
            if (BORDER_ROLE_IDS.includes(id)) {
              // Members, audit pages and previous grants may have taken time. Check this grant
              // against current role/channel metadata and league purposes immediately before adding it.
              const current = await guildRoleSnapshot(guild);
              if (!current || !maySelfAssignRole({ guildId, role: current.roles.get(id),
                channels: current.channels, mode: "divider", ...selfServicePolicy() })) continue;
            } else if (!roles.get(id)?.editable) {
              throw new Error("role is above AVL or managed by Discord");
            }
            // A single-role endpoint preserves updates from verification and other bots.
            await member.roles.add(id, missing.includes(id) ? "Restore AVL sticky role on rejoin" : "AVL divider role");
            if (tracked.has(id)) sticky.add(id);
          } catch (error) {
            if (Number(error.code) === 10007) { retry = Boolean(rejoined); break; }
            if (missing.includes(id)) retry = true;
            console.warn(`AVL member roles will retry ${id} for ${member.id}: ${safeErrorMessage(error)}`);
          }
        }
        if (!retry) snapshots[member.id] = { joined: member.joinedTimestamp, roles: [...sticky].sort() };
      }
      if (JSON.stringify(snapshots) === JSON.stringify(previous.members) &&
          JSON.stringify(exclusions) === JSON.stringify(previous.border_opt_outs) && !newest) return;
      await write(current => ({ ...current, members: snapshots, border_opt_outs: exclusions,
        audit_cursor: newest || current.audit_cursor }));
    });
  }

  return { handleReaction, observe, reconcile };
}

module.exports = { createMemberRoles, stickyRoles, applyBorderOptOuts, BORDER_ROLE_IDS, PANELS, ROLES_CHANNEL };
