process.env.AVL_AI_CHANNEL_ID = "10000000000000023";
const assert = require('node:assert/strict');
const { createInference } = require('../src/ai-inference');
const { PROFILES, stronger, footerLabel } = require('../src/ai-routing');
const { answerMessages } = require('../src/discord-ai');
const available = Object.keys(PROFILES);
const text = value => [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: value }] }];
const call = (name, args, id = 'tool1') => ({ type: 'function_call', call_id: id, name, arguments: JSON.stringify(args) });
function stream(output, model) { return new Response('data: ' + JSON.stringify({ type: 'response.completed', response: { status: 'completed', output, model } }) + '\n\n'); }
async function run(route, outputs, messages = [{ role: 'user', content: 'Explain this' }]) {
  const requests = []; let executed = 0;
  const answer = createInference({ url: 'https://gateway.example', token: 'test', env: {}, repository: {
    metadata: { commit: 'source' }, execute: (name, args) => { executed++; return { path: args.path, content: 'verified evidence' }; }
  }, fetcher: async (url, options) => {
    if (String(url).endsWith('/models')) return Response.json({ models: available });
    const body = JSON.parse(options.body);
    if (body.purpose === 'route') {
      assert(body.input[0].content.includes(messages.at(-1).content));
      return stream(text(typeof route === 'string' ? route : JSON.stringify(route)), body.model);
    }
    requests.push(body);
    const output = outputs.shift();
    if (!output) throw Error('Unexpected extra request');
    return stream(output, body.model);
  } });
  return { result: await answer(messages), requests, executed };
}
async function main() {
  for (const model of available) {
    const { result, requests } = await run({ model, effort: 'low' }, [text('Done')]);
    assert.equal(result.model, model); assert.equal(result.effort, 'low');
    assert.equal(requests[0].model, model);
    assert(answerMessages('Done', 4, result).at(-1).includes(footerLabel(result)));
  }
  const context = [{ role: 'user', content: 'Investigate conflicting queue job records' }, { role: 'assistant', content: 'I need to trace the code' }, { role: 'user', content: 'continue' }];
  const escalated = await run({ model: 'gpt-6.1-sol', effort: 'medium' }, [
    [{ type: 'reasoning', encrypted_content: 'opaque-sol-reasoning' }, call('repo_read', { path: 'src/example.js' })],
    [call('request_escalation', { model: 'gpt-6-astra', effort: 'high', reason: 'Conflicting evidence spans persistence and event handling' }, 'escalate')],
    text('Resolved from the retrieved evidence')
  ], context);
  assert.equal(escalated.result.model, 'gpt-6-astra'); assert.equal(escalated.result.effort, 'high');
  assert.equal(escalated.executed, 1); assert.equal(escalated.result.selections.length, 2);
  assert(escalated.requests[1].input.some(i => i.type === 'reasoning'));
  assert(!escalated.requests[2].input.some(i => i.type === 'reasoning'));
  assert(escalated.requests[2].input.some(i => i.type === 'function_call_output' && i.output.includes('verified evidence')));
  const invalid = await run({ model: 'unapproved', effort: 'max' }, [text('Fallback')]);
  assert.equal(invalid.result.model, 'gpt-6.1-sol');
  assert.equal((await run('not JSON', [text('Fallback')])).result.effort, 'medium');
  assert(!stronger({ model: 'gpt-6-astra', effort: 'high' }, { model: 'gpt-6-luna', effort: 'low' }, available));
  const bounded = await run({ model: 'gpt-6-luna', effort: 'low' }, [
    [call('request_escalation', { model: 'gpt-6.1-terra', effort: 'medium', reason: 'Needs writing judgement' })],
    [call('request_escalation', { model: 'gpt-6.1-sol', effort: 'high', reason: 'Now needs code investigation' }, 'two')],
    [call('request_escalation', { model: 'gpt-6-astra', effort: 'high', reason: 'More work' }, 'three')], text('Done')
  ]);
  assert.equal(bounded.result.selections.length, 3); assert.equal(bounded.result.model, 'gpt-6.1-sol');
  const deep = await run({ model: 'gpt-6.1-terra', effort: 'medium' }, [
    ...[1, 2, 3, 4].map(n => [call('repo_read', { path: `src/file${n}.js` }, `read${n}`)]), text('Inspected all four files')
  ]);
  assert.equal(deep.result.model, 'gpt-6.1-sol'); assert.equal(deep.result.effort, 'high');
  assert.equal(deep.executed, 4);
  let requests = 0;
  const limited = createInference({ url: 'https://gateway.example', token: 'test', repository: { metadata: {} },
    fetcher: async url => {
      requests++;
      if (String(url).endsWith('/models')) return Response.json({ models: available });
      return Response.json({ error: 'subscription_limit' }, { status: 429 });
    } });
  await assert.rejects(limited([{ role: 'user', content: 'Hello' }]), /subscription_limit/);
  assert.equal(requests, 2, 'Usage limits must not trigger more expensive retries');
  console.log('Adaptive model/effort routing, escalation, evidence transfer, bounded fallback and footer tests passed.');
}
main().catch(error => { console.error(error); process.exitCode = 1; });
