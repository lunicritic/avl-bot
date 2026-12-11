const assert = require("assert/strict");
const fs = require("fs");
const vm = require("vm");
const acorn = require("acorn");
const { captainsListPayload } = require("../src/captains-list");
const { callerCanAccess } = require("../src/channel-permissions");
const { PermissionFlagsBits, PermissionsBitField } = require("discord.js");
const { createCommands } = require("../src/bot");

async function run() {
  const data = { season: { id: "s5" }, seasonTeams: [], teams: [], people: [] };
  // Application and TEAMS order intentionally differ, as in the live season.
  for (let slot = 8; slot >= 1; slot--) {
    data.seasonTeams.push({ season_id: "s5", team_id: `team${slot}`, status: "active", registration_status: "enrolled",
      teams_slot_number: slot, slot_number: 9 - slot, captain_person_id: `person${slot}` });
    data.teams.push({ id: `team${slot}`, name: `Team ${slot}`, emoji: `<:team${slot}:${slot}>` });
    data.people.push({ id: `person${slot}`, discord_id: `${100 + slot}` });
  }
  data.seasonTeams.push({ season_id: "s5", team_id: "applicant", status: "active", registration_status: "temp", slot_number: 1 },
    { season_id: "s5", team_id: "former", status: "disbanded", registration_status: "enrolled", teams_slot_number: 1 },
    { season_id: "s4", team_id: "old", status: "active", slot_number: 1 });
  const snapshot = structuredClone(data);
  const payload = captainsListPayload(data);
  assert.equal(payload.content, Array.from({ length: 8 }, (_, index) => {
    const slot = index + 1;
    return `<:team${slot}:${slot}> **Team ${slot}** led by <@${100 + slot}>`;
  }).join("\n"));
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.deepEqual(data, snapshot, "listing Captains does not mutate roster data");
  assert.equal(captainsListPayload({ ...data, seasonTeams: [] }), null);
  assert.equal(captainsListPayload({ ...data, season: { id: "s4" }, teams: [{ id: "old", name: "Old *Team*" }] }).content,
    "**Old \\*Team\\*** led by Captain not assigned");
  const command = createCommands().find((entry) => entry.name === "avlcaptains")?.toJSON();
  assert.ok(command, "slash command is registered");
  assert.equal(command.options?.length || 0, 0);

  const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
  const handler = acorn.parse(source, { ecmaVersion: "latest" }).body.find((entry) => entry.id?.name === "handleAvlCaptainsCommand");
  let deferred = false, sent = null, reply;
  const channel = { guildId: "guild", permissionsFor: id => new PermissionsBitField(
    id === "writer" ? [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages] : []) };
  channel.send = async body => { assert.ok(deferred); sent = { kind: "formatting", body }; return { channelId: "format-channel" }; };
  const invoke = id => context.handleAvlCaptainsCommand({ user: { id }, guildId: "guild",
    editReply: async content => { reply = content; } });
  const context = vm.createContext({ callerCanAccess, captainsListPayload, isCouncilMember: event => event.user.id !== 'outsider', loadData: () => data,
    ensureEphemeralDeferred: async () => { deferred = true; },
    fetchBotChannel: async kind => { assert.equal(kind, "formatting"); return channel; }
  });
  vm.runInContext(source.slice(handler.start, handler.end), context);
  await invoke("outsider");
  assert.match(reply, /Only Council/);
  assert.equal(sent, null);
  await invoke("reader");
  assert.equal(sent, null);
  assert.match(reply, /permission/);
  await invoke("writer");
  assert.equal(sent.kind, "formatting");
  assert.deepEqual(sent.body, payload);
  assert.equal(reply, "Posted the team Captains in <#format-channel>.");
  sent = null;
  data.seasonTeams = [];
  await invoke("writer");
  assert.equal(sent, null, "empty seasons do not post a misleading public list");
  assert.match(reply, /no enrolled teams/);
  const checkPoll = acorn.parse(source, { ecmaVersion: "latest" }).body.find(entry => entry.id?.name === "handlePickemsView");
  const pollContext = vm.createContext({ callerCanAccess, ensureEphemeralDeferred: async () => {},
    getMatchFromInteraction: async () => ({ data: { state: {} }, match: { id: "match" } }),
    findPickemPoll: () => ({ channel_id: "poll" }) });
  vm.runInContext(source.slice(checkPoll.start, checkPoll.end), pollContext);
  await pollContext.handlePickemsView({ user: { id: "reader" }, guildId: "guild",
    guild: { channels: { cache: new Map([["poll", channel]]) } }, editReply: async content => { reply = content; } });
  assert.match(reply, /access to the original poll/);
  console.log("Captain list command and source channel permission tests passed.");
}

run().catch((error) => { console.error(error); process.exitCode = 1; });
