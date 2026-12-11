const { ChannelType, Routes } = require("discord.js");
const { createPollingWorker } = require("./polling-worker");

async function syncMemberCountChannel(client, guildId, channelId) {
  const guild = await client.guilds.fetch(guildId);
  const channel = await guild.channels.fetch(channelId, { force: true });
  if (!channel || channel.guild.id !== guildId || channel.type !== ChannelType.GuildVoice) {
    throw new Error("The all-members counter must be the configured guild's existing voice channel.");
  }

  // REST pagination verifies users and bots without sharing the gateway's
  // member-chunk rate limit with roster and role reconciliation.
  const memberIds = new Set();
  let after = "0";
  while (true) {
    const members = await client.rest.get(Routes.guildMembers(guildId), {
      query: new URLSearchParams({ limit: "1000", after })
    });
    for (const member of members) memberIds.add(member.user.id);
    if (members.length < 1000) break;
    after = members[members.length - 1].user.id;
  }
  const name = `All Members: ${memberIds.size}`;
  if (channel.name !== name) {
    await channel.setName(name, "Verify AVL total membership (users and bots)");
  }
  return { count: memberIds.size, name };
}

function createMemberCountWorker(client, guildId, channelId, options = {}) {
  return createPollingWorker({
    name: "All-members voice channel reconciliation",
    intervalMs: 5 * 60 * 1000,
    ...options,
    run: () => syncMemberCountChannel(client, guildId, channelId)
  });
}

module.exports = { createMemberCountWorker, syncMemberCountChannel };
