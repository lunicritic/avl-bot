require("dotenv").config({ quiet: true });
const { REST } = require("discord.js");
const config = require("../src/config");
const { syncSeasonFiveWebhooks } = require("../src/webhook-branding");

async function main() {
  if (!config.discord.token) throw new Error("Missing DISCORD_TOKEN for webhook branding.");
  const apply = process.argv.includes("--apply");
  const rest = new REST({ version: "10", timeout: 20000 }).setToken(config.discord.token);
  const updated = await syncSeasonFiveWebhooks({ rest, guildId: config.discord.guildId, apply });
  for (const webhook of updated) console.log(`${webhook.id}: ${webhook.previousName} -> ${webhook.name}`);
  console.log(`${apply ? "Updated" : "Would update"} ${updated.length} webhooks with the Season V avatar.`);
}

main().catch((error) => {
  console.error(`Could not synchronize Season V webhooks: ${error.message}`);
  process.exitCode = 1;
});
