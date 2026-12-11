const { logger: adminLogger, safeErrorMessage: adminError } = require("../src/safe-logger");
if (process.argv.includes("--help")) { console.log("node scripts/live-pickups-team-command.js [--username=DISCORD_ID:RobloxUsername] [--post] (configured league queue channels)"); process.exit(0); }
require("dotenv").config({ quiet: true });

const { createGuildBloxlinkResolver } = require("../src/bloxlink-account");
const {
  parsePickupsTeams,
  buildPickupsTeamCommand,
  PICKUPS_SETUP_COMMAND,
  renderPickupsVoteSetup,
  renderPickupsTeamCommand,
  isPickupsCaptainVote
} = require("../src/pickups-team-command");
const { pickups } = require("../src/config");

const PICKUPS_CATEGORY_ID = pickups.categoryId;

async function discordGet(path) {
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    headers: { Authorization: `Bot ${process.env.DISCORD_TOKEN}` }, signal: AbortSignal.timeout(5000)
  });
  if (!response.ok) throw new Error(`Discord request failed (${response.status}): ${path}`);
  return response.json();
}

async function discordWrite(path, method, payload) {
  const response = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: {
      Authorization: `Bot ${process.env.DISCORD_TOKEN}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
  if (!response.ok) throw new Error(`Discord ${method} failed (${response.status}): ${path}`);
  return response.json();
}

async function postQueueCommand(channelId, sourceUrl, content, botId, allowedMentions) {
  const recent = await discordGet(`/channels/${channelId}/messages?limit=100`);
  const existing = recent.find((message) =>
    message.author?.id === botId && message.content?.includes(`Source: ${sourceUrl}`)
  );
  let output = existing;
  if (existing && existing.content !== content) {
    output = await discordWrite(`/channels/${channelId}/messages/${existing.id}`, "PATCH", {
      content, allowed_mentions: allowedMentions
    });
  } else if (!existing) {
    output = await discordWrite(`/channels/${channelId}/messages`, "POST", {
      content, allowed_mentions: allowedMentions
    });
  }
  return `https://discord.com/channels/${process.env.DISCORD_GUILD_ID}/${channelId}/${output.id}`;
}

async function robloxUsername(resolveAccount, guildId, discordId, requestedName) {
  try {
    const member = await discordGet(`/guilds/${guildId}/members/${discordId}`);
    const robloxId = await resolveAccount(guildId, discordId, member.nick);
    const response = await fetch(`https://users.roblox.com/v1/users/${encodeURIComponent(robloxId)}`, { signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw Error('Roblox account lookup is pending.');
    const user = await response.json();
    if (!user.name || (requestedName && requestedName.toLowerCase() !== user.name.toLowerCase())) {
      throw Error('The supplied username does not match the verified account.');
    }
    return { username: user.name };
  } catch (error) {
    return { username: null, reason: error.message };
  }
}

async function main() {
  if (!process.env.DISCORD_TOKEN || !process.env.DISCORD_GUILD_ID || !process.env.BLOXLINK_API_KEY) {
    throw new Error("DISCORD_TOKEN, DISCORD_GUILD_ID and BLOXLINK_API_KEY are required.");
  }

  const guildId = process.env.DISCORD_GUILD_ID;
  const overrides = {};
  let postToQueue = false;
  for (const argument of process.argv.slice(2)) {
    if (argument === "--post") {
      postToQueue = true;
      continue;
    }
    const match = /^--username=(\d+):([A-Za-z0-9_]{3,20})$/.exec(argument);
    if (!match) throw new Error("Use --post or --username=DISCORD_ID:RobloxUsername.");
    overrides[match[1]] = match[2];
  }
  const channels = await discordGet(`/guilds/${guildId}/channels`);
  const queueChannels = channels.filter((channel) =>
    channel.parent_id === PICKUPS_CATEGORY_ID && /^queue-\d+$/.test(channel.name)
  );
  const queues = [];
  for (const channel of queueChannels) {
    const messages = await discordGet(`/channels/${channel.id}/messages?limit=100`);
    const post = messages.find((message) =>
      message.author?.id === pickups.neatQueueBotId && parsePickupsTeams(message)
    );
    const vote = messages.find((message) =>
      message.author?.id === pickups.neatQueueBotId && isPickupsCaptainVote(message)
    );
    if (post || vote) queues.push({ channel, post, vote, parsed: post ? parsePickupsTeams(post) : null });
  }

  if (queues.length === 0) {
    console.log("No active NeatQueue captain vote or final team post found.");
    return;
  }

  const resolveAccount = createGuildBloxlinkResolver(process.env.BLOXLINK_API_KEY);
  const self = postToQueue ? await discordGet("/users/@me") : null;
  for (const { channel, post, vote, parsed } of queues) {
    const queueNumber = Number(channel.name.match(/^queue-(\d+)$/)[1]);
    if (vote) {
      const sourceUrl = `https://discord.com/channels/${guildId}/${channel.id}/${vote.id}`;
      console.log(`Queue #${queueNumber} captain vote: ${sourceUrl}`);
      console.log(`\`\`\`\n${PICKUPS_SETUP_COMMAND}\n\`\`\``);
      if (postToQueue && !post) {
        const content = renderPickupsVoteSetup(queueNumber, sourceUrl, pickups.hostRoleId);
        const url = await postQueueCommand(channel.id, sourceUrl, content, self.id, {
          roles: [pickups.hostRoleId]
        });
        console.log(`Posted setup: ${url}`);
      }
    }
    if (!post) continue;

    const usernames = {};
    const reasons = {};
    for (const id of parsed.teams.flat()) {
      const identity = await robloxUsername(resolveAccount, guildId, id, overrides[id]);
      usernames[id] = identity.username;
      reasons[id] = identity.reason;
    }
    const result = buildPickupsTeamCommand(parsed.teams, usernames);
    console.log(`Queue #${parsed.queueNumber}: https://discord.com/channels/${guildId}/${channel.id}/${post.id}`);
    parsed.teams.forEach((ids, index) => {
      console.log(`Team ${index + 1}: ${ids.map((id) => usernames[id] || `[unresolved Discord ${id}]`).join(", ")}`);
    });
    if (result.command) {
      console.log(`\`\`\`\n${result.command}\n\`\`\``);
    }
    else console.log(`Command unavailable: ${result.missing.map((id) => `${id} (${reasons[id]})`).join(", ")}`);
    if (postToQueue && result.command) {
      const sourceUrl = `https://discord.com/channels/${guildId}/${channel.id}/${post.id}`;
      const content = renderPickupsTeamCommand(parsed.queueNumber, result.command, sourceUrl, pickups.hostRoleId);
      const url = await postQueueCommand(channel.id, sourceUrl, content, self.id, { parse: [] });
      console.log(`Posted teams: ${url}`);
    }
  }
}

main().catch((error) => {
  adminLogger.error(adminError(error));
  process.exitCode = 1;
});
