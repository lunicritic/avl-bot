process.env.PICKUPS_HOST_ROLE_ID = "10000642134900313";
const assert = require("assert");
const {
  refreshPickupsAccounts,
  parsePickupsTeams,
  buildPickupsTeamCommand,
  candidateUsernameFromDiscordMember,
  renderPickupsVoteSetup,
  renderPickupsTeamCommand,
  isPickupsCaptainVote,
  PICKUPS_SETUP_COMMAND
} = require("../src/pickups-team-command");

const post = {
  embeds: [{
    title: "⚔️ Queue#906",
    fields: [
      { name: "__Team 1__ - 1057", value: "<@111>, <@222>" },
      { name: "__Team 2__ - 1022", value: "<@333>, <@444>" }
    ]
  }]
};

const parsed = parsePickupsTeams(post);
assert.deepStrictEqual(parsed, { queueNumber: 906, teams: [["111", "222"], ["333", "444"]] });
assert.deepStrictEqual(buildPickupsTeamCommand(parsed.teams, {
  111: "CourtPlayer01", 222: "CourtPlayer02", 333: "CourtPlayer03", 444: "CourtPlayer04"
}), {
  command: "run unff all && team CourtPlayer01 1 && team CourtPlayer02 1 && team CourtPlayer03 2 && team CourtPlayer04 2",
  missing: []
});
assert.deepStrictEqual(buildPickupsTeamCommand(parsed.teams, { 111: "CourtPlayer01" }).missing,
  ["222", "333", "444"]);
assert.throws(() => parsePickupsTeams({ embeds: [{ ...post.embeds[0], fields: [
  { name: "__Team 1__", value: "<@111>" }, { name: "__Team 2__", value: "<@111>" }
] }] }), /both teams/);
assert.strictEqual(candidateUsernameFromDiscordMember({ nick: "juniper (@ExampleNick)", user: { username: "exampletag" } }), "ExampleNick");
assert.strictEqual(candidateUsernameFromDiscordMember({ user: { username: "plaintag" } }), "plaintag");
assert.strictEqual(candidateUsernameFromDiscordMember({ user: { username: "invalid-name!" } }), null);
const sourceUrl = "https://discord.com/example";
const vote = { embeds: [{ title: "__Vote For Captains__" }] };
assert.strictEqual(isPickupsCaptainVote(vote), true);
assert.strictEqual(isPickupsCaptainVote(post), false);
assert.strictEqual(parsePickupsTeams(vote), null);
const voteSetup = renderPickupsVoteSetup(906, sourceUrl, "10000642134900313");
assert.strictEqual(PICKUPS_SETUP_COMMAND,
  "run cteam 1 9 && cteam 2 11 && setcolor 1 9 && setcolor 2 11 && setname 1 1 && setname 2 2 && footprints on && hitfeed");
assert.ok(voteSetup.includes("<@&10000642134900313>"));
assert.ok(voteSetup.includes("link to your private server"));
assert.ok(voteSetup.includes("F2 command panel"));
assert.ok(voteSetup.includes(`\`\`\`\n${PICKUPS_SETUP_COMMAND}\n\`\`\``));
assert.strictEqual((voteSetup.match(/```/g) || []).length, 2);
const teamsPost = renderPickupsTeamCommand(906, "run team CourtPlayer01 1", sourceUrl);
assert.ok(teamsPost.includes("F2 command panel"));
assert.ok(teamsPost.includes("```\nrun team CourtPlayer01 1\n```"));
assert.ok(!teamsPost.includes(PICKUPS_SETUP_COMMAND));
assert.strictEqual((teamsPost.match(/```/g) || []).length, 2);
console.log("Pickups team command tests passed.");

(async () => {
  const linked = { 111: 'old-account', 222: 'other-account' };
  const lookup = async id => linked[id];
  const userInfo = async id => ({ name: id === 'old-account' ? 'OldPlayer' : id === 'new-account' ? 'NewPlayer' : 'OtherPlayer' });
  const first = await refreshPickupsAccounts([['111'], ['222']], lookup, userInfo);
  assert.strictEqual(first.usernames[111], 'OldPlayer');
  linked[111] = 'new-account';
  const next = await refreshPickupsAccounts([['111'], ['222']], lookup, userInfo);
  assert.strictEqual(next.usernames[111], 'NewPlayer');
  assert.strictEqual(next.accounts[111].roblox_user_id, 'new-account');
  assert.ok(buildPickupsTeamCommand([['111'], ['222']], next.usernames).command.startsWith('run unff all && team NewPlayer 1'));
  await assert.rejects(refreshPickupsAccounts([['111']], async () => null, userInfo), /No current Bloxlink/);
  await assert.rejects(refreshPickupsAccounts([['111']], lookup, async () => { throw Error('lookup failed'); }), /lookup failed/);
  assert.ok(voteSetup.startsWith('## Queue #906 setup\n<@&10000642134900313>'));
  assert.ok(voteSetup.includes('[Volleyball 4.2 > Servers](<https://'));
  assert.ok(!voteSetup.includes('Source:'));
  assert.ok(teamsPost.startsWith('## Queue #906 teams\n<@&10000642134900313>'));
  assert.ok(teamsPost.includes('-# All participants have been updated with their latest Bloxlink data.'));
})().catch(error => { console.error(error); process.exitCode = 1; });
