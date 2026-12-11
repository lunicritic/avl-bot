require("dotenv").config();
const { Client, GatewayIntentBits } = require("discord.js");
const config = require("../src/config");
const { syncMemberCountChannel } = require("../src/member-count-channel");

async function main() {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMembers]
  });
  const ready = new Promise((resolve) => client.once("clientReady", resolve));
  try {
    await client.login(config.discord.token);
    await ready;
    const result = await syncMemberCountChannel(
      client, config.discord.guildId, config.channels.allMembers
    );
    const channel = await client.channels.fetch(config.channels.allMembers, { force: true });
    if (channel.name !== result.name) {
      throw new Error(`Member counter verification failed: ${channel.name}`);
    }
    console.log(`Verified channel ${channel.id}: ${channel.name} (users + bots).`);
  } finally {
    client.destroy();
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
