const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const acorn = require("acorn");
const {
  deliverTransactionLogMessage,
  firstOpenTransactionLogDelivery
} = require("../src/transaction-log");

const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
const handlers = [
  "handleAvlViceAddCommand", "applyViceChange", "validateOrdinaryRosterRecruit", "transactionDescription", "transactionEmbedPayload",
  "handleCaptainTransferButton", "queueTransactionPromptOutcome", "dismissTransactionReplyAfterCommit",
  "storedTransactionLogOptions", "processTransactionLogJobs"
];
const declarations = acorn.parse(source, { ecmaVersion: "latest" }).body
  .filter((node) => node.type === "FunctionDeclaration" && handlers.includes(node.id.name))
  .map((node) => source.slice(node.start, node.end));

async function main() {
  const team = { id: "north", name: "North", discord_role_id: "123" };
  const south = { id: "south", name: "South", discord_role_id: "456" };
  const target = { id: "target", discord_id: "100", roblox_username: "MovedPlayer" };
  const oldVice = { id: "old-vice", discord_id: "200" };
  const memberships = [
    { id: "vice", team_id: team.id, person_id: oldVice.id, role: "vice_captain", roster_slot: 2, status: "active" },
    { id: "captain", team_id: south.id, person_id: target.id, role: "captain", roster_slot: 1, status: "active" }
  ];
  const data = { season: { id: "s5" }, teams: [team, south], people: [oldVice, target], transactions: [] };
  const leadership = {
    north: { status: "active", vice_captain_person_ids: [oldVice.id] },
    south: { status: "active", captain_person_id: target.id }
  };
  const events = [];
  const mentionUser = (id) => `<@${id}>`;
  const getTeamById = (_data, id) => data.teams.find((entry) => entry.id === id);
  const context = vm.createContext({
    console: { error: () => {}, warn: () => {} }, MAX_ROSTER_SIZE: 13,
    MessageFlags: { Ephemeral: 64 },
    loadData: () => data, getTeamById,
    assertAvlTransactionsOpen: snapshot => { if (!snapshot.state?.transactions_open) throw Error('Transactions are closed.'); },
    teamTransactionBlockError: () => null, playerStatus: require('../src/player-status'), findMatchDeadlineTeamLock: () => null,
    ROSTER_LOCKED_ROLE_ID: 'locked', validateBloxlinkVerified: async () => ({ roles: { cache: new Map() } }), currentSeasonId: () => "s5",
    getCurrentSeasonTeam: (_data, id) => leadership[id],
    requireLeadershipContext: () => ({ team, seasonTeam: leadership.north, role: "vice_captain" }),
    findActiveMembershipForUser: (_data, _season, id) => {
      const person = data.people.find((entry) => entry.discord_id === id);
      return { person, membership: memberships.find((m) => m.person_id === person?.id && m.status === "active") };
    },
    ensurePersonForUser: (_data, user) => {
      const person = { id: user.id, discord_id: user.id };
      data.people.push(person);
      return person;
    },
    displayNameFromUser: (user) => user.username,
    ensureEphemeralDeferred: async () => {},
    getActiveRosterForTeam: (_data, _season, id) => memberships.filter((m) => m.team_id === id && m.status === "active"),
    applyRosterMembershipChanges: ({ updates, additions }) => {
      updates.forEach(({ id, ...fields }) => Object.assign(memberships.find((m) => m.id === id), fields));
      memberships.push(...additions.map((m) => ({ status: "active", ...m })));
    },
    updateSeasonTeam: (_season, id, fields) => Object.assign(leadership[id], fields),
    removePersonFromTeamLeadership: (_season, id) => { leadership[id].captain_person_id = null; },
    newRecordId: (type) => `${type}-${memberships.length}`,
    tryAddMemberRole: async (_interaction, userId, roleId) => { events.push(`add ${userId} ${roleId}`); },
    tryRemoveMemberRole: async (_interaction, userId, roleId) => { events.push(`remove ${userId} ${roleId}`); },
    syncLeadershipRolesForUser: async () => {}, refreshTrackedMessagesForTeamAfterCommit: async () => {},
    syncTeamsSheetWarning: async () => "", transactionActor: () => ({ approved_by_display: "Crit" }),
    appendAndPostTransaction: async (transaction) => { data.transactions.push(transaction); },
    mentionUser, transactionTeamReference: (entry) => entry?.name,
    transactionPrimaryTeam: (_data, transaction) => getTeamById(data, transaction.team_id),
    transactionPerson: (_data, transaction) => data.people.find((person) => person.id === transaction.person_id),
    transactionPersonMention: (_data, transaction) => mentionUser(data.people.find((person) => person.id === transaction.person_id)?.discord_id),
    transactionRobloxProfileLine: () => "-# [View Profile on Roblox](<https://example.com/profile>)",
    transactionSpreadsheetLine: () => "-# [Team Applications](<https://example.com/sheets>)",
    rosterCount: () => 2, teamIconUrl: () => null, seasonDisplayName: () => "AVL Season V",
    parseHexColorInt: () => 0, isHttpUrl: (url) => url?.startsWith("https://"),
    updateTransaction: (id, fields) => Object.assign(data.transactions.find((entry) => entry.id === id), fields),
    queueTransactionLog: async (transaction, options) => {
      transaction.transaction_log_deliveries = [{
        id: "log", status: "pending", options, transaction_snapshot: { ...transaction }
      }];
    },
    queueDataStoreAfterCommit: () => false,
    TRANSACTION_LOG_JOB_TYPE: "log", transactionGate: { tryAcquire: () => ({ release() {} }) },
    isPostgresBackendEnabled: () => false, firstOpenTransactionLogDelivery, deliverTransactionLogMessage,
    transactionChannelKind: () => "customTransactions", config: { webhooks: { customTransactions: true } },
    prepareTransactionLogMessage: async (transaction, options) => ({
      kind: "customTransactions", payload: context.transactionEmbedPayload(data, transaction, options)
    }),
    findExistingTransactionLogMessage: async () => null,
    updateTransactionLogDelivery: (id, _deliveryId, fields) => Object.assign(
      data.transactions.find((entry) => entry.id === id).transaction_log_deliveries[0], fields
    ),
    editBotChannelMessage: async (channelId, id, payload) => {
      if (id === "disband-message") {
        events.push({ action: "clear", id, payload });
        if (events.filter((event) => event.action === "clear").length === 1) throw Error("Transient edit failure");
        return { id, channelId };
      }
      events.push({ action: "edit prompt", channelId, id, payload });
      return { id, channelId };
    },
    sendBotChannelMessage: async (_kind, payload) => {
      events.push({ action: "send", payload });
      return { id: "disband-message", channelId: "custom" };
    },
    cleanupDisbandedTeamRole: async () => { events.push({ action: "cleanup" }); },
    scheduleAffectedDiscordRoleSyncJobs: async () => {}, flushDataStore: async () => {},
    completeClaimedJob: async () => {}, retryClaimedJob: async () => {}
  });
  vm.runInContext(declarations.join("\n"), context);
  const assign = (user) => context.handleAvlViceAddCommand({
    options: { getUser: () => user }, editReply: async () => {}
  });
  data.state = { transactions_open: true };
  await assert.rejects(assign({ id: target.discord_id }), /avlsnake/);
  assert.equal(memberships[1].status, "active");
  assert.equal(leadership.south.captain_person_id, target.id);
  assert.equal(events.length, 0, 'cross-team recruitment cannot change either team');
  memberships[1] = { ...memberships[1], team_id: team.id, role: 'player', roster_slot: 3 };
  data.state.transactions_open = false;
  await assign({ id: target.discord_id });
  assert.equal(memberships[0].role, "player");
  assert.equal(memberships[1].roster_slot, 2, 'promotion within the existing roster is available while closed');
  assert.deepEqual(events, []);
  const vice = context.transactionEmbedPayload(data, data.transactions[0]).embeds[0];
  assert.equal(vice.title, "Vice Captain Update");
  assert.match(vice.description, /^<@100> has been made Vice Captain of North\n/);
  assert.match(vice.description, /View Profile on Roblox/);
  await assert.rejects(assign({ id: 'unregistered', username: 'NewPlayer' }), /closed/);
  data.state.transactions_open = true;
  const invited = { id: 'invited', discord_id: 'invited', requires_roster_add_consent: true, roster_consent_season_id: 's5' };
  data.people.push(invited);
  await assert.rejects(assign({ id: invited.discord_id }), /avladd/);
  assert.equal(memberships.some(m => m.person_id === invited.id), false);
  await assign({ id: "unregistered", username: "NewPlayer" });
  assert.equal(memberships.at(-1).person_id, "unregistered");

  const transfer = {
    id: "transfer", season_id: "s5", type: "captain_transfer", status: "pending_acceptance",
    person_id: target.id, team_id: team.id, target_user_id: target.discord_id
  };
  data.transactions.push(transfer);
  await context.handleCaptainTransferButton({
    customId: "captain_transfer:deny:transfer", channelId: "custom", message: { id: "original" },
    user: { id: target.discord_id }
  });
  const process = async (transactionId) => {
    context.claimDueJobs = async () => [{ payload: { transaction_id: transactionId, delivery_id: "log" } }];
    await context.processTransactionLogJobs();
  };
  await process(transfer.id);
  const edit = events.at(-1);
  assert.equal(edit.id, "original");
  assert.equal(edit.payload.content, null);
  assert.equal(edit.payload.embeds[0].title, "Captain Transfer Denied");
  assert.match(edit.payload.embeds[0].description, /^<@100> denied North captaincy\./);

  const disband = {
    id: "disband", season_id: "s5", type: "team_disbanded", team_id: team.id,
    approved_by_user_id: "200", approved_by_display: "Crit", approved_by_avatar_url: "https://example.com/avatar",
    disbandment: { roleId: "123", slot: 4, round: 3, releasedPlayers: ["<@100> | Released"], lockedPlayers: ["<@200> | Locked"] }
  };
  data.transactions.push(disband);
  await context.queueTransactionLog(disband, { custom: true });
  await process(disband.id);
  assert.equal(disband.transaction_log_deliveries[0].message_id, "disband-message");
  await process(disband.id);
  assert.deepEqual(events.slice(-4).map((event) => event.action), ["send", "clear", "clear", "cleanup"]);
  const sent = events.at(-4).payload;
  assert.equal(sent.content, "<@&123>");
  assert.equal(sent.allowedMentions.roles[0], "123");
  assert.equal(events.at(-2).payload.content, null);
  const embed = sent.embeds[0];
  assert.equal(embed.title, "Team Disbandment");
  assert.match(embed.description, /<@200> has disbanded North\.[\s\S]+<@100> \| Released\n### Roster Locked into Slot 4 for Round III\n<@200> \| Locked/);
  assert.equal(embed.fields.find((field) => field.name === "Roster").value, "<@200> | Locked");
  assert.equal(embed.footer.text, "Action made by Crit");
  assert.equal(embed.footer.icon_url, disband.approved_by_avatar_url);
  const force = context.transactionEmbedPayload(data, { ...data.transactions[0], type: "force_roster", roster_slot: 2 }).embeds[0];
  assert.equal(force.footer.text, "Force transaction made by Crit");
  assert.match(force.description, /force-set to Vice Captain/);
  console.log("Transaction assignments, in-place captain transfer, and retry-safe disbandment publication tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
