const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const acorn = require('acorn');
const { createBloxlinkAccountResolver } = require('../src/bloxlink-account');
const { rosterAddConsentAcceptanceError } = require('../src/bot');
const { transactionPromptPayload } = require('../src/transaction-prompt-presentation');

async function testIdentityResolution() {
  const calls = [];
  let approve = true;
  const resolver = createBloxlinkAccountResolver({
    byUsername: async username => ({ id: '22', name: username }),
    lookup: async (guild, direction, account) => {
      calls.push([guild, direction, account]);
      if (direction === 'discord-to-roblox') return { robloxId: '11' };
      return { discordIDs: approve ? ['member'] : ['different-member'] };
    }
  });
  assert.deepEqual(await Promise.all([
    resolver('guild', 'member', 'AltName'), resolver('guild', 'member', 'Display (@ALTNAME)')
  ]), ['22', '22']);
  assert.deepEqual(calls, [['guild', 'roblox-to-discord', '22']], 'concurrent nickname matches share a reverse check');
  assert.equal(await resolver('guild', 'member', 'ALTNAME'), '22');
  assert.equal(calls.length, 1, 'verified cache avoids network calls');
  assert.equal(await resolver('guild', 'member', null), '11', 'no Roblox nickname uses the authoritative forward lookup');
  approve = false;
  await assert.rejects(resolver('guild', 'member', 'DifferentName'), /verification is pending/);
  await assert.rejects(resolver('guild', 'different-discord', 'AltName'), /verification is pending/);
  assert.equal(calls.filter(call => call[1] === 'discord-to-roblox').length, 1, 'a failed reverse check never substitutes a different account');
  approve = true;
  assert.equal(await resolver('guild', 'member', 'DifferentName'), '22', 'ownership can be verified after a transient failure');
  let aborted = false;
  const slow = createBloxlinkAccountResolver({ timeoutMs: 15, byUsername: (_, signal) => new Promise(resolve => {
    signal.addEventListener('abort', () => { aborted = true; resolve(null); }, { once: true });
  }) });
  await assert.rejects(slow('guild', 'member', 'AltName'), /pending/);
  assert.equal(aborted, true);
}

async function testConsentLifecycle() {
  const now = Date.now();
  const invite = { id: 'first', type: 'sign', action: 'consent_add', status: 'pending_acceptance', season_id: 's5',
    person_id: 'player', target_user_id: 'member', to_team_id: 'team', requested_by_user_id: 'leader',
    requester_person_id: 'captain', requester_membership_id: 'leadership', expires_at: null,
    expires_on_transaction_close: true, created_at: new Date(now - 3000).toISOString() };
  const replacement = { ...invite, id: 'new' };
  const data = { season: { id: 's5' }, state: { transactions_open: true }, matches: [],
    seasonTeams: [{ season_id: 's5', team_id: 'team', status: 'active', captain_person_id: 'captain' }],
    teams: [{ id: 'team', name: 'University' }], people: [{ id: 'captain', discord_id: 'leader' }, { id: 'player', discord_id: 'member' }],
    rosterMemberships: [{ id: 'leadership', season_id: 's5', team_id: 'team', role: 'captain', roster_slot: 1, status: 'active', person_id: 'captain' }],
    transactions: [invite, { ...invite, id: 'other-team', to_team_id: 'different' }, { ...invite, id: 'other-player', person_id: 'other' },
      { ...invite, id: 'other-season', season_id: 's4' }, { ...invite, id: 'other-type', type: 'captain_transfer' }, replacement] };
  const source = fs.readFileSync(require.resolve('../src/bot'), 'utf8');
  const names = new Set(['supersedeCorrespondingRosterRequests', 'isRosterConsentRequest', 'expireRosterRequest', 'expireWindowTransactionRequests']);
  const fns = acorn.parse(source, { ecmaVersion: 'latest' }).body.filter(node => names.has(node.id?.name));
  const scheduled = [];
  const context = vm.createContext({ loadData: () => data, updateTransaction: (id, patch) => Object.assign(data.transactions.find(t => t.id === id), patch),
    scheduleTransactionExpiryJob: async request => scheduled.push(request.id), flushDataStore: async () => {} });
  vm.runInContext(fns.map(node => source.slice(node.start, node.end)).join('\n'), context);
  await context.supersedeCorrespondingRosterRequests(replacement);
  assert.deepEqual(scheduled, ['first']);
  assert(data.transactions.slice(1).every(request => request.status === 'pending_acceptance'));
  const validate = () => rosterAddConsentAcceptanceError(data, 's5', replacement, 'member', now);
  assert.equal(validate(), null);
  data.state.transactions_open = false;
  assert.match(validate(), /closed/i);
  data.state.transactions_open = true;
  data.state.roster_locked_discord_ids = ['member'];
  assert.match(validate(), /roster locked/i);
  data.state.roster_locked_discord_ids = [];
  data.rosterMemberships.push({ season_id: 's5', person_id: 'other', role: 'captain', team_id: 'elsewhere', status: 'active', joined_at: new Date(now).toISOString() });
  assert.equal(validate(), null, 'another player founding a team does not cancel this invitation');
  data.rosterMemberships.push({ season_id: 's5', person_id: 'player', role: 'captain', team_id: 'new-team', status: 'active', joined_at: new Date(now).toISOString() });
  assert.match(validate(), /already on an active roster/i);
  data.rosterMemberships.at(-1).status = 'inactive';
  assert.match(validate(), /membership changed/i, 'leaving a newly founded team does not revive the earlier invitation');
  await context.expireWindowTransactionRequests(['team']);
  assert.equal(replacement.status, 'expired');
  assert.equal(data.transactions.find(t => t.id === 'other-team').status, 'pending_acceptance');
  const embed = transactionPromptPayload(data, invite).embeds[0];
  assert.equal(embed.title, 'Join Team?');
  assert.equal(embed.author.name, 'University');
  assert.match(embed.description, /when transactions close/);
}

async function testQueueAdmission() {
  const source = fs.readFileSync(require.resolve('../src/bot'), 'utf8');
  const names = new Set(['rosterButtonActorError', 'transactionPromptKind', 'handleSerializedTransactionButton', 'rosterCommandActorError']);
  const nodes = acorn.parse(source, { ecmaVersion: 'latest' }).body.filter(node =>
    names.has(node.id?.name) || (node.type === 'VariableDeclaration' && node.declarations.some(decl => decl.id.name === 'rosterCommandAccess')));
  const consent = { id: 'invite', type: 'sign', action: 'consent_add', target_user_id: 'player', to_team_id: 'team', status: 'pending_acceptance' };
  const requests = { invite: consent, snake: { ...consent, id: 'snake', type: 'transfer', requested_by_user_id: 'captain' },
    confirm: { requested_by_user_id: 'owner', status: 'pending_confirmation' },
    schedule: { status: 'pending', requester_team_id: 'ours', opposing_team_id: 'theirs', requester_user_id: 'ours' } };
  let queued = 0;
  const env = vm.createContext({ loadRosterRequest: (_, id) => requests[id], loadRosterAccessData: () => ({ people: [] }),
    currentSeasonId: () => 's5', isCouncilOrAdmin: i => i.user.id === 'staff', canManageRescheduleAsTeam: (_d, _r, user, team) => user === team,
    rescheduleButtonPermissionMessage: () => 'Wrong team', rosterAddConsentRevokeError: (_d, _s, _r, u) => u === 'vice' ? null : 'Wrong team',
    captainContextForUser: (_d, _s, u) => u === 'captain', leadershipContextForUser: (_d, _s, u) => ['captain', 'vice'].includes(u),
    activeRosterContextForUser: (_d, _s, u) => u === 'player' ? { team: {} } : null,
    MessageFlags: { Ephemeral: 64 }, ensureEphemeralDeferred: async () => {}, transactionGate: { runQueued: async () => { queued++; } } });
  vm.runInContext(nodes.map(node => source.slice(node.start, node.end)).join('\n'), env);
  let denial;
  const click = (customId, id) => ({ customId, user: { id }, reply: async p => { denial = p.content; } });
  await env.handleSerializedTransactionButton(click('roster_add_consent:accept:invite', 'stranger'));
  assert.match(denial, /requested player/);
  await env.handleSerializedTransactionButton(click('avl_confirm:confirm:confirm', 'stranger'));
  await env.handleSerializedTransactionButton(click('snake_transfer:revoke:snake', 'player'));
  await env.handleSerializedTransactionButton(click('reschedule:accept:schedule', 'ours'));
  assert.equal(queued, 0);
  assert.equal(env.rosterButtonActorError(click('avl_confirm:confirm:confirm', 'owner')), null);
  assert.equal(env.rosterButtonActorError(click('snake_transfer:block:snake', 'player')), null);
  assert.equal(env.rosterButtonActorError(click('reschedule:accept:schedule', 'theirs')), null);
  assert.equal(env.rosterButtonActorError(click('reschedule:accept:schedule', 'staff')), null);
  await env.handleSerializedTransactionButton(click('roster_add_consent:revoke:invite', 'vice'));
  await env.handleSerializedTransactionButton(click('roster_add_consent:accept:invite', 'player'));
  assert.equal(queued, 2);
  function command(name, id) { return env.rosterCommandActorError({ commandName: name, user: { id } }); }
  assert.match(command('avladd', 'stranger'), /Captain/);
  assert.equal(command('avladd', 'vice'), null);
  assert.equal(command('avlselfremove', 'player'), null);
  assert.match(command('avldisband', 'vice'), /Captain/);
  assert.equal(command('reschedule', 'staff'), null);
  assert.equal(command('avlblock', 'unrostered'), null);
  assert.equal(command('giveaway', 'host'), null);
}

Promise.all([testIdentityResolution(), testConsentLifecycle(), testQueueAdmission()]).then(() => {
  console.log('Bloxlink ownership, verification bounds, request supersession and consent eligibility passed.');
}).catch(error => { console.error(error); process.exitCode = 1; });
