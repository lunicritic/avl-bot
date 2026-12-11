const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const opentype = require('opentype.js');
const ROOT = path.join(__dirname, '..', 'assets', 'channel-headers');
const IDENTITY = 'AUSTRALIA VOLLEYBALL LEAGUE';
const NEW_CHANNEL_DESCRIPTION = '*Full description will be edited later.*';
function isNeatQueueChannel(channel, pickups) {
  return /^queue[-#]\d+$/i.test(channel?.name || '') &&
    (channel.parentId === pickups.categoryId ||
      Boolean(channel.permissionOverwrites?.cache?.has(pickups.neatQueueBotId)));
}
const TRANSACTION_DESCRIPTION = `Transaction alerts are put in place to notify Captains & Vice Captains about transaction closing dates and empty roster slots. Transaction alerts are automated bot messages sent periodically, notifying teams about open roster slots and transaction deadlines.

Transaction alerts will remind Captains & Vice Captains about:
- Empty roster slots
- Time until transactions close

These reminders are put in place to ensure teams have enough players to attend league matches before transactions close. Once transactions are closed, players cannot be added, removed, or snaked until the round ends.`;
function slug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 100); }
function descriptionFor(name, topic) {
  if (slug(name) === 'transaction-alerts') return TRANSACTION_DESCRIPTION;
  if (topic?.trim()) return topic.trim().slice(0, 1900);
  const title = slug(name).replace(/-/g, ' ');
  const purposes = { results: 'Official match results and scores are posted here.', updates: 'League announcements and updates are posted here.', pickups: 'Find players and organise pickup matches here.', leaderboard: 'View league standings and leaderboard updates here.' };
  return purposes[slug(name)] || `This channel is for ${title}. Keep posts relevant to this channel and follow the league rules. Check pinned messages for additional information.`;
}
async function renderHeader(name) {
  const key = slug(name);
  if (!key) throw new Error('A channel title is required.');
  const original = path.join(ROOT, `${key}.png`);
  if (!['subtitle', 'vectorspike'].includes(key) && fs.existsSync(original)) return fs.readFileSync(original);
  const bytes = fs.readFileSync(path.join(ROOT, 'Montserrat-Bold.ttf'));
  const font = opentype.parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const title = key.replace(/-/g, ' ').toUpperCase();
  let size = 384;
  let glyphs = font.getPath(title, 0, 0, size), box = glyphs.getBoundingBox();
  if (box.x2 - box.x1 > 3430) { size *= 3430 / (box.x2 - box.x1); glyphs = font.getPath(title, 0, 0, size); box = glyphs.getBoundingBox(); }
  const x = 1920 - (box.x1 + box.x2) / 2, y = 480 - (box.y1 + box.y2) / 2;
  // Serialize without opentype's path optimizer, which can corrupt repeated
  // contours in this font (NaN coordinates after close-path optimization).
  const d = glyphs.commands.map((c) => c.type + ({ M: ['x','y'], L: ['x','y'], Q: ['x1','y1','x','y'], C: ['x1','y1','x2','y2','x','y'], Z: [] }[c.type])
    .map((key) => { if (!Number.isFinite(c[key])) throw new Error('Invalid glyph outline'); return c[key].toFixed(3); }).join(' ')).join(' ');
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="3840" height="960"><g fill="white" transform="translate(${x} ${y})"><path d="${d}"/></g></svg>`);
  return sharp({ create: { width: 3840, height: 960, channels: 4, background: '#00000000' } })
    .composite([{ input: svg }, { input: path.join(ROOT, 'subtitle.png'), left: 0, top: 650 }]).withMetadata({ density: 96 }).png().toBuffer();
}
function seasonBrand(season) {
  const match = /^s(\d+)$/i.exec(season.id || '');
  const n = Number(match?.[1]);
  const roman = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n];
  const avatar = path.join(__dirname, '..', 'assets', `season-${roman?.toLowerCase()}`, `AVL_S${n}_WEBHOOK.png`);
  if (!roman || !fs.existsSync(avatar)) throw new Error('The current season webhook avatar must be configured before channel setup.');
  return { name: `AVL Season ${roman}`, avatar: fs.readFileSync(avatar) };
}
// Recover from the actual channel history if Discord accepted a send before
// its database acknowledgement. Message overrides never rename the webhook.
async function provisionChannel(channel, season, { name = channel.name, description = descriptionFor(name, channel.topic), avatarUrl, pinDescription = false, checkpoint = async () => {} } = {}) {
  if (!avatarUrl) throw new Error('The archived spike-vector avatar is required.');
  const brand = seasonBrand(season);
  // Keep #updates on its existing two-message introduction for now.
  const includeSeasonHeader = slug(channel.name) !== 'updates';
  const bannerName = `AVL_${season.id.toUpperCase()}_BANNER.png`;
  const bannerPath = includeSeasonHeader ? path.resolve(__dirname, '..',
    season.banner_image?.path || path.join('assets', `season-${brand.name.split(' ').at(-1).toLowerCase()}`, bannerName)) : null;
  if (bannerPath && !fs.existsSync(bannerPath)) throw new Error('The current season banner must be configured before channel setup.');
  const hooks = await channel.fetchWebhooks();
  let hook = [...hooks.values()].find((item) => item.name === brand.name && item.owner?.id === channel.client.user.id && item.token);
  if (!hook) hook = await channel.createWebhook({ ...brand, reason: 'AVL channel introduction' });
  await checkpoint({ webhook_id: hook.id });
  const key = slug(name), headerName = `AVL_CHANNEL_${key}.png`;
  const messages = []; let before;
  do {
    const page = [...(await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) })).values()];
    messages.push(...page); before = page.length === 100 ? page.at(-1).id : null;
  } while (before);
  const own = messages.filter((message) => message.webhookId === hook.id && message.author?.username === IDENTITY);
  let header = own.find((message) => [...message.attachments.values()].some((attachment) => attachment.name === headerName));
  const payload = { username: IDENTITY, avatarURL: avatarUrl, allowedMentions: { parse: [] }, flags: 4 };
  if (!header) header = await hook.send({ ...payload, files: [{ attachment: await renderHeader(name), name: headerName }] });
  await checkpoint({ header_message_id: header.id });
  let text = own.find((message) => message.content === description && BigInt(message.id) > BigInt(header.id));
  if (!text) text = await hook.send({ ...payload, content: description });
  if (pinDescription) {
    await checkpoint({ description_message_id: text.id, status: 'pinning' });
    if (!text.pinned) await text.pin('Approved AVL channel introduction');
    const recent = await channel.messages.fetch({ limit: 100, after: text.id });
    for (const notification of recent.values()) {
      if (notification.type === 6 && notification.reference?.messageId === text.id &&
          notification.author?.id === channel.client.user.id) await notification.delete();
    }
  }
  let seasonHeader;
  if (includeSeasonHeader) {
    seasonHeader = messages.find((message) => message.webhookId === hook.id &&
      message.author?.username === brand.name && BigInt(message.id) > BigInt(text.id) &&
      [...message.attachments.values()].some((attachment) => attachment.name === bannerName));
    // Inherit the season webhook's avatar instead of the spike-vector override.
    if (!seasonHeader) seasonHeader = await hook.send({ username: brand.name,
      allowedMentions: { parse: [] }, files: [{ attachment: bannerPath, name: bannerName }] });
  }
  await checkpoint({ description_message_id: text.id,
    ...(seasonHeader ? { season_header_message_id: seasonHeader.id } : {}), status: 'complete' });
  return { webhookId: hook.id, headerId: header.id, descriptionId: text.id,
    ...(seasonHeader ? { seasonHeaderId: seasonHeader.id } : {}) };
}
module.exports = { renderHeader, descriptionFor, provisionChannel, seasonBrand, IDENTITY, ROOT, NEW_CHANNEL_DESCRIPTION, isNeatQueueChannel };
