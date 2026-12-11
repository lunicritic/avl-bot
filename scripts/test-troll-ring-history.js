process.env.EXTENDED_RING_ROLE_ID = 'test-ring-role';
const assert = require('node:assert/strict');
const { ROLE_ID, EXTRA_HISTORY, memberRings, ringPayloads, trollDescription } = require('../src/troll-ring-history');
const fixtureRings = Array.from({ length: 23 }, (_, i) => ({
  name: `Fixture team ${i}`, role_id: `role-${i}`, season: `Season ${i}`
}));
EXTRA_HISTORY.push(...Array.from({length: 69}, (_, i) => ({ name: 'Fixture champion ' + i, season: 'Season ' + i, role_id: ROLE_ID })));
const member = ids => ({ roles: { cache: new Map(ids.map(id => [id, {}])) } });
assert.deepEqual(memberRings(fixtureRings, member([])), []);
assert.deepEqual(memberRings(fixtureRings, member([fixtureRings[0].role_id])), fixtureRings.filter(r => r.role_id === fixtureRings[0].role_id));
const rings = memberRings(fixtureRings, member([ROLE_ID, fixtureRings[0].role_id]));
assert.equal(rings.length, fixtureRings.length + 69);
assert.deepEqual(rings.slice(0, fixtureRings.length), fixtureRings);
const description = rings.map((r,i) => `${'🏆'.repeat(i+1)} **${r.name}** - ${r.season}`).join('\n') + `\n## Player has ${rings.length} OCE rings.\nHow many do you have?`;
const embed = { title: "Player's Ring Check", author: { name: '🏆 4.2 OCE SEASON LXXIII' }, color: 0xFF0060, description };
const payloads = ringPayloads(embed, []);
assert(payloads.length > 1);
assert.equal(payloads.map(p => p.embeds[0].description).join('\n'), description);
for (const p of payloads) {
  const e=p.embeds[0];
  assert(e.description.length <= 4096);
  assert(e.description.length + e.title.length + e.author.name.length <= 6000);
  assert.equal(e.color, 0xFF0060);
  assert.deepEqual(p.allowedMentions.parse, []);
}
assert(payloads.at(-1).embeds[0].description.endsWith('How many do you have?'));
assert.equal(ringPayloads({ ...embed, description: 'Normal short ring history' }, []).length, 1);
console.log('Troll role aggregation, exact extra history, continuous trophies and Discord embed splitting tests passed.');
const compact = trollDescription('Player', rings);
assert(compact.includes(`15x 🏆 **${rings[14].name}** - ${rings[14].season}`));
assert(compact.includes(`16x 🏆 **${rings[15].name}** - ${rings[15].season}`));
assert(compact.includes(`88x`) === (rings.length >= 88));
for (const length of [17, 18, 35, 36, rings.length]) {
  const selected = rings.slice(0, length);
  const content = trollDescription('Player', selected);
  const parts = ringPayloads({ ...embed, description: content, thumbnail: { url: 'https://example.com/image.png' } }, ['icon'], true);
  assert.equal(parts.map(p => p.embeds[0].description).join('\n'), content);
  assert.deepEqual(parts[0].embeds[0].author, embed.author);
  assert.equal(parts[0].embeds[0].title, embed.title);
  assert.equal(parts[0].embeds[0].thumbnail.url, 'https://example.com/image.png');
  assert.deepEqual(parts[0].files, ['icon']);
  for (const [index, part] of parts.entries()) {
    if (index > 0) {
      assert.deepEqual(Object.keys(part.embeds[0]).sort(), ['color', 'description', 'thumbnail']);
      assert.equal(part.embeds[0].thumbnail.url, 'attachment://empty-thumbnail.png');
      assert.equal(part.files[0].name, 'empty-thumbnail.png');
      assert(require('node:fs').existsSync(part.files[0].attachment));
    }
    assert(part.embeds[0].description.length <= 1800);
    assert(part.embeds[0].description.split('\n').length <= 18);
  }
  assert(parts.at(-1).embeds[0].description.endsWith(`## Player has ${selected.length} OCE Rings.\nHow many do you have?`));
  for (const ring of selected) assert(content.includes(`**${ring.name}** - ${ring.season}`));
}
