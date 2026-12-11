require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path');
const { Client, Events } = require('discord.js');
const { once } = require('events');
const { Client: Postgres } = require('pg');
const config = require('../src/config');
const { renderHeader, provisionChannel, seasonBrand, ROOT } = require('../src/channel-headers');
async function main() {
  const name = process.argv[2] || 'transaction-alerts';
  const output = path.join(config.rootDir, 'backups', 'channel-header-preview.png');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, await renderHeader(name));
  console.log(`Rendered ${output}`);
  if (!process.argv.includes('--formatting')) return;
  const db = new Postgres({ connectionString: process.env.DATABASE_URL, options: '-c default_transaction_read_only=on', connectionTimeoutMillis: 15000 });
  let season;
  try { await db.connect(); season = (await db.query("SELECT data FROM league_documents WHERE name='season'")).rows[0].data; }
  finally { await db.end(); }
  // A temporary, intent-free client exercises only this explicit preview. It
  // never registers commands, starts workers, or mutates league documents.
  const client = new Client({ intents: [] });
  try {
    const ready = once(client, Events.ClientReady);
    await client.login(config.discord.token); await ready;
    const archive = await client.channels.fetch(config.channels.teamIcons);
    const recent = await archive.messages.fetch({ limit: 100 });
    let message = [...recent.values()].find((item) => item.author.id === client.user.id && item.content === 'AVL channel header identity: vectorspike');
    if (!message) message = await archive.send({ content: 'AVL channel header identity: vectorspike', files: [path.join(ROOT, 'vectorspike.png')], allowedMentions: { parse: [] } });
    const channel = await client.channels.fetch(config.channels.formatting);
    const result = await provisionChannel(channel, season, { name, avatarUrl: message.attachments.first().url });
    const hook = (await channel.fetchWebhooks()).get(result.webhookId);
    if (hook?.name !== seasonBrand(season).name || !hook.avatar) throw new Error('Season webhook identity verification failed');
    for (const id of [result.headerId, result.descriptionId]) {
      const posted = await channel.messages.fetch(id);
      if (posted.author.username !== 'AUSTRALIA VOLLEYBALL LEAGUE' || !posted.author.avatar) throw new Error('Preview identity verification failed');
    }
    console.log(JSON.stringify({ ...result, channelId: channel.id, url: `https://discord.com/channels/${config.discord.guildId}/${channel.id}/${result.headerId}` }));
  } finally { client.destroy(); }
}
main().catch((error) => { console.error(error.message); process.exitCode = 1; });
