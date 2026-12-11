const assert = require("node:assert/strict");
const { PermissionFlagsBits: P, PermissionsBitField } = require("discord.js");
const { maySelfAssignRole, protectedSelfServiceChannelIds } = require("../src/self-service-roles");

// Public builds configure their panels. The private build uses its bundled configuration.
process.env.REACTION_ROLES_CHANNEL_ID = "fixture-panel-channel";
process.env.REACTION_ROLE_PANELS_JSON = JSON.stringify({ panel: { mark: "opt-in" } });
process.env.BORDER_ROLE_IDS = "fixture-divider";
const { createMemberRoles, PANELS, ROLES_CHANNEL, BORDER_ROLE_IDS } = require("../src/member-roles");

const bits = (...flags) => new PermissionsBitField(flags);
const guild = { id: "guild", client: {}, roles: { everyone: { permissions: bits() }, cache: new Map() },
  channels: { cache: new Map() } };
const [panel, mapping] = Object.entries(PANELS)[0];
const [emoji, id] = Object.entries(mapping)[0];
const role = { id, guild, managed: false, editable: true, permissions: bits() };
guild.roles.cache.set(id, role);
const overwrites = new Map();
const room = { id: "general", guildId: guild.id, parentId: null, permissionOverwrites: { cache: overwrites } };
guild.channels.cache.set(room.id, room);
const protectedRoleIds = new Set();
const protectedChannelIds = new Set(["private", "application-category"]);
const eligible = mode => maySelfAssignRole({ guildId: guild.id, role, mode, channels: guild.channels.cache,
  protectedRoleIds, protectedChannelIds });
assert.ok(eligible("reaction") && eligible("divider"));
role.permissions = bits(P.ManageMessages);
assert.equal(eligible("reaction"), false);
role.permissions = bits(P.ViewChannel);
assert.ok(eligible("reaction")); assert.equal(eligible("divider"), false);
role.permissions = bits();
overwrites.set(id, { allow: bits(P.ViewChannel), deny: bits() });
assert.ok(eligible("reaction")); assert.equal(eligible("divider"), false);
overwrites.get(id).allow = bits(P.ManageWebhooks);
assert.equal(eligible("reaction"), false);
overwrites.get(id).allow = bits(P.ViewChannel);
room.parentId = "application-category";
assert.equal(eligible("reaction"), false);
room.parentId = null;
protectedChannelIds.add(room.id);
overwrites.set(id, { allow: bits(), deny: bits(P.ViewChannel) });
assert.equal(eligible("reaction"), false);
overwrites.clear();
role.permissions = bits(P.ViewChannel);
assert.equal(eligible("reaction"), false, "A guild permission also cannot open the protected channel");
overwrites.set(guild.id, { allow: bits(), deny: bits(P.ViewChannel) });
assert.ok(eligible("reaction"));
overwrites.clear(); role.permissions = bits(); protectedChannelIds.delete(room.id);
protectedRoleIds.add(id); assert.equal(eligible("reaction"), false); protectedRoleIds.delete(id);
role.permissions = null; assert.equal(eligible("reaction"), false); role.permissions = bits();
role.managed = true; assert.equal(eligible("reaction"), false); role.managed = false;
const config = { channels: { matchLinks: "links", staffChat: "staff" },
  resultBuilder: { slots: [{ officialsChannelKind: "resultBuilder", matchLinksChannelKind: "matchLinks" }] },
  resultBuilderSimulation: { officialsChannelId: "simulation" }, applications: { categoryId: "applications" } };
assert.deepEqual(protectedSelfServiceChannelIds(config, "assistant", ["moved-application"]),
  new Set(["links", "assistant", "staff", "simulation", "applications", "moved-application"]));

async function integration() {
  let roleFetches = 0, channelFetches = 0;
  const updates = [];
  guild.roles.fetch = async () => { roleFetches++; return guild.roles.cache; };
  guild.channels.fetch = async () => { channelFetches++; return guild.channels.cache; };
  guild.members = { fetch: async userId => ({ user: { bot: false }, roles: {
    add: async () => updates.push([userId, "add"]), remove: async () => updates.push([userId, "remove"]) } }) };
  const service = createMemberRoles({ guildId: guild.id, getRings: () => [], getProtectedRoleIds: () => protectedRoleIds,
    getProtectedChannelIds: () => protectedChannelIds });
  const reaction = { message: { id: panel, channelId: ROLES_CHANNEL, guild }, emoji: { name: emoji } };
  await Promise.all(["first", "second"].map(userId => service.handleReaction(reaction, { id: userId }, true)));
  await service.handleReaction(reaction, { id: "first" }, false);
  assert.deepEqual(updates.sort(), [["first", "add"], ["first", "remove"], ["second", "add"]]);
  assert.equal(roleFetches, 1); assert.equal(channelFetches, 1);
  protectedRoleIds.add(id);
  await service.handleReaction(reaction, { id: "third" }, true);
  await service.handleReaction(reaction, { id: "first" }, false);
  protectedRoleIds.delete(id);
  const newPrivateRoom = { ...room, id: "private", permissionOverwrites: { cache: new Map([
    [id, { allow: bits(P.ViewChannel), deny: bits() }]
  ]) } };
  guild.channels.cache.set(newPrivateRoom.id, newPrivateRoom);
  await service.handleReaction(reaction, { id: "third" }, true);
  assert.equal(updates.length, 3, "Gateway updates and protected purposes stop both mutation routes");

  const border = { ...role, id: BORDER_ROLE_IDS[0], permissions: bits() };
  guild.roles.cache.set(border.id, border);
  guild.client.rest = { get: async () => ({ audit_log_entries: [] }) };
  let additions = 0;
  const member = { user: { bot: false }, id: "member", joinedTimestamp: 1, roles: {
    cache: new Map(), add: async () => { additions++; } } };
  const reconciliation = createMemberRoles({ guildId: guild.id, getRings: () => [],
    getProtectedRoleIds: () => protectedRoleIds, getProtectedChannelIds: () => protectedChannelIds,
    read: () => ({}), write: async () => {}, fetchMembers: async () => {
      guild.roles.cache.set(border.id, { ...border, permissions: bits(P.Administrator) });
      return new Map([[member.id, member]]);
    } });
  await reconciliation.reconcile(guild);
  assert.equal(additions, 0, "A divider that gains an elevated permission while members are fetched must be skipped");
}
integration().then(() => console.log("Self-service role checks passed.")).catch(error => {
  console.error(error); process.exitCode = 1;
});
