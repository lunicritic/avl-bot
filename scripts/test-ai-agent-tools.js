process.env.AVL_AI_GITHUB_REPOSITORY = 'example/league-bot';
process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID = "10000320369529050";
process.env.ROUND_RELEASE_REMINDER_USER_ID = "10000320369529050";
process.env.AVL_AI_CHANNEL_ID = "10000000000000023";
const assert = require('node:assert/strict');
const { createAgentTools, safeData } = require('../src/ai-agent-tools');
const { preparePayload } = require('../src/ai-discord-output');
const { publicAddress } = require('../src/ai-network');
const { suppressLinkPreviews, createDiscordAssistant } = require('../src/discord-ai');
const { createInference } = require('../src/ai-inference');
const { CHANNEL_ID, MODEL } = require('../src/ai-contract');
const { createWebSearch } = require('../src/ai-integrations');

function harness() {
  let state = {}, sends = 0;
  const messages = Array.from({length:100}, (_,i) => ({ id: String(10000869353563721n - BigInt(i)), channelId:'c1', author:{ id:'owner', username:'Owner' }, content:`message ${i}`, attachments:new Map(), embeds:[] }));
  const c1 = { id:'c1', guildId:'guild', isTextBased:() => true, messages:{ fetch: async opts => new Map((opts.before ? [] : messages).map(m => [m.id,m])) }, send: async () => { sends++; return { id:'sent', channelId:'c1', url:'https://discord.com/message' }; } };
  const c2 = { id:'c2', guildId:'other' };
  const guild = { channels:{ fetch: async () => new Map([['c1',c1]]), fetchActiveThreads: async () => ({ threads:new Map() }) } };
  const client = { user:{ id:'bot' }, guilds:{ fetch: async () => guild }, channels:{ fetch:async id => id === 'c1' ? c1 : c2 },
    rest:{ get: async () => ({ total_results:52, messages:[[{id:'m1',channel_id:'c1',content:'match'}]] }) } };
  const registry = createAgentTools({ repository:{ metadata:{ commit:'test' } }, getClient:() => client, guildId:'guild', env:{ API_KEY:'secret-value-1234567' },
    loadData:() => ({ season:{ id:'s5' }, people:Array.from({length:30},(_,i) => ({ id:i, name:`player ${i}` })), state:{ token:'secret-value-1234567', nested:{ things:['a'] }, ai_agent:{ hidden:true }, discord_ai:{ hidden:true } } }),
    loadState:() => structuredClone(state), saveState:s => { state = structuredClone(s); }, serializeState:fn => fn(), flushDataStore:async () => {},
    formats:async () => [{ id:'f1', label:'Pickups', payload:{content:'fictional'} }],
    bloxlink:async id => ({ discordId:id, robloxId:'42' }),
    gfxTools:{ render_preview:async () => ({ image_path:'somewhere.png' }) }, gfxCatalog:[{ name:'render_preview' }],
    sheets:async a => ({ spreadsheet_id:a.spreadsheet_id }), webSearch:async q => ({ query:q, text:'found' }) });
  return { registry, state:() => state, sends:() => sends };
}
async function registryTests() {
  const h = harness(), session = h.registry.session({ actorId:'owner',channelId:CHANNEL_ID,requestId:'req' });
  assert(session.list('discord').items.some(t => t.name === 'discord_search'));
  const data = await session.execute('database_read',{collection:'people'});
  assert.equal(data.items.length,25); assert.equal(data.nextOffset,25);
  assert.equal((await session.execute('database_read',{collection:'people',offset:25})).items.length,5);
  const state = JSON.stringify(await session.execute('database_read',{collection:'state'}));
  assert(!state.includes('hidden')); assert(!state.includes('secret-value'));
  assert.equal((await session.execute('database_read',{collection:'state',path:'nested.things'})).items[0],'a');
  await assert.rejects(session.execute('database_read',{collection:'state',path:'__proto__'}));
  await assert.rejects(session.execute('database_read',{collection:'people',offset:-1}));
  await assert.rejects(session.execute('shell',{cmd:'no'}));
  assert.equal((await session.execute('formats',{id:'f1'})).payload.content,'fictional');
  assert.equal((await session.execute('bloxlink_lookup',{user_id:'10000320369529050'})).robloxId,'42');
  const history = await session.execute('discord_messages',{});
  assert.equal(history.scanned,100); assert(history.next_cursor);
  assert.equal((await session.execute('discord_messages',{cursor:history.next_cursor})).complete,true);
  const search = await session.execute('discord_search',{query:'match'});
  assert.equal(search.next_offset,25); assert.match(search.messages[0].url,/guild\/c1\/m1/);
  const background = h.registry.session();
  await assert.rejects(background.execute('reply_layout',{messages:[{content:'forbidden'}]}),/direct authorized owner/);
  const send = {channel_id:'c1',payload:{content:'test'},operation_key:'send-one'};
  await session.execute('discord_send',send); await session.execute('discord_send',send);
  assert.equal(h.sends(),1,'Retry must not send twice');
  await assert.rejects(session.execute('discord_send',{...send,payload:{content:'different'}}),/different content/);
  await assert.rejects(session.execute('discord_send',{...send,channel_id:'c2',operation_key:'wrong-guild'}),/AVL guild/);
  await session.execute('reply_layout',{messages:[{content:'One'},{embeds:[{title:'Two',description:'https://example.com'}],actions:[{label:'Revise',instruction:'Revise this draft',modal:{title:'Revision',fields:[{id:'notes',label:'Your changes',paragraph:true}]}}]}]});
  assert.equal(session.messages.length,2); assert.equal(session.messages[1].flags,undefined);
  assert.equal(session.messages[0].flags,4); assert.equal(Object.keys(session.controls).length,1);
  assert.match(session.messages[1].embeds[0].description,/<https/);
  assert(h.state().ai_agent.audit.some(e => e.tool === 'discord_send' && e.ok));
  assert(!JSON.stringify(h.state().ai_agent.audit).includes('secret-value'));
  await assert.rejects(session.execute('gfx_call',{tool:'render_preview',arguments:{image_path:'../.env'}}),/workspace/);
  const safe = safeData({ value:'secret-value-1234567', auth_token:'hidden', link:'https://discord.com/api/webhooks/123/abc123' },{API_KEY:'secret-value-1234567'});
  assert(!JSON.stringify(safe).includes('secret-value')); assert(!JSON.stringify(safe).includes('abc123'));
}
function outputTests() {
  const options = {actorId:'owner',channelId:CHANNEL_ID,requestId:'req',controls:{},suppressLinks:suppressLinkPreviews};
  assert.throws(() => preparePayload({content:'a'.repeat(2001)},options));
  assert.throws(() => preparePayload({embeds:[{description:'x'.repeat(4097)}]},options));
  assert.throws(() => preparePayload({embeds:[{description:'x'.repeat(3500)},{description:'x'.repeat(3500)}]},options));
  assert.throws(() => preparePayload({embeds:[{image:{url:'file:///secret'}}]},options));
  assert.throws(() => preparePayload({actions:[{label:'x',url:'javascript:alert(1)'}]},options));
  const p = preparePayload({content:'@everyone', actions:[{label:'Pick',options:[{label:'One',value:'one'}]}]},options);
  assert.deepEqual(p.allowedMentions.parse,[]); assert.match(p.components[0].components[0].custom_id,/^avlai:/);
  assert.equal(preparePayload({actions:Array.from({length:25},(_,i)=>({label:'Button '+i}))},options).components.length,5);
  for (const ip of ['127.0.0.1','169.254.169.254','10.0.0.1','::1','::ffff:127.0.0.1','2002:7f00:1::','100.100.100.200']) assert(!publicAddress(ip),ip);
  for (const ip of ['8.8.8.8','2606:4700:4700::1111']) assert(publicAddress(ip),ip);
}
const stream = output => new Response(`data: ${JSON.stringify({ type:'response.completed', response:{status:'completed', output} })}\n\n`);
const responseText = text => [{type:'message',role:'assistant',content:[{type:'output_text',text}]}];
async function longRunTest() {
  let rounds = 0, executed = 0, compacted = false;
  const answer = createInference({url:'https://example.com', token:'test', env:{}, repository:{metadata:{}, execute:async () => { executed++; return { evidence:'read '+executed }; }},
    fetcher:async (url, options) => {
      if (String(url).endsWith('/models')) return Response.json({models:[MODEL]});
      const body = JSON.parse(options.body);
      if (body.purpose === 'route') return stream(responseText(JSON.stringify({model:MODEL,effort:'medium'})));
      assert(body.input.length < 160);
      compacted ||= JSON.stringify(body.input).includes('Application context checkpoint');
      const pending = new Set();
      for (const item of body.input) {
        if (item.type === 'function_call') pending.add(item.call_id);
        if (item.type === 'function_call_output') { assert(pending.has(item.call_id),'No orphan tool output after compaction'); pending.delete(item.call_id); }
      }
      assert.equal(pending.size,0);
      if (++rounds <= 70) return stream([{type:'reasoning',encrypted_content:'opaque'}, {type:'function_call',call_id:'call'+rounds,name:'repo_read',arguments:'{}'}]);
      return stream(responseText('Finished seventy calls.'));
    }});
  const result = await answer([{role:'user',content:'Inspect thoroughly'}]);
  assert.equal(executed,70); assert.equal(result.toolCalls,70); assert(compacted);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(answer([{role:'user',content:'cancel'}],controller.signal));
}
async function uiTests() {
  let state = {}, answerCount = 0, requests = [], sends = [], nextId = 1;
  const controls = {};
  const payload = preparePayload({content:'Draft',actions:[{label:'Edit',modal:{title:'Edit draft',fields:[{id:'text',label:'Text'}]}}]},
    {actorId:'owner',channelId:CHANNEL_ID,requestId:'r1',controls,suppressLinks:suppressLinkPreviews});
  const channel = {guildId:'guild',messages:{delete:async () => {}},send:async p => {sends.push(p); return {id:String(nextId++)};}};
  const client = {user:{id:'123456'},channels:{fetch:async () => channel}};
  const opts = {guildId:'guild',allowedUserIds:['owner'],enabled:true,loadState:() => structuredClone(state),saveState:s => {state=structuredClone(s);},serializeState:fn=>fn(),flushDataStore:async()=>{},log:()=>{},
    answer:async (history,_signal,context) => { answerCount++; requests.push({history,context}); return {text:'Ready',model:MODEL,effort:'medium',messages:[{content:'First',allowedMentions:{parse:[]}},payload],controls}; }};
  const assistant = createDiscordAssistant(opts);
  await assistant.handle({id:'r1',author:{id:'owner'},guildId:'guild',channelId:CHANNEL_ID,client,channel,content:'<@123456> Draft'});
  assert.equal(sends.length,3); assert.equal(state.discord_ai.requests.r1.deliveryVersion,3); assert.match(sends.at(-1).content,/Thought for/);
  const customId = Object.keys(controls)[0]; let shown, denied = false;
  const interaction = {customId,guildId:'guild',channelId:CHANNEL_ID,user:{id:'owner'},isButton:()=>true,showModal:async m=>{shown=m;},reply:async()=>{denied=true;},client,channel};
  await assistant.handleInteraction({...interaction,user:{id:'other'}}); assert(denied); assert(!shown);
  await assistant.handleInteraction(interaction); assert.equal(shown.custom_id,customId); assert.equal(answerCount,1);
  await assistant.handleInteraction({...interaction,id:'r2',isButton:()=>false,isModalSubmit:()=>true,fields:{getTextInputValue:()=> 'Updated copy'},deferUpdate:async()=>{}});
  assert.equal(answerCount,2); assert.match(requests[1].history.at(-1).content,/Updated copy/); assert.equal(requests[1].context.actorId,'owner');
  state.discord_ai.requests.recovery = {status:'delivering',channelId:CHANNEL_ID,replyId:'status',parts:[{embeds:[{description:'Recovered'}],allowedMentions:{parse:[]}}],deliveryVersion:3,delivered:0};
  const recovered = createDiscordAssistant(opts); await recovered.recover(client);
  assert.equal(sends.at(-1).embeds[0].description,'Recovered'); assert.equal(answerCount,2);
  let activeSignal;
  const stopping = createDiscordAssistant({...opts,answer:async(_messages,signal)=>{activeSignal=signal;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));}});
  const msg = {id:'running',author:{id:'owner'},guildId:'guild',channelId:CHANNEL_ID,client,channel,content:'<@123456> Research'};
  const running = stopping.handle(msg);
  while (!activeSignal) await new Promise(resolve=>setImmediate(resolve));
  await stopping.handle({...msg,id:'cancel',content:'<@123456> stop'}); await running; assert(activeSignal.aborted);
}
async function webTest() {
  const search = createWebSearch({url:'https://gateway.example',token:'scoped',fetcher:async(_url,opts)=>{
    const body=JSON.parse(opts.body);assert.equal(body.purpose,'web');return stream([{type:'web_search_call',action:{sources:[{url:'https://example.com'}]}},...responseText('Verified')]);
  }});
  assert.equal((await search('query')).sources.length,1);
  const events = [
    {type:'response.output_item.done',output_index:0,item:{type:'web_search_call',action:{sources:[{url:'https://example.com'}]}}},
    {type:'response.output_item.done',output_index:1,item:responseText('Found through streamed items')[0]},
    {type:'response.completed',response:{status:'completed',output:[]}}
  ];
  const streamed = createWebSearch({url:'https://gateway.example',token:'scoped',fetcher:async()=>new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''))});
  const found = await streamed('query'); assert.equal(found.sources.length,1); assert.match(found.text,/streamed items/);
}
(async()=>{ outputTests();await registryTests();await longRunTest();await uiTests();await webTest();console.log('Agent registry, long investigations/compaction, mutation isolation, pagination, rich replies, controls/modals, recovery, cancellation, web and network tests passed.'); })().catch(e=>{console.error(e);process.exitCode=1;});
