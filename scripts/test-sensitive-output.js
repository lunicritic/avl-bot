process.env.AVL_AI_CHANNEL_ID = "10000000000000023";
const assert = require('node:assert/strict');
const { redact, redactJson } = require('../src/sensitive-text');
const { diagnostic, safeErrorMessage, safeLogArg } = require('../src/safe-logger');
const { safeData } = require('../src/ai-agent-tools');
const { createDiscordAssistant } = require('../src/discord-ai');
const { CHANNEL_ID } = require('../src/ai-contract');

// Synthetic values only. Never open a network connection in this test.
const token = 'fixture-' + 'x'.repeat(28);
const api = 'https://canary.discordapp.com/api/v10';
const hook = api + '/webhooks/123/' + token;
const legacy = 'https://www.roblox.com/games/' + '123/Example?privateServerLinkCode=' + token;
const share = 'https://www.roblox.com/share?type=Server&code=' + token;
const publicGame = 'https://www.roblox.com/games/' + '123/Example';
const env = { ANNOUNCEMENTS_WEBHOOK_URL: hook };
function absent(value) { assert(!JSON.stringify(value).includes(token), 'sensitive value escaped redaction'); }
for (const input of [hook, legacy, share, api + '/interactions/123/' + token + '/callback', 'Bearer ' + token]) {
  absent(redact(input, {})); absent(redactJson({ raw: input }, {}));
}
assert.equal(redact(publicGame, {}), publicGame);
absent(redactJson({ [hook]: { address: share } }, {}));
absent(redact('detached ' + token, env));
const row = { value: share, match_link: 'private field', publicGame };
const visible = safeData(row, {});
absent(visible); assert.equal(visible.publicGame, publicGame);
assert.equal(visible.match_link, '[REDACTED]'); assert.equal(row.value, share);

const privateBody = 'must-never-log-user-content';
const provider = Object.assign(new Error(privateBody), {
  name: 'DiscordAPIError[50013]', code: 50013, status: 403,
  requestBody: { json: { content: privateBody } }, url: hook, response: { headers: { Authorization: token } }
});
const info = diagnostic(provider, env);
assert.deepEqual(info, { name: 'DiscordAPIError[50013]', code: 50013, status: 403 });
absent(info); assert(!safeErrorMessage(provider, env).includes(privateBody)); assert.equal(provider.code, 50013);
assert(!JSON.stringify(safeLogArg({ headers: { token }, body: privateBody }, env)).includes(privateBody));
assert.equal(safeErrorMessage(Error('Invalid roster size'), env), 'Invalid roster size');
absent(safeErrorMessage(Error('Unexpected link ' + legacy), {}));

async function discord() {
  const clock = () => 789000;
  const key = CHANNEL_ID + ':owner';
  let state = { discord_ai: { requests: { pending: { status: 'delivering', delivered: 0, started: clock(), deliveryVersion: 3, replyId: 'old', channelId: CHANNEL_ID,
    parts: [{ content: 'old text ' + hook }, { embeds: [{ title: 'link', url: share }] }] } }, conversations: {
    [key]: { updated: clock(), messages: [{ role: 'user', content: 'old ' + legacy }] }
  } } };
  const sent = [];
  const ch = { guildId: 'guild', messages: { delete: async () => {} }, send: async p => { sent.push(p); return { id: 'reply' }; } };
  const assistant = createDiscordAssistant({ guildId: 'guild', allowedUserIds: ['owner'], enabled: true, clock, env: {},
    loadState: () => structuredClone(state), saveState: next => { state = next; }, flushDataStore: async () => {}, serializeState: f => f(),
    log: () => {}, answer: async messages => { absent(messages); return { text: share, messages: [{ content: hook }],
      controls: { control: { instruction: legacy, created: clock() } } }; } });
  await assistant.recover({ channels: { fetch: async () => ch } });
  assert.equal(state.discord_ai.requests.pending.status,'completed'); absent(sent);
  assert.match(sent[1].content, /private link was withheld/);
  await assistant.handle({ id: 'new', channelId: CHANNEL_ID, guildId: 'guild', author: { id: 'owner' },
    client: { user: { id: '1234' } }, channel: ch, content: '<@1234> ' + share, createdTimestamp: clock() });
  assert.equal(state.discord_ai.requests.new.status, 'completed'); absent(state); absent(sent);
}
async function revokedAiRole() {
  let allowed = false, reads = 0, calls = 0;
  let state = { discord_ai: { requests: {}, conversations: {} } };
  const sent = [];
  const channel = { guildId: 'guild', messages: { delete: async () => {} },
    send: async payload => { sent.push(payload); return { id: 'reply' }; } };
  const event = { id: 'role-check', guildId: 'guild', channelId: CHANNEL_ID,
    author: { id: 'staff' }, content: '<@1234> hello', client: { user: { id: '1234' } }, channel };
  const assistant = createDiscordAssistant({ guildId: 'guild', enabled: true,
    authorize: () => allowed, authorizeActor: async () => allowed,
    loadState: () => { reads++; return structuredClone(state); },
    saveState: next => { state = next; }, serializeState: f => f(), flushDataStore: async () => {}, log: () => {},
    answer: async () => { calls++; allowed = false; return { text: 'withheld answer' }; } });
  assert.equal(await assistant.handle(event), false);
  assert.equal(reads, 0);
  allowed = true;
  assert.equal(await assistant.handle(event), true);
  assert.equal(calls, 1);
  assert.equal(state.discord_ai.requests['role-check'].status, 'cancelled');
  assert(!JSON.stringify(sent).includes('withheld answer'));
  await assistant.recover({ channels: { fetch: async () => { throw Error('cancelled request attempted delivery'); } } });
  assert.equal(calls, 1);
}
Promise.all([discord(), revokedAiRole()]).then(() => console.log('Sensitive output checks passed.')).catch(e => { console.error(e); process.exitCode = 1; });
