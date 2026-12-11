const assert = require("assert/strict");
const { ChannelType } = require("discord.js");
const { createMemberCountWorker, syncMemberCountChannel } = require("../src/member-count-channel");

async function main() {
  let count = 512;
  const membersForCount = (size) => Array.from({ length: size }, (_, index) => ({ user: { id: String(index + 1), bot: index % 2 === 0 } }));
  let fetchMembers = async () => membersForCount(count);
  const edits = [];
  const channel = {
    guild: { id: "avl" }, type: ChannelType.GuildVoice, name: "All Members: 500",
    async setName(name) { edits.push(name); this.name = name; }
  };
  const guild = {
    members: { cache: { size: 1 }, fetch: () => fetchMembers() },
    channels: { async fetch(id, options) {
      assert.equal(id, "counter"); assert.equal(options.force, true); return channel;
    } }
  };
  const client = {
    guilds: { async fetch(id) { assert.equal(id, "avl"); return guild; } },
    rest: { async get(route, options) {
      assert.equal(route, "/guilds/avl/members");
      assert.equal(options.query.get("limit"), "1000");
      return fetchMembers(options.query.get("after"));
    } }
  };
  assert.deepEqual(await syncMemberCountChannel(client, "avl", "counter"), {
    count: 512, name: "All Members: 512"
  });
  await syncMemberCountChannel(client, "avl", "counter");
  assert.equal(edits.length, 1, "unchanged count must not rename the channel");
  count = 513;
  await syncMemberCountChannel(client, "avl", "counter");
  count = 512;
  await syncMemberCountChannel(client, "avl", "counter");
  assert.deepEqual(edits, ["All Members: 512", "All Members: 513", "All Members: 512"]);
  channel.type = ChannelType.GuildText;
  await assert.rejects(syncMemberCountChannel(client, "avl", "counter"), /voice channel/);
  channel.type = ChannelType.GuildVoice;
  channel.guild.id = "other";
  await assert.rejects(syncMemberCountChannel(client, "avl", "counter"), /voice channel/);
  channel.guild.id = "avl";

  const errors = [];
  let retryCallback;
  const worker = createMemberCountWorker(client, "avl", "counter", {
    onError: (error) => errors.push(error),
    setIntervalFn: (callback, interval) => {
      assert.equal(interval, 300000); retryCallback = callback; return 1;
    },
    clearIntervalFn: () => {}
  });
  fetchMembers = async () => { throw new Error("temporary member fetch failure"); };
  await worker.tick();
  assert.equal(errors.length, 1);
  assert.equal(channel.name, "All Members: 512", "failed verification must not write a count");

  let releaseFetch;
  fetchMembers = () => new Promise((resolve) => { releaseFetch = resolve; });
  const pending = worker.tick();
  while (!releaseFetch) await new Promise((resolve) => setImmediate(resolve));
  count = 514;
  await worker.tick();
  fetchMembers = async () => membersForCount(count);
  releaseFetch(membersForCount(513));
  await pending;
  assert.equal(channel.name, "All Members: 514", "events during a fetch must rerun with the latest count");

  worker.start();
  while (worker.running) await new Promise((resolve) => setImmediate(resolve));
  channel.name = "All Members: 100";
  retryCallback();
  while (worker.running) await new Promise((resolve) => setImmediate(resolve));
  assert.equal(channel.name, "All Members: 514", "periodic checks repair missed events or external edits");
  fetchMembers = async (after) => after === "0"
    ? membersForCount(1000)
    : [{ user: { id: "1001", bot: true } }];
  assert.equal((await syncMemberCountChannel(client, "avl", "counter")).count, 1001,
    "verification must paginate and include bots beyond the first page");
  worker.stop();
  assert.equal(await worker.tick(), false);
  console.log("All-members channel verification, event coalescing, and retry tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
