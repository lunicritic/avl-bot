const assert = require("node:assert/strict");
const { PermissionsBitField, PermissionFlagsBits: P } = require("discord.js");
const { createPanelAccess, publishPanelWebhook, assertPanelOverwrites, managedPanelIds, hasManagedPanelAccess } = require("../src/result-builder-access");

(async () => {
  let state = {}, failWrite = false, failDiscord = false, offline = false;
  let attempts = 0;
  const cache = new Map();
  const channel = { id: "room", guildId: "guild", guild: { channels: { fetch: async () => {
    if (offline) throw Error("temporarily offline");
    return channel;
  } } }, permissionOverwrites: { cache,
    edit: async (id, patch, { type }) => {
      attempts++;
      if (failDiscord) throw Error("denied");
      const prev = cache.get(id);
      const allow = new PermissionsBitField(prev?.allow.bitfield || 0n);
      const deny = new PermissionsBitField(prev?.deny.bitfield || 0n);
      for (const [k, v] of Object.entries(patch)) {
        allow.remove(P[k]); deny.remove(P[k]);
        if (v === true) allow.add(P[k]); if (v === false) deny.add(P[k]);
      }
      cache.set(id, { type, allow, deny });
    },
    delete: async id => { if (failDiscord) throw Error("denied"); cache.delete(id); }
  }};
  const connect = () => createPanelAccess({ read: () => structuredClone(state), save: async (_id, fields) => {
    if (failWrite) throw Error("database unavailable");
    state = { ...state, ...structuredClone(fields) };
  }, guildId: "guild" });
  const g = (api, id) => api.grant("m", channel, "links", id, 1, "grant");
  const r = (api, id) => api.revoke("m", channel, "links", id, "remove");
  let api = connect();
  failWrite = true;
  await assert.rejects(g(api, "u"), /database/); assert.equal(attempts, 0);
  failWrite = false;
  await channel.permissionOverwrites.edit("u", { ViewChannel: false, AttachFiles: true }, { type: 1 });
  await g(api, "u");
  await channel.permissionOverwrites.edit("u", { EmbedLinks: true }, { type: 1 });
  assert.equal(state.panel_access["room:u"].previous.ViewChannel, false);
  failDiscord = true;
  await assert.rejects(g(api, "other"), /denied/);
  assert(state.panel_access["room:u"]); assert(state.panel_access["room:other"]);
  await assert.rejects(r(api, "u"), /denied/); assert(state.panel_access["room:u"].revoking);
  await assert.rejects(g(api, "u"), /pending/);
  failDiscord = false; offline = true; api = connect();
  await assert.rejects(r(api, "u"), /offline/); assert(state.panel_access["room:u"].revoking);
  offline = false; await r(api, "u"); await r(api, "other");
  const restored = cache.get("u");
  assert(restored.deny.has(P.ViewChannel)); assert(restored.allow.has(P.AttachFiles | P.EmbedLinks));
  assert(!restored.allow.has(P.ReadMessageHistory)); assert(!restored.deny.has(P.SendMessages));
  assert.deepEqual(state.panel_access, {});
  await assert.rejects(g(api, "guild"), /everyone/);
  await g(api, "clean"); await r(api, "clean"); assert(!cache.has("clean"));
  state.permission_official_ids = ["legacy"]; state.preflight_permission_ids = ["legacy"];
  await channel.permissionOverwrites.edit("legacy", { ViewChannel: true, ManageMessages: true }, { type: 1 });
  await api.revoke("m", channel, "officials", "legacy", "end");
  assert(cache.get("legacy").allow.has(P.ManageMessages)); assert(!cache.get("legacy").allow.has(P.ViewChannel));
  assert.deepEqual(state.preflight_permission_ids, []); assert.deepEqual(state.permission_official_ids, []);
  const marker = { id: "marker", webhookId: "hook", channelId: "room" };
  let sends = 0, edits = 0, remembers = 0;
  channel.messages = { fetch: async () => marker };
  const options = { channel, guildId: "guild", hookId: "hook", payload: { content: "fixture" },
    findHook: async () => ({ id: "hook", guildId: "guild", channelId: "room" }),
    createMarker: async () => { sends++; return marker; }, remember: async () => { remembers++; },
    edit: async (id, payload) => { assert.equal(id,"marker"); edits++; return payload; } };
  await assert.rejects(publishPanelWebhook({ ...options, findHook: async () => ({ id:"hook", guildId:"guild", channelId:"elsewhere" }) }), /does not belong/);
  assert.equal(sends, 0); assert.equal(edits, 0);
  marker.channelId = "elsewhere"; await assert.rejects(publishPanelWebhook(options), /not be verified/);
  assert.equal(remembers, 0); assert.equal(edits, 0);
  marker.channelId = "room"; await publishPanelWebhook(options);
  await publishPanelWebhook({ ...options, existingId: marker.id });
  assert.equal(edits, 2); assert.equal(remembers, 1); assert.equal(sends, 2);
  const permissions = bits => new PermissionsBitField(bits);
  const override = (id, allow = [], deny = []) => ({ id, allow: permissions(allow), deny: permissions(deny) });
  const room = { guildId: 'guild', client: { user: { id: 'bot' } }, permissionOverwrites: { cache: new Map() } };
  const members = new Set(['current']), tracked = new Set(['current', 'previous']);
  assert.throws(() => assertPanelOverwrites(room, tracked, members), /explicit/);
  room.permissionOverwrites.cache.set('guild', override('guild', [], [P.ViewChannel]));
  room.permissionOverwrites.cache.set('current', override('current', [P.ViewChannel]));
  assert.doesNotThrow(() => assertPanelOverwrites(room, tracked, members));
  for (const id of ['previous', 'untracked', 'role-wide']) {
    room.permissionOverwrites.cache.set(id, override(id, [P.ViewChannel]));
    assert.throws(() => assertPanelOverwrites(room, tracked, members), /outdated/);
    room.permissionOverwrites.cache.delete(id);
  }
  const unapproved = { ...options, verifyAudience: async () => { throw Error('channel audience changed'); } };
  const before = edits;
  await assert.rejects(publishPanelWebhook(unapproved), /audience changed/);
  assert.equal(edits, before);

  const source = require('fs').readFileSync(require.resolve('../src/bot'), 'utf8');
  const functions = ['occupiedResultBuilderSlotIndexes', 'resultBuilderAudiencePlan', 'matchLinkAudience', 'ensureResultBuilderSlot'];
  const nodes = require('acorn').parse(source, { ecmaVersion: 'latest' }).body.filter(node => functions.includes(node.id?.name));
  const vm = require('vm');
  const fixture = { state: { result_builders: [] }, matches: [] };
  const match = { id: 'ongoing', team_a_id: 'A', team_b_id: 'B' };
  const builder = { match_id: match.id, slot_index: 1, status: 'awaiting_score', match_link_released: true, captain_link_level: 2,
    officials: { main_referee: 'old' }, permission_official_ids: ['old'],
    match_link_permission_ids: ['formerCaptain', 'vice', 'old', 'teamRoleA'] };
  const env = vm.createContext({ managedPanelIds, hasManagedPanelAccess,
    activeResultBuilders: require('../src/result-builder').activeResultBuilders,
    resultBuilderForMatch: require('../src/result-builder').resultBuilderForMatch,
    resultBuilderSlotIndex: b => b.slot_index, loadData: () => fixture,
    config: { channels: { o1: 'one', l1: 'oneLink', o2: 'two', l2: 'twoLink' },
      resultBuilder: { slots: [{ officialsChannelKind: 'o1', matchLinksChannelKind: 'l1' }, { officialsChannelKind: 'o2', matchLinksChannelKind: 'l2' }] } },
    updateResultBuilder: (id, patch) => ({ match_id: id, ...patch }),
    resultBuilderOfficials: () => ({ main_referee: 'current' }), resultBuilderOfficialIds: record => Object.values(record),
    resultBuilderLeadershipIds: () => ({ captainIds: ['captain'], viceCaptainIds: ['vice'] }),
    getTeamById: (_data, id) => ({ discord_role_id: 'teamRole' + id }) });
  vm.runInContext(nodes.map(node => source.slice(node.start, node.end)).join('\n'), env);
  const plan = env.resultBuilderAudiencePlan(fixture, match, builder);
  assert.deepEqual([...plan.room.remove], ['old']);
  assert.deepEqual([...plan.room.add], ['current']);
  assert.deepEqual([...plan.link.remove], ['formerCaptain', 'vice', 'old', 'teamRoleA']);
  assert.deepEqual([...plan.link.add], ['current', 'captain']);
  const hidden = { ...builder, match_link_refresh_hidden_at: new Date().toISOString(), pending_captain_link_level: 1 };
  assert.deepEqual([...env.matchLinkAudience(fixture, match, hidden).members], ['current']);
  const retry = env.resultBuilderAudiencePlan(fixture, match, { ...builder, permission_official_ids: ['current'],
    panel_access: { 'room:current': { kind: 'officials', id: 'current', grant_pending: true } } });
  assert.deepEqual([...retry.room.add], ['current'], 'restart retries a journaled but unfinished surviving grant');
  fixture.state.result_builders = [{ match_id: 'old', slot_index: 1, status: 'hidden', preflight_permission_ids: ['legacy'] }];
  assert.equal(env.ensureResultBuilderSlot('new').slot_index, 2, 'legacy-only residual access reserves the slot');
  fixture.state.result_builders = [{ match_id: 'starting', slot_index: 1, slot_reserved: true, status: 'preparing_panel' }];
  assert.equal(env.ensureResultBuilderSlot('new').slot_index, 2, 'in-flight reservation owns the slot before the first grant');
  fixture.state.result_builders = [{ ...builder, panel_access: {} }];
  assert.equal(env.ensureResultBuilderSlot('new').slot_index, 2, 'active slots with no journal still have owners');
  console.log("Match panel access and route checks passed.");
})().catch(err => { console.error(err); process.exitCode = 1; });
