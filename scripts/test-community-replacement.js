process.env.BORDER_ROLE_IDS = "fixture-teams,fixture-legacy,fixture-end,fixture-status,fixture-custom";
process.env.LEGACY_END_ROLE_ID = "fixture-end";
process.env.REACTION_ROLES_CHANNEL_ID = "fixture-reactions";
const assert = require("node:assert/strict");
const { Collection } = require("discord.js");
const { createMemberRoles, BORDER_ROLE_IDS } = require("../src/member-roles");
const { createGiveaways, giveawayCommand, parseDuration, drawWinners, JOIN_PREFIX } = require("../src/giveaways");

async function checkMemberRoles() {
  const [teams, legacy, misc] = BORDER_ROLE_IDS;
  const roles = new Collection(BORDER_ROLE_IDS.map(id => [id, { id, editable: true }]));
  roles.get(legacy).position = 40;
  roles.get(misc).position = 30;
  const ring = { id: "ring", editable: true, position: 35 };
  roles.set(ring.id, ring);
  const me = { user: { bot: false }, id: "member", joinedTimestamp: 50_000, roles: { cache: new Collection() } };
  const bot = { user: { bot: true }, id: "bot", joinedTimestamp: 50_000, roles: { cache: new Collection() } };
  const calls = [];
  const entries = [{ id: "100", user_id: "member", target_id: "member", changes: [
    { key: "$remove", new_value: [{ id: teams }] }
  ] }];
  const guild = { id: "guild", roles: { cache: roles, fetch: async () => roles },
    channels: { fetch: async () => new Map([["channel", { id: "channel", guildId: "guild", permissionOverwrites: { cache: new Map() } }]]) },
    client: { rest: { get: async () => ({ audit_log_entries: entries }) } } };
  guild.channels.cache = await guild.channels.fetch();
  guild.roles.everyone = { permissions: { bitfield: 0n } };
  for (const role of roles.values()) Object.assign(role, { guild, permissions: { bitfield: 0n } });
  me.guild = guild;
  me.roles.add = async id => { calls.push(id); me.roles.cache.set(id, roles.get(id)); };
  let state = { members: { member: { joined: 1000, roles: ["ring", "deleted"] } } };
  const service = createMemberRoles({ guildId: guild.id, read: () => state, write: async update => { state = update(state); },
    getProtectedRoleIds: () => new Set(), getProtectedChannelIds: () => new Set(),
    getRings: () => [], fetchMembers: async () => new Collection([[me.id, me], [bot.id, bot]]), now: () => 100_000 });
  await service.reconcile(guild);
  assert.deepEqual(calls, ["ring", ...BORDER_ROLE_IDS.slice(1)]);
  assert.deepEqual(state.border_opt_outs, { member: [teams] });
  assert.equal(state.audit_cursor, "100");
  assert(!state.members.bot);
  const old = { roles: { cache: new Collection(me.roles.cache) } };
  me.roles.cache.delete("ring");
  await service.observe(old, me);
  assert.deepEqual(state.members.member.roles, []);
  me.joinedTimestamp += 1000;
  await service.reconcile(guild);
  assert.equal(calls.filter(id => id === "ring").length, 1, "A revoked role must not be restored");
}

async function checkGiveaways() {
  const cmd = giveawayCommand().toJSON();
  assert.deepEqual(cmd.options.map(option => option.name), ["create", "end", "reroll", "cancel", "participants", "list"]);
  assert.equal(parseDuration("1h 30m"), 5_400_000);
  assert.equal(parseDuration("1 week"), 604_800_000);
  assert.equal(parseDuration("a long time"), null);
  assert.deepEqual(drawWinners(["a", "a", "b"], 2, ["b"], () => 0), ["a"]);
  const messages = new Collection();
  const sent = [];
  const { PermissionFlagsBits: P, PermissionsBitField, ChannelType } = require("discord.js");
  let rights = [P.ViewChannel, P.ReadMessageHistory, P.SendMessages];
  const channel = { id: "channel", guildId: "guild", type: ChannelType.GuildText,
    permissionsFor: () => new PermissionsBitField(rights),
    isTextBased: () => true,
    messages: { fetch: async () => messages, edit: async (id, payload) => { messages.get(id).edit = payload; } },
    send: async payload => {
      sent.push(payload);
      const msg = { id: String(sent.length), author: { id: "AVL" }, content: payload.content };
      messages.set(msg.id, msg);
      return msg;
    }
  };
  const guild = { id: "guild", client: { user: { id: "AVL" } }, channels: { cache: new Map([[channel.id, channel]]), fetch: async () => channel },
    members: { fetch: async () => new Map([["entrant", { user: { bot: false } }]]) } };
  let now = 200;
  const record = { id: "id", channel_id: "channel", host_id: "host", prize: "Prize", ends_at: 100_000,
    winner_count: 1, entries: [], status: "open" };
  const state = { id: record };
  const adapters = { guildId: guild.id, now: () => now, read: () => state, write: async (id, value) => { state[id] = value; } };
  let service = createGiveaways(adapters);
  await service.reconcile(guild);
  assert.equal(state.id.message_id, "1");
  const interaction = { user: { id: "entrant" }, guildId: guild.id, channelId: "channel", message: { id: "1" },
    customId: JOIN_PREFIX + "id", deferReply: async () => {}, editReply: async () => {} };
  await service.handleButton(interaction);
  assert.deepEqual(state.id.entries, ["entrant"]);
  await service.handleButton(interaction);
  assert.deepEqual(state.id.entries, []);
  await service.handleButton(interaction);
  service = createGiveaways(adapters);
  now = 150_000;
  await service.reconcile(guild);
  assert.equal(state.id.status, "ended");
  assert.deepEqual(state.id.all_winners, ["entrant"]);
  assert.deepEqual(messages.get("1").edit.components, []);
  assert.deepEqual(sent[1].allowedMentions.users, ["entrant"]);
  await service.reconcile(guild);
  assert.equal(sent.length, 2);
  const id = "10000743387838869";
  state.id = { ...state.id, id, message_id: "10000743387838869",
    entries: Array.from({ length: 14 }, (_, i) => String(i + 101)) };
  state[id] = state.id;
  let page;
  const staff = { guildId: guild.id, guild, user: { id: "host" }, memberPermissions: { has: () => true },
    options: { getSubcommand: () => "participants", getString: () => id },
    deferReply: async () => {}, editReply: async payload => { page = payload; },
    update: async payload => { page = payload; } };
  await service.handleCommand(staff);
  assert.match(page.embeds[0].footer.text, /Page 1 of 2/);
  staff.customId = page.components[0].components.find(button => button.label === "Forward").custom_id;
  await service.handleButton(staff);
  assert.match(page.embeds[0].footer.text, /Page 2 of 2/);
  assert.equal(page.embeds[0].description.split("\n").length, 4);
  const host = { ...staff, member: { roles: [require('../src/config').pickups.hostRoleId] },
    memberPermissions: { has: () => false }, reply: async payload => { page = payload; } };
  await service.handleCommand(host);
  assert.match(page.embeds[0].footer.text, /Page 1/, 'the giveaway owner with only the Host role can list entrants');
  await service.handleButton({ ...host, user: { id: 'other-host' } });
  assert.match(page.content, /restricted/, 'a different Host cannot page through the private entrant list');
  rights = [];
  const options = { getSubcommand: () => "list" };
  const op = { ...staff, options, channel };
  state[id].status = "open";
  await service.handleCommand(op);
  assert.match(page.content, /No active giveaways/);
  let denial;
  await service.handleButton({ ...staff, reply: async p => { denial = p; } });
  assert.match(denial.content, /restricted/);
  rights = [P.ViewChannel, P.ReadMessageHistory];
  await service.handleCommand(op);
  assert.match(page.content, /Prize/);
  options.getSubcommand = () => "create";
  options.getString = () => "1h";
  options.getChannel = () => channel;
  const before = sent.length;
  await service.handleCommand(op);
  assert.match(page, /where you can read and post/);
  assert.equal(sent.length, before);
}

(async () => {
  await checkMemberRoles();
  await checkGiveaways();
  console.log("AVL border opt-outs, sticky roles and restart-safe giveaway lifecycle passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
