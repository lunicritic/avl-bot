const assert = require('assert/strict'), fs = require('fs'), path = require('path'), sharp = require('sharp');
const { renderHeader, descriptionFor, provisionChannel, IDENTITY, ROOT, NEW_CHANNEL_DESCRIPTION, isNeatQueueChannel } = require('../src/channel-headers');
async function main() {
  const pickups = { categoryId: 'pickups', neatQueueBotId: 'neatqueue' };
  assert(isNeatQueueChannel({ name: 'queue-930', parentId: 'pickups' }, pickups));
  assert(isNeatQueueChannel({ name: 'Queue#930', parentId: 'pickups' }, pickups));
  assert(isNeatQueueChannel({ name: 'queue-930', parentId: 'other', permissionOverwrites: { cache: new Map([['neatqueue', {}]]) } }, pickups));
  assert(!isNeatQueueChannel({ name: 'pickups-announcements', parentId: 'pickups' }, pickups));
  assert(!isNeatQueueChannel({ name: 'job-board', parentId: 'other' }, pickups));
  assert(!isNeatQueueChannel({ name: 'queue-930', parentId: 'unrelated' }, pickups));
  assert.equal(NEW_CHANNEL_DESCRIPTION, '*Full description will be edited later.*');
  assert((await renderHeader('transaction-alerts')).equals(fs.readFileSync(path.join(ROOT, 'transaction-alerts.png'))));
  const rendered = await renderHeader('league-discussion');
  const metadata = await sharp(rendered).metadata(); assert.equal(metadata.width, 3840); assert.equal(metadata.height, 960);
  // Ensure the entire title renders, catching the font optimizer's NaN failure.
  const stats = await sharp(rendered).extract({ left: 2800, top: 375, width: 700, height: 220 }).stats();
  assert(stats.channels[3].mean > 20);
  assert.match(descriptionFor('transaction-alerts'), /Empty roster slots/);
  assert.equal(descriptionFor('staff', 'Private staff discussion.'), 'Private staff discussion.');
  const messages = new Map(); let sends = 0, creations = 0, fail = true;
  const hook = { id: 'webhook', name: 'AVL Season V', owner: { id: 'bot' }, token: 'test', send: async (payload) => {
    const message = { id: String(++sends), webhookId: 'webhook', author: { username: payload.username }, content: payload.content || '',
      attachments: new Map(payload.files ? [['file', { name: payload.files[0].name }]] : []) };
    messages.set(message.id, message); return message;
  } };
  const channel = { name: 'transaction-alerts', client: { user: { id: 'bot' } }, fetchWebhooks: async () => new Map(creations ? [['webhook', hook]] : []),
    createWebhook: async () => { creations++; return hook; }, messages: { fetch: async () => messages } };
  const options = { description: NEW_CHANNEL_DESCRIPTION, avatarUrl: 'https://example.com/spike.png', checkpoint: async (fields) => {
    if (fields.header_message_id && fail) { fail = false; throw new Error('simulated crash after header send'); }
  } };
  await assert.rejects(provisionChannel(channel, { id: 's5' }, options), /simulated crash/);
  await provisionChannel(channel, { id: 's5' }, options);
  await provisionChannel(channel, { id: 's5' }, options);
  assert.equal(sends, 3); assert.equal(creations, 1); assert.equal(hook.name, 'AVL Season V');
  assert([...messages.values()].slice(0, 2).every((message) => message.author.username === IDENTITY));
  assert([...messages.values()].some(message => message.content === '*Full description will be edited later.*'));
  const description = [...messages.values()].find(message => message.content === NEW_CHANNEL_DESCRIPTION);
  let pins = 0, removed = 0, checkpointFailure = true;
  description.pin = async () => {
    pins++; description.pinned = true;
    messages.set('notice', { id: 'notice', type: 6, author: { id: 'bot' }, reference: { messageId: description.id },
      delete: async () => { removed++; messages.delete('notice'); } });
    messages.set('unrelated', { id: 'unrelated', type: 6, author: { id: 'bot' }, reference: { messageId: 'someone-elses-message' },
      delete: async () => { throw Error('Must not delete unrelated notifications'); } });
  };
  const pinOptions = { description: NEW_CHANNEL_DESCRIPTION, avatarUrl: 'https://example.com/spike.png', pinDescription: true,
    checkpoint: async fields => { if (fields.status === 'pinning' && checkpointFailure) { checkpointFailure = false; throw Error('pin checkpoint interrupted'); } } };
  await assert.rejects(provisionChannel(channel, { id: 's5' }, pinOptions), /pin checkpoint interrupted/);
  await provisionChannel(channel, { id: 's5' }, pinOptions);
  await provisionChannel(channel, { id: 's5' }, pinOptions);
  assert.equal(sends, 3); assert.equal(pins, 1); assert.equal(removed, 1);
  // Fresh approved introductions must pin/clean up before the season send.
  for (const name of ['application-updates', 'updates']) {
    const history = new Map(), payloads = [], events = [], checkpoints = [];
    let failSend = name === 'application-updates', failComplete = true;
    const seasonHook = { ...hook, send: async payload => {
      const id = String(payloads.length + 1);
      payloads.push(payload); events.push(payload.content ? 'description' : payload.username === IDENTITY ? 'header' : 'season');
      const message = { id, webhookId: hook.id, author: { username: payload.username }, content: payload.content || '',
        attachments: new Map(payload.files ? [['file', { name: payload.files[0].name }]] : []),
        pin: async () => { message.pinned = true; events.push('pin');
          history.set('notice', { type: 6, author: { id: 'bot' }, reference: { messageId: id },
            delete: async () => { events.push('cleanup'); history.delete('notice'); } }); } };
      history.set(id, message);
      if (payload.username === 'AVL Season V' && failSend) { failSend = false; throw Error('ambiguous season send'); }
      return message;
    } };
    const target = { ...channel, name, fetchWebhooks: async () => new Map([[hook.id, seasonHook]]),
      messages: { fetch: async () => history } };
    const approved = { ...pinOptions, checkpoint: async fields => {
      checkpoints.push(fields);
      if (fields.status === 'complete' && failComplete) { failComplete = false; throw Error('completion interrupted'); }
    } };
    if (name === 'application-updates') await assert.rejects(provisionChannel(target, { id: 's5' }, approved), /ambiguous season send/);
    await assert.rejects(provisionChannel(target, { id: 's5' }, approved), /completion interrupted/);
    const result = await provisionChannel(target, { id: 's5' }, approved);
    assert.deepEqual(events, name === 'updates' ? ['header', 'description', 'pin', 'cleanup'] : ['header', 'description', 'pin', 'cleanup', 'season']);
    assert.equal(payloads.length, name === 'updates' ? 2 : 3);
    assert.equal(payloads[0].avatarURL, approved.avatarUrl);
    assert.equal(payloads[1].avatarURL, approved.avatarUrl);
    if (name === 'application-updates') {
      assert.equal(payloads[2].username, 'AVL Season V');
      assert.equal(payloads[2].avatarURL, undefined, 'inherit the season webhook icon');
      assert.equal(payloads[2].files[0].attachment, path.join(ROOT, '..', 'season-v', 'AVL_S5_BANNER.png'));
      assert.equal(payloads[2].files[0].name, 'AVL_S5_BANNER.png');
      assert.deepEqual(payloads[2].allowedMentions, { parse: [] });
      assert.equal(checkpoints.at(-1).season_header_message_id, result.seasonHeaderId);
      assert.equal(result.seasonHeaderId, '3');
    } else assert.equal(result.seasonHeaderId, undefined);
  }
  console.log('Channel header rendering, identity and crash recovery tests passed.');
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
