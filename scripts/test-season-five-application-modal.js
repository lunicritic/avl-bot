process.env.S5_NAME_REVIEW_USER_ID = "10000320369529050";
process.env.S5_APPLICATION_PREVIEW_USER_ID = "10000320369529050";
const assert = require('assert/strict');
const { applicationModal, validateModal, notification } = require('../src/season-five-application-modal');
async function main() {
  const modal = applicationModal();
  assert.equal(modal.components.length, 5);
  assert.equal(modal.components[3].component.type, 19);
  assert.equal(modal.components[3].component.required, true);
  assert.equal(modal.components[3].component.min_values, 1);
  assert.equal(modal.components[0].component.max_length, 20);
  modal.title = 'Changed'; assert.equal(applicationModal().title, 'Team Application');
  const adapters = { uniqueName: name => { if (name === 'Claimed') throw Error('Name already in use'); },
    resolveBrick: async value => { if (value !== '1004') throw Error('Unknown Roblox BrickColor'); return { brickColor: 1004, name: 'Really red', hex: '#FF0000' }; },
    brickInUse: () => false };
  for (const hex of ['#ff0000', 'FF0000', ' ff0000 ']) {
    const result = await validateModal({ name: 'University', brick: '1004', hex, icon: { contentType: 'image/png', size: 128 } }, adapters);
    assert.deepEqual(result.errors, {}); assert.equal(result.values.hex_color, '#FF0000');
  }
  for (const hex of ['#ff000', 'GG0000', 'red', '', '#1234567']) {
    assert((await validateModal({ name: 'U', brick: '1004', hex }, adapters)).errors.hex);
  }
  for (const brick of ['Really red', '1004.0', '999999', '']) {
    assert((await validateModal({ name: 'U', brick, hex: '123456' }, adapters)).errors.brick);
  }
  const missingIcon = await validateModal({ name: 'University', brick: '1004', hex: '123456' }, adapters);
  assert.deepEqual(Object.keys(missingIcon.errors), ['icon']);
  const collisions = await validateModal({ name: 'Claimed', brick: '1004', hex: '123456',
    icon: { contentType: 'text/plain', size: 10 } }, { ...adapters, brickInUse: () => true });
  assert(collisions.errors.name); assert(collisions.errors.brick); assert(collisions.errors.icon);
  for (const name of ['', ' '.repeat(10), 'x'.repeat(21), 'hello\u200b']) {
    assert((await validateModal({ name, brick: '1004', hex: '123456' }, adapters)).errors.name);
  }
  const accepted = notification({ status: 'submitted', name: '@everyone', owner_id: '123', number: '456',
    brick_color: 1004, hex_color: '#123456', opened_at: new Date().toISOString() });
  assert.equal(accepted.embeds[0].color, 0xFBB304);
  assert.deepEqual(accepted.allowedMentions, { parse: [], users: ['123'] });
  assert.match(accepted.embeds[0].description, /six players/);
  assert.equal(accepted.embeds[0].thumbnail, undefined);
  console.log('Season V modal schema, aggregate validation and notification status tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
