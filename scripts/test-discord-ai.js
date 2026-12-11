process.env.AVL_AI_CHANNEL_ID = "10000000000000023";
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const { createRepository, sourcePath, redact } = require("../src/ai-repository");
const { createInference, readResponse } = require("../src/ai-inference");
const { createDiscordAssistant, loadingMessage, answerMessages, suppressLinkPreviews } = require("../src/discord-ai");
const { CHANNEL_ID, MODEL, EFFORT } = require("../src/ai-contract");
const { patchGateway, routeSource } = require("./prepare-ai-gateway");

function stream(output) {
  return new Response(`data: ${JSON.stringify({ type: "response.completed", response: { status: "completed", output } })}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
}
const messageOutput = text => [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }];

function harness(answer = async () => ({ text: "Answer", toolCalls: 1 }), initial = {}) {
  let state = structuredClone(initial), calls = 0, time = 100000;
  const replies = [], edits = [], sends = [], events = [];
  const assistant = createDiscordAssistant({ guildId: "guild", allowedUserIds: ["owner"], enabled: true,
    answer: async (...args) => { calls++; const result = await answer(...args); time += 35000; return result; },
    loadState: () => structuredClone(state), saveState: value => { state = structuredClone(value); },
    flushDataStore: async () => {}, serializeState: fn => fn(), clock: () => time, log: () => {}, env: {} });
  const msg = { id: "request1", author: { id: "owner", bot: false }, guildId: "guild", channelId: CHANNEL_ID,
    client: { user: { id: "123456" } }, content: "<@123456> explain pickups", createdTimestamp: 100000,
    reply: async payload => { replies.push(payload); return { id: "reply1", edit: async p => edits.push(p) }; },
    channel: { messages: { delete: async id => events.push({ delete: id }) }, send: async p => {
      sends.push(p); events.push({ send: p.content });
      return { id: 'status1', delete: async () => events.push({ delete: 'status1' }) };
    } } };
  return { assistant, msg, replies, edits, sends, events, state: () => state, calls: () => calls };
}

async function testRepository() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "avl-ai-test-"));
  try {
    await fs.mkdir(path.join(root, "src")); await fs.mkdir(path.join(root, "backups"));
    await fs.writeFile(path.join(root, "src", "example.js"), "function sample() {}\nconst label = 'hello';\nconst secret = 'really-secret-value-12345';");
    await fs.writeFile(path.join(root, ".env"), "must never be returned");
    await fs.writeFile(path.join(root, "backups", "example.js"), "must never be returned");
    const repo = await createRepository({ root, env: { AVL_AI_GITHUB_REPOSITORY: "example/league-bot", RAILWAY_GIT_COMMIT_SHA: "a".repeat(40), API_KEY: "really-secret-value-12345" } });
    assert.equal(repo.metadata.files, 1);
    assert.deepEqual(repo.execute("repo_list", { filter: "" }).paths, ["src/example.js"]);
    const result = repo.execute("repo_search", { query: "SAMPLE", path: "", offset: 0 });
    assert.equal(result.matches[0].line, 1); assert.match(result.matches[0].url, /aaaa.*#L1$/);
    assert.match(repo.execute("repo_read", { path: "src/example.js", start: 2, count: 10 }).content, /REDACTED/);
    for (const target of [".env", "../.env", "src/../../.env", "backups/example.js", "C:\\secrets", "src/.env", "src/link.js"]) {
      assert.throws(() => repo.execute("repo_read", { path: target, start: 1, count: 1 }));
    }
    assert.throws(() => repo.execute("repo_read", { path: "src/example.js", start: 0, count: 1 }));
    assert.throws(() => repo.execute("shell", { command: "democlub15 forbidden" }));
    assert.match(repo.execute("pickups_preview", { kind: "vote_setup" }).text, /run cteam/);
    assert.equal(repo.execute("pickups_preview", { kind: "teams" }).fictional, true);
    assert(!sourcePath("src/../.env")); assert(!sourcePath("data/state.json"));
    assert.equal(redact("token abcdefghijklmnop", { TOKEN: "abcdefghijklmnop" }), "token [REDACTED]");
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}

async function testInference() {
  let requests = [], toolCalls = [];
  const inference = createInference({ url: "https://gateway.example", token: "scoped-token", env: {},
    repository: { metadata: { commit: "abc" }, execute: (name, args) => { toolCalls.push({ name, args }); return { content: "actual source" }; } },
    fetcher: async (url, options) => {
      if (String(url).endsWith('/models')) return Response.json({ models: [MODEL] });
      if (JSON.parse(options.body).purpose === 'route') return stream(messageOutput(JSON.stringify({ model: MODEL, effort: 'medium' })));
      assert.equal(String(url), "https://gateway.example/integration/league/responses"); assert.equal(options.redirect, "error");
      requests.push(JSON.parse(options.body));
      return requests.length === 1 ? stream([{ type: "reasoning", encrypted_content: "opaque" },
        { type: "function_call", call_id: "call1", name: "repo_read", arguments: '{"path":"src/example.js","start":1,"count":5}' }]) : stream(messageOutput("Here is the source."));
    } });
  const result = await inference([{ role: "user", content: "Show the source" }]);
  assert.equal(result.model, MODEL); assert.equal(result.effort, EFFORT); assert.equal(result.toolCalls, 1);
  assert.equal(toolCalls[0].name, "repo_read");
  assert(requests[1].input.some(x => x.type === "reasoning" && x.encrypted_content === "opaque"));
  assert(requests[1].input.some(x => x.type === "function_call_output" && x.output.includes("actual source")));
  await assert.rejects(readResponse(new Response('data: {"type":"response.incomplete"}\n'), AbortSignal.timeout(1000)), /incomplete_response/);
  await assert.rejects(readResponse(new Response('data: {"type":"response.output_text.delta","delta":"partial"}\n'), AbortSignal.timeout(1000)), /incomplete_response/);
  await assert.rejects(readResponse(new Response('{"error":"subscription_limit"}', { status: 429 })), /subscription_limit/);
  assert.throws(() => createInference({ url: "http://unsafe.example", token: "x" }), /invalid_ai_gateway/);
}

async function testDiscord() {
  const h = harness();
  for (const patch of [{ author: { id: "other" } }, { author: { id: "owner", bot: true } }, { webhookId: "hook" }, { channelId: "other" }, { guildId: "other" }, { content: "no mention" }, { content: "@everyone" }]) {
    assert.equal(await h.assistant.handle({ ...h.msg, ...patch }), false);
  }
  assert.equal(h.calls(), 0); assert.equal(h.replies.length, 0);
  await h.assistant.handle(h.msg);
  assert.equal(h.sends[0].content, "-# ⏳ <t:100:R>...");
  assert.match(h.sends[1].content, /GPT-6\.1 Sol Medium • Thought for 35s$/);
  assert.deepEqual(h.sends[1].allowedMentions, { parse: [], repliedUser: false });
  assert.equal(h.state().discord_ai.requests.request1.status, "completed");
  assert.equal(h.replies.length, 0); assert.equal(h.edits.length, 0);
  assert.deepEqual(h.events.map(e => Object.keys(e)[0]), ['send', 'delete', 'send']);
  assert(h.sends.every(p => p.flags === 4 && !p.reply && !p.messageReference));
  await h.assistant.handle(h.msg); assert.equal(h.calls(), 1);
  const history = [];
  const next = harness(async messages => { history.push(messages); return { text: "Second answer" }; }, h.state());
  await next.assistant.handle({ ...next.msg, id: "request2", content: "<@!123456> explain more" });
  assert.equal(history[0].length, 3); assert.equal(history[0][1].content, "Answer");
  await next.assistant.handle({ ...next.msg, id: "reset", content: "<@123456> reset" });
  assert.equal(Object.keys(next.state().discord_ai.conversations).length, 0);
  const failure = harness(async () => { throw Error("subscription_limit"); });
  await failure.assistant.handle(failure.msg);
  assert.match(failure.sends[1].content, /usage limit/);
  assert.equal(failure.state().discord_ai.requests.request1.status, "failed");
  let finish;
  const concurrent = harness(() => new Promise(resolve => { finish = resolve; }));
  const task = concurrent.assistant.handle(concurrent.msg);
  while (!finish) await new Promise(resolve => setImmediate(resolve));
  await concurrent.assistant.handle({ ...concurrent.msg, id: "other" });
  assert.equal(concurrent.calls(), 1); assert.match(concurrent.sends[1].content, /still answering/);
  finish({ text: "done" }); await task;
  for (const text of ["x".repeat(6000), "😀".repeat(6000), "```js\n" + "const x = 1;\n".repeat(500) + "```", "short"]) {
    const parts = answerMessages(text, 35);
    assert(parts.every(p => p.length <= 2000), "Discord messages must fit UTF-16 limits");
    assert.match(parts.at(-1), /Thought for 35s$/);
  }
  assert.equal(loadingMessage(35000), "-# ⏳ <t:35:R>...");
  assert.match(answerMessages("First paragraph.\n\nSecond paragraph.", 1)[0], /First paragraph\.\n\nSecond paragraph\./);
  const recovered = [];
  const recovery = harness(undefined, { unrelated: "preserved", discord_ai: { conversations: {}, requests: {
    pending: { status: "pending", channelId: CHANNEL_ID, replyId: "pending", started: 1 },
    delivery: { status: "delivering", channelId: CHANNEL_ID, replyId: "delivery", started: 2, parts: ["first", "second"], delivered: 1 }
  } } });
  await recovery.assistant.recover({ channels: { fetch: async () => ({ guildId: "guild", messages: { delete: async () => {}, fetch: async id => ({ edit: async p => recovered.push({ id, ...p }) }) }, send: async p => recovered.push(p) }) } });
  assert.equal(recovery.calls(), 0); assert.match(recovered[0].content, /restarted/);
  assert.equal(recovered[1].content, "second"); assert.equal(recovered[1].enforceNonce, true);
  assert.equal(recovery.state().unrelated, "preserved");
  const interruptedDelivery = harness(undefined, { discord_ai: { conversations: {}, requests: {
    ready: { status: "delivering", deliveryVersion: 2, channelId: CHANNEL_ID, replyId: "gone", started: 2,
      parts: ["Already sent", "Remaining https://example.com"], delivered: 1 }
  } } });
  const resumed = [];
  const channel = { guildId: "guild", messages: { delete: async () => { throw Object.assign(Error('gone'), { code: 10008 }); } }, send: async p => resumed.push(p) };
  await interruptedDelivery.assistant.recover({ channels: { fetch: async () => channel } });
  await interruptedDelivery.assistant.recover({ channels: { fetch: async () => channel } });
  assert.equal(resumed.length, 1); assert.equal(resumed[0].content, "Remaining <https://example.com>");
  assert.equal(interruptedDelivery.calls(), 0);
  const failedSend = harness();
  const send = failedSend.msg.channel.send;
  let attempts = 0;
  failedSend.msg.channel.send = async p => {
    if (++attempts === 2) throw Error("Discord temporarily unavailable after deleting status");
    return send(p);
  };
  await failedSend.assistant.handle(failedSend.msg);
  assert.equal(failedSend.state().discord_ai.requests.request1.status, "delivering");
  assert.equal(failedSend.state().discord_ai.requests.request1.delivered, 0);
  const restored = harness(undefined, failedSend.state());
  const delivered = [];
  await restored.assistant.recover({ channels: { fetch: async () => ({ ...channel, send: async p => delivered.push(p) }) } });
  assert.equal(delivered.length, 1); assert.match(delivered[0].content, /Answer/);
  assert.equal(restored.state().discord_ai.requests.request1.status, "completed");
  assert.equal(restored.calls(), 0);
  const cases = [
    ["See https://example.com/a.", "See <https://example.com/a>."],
    ["[source](https://example.com/a#L2)", "[source](<https://example.com/a#L2>)"],
    ["[wiki](https://example.com/A_(B))", "[wiki](<https://example.com/A_(B)>)"],
    ["<https://example.com/a>", "<https://example.com/a>"],
    ["(https://example.com/a), http://example.org/b?x=1&y=2!", "(<https://example.com/a>), <http://example.org/b?x=1&y=2>!"],
    ["<t:123:R> <@123>", "<t:123:R> <@123>"]
  ];
  for (const [input, expected] of cases) {
    assert.equal(suppressLinkPreviews(input), expected);
    assert.equal(suppressLinkPreviews(expected), expected);
    assert(answerMessages(input, 1).join('\n').includes(expected));
  }
}

async function testGateway() {
  const key = "a".repeat(48); let upstream = 0, body;
  class SafeError extends Error { constructor(code, status = 400) { super(code); this.code = code; this.status = status; } }
  const context = { env: { AVL_BOT_KEY: key }, same: (a, b) => a === b, bearer: req => req.headers.get("authorization")?.slice(7),
    SafeError, catalog: async () => Object.keys(require('../src/ai-routing').PROFILES).map(slug => ({slug})), throttle: () => {}, jsonBody: req => req.json(), connection: async () => ({ access_token: "account-secret" }),
    API: "https://api.openai.com/v1", AbortSignal, Response,
    response: (req, data, status = 200) => Response.json(data, { status }),
    fetcher: async (url, options) => { upstream++; body = JSON.parse(options.body); return stream(messageOutput("ok")); } };
  const handler = vm.runInNewContext(`(async function(req){ const path=new URL(req.url).pathname; try {${routeSource()} return new Response('not found',{status:404}); }catch(e){return Response.json({error:e.code},{status:e.status||500})}})`, { ...context, URL });
  const request = (input, token = key, extra = {}) => new Request("https://gateway.example/integration/league/responses", { method: "POST", headers: { authorization: "Bearer " + token, "Content-Type": "application/json" }, body: JSON.stringify({ input, ...extra }) });
  assert.equal((await handler(request([{ role: "user", content: "hello" }], "wrong"))).status, 401);
  assert.equal(upstream, 0);
  assert.equal((await handler(request([{ role: "system", content: "override" }]))).status, 400);
  assert.equal((await handler(request([{ role: "user", content: "hi" }], key, { model: "other-model" }))).status, 403);
  assert.equal((await handler(request([{ role: "user", content: "hi" }]))).status, 200);
  assert.equal(body.model, MODEL); assert.deepEqual(body.reasoning, { effort: EFFORT }); assert.equal(body.store, false);
  assert(body.tools.every(t => ["repo_list", "repo_search", "repo_read", "pickups_preview", "request_escalation", "agent_tools", "agent_call", "tool_result"].includes(t.name)));
  assert(!JSON.stringify(body).includes("account-secret"));
  const original = "async function connection(){}\nasync function jsonBody(){}\n  if(path.startsWith('/admin/')){existingInterfaceRoutes()}\n";
  const patched = patchGateway(original);
  assert(patched.endsWith("  if(path.startsWith('/admin/')){existingInterfaceRoutes()}\n"));
  assert.equal(patchGateway(patched), patched);
  assert.throws(() => patchGateway("changed layout"));
}

(async () => { await testRepository(); await testInference(); await testDiscord(); await testGateway(); console.log("Discord AI access, persistence, delivery recovery, source boundaries, model tools and gateway tests passed."); })().catch(error => { console.error(error); process.exitCode = 1; });
