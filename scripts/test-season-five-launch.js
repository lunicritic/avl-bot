process.env.S5_LAUNCH_BANNER_CHANNEL_IDS = "banner-a,banner-b,banner-c,banner-d";
process.env.ANNOUNCEMENTS_CHANNEL_ID = "fixture-announcements";
process.env.S5_LAUNCH_SEASON_CATEGORY_ID = "10000385230987592";
process.env.S5_LAUNCH_REGISTRATION_CATEGORY_ID = "10000553441052121";
const assert = require("assert/strict");
const { Collection } = require("discord.js");
const { createSeasonFiveLaunch, launchAllowed, launchPanel, BANNER_CHANNELS,
  ANNOUNCEMENT, ANNOUNCEMENT_CHANNEL } = require("../src/season-five-launch");

async function main() {
  assert(!launchAllowed({ member: { roles: ["moderator"] } }, "council"));
  assert(!launchAllowed({ memberPermissions: { has: () => true }, member: { roles: [] } }, "council"), "administrator alone cannot launch");
  assert(launchAllowed({ member: { roles: ["council"] } }, "council"));
  assert(launchAllowed({ member: { roles: { cache: new Collection([["council", {}]]) } } }, "council"));
  assert(!launchPanel().components[0].toJSON().components[0].disabled);
  assert(launchPanel({ status: "running" }).components[0].toJSON().components[0].disabled);
  assert(launchPanel({ completed_at: "now" }).components[0].toJSON().components[0].disabled);
  let state = {}, sequence = 0, ambiguousFailure = true, guildEdits = 0, applicationRuns = 0;
  const sent = [], channels = new Map(), permissions = [];
  const channel = (id) => {
    if (channels.has(id)) return channels.get(id);
    const messages = new Collection();
    const value = { id, client: { user: { id: "bot" } },
      messages: { fetch: async ({ before, limit }) => {
        const page = [...messages.values()].reverse().filter((m) => !before || Number(m.id) < Number(before)).slice(0, limit);
        return new Collection(page.map((m) => [m.id, m]));
      } },
      setName: async (name) => { value.name = name; },
      permissionOverwrites: { edit: async (...args) => permissions.push(args) },
      send: async (payload, webhookId) => {
        const message = { id: String(++sequence), webhookId, author: { id: "bot" }, createdTimestamp: Date.now(),
          content: payload.content || "", attachments: new Collection((payload.files || []).map((file) => [file.name, file])) };
        messages.set(message.id, message); sent.push({ channel: id, payload, webhookId });
        if (id === BANNER_CHANNELS[3] && ambiguousFailure) { ambiguousFailure = false; throw new Error("Connection lost after Discord accepted send"); }
        return message;
      } };
    channels.set(id, value); return value;
  };
  const options = { loadState: () => state, saveState: (value) => { state = structuredClone(value); },
    flushDataStore: async () => {}, fetchChannel: async (id) => channel(id),
    getWebhook: async (value) => ({ id: `hook-${value.id}`, send: (payload) => value.send(payload, `hook-${value.id}`) }),
    sendApplicationPanel: async (value, publish) => { applicationRuns++; await publish(value, "application-message", { content: "Apply here" }); },
    applicationChannelId: "applications", bannerPath: "banner.png" };
  const guild = { id: "guild", edit: async (payload) => { guildEdits++; assert.equal(payload.name, "AVL Season V"); assert(payload.icon.endsWith("AVL_S5_WEBHOOK.png")); } };
  let service = createSeasonFiveLaunch(options);
  await assert.rejects(service.run(guild, "captain"), /Connection lost/);
  assert.equal(state.s5_launch.status, "failed");
  assert.equal(sent.length, 4);
  service = createSeasonFiveLaunch(options); // resume with persisted progress
  await service.run(guild, "captain");
  assert.equal(state.s5_launch.status, "completed");
  assert.equal(guildEdits, 1);
  assert.equal(applicationRuns, 1);
  for (const id of BANNER_CHANNELS) assert.equal(sent.filter((m) => m.channel === id).length, 1, "no repeated banners after an ambiguous send");
  const announcements = sent.filter((m) => m.channel === ANNOUNCEMENT_CHANNEL);
  assert.equal(announcements.length, 2);
  assert(announcements[0].payload.files);
  assert.equal(announcements[1].payload.content, ANNOUNCEMENT);
  assert(ANNOUNCEMENT.includes("4 Rounds of Swiss Qualifiers"));
  assert(announcements.every((m) => m.webhookId && m.payload.username === "AVL Season V"));
  assert.deepEqual(permissions[0].slice(0, 2), ["guild", { ViewChannel: null }]);
  assert.equal(channel("10000385230987592").name, "AVL Season V");
  assert.equal(channel("10000553441052121").name, "Registration");
  const count = sent.length;
  await service.run(guild, "captain");
  assert.equal(sent.length, count, "completed launch is idempotent");
  assert.equal(applicationRuns, 1);
  console.log("Season V launch authorization, recovery, announcement order and permissions tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
