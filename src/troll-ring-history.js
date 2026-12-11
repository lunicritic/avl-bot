const ROLE_ID = process.env.EXTENDED_RING_ROLE_ID || null;
const EMPTY_THUMBNAIL = require('node:path').join(__dirname, '..', 'assets', 'ring-check', 'empty-thumbnail.png');
// Operators can supply optional display-only ring entries in their private deployment.
const EXTRA_HISTORY = [];
function isConfiguredRole(member) { return ROLE_ID && member?.roles?.cache?.has(ROLE_ID); }
function isTrollMember(member) { return Boolean(isConfiguredRole(member)); }
function memberRings(ordered, member) {
  return isTrollMember(member) ? [...ordered, ...EXTRA_HISTORY] : ordered.filter(r => member?.roles?.cache?.has(String(r.role_id)));
}
function trollDescription(username, rings) {
  return [...rings.map((ring, index) => {
    const count = index + 1;
    const trophies = count >= 15 ? `${count}x 🏆` : '🏆'.repeat(count);
    return `${trophies} **${ring.name}** - ${ring.season}`;
  }), `## ${username} has ${rings.length} OCE Rings.`, 'How many do you have?'].join('\n');
}
function ringPayloads(embed, files, plain = false) {
  const chunks = []; let current = '';
  let lines = 0;
  for (const line of embed.description.split('\n')) {
    if (line.length > 3800) throw Error('Ring history line is too long.');
    if (current.length + line.length + 1 > (plain ? 1800 : 3800) || (plain && lines >= 18) ||
        (plain && line.startsWith('## ') && (lines >= 17 || current.length + line.length + 30 > 1800))) {
      chunks.push(current); current = ''; lines = 0;
    }
    current += (current ? '\n' : '') + line;
    lines++;
  }
  if (current) chunks.push(current);
  return chunks.map((description, index) => ({ embeds: [plain ? (index === 0 ? { ...embed, description } :
    { description, color: embed.color, thumbnail: { url: 'attachment://empty-thumbnail.png' } }) : { ...embed, description,
    title: chunks.length > 1 ? `${embed.title} (${index + 1}/${chunks.length})` : embed.title }],
    files: plain && index > 0 ? [{ attachment: EMPTY_THUMBNAIL, name: 'empty-thumbnail.png' }] : files,
    allowedMentions: { parse: [] } }));
}
module.exports = { ROLE_ID, EXTRA_HISTORY, isTrollMember, memberRings, ringPayloads, trollDescription, EMPTY_THUMBNAIL };
