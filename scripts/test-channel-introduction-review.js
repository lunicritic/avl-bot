process.env.AVL_AI_CHANNEL_ID = "10000000000000023";
const assert = require('node:assert/strict');
const { createChannelIntroductionReview } = require('../src/channel-introduction-review');
const { CHANNEL_ID } = require('../src/ai-contract');
const { SPACER_MESSAGE } = require('../src/renderers');

async function main() {
  const id = '10000457803458324', sent = [], edited = [], replies = [], prompts = [];
  let state = { channel_header_jobs: { [id]: { status: 'pending', name: 'league-planning' } } };
  let count = 0;
  const channel = { id: CHANNEL_ID, guildId: 'guild', messages: { fetch: async () => new Map([
    ['style', { id: 'style', author: { id: 'owner' }, content: 'Keep the language plain & explain what it is for.' }]
  ]) }, send: async payload => {
    const msg = { id: String(++count), ...payload, edit: async p => edited.push(p), delete: async () => {} };
    sent.push(msg); return msg;
  } };
  const saveJob = async (targetId, patch) => { state.channel_header_jobs[targetId] = { ...state.channel_header_jobs[targetId], ...patch }; };
  const client = { channels: { fetch: async () => channel } };
  const target = { id, name: 'league-planning', parent: { name: 'Staff' }, topic: 'Planning', guildId: 'guild' };
  const workflow = createChannelIntroductionReview({ guildId: 'guild', ownerIds: ['owner'],
    loadState: () => structuredClone(state), saveJob, pickups: { categoryId: 'pickups', neatQueueBotId: 'queuebot' },
    answer: async messages => { prompts.push(messages); return { model: 'gpt-6.1-terra', effort: 'low', text: prompts.length === 1 ? 'Is this for staff planning? What should people use it for?' : 'This channel is for league planning & sharing upcoming decisions.' }; } });
  await workflow.prepare(target, client);
  assert.equal(sent.length, 4);
  assert(sent[0].content.includes('<@owner>')); assert(sent[0].files[0].attachment.length);
  assert.equal(sent[1].content, '*Full description will be edited later.*');
  assert.equal(sent[2].content, SPACER_MESSAGE);
  assert(sent[3].content.includes('staff planning'));
  assert(sent[3].content.includes('GPT-6.1 Terra Low'));
  assert.equal(sent[3].components[0].components[0].style, 1);
  assert.equal(new Set(sent.map(m => m.nonce)).size, 4);
  assert(sent.every(m => m.nonce.length <= 25));
  await workflow.prepare(target, client); assert.equal(sent.length, 4);
  const interact = async (action, revision, messageId, user = 'owner') => {
    const interaction = { customId: `intro:${action}:${id}:${revision}`, guildId: 'guild', channelId: CHANNEL_ID,
      channel, user: { id: user }, message: { id: messageId, edit: async p => edited.push(p) },
      reply: async p => replies.push(p), deferReply: async () => {}, editReply: async p => replies.push(p) };
    assert(await workflow.handleInteraction(interaction));
  };
  const message = (content, author = 'owner') => ({ id: 'input' + count, guildId: 'guild', channelId: CHANNEL_ID,
    content, author: { id: author }, client: { user: { id: 'bot' } }, channel });
  await interact('manual', 1, sent[3].id, 'stranger');
  assert.equal(state.channel_header_jobs[id].status, 'awaiting_purpose');
  await interact('manual', 1, sent[3].id);
  assert.equal(state.channel_header_jobs[id].status, 'awaiting_manual');
  const exact = '*Our own text.*\n\nKeep these & details.';
  assert(await workflow.handleMessage(message(`<@bot> ${exact}`)));
  let job = state.channel_header_jobs[id];
  assert.equal(job.description, exact); assert.equal(job.status, 'preview'); assert.equal(prompts.length, 1);
  assert.equal(sent.at(-1).content, exact); assert(sent.at(-2).files[0].attachment.length);
  assert.deepEqual(sent.at(-1).components[0].components.map(b => b.label), ['Submit', 'Revise']);
  await interact('submit', 1, sent.at(-1).id); assert.equal(state.channel_header_jobs[id].status, 'preview');
  await interact('revise', job.revision, job.preview_text);
  assert(await workflow.handleMessage(message('<@bot> Explain it is for planning the upcoming league season.')));
  job = state.channel_header_jobs[id];
  assert.equal(job.description, 'This channel is for league planning & sharing upcoming decisions.');
  assert(sent.at(-1).content.includes('GPT-6.1 Terra Low'));
  assert(!job.description.includes('Thought for'));
  assert(prompts.at(-1)[0].content.includes('Keep the language plain'));
  assert.equal(await workflow.handleMessage(message('<@bot> new question', 'stranger')), false);
  await interact('submit', job.revision, 'forged-message'); assert.equal(state.channel_header_jobs[id].status, 'preview');
  await interact('submit', job.revision, job.preview_text); assert.equal(state.channel_header_jobs[id].status, 'approved');
  assert.equal(state.channel_header_jobs[id].approved_by, 'owner');
  const before = sent.length;
  await interact('submit', job.revision, job.preview_text); assert.equal(sent.length, before);
  state.channel_header_jobs[id] = { ...job, status: 'preview_preparing', preview_header: null, preview_text: null };
  await workflow.resume(client); assert.equal(sent.length, before + 2);
  await workflow.resume(client); assert.equal(sent.length, before + 2);
  state.channel_header_jobs[id] = { status: 'pending', name: 'queue-900' };
  await workflow.prepare({ ...target, name: 'queue-900', parentId: 'pickups' }, client);
  assert.equal(state.channel_header_jobs[id].status, 'cancelled');
  assert.equal(sent.length, before + 2);
  console.log('Channel introduction review, manual/AI drafting, owner controls, revision approval and recovery tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
