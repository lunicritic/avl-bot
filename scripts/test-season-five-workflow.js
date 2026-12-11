process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID = "10000320369529050";
process.env.ROUND_RELEASE_REMINDER_USER_ID = "10000320369529050";
process.env.SEASON5_APPLICATIONS_CHANNEL_ID = "10000926117601638";
process.env.AVL_S5_SPREADSHEET_ID = "test-sheet";
process.env.S5_TEAMS_GID = "102";
process.env.S5_APPLICATIONS_GID = "101";
process.env.S5_NAME_REVIEW_USER_ID = "10000320369529050";
process.env.S5_APPLICATION_PREVIEW_USER_ID = "10000320369529050";
const assert = require("assert/strict");
const fs = require("fs");
const vm = require("vm");
const acorn = require("acorn");
const { createHash } = require("crypto");
const discord = require("discord.js");
const { createTransactionGate } = require("../src/transaction-gate");
const { createKeyedMutex } = require("../src/keyed-mutex");
const { applicationMembership, submittedApplicationMessage } = require("../src/season-five-application-messages");
const { transactionTeamReference } = require("../src/transaction-team-names");
const { SPREADSHEET_URL, availableS5Slot, availableS5TeamsSlot, s5TeamEligible } = require("../src/season-five");
const config = require("../src/config");
const { newTeamRolePosition } = require("../src/season-five-role-order");

// Exercise the production handlers with isolated Discord/storage adapters.
const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
const declarations = new Map(acorn.parse(source, { ecmaVersion: "latest" }).body
  .filter((node) => node.type === "FunctionDeclaration").map((node) => [node.id.name, source.slice(node.start, node.end)]));
const names = ["applicationOwnerIdFromTopic", "s5Application", "updateS5Application", "s5AppButton", "assertS5ApplicantAvailable", "validateS5Applicant", "prepareS5ApplicationIcon", "archiveS5ApplicationIcon", "openS5Application",
  "s5ApplicationButtonActorError", "handleSerializedApplicationButton", "handleS5ApplicationButton", "dispatchS5ApplicationButton", "submitS5Application",
  "completeS5ApplicationSubmission", "reconcileS5Eligibility", "fetchS5EligibilityMessage", "handleSendAppCommand",
  "processApplicationDeleteJobs", "sendS5ApplicationPanel", "openS5ApplicationModal", "submitS5ApplicationModal", "publishS5ModalNotification", "reconcileS5SubmittedApplications",
  "transactionDescription", "transactionPromptContent", "transactionPromptKind", "transactionEmbedPayload", "teamEnrollmentEmbedPayload"];

async function main() {
  const data = { season: { id: "s5" }, people: [], teams: [], seasonTeams: [], rosterMemberships: [] };
  let state = { s5_applications: [], s5_application_next_number: 1 };
  Object.defineProperty(data, 'state', { get: () => state });
  state.transactions_open = true;
  let channelCreates = 0, roleCreates = 0, messagesSent = 0, sheetSyncs = 0;
  const storedTransactions = [], publishedTransactions = [];
  const messages = new Map(), jobs = new Map(), errors = [], bannerChannels = [];
  const channels = new discord.Collection(), roles = new discord.Collection();
  const divider = { id: "divider", position: 100 };
  roles.set(divider.id, divider);
  const send = async (payload) => {
    const message = { id: String(++messagesSent), payload, edits: 0,
      edit: async (next) => { message.payload = next; message.edits += 1; return message; } };
    messages.set(message.id, message); return message;
  };
  const guild = { roles: { everyone: { id: "everyone" },
    fetch: async (id) => id ? roles.get(id) : roles,
    create: async (options) => {
      const role = { id: String(900 + ++roleCreates), name: options.name,
        setPosition: async (position) => { role.position = position; },
        setName: async (name) => { role.name = name; } };
      roles.set(role.id, role); return role;
    }
  }, members: { me: { id: "bot" } }, channels: { cache: channels,
    fetch: async (id) => channels.get(id),
    create: async (options) => {
      const channel = { ...options, guildId: "guild", id: String(++channelCreates), send, messages: { fetch: async (id) => messages.get(id) } };
      channel.delete = async () => channels.delete(channel.id);
      channels.set(channel.id, channel); return channel;
    }
  } };
  const context = vm.createContext({ ...discord, config: { ...config, discord: { ...config.discord, guildId: "guild" } }, createHash, Date, console: { error: (...args) => errors.push(args.join(" ")), warn: (...args) => errors.push(args.join(' ')) },
    AbortSignal, ROSTER_LOCKED_ROLE_ID: "locked", playerStatus: require('../src/player-status'),
    assertAvlTransactionsOpen: (snapshot) => { if (!snapshot.state.transactions_open) throw Error('Transactions are closed.'); },
    scopedTransactionTeamIds: (snapshot) => snapshot.transaction_window_team_ids || [],
    findRosterLockForPerson: () => null, withNetworkTimeout: promise => promise,
    applicationModal: require('../src/season-five-application-modal'),
    S5_APPLICATION_PREFIX: "s5app:", APPLICATION_OPEN_CUSTOM_ID: "app:open", APPLICATION_DELETE_JOB_TYPE: "application.delete",
    S5_WELCOME_CONTENT: "Welcome", S5_PANEL_CONTENT: "Panel", S5_SPREADSHEET_URL: SPREADSHEET_URL, applicationMutationLocks: new Set(),
    transactionGate: createTransactionGate(), s5ApplicationMutex: createKeyedMutex(),
    loadData: () => data, loadRosterAccessData: () => data, loadState: () => state, saveState: (next) => { state = next; },
    flushDataStore: async () => {}, refreshAllDataStoreDocuments: async () => {},
    ensureEphemeralDeferred: async (interaction) => { interaction.deferred = true; }, adaptQueuedInteraction: (value) => value,
    applicationMembership, submittedApplicationMessage, transactionTeamReference, availableS5Slot, availableS5TeamsSlot, s5TeamEligible, newTeamRolePosition,
    fetchGuildChannels: async () => {}, applicationSupportRoleIds: () => [], applicationChannelTopic: (id) => `AVL S5 application owner: ${id}`,
    sendS5Banner: async (channel) => bannerChannels.push(channel.id), sendS5ApplicationStep: async () => {},
    isUnknownDiscordResource: (error) => error.code === 10003 || error.code === 10008,
    isCouncilOrAdmin: () => true, isApplicationStaff: () => false,
    getTeamById: (value, id) => value.teams.find((team) => team.id === id),
    updateSeasonTeam: (season, id, fields) => Object.assign(data.seasonTeams.find((team) => team.team_id === id && team.season_id === season), fields),
    getActiveRosterForTeam: (value, season, id) => value.rosterMemberships.filter((member) => member.team_id === id && member.status === "active"),
    mentionUser: (id) => `<@${id}>`, fetchBotChannel: async () => ({ messages: { fetch: async (id) => messages.get(id) } }),
    sendBotChannelMessage: async (kind, payload) => { const message = await send(payload); message.kind = kind; message.channelId = config.channels[kind]; return message; },
    fetchTextChannelById: async (id) => ({ id }),
    editApplicationPanel: async () => {},
    syncS5ApplicationsWarning: async () => { sheetSyncs += 1; return ""; },
    ensureScheduledJob: async (job) => { if (!jobs.has(job.id)) jobs.set(job.id, job); },
    activeClient: { channels: guild.channels }, isPostgresBackendEnabled: () => false,
    claimDueJobs: async (_type, { now }) => [...jobs.values()].filter((job) => job.dueAt <= now && !job.completed),
    completeClaimedJob: async (job) => { job.completed = true; }, retryClaimedJob: async (_job, error) => { throw error; },
    saveApplicationCloseLog: () => {},
    assertUniqueActiveTeamName: () => {}, s5BrickInUse: () => false, validateBloxlinkVerified: async () => {},
    ensurePersonForUser: (_data, user) => { const person = { id: `p${user.id}`, discord_id: user.id }; data.people.push(person); return person; },
    displayNameFromUser: (user) => user.id, enrichPersonWithBloxlinkRoblox: async (_user, person) => person,
    getActiveRosterMembership: () => null, teamsDivider: () => divider, uniqueSeasonTeamId: () => "t1",
    upsertTeam: (id, fields) => { const team = { id, ...fields }; data.teams.push(team); return team; },
    upsertSeasonTeam: (season, id, fields) => { const team = { season_id: season, team_id: id, ...fields }; data.seasonTeams.push(team); return team; },
    addRosterMembership: (member) => data.rosterMemberships.push({ ...member, status: "active" }), newRecordId: () => "record",
    tryAddMemberRole: async () => null, syncLeadershipRolesForUser: async () => {}, syncS5TeamBranding: async () => [],
    appendTransaction: (transaction) => storedTransactions.push(transaction),
    appendAndPostTransaction: async (transaction) => publishedTransactions.push(transaction),
    transactionActor: () => ({}), notifyS5NameReview: async () => {},
    transactionPersonMention: () => "<@123>", transactionPerson: () => null, transactionPrimaryTeam: (value) => value.teams[0],
    transactionRobloxProfileLine: () => null, transactionSpreadsheetLine: () => "Sheet", rosterCount: () => 6, MAX_ROSTER_SIZE: 13,
    teamIconUrl: () => null, isHttpUrl: () => false, parseHexColorInt: () => 0, allowedMentions: () => ({ parse: [] }),
    normaliseHexColor: () => "#FFFFFF", seasonDisplayName: () => "AVL Season V", getCurrentSeasonTeam: () => data.seasonTeams[0]
  });
  vm.runInContext(names.map((name) => declarations.get(name)).join("\n"), context);
  const interaction = (action, user = "123", channelId = "panel") => ({
    customId: `s5app:${action}`, guild, guildId: "guild", channelId, channel: channels.get(channelId), user: { id: user, tag: user },
    replies: [], editReply: async function (reply) { this.replies.push(reply); }, reply: async function (reply) { this.replies.push(reply); },
    message: { edit: async () => {} }
  });

  // Seed a historical ticket through its original handler to test continuation.
  await context.openS5Application(interaction("open"));
  assert.equal(channelCreates, 1, "simultaneous Apply clicks across panels must create one ticket");
  assert.equal(state.s5_applications.length, 1);
  const app = state.s5_applications[0];
  Object.assign(app, { step: 5, name: "University", hex_color: "#123456", icon_archive_message_id: "icon" });
  const before = Date.now();
  await Promise.all([context.handleS5ApplicationButton(interaction("submit", "123", app.channel_id)), context.handleS5ApplicationButton(interaction("submit", "123", app.channel_id))]);
  assert.equal(roleCreates, 1, "repeated Submit must create one team and role");
  assert.equal(data.seasonTeams.length, 1);
  assert.equal(storedTransactions[0].type, "team_enrollment");
  assert.equal(publishedTransactions.length, 0, "application registration must not post a transaction log");
  assert.equal(state.s5_applications[0].status, "submitted");
  const job = jobs.get(`application.delete:${app.channel_id}`);
  assert(job.dueAt.getTime() >= before + 300000 && job.dueAt.getTime() <= Date.now() + 300000);
  const confirmation = messages.get(state.s5_applications[0].submission_message_id).payload;
  assert.equal(confirmation.flags, 32768); assert.equal(confirmation.components[0].accent_color, 0x38DB9E);
  const sent = messagesSent;
  await context.completeS5ApplicationSubmission(state.s5_applications[0], channels.get(app.channel_id));
  assert.equal(messagesSent, sent, "submission recovery must not duplicate confirmation");
  assert.equal(jobs.size, 1); assert.equal(jobs.values().next().value.dueAt.getTime(), job.dueAt.getTime());

  const team = data.seasonTeams[0]; team.name_status = "green";
  for (let i = 2; i <= 6; i++) data.rosterMemberships.push({ season_id: "s5", team_id: "t1", status: "active", roster_slot: i });
  await context.reconcileS5Eligibility(guild);
  assert.equal(team.registration_status, "eligible"); assert.equal(team.teams_slot_number, undefined, "green requirements do not enroll automatically");
  const eligibility = messages.get(team.eligibility_message_id);
  assert.equal(eligibility.kind, "customTransactions"); assert.equal(eligibility.payload.content, "<@123>");
  const eligibilityEmbed = eligibility.payload.embeds[0].toJSON();
  assert.equal(eligibilityEmbed.title, "AVL Season V Eligibility");
  assert.equal(eligibilityEmbed.description,
    "**<@&901>** is now eligible to enrol in AVL Season V, with **6/12 roster players** and the team name **approved** by council. When you're ready, press the button below to officially enroll in **AVL Season V**.\n\n" +
    `[AVL Season V Spreadsheet > Team Applications](<${SPREADSHEET_URL}>)`);
  assert.equal(eligibility.payload.components[0].toJSON().components[0].style, discord.ButtonStyle.Success);
  const eligibilityCount = messagesSent;
  await context.reconcileS5Eligibility(guild);
  assert.equal(messagesSent, eligibilityCount); assert.equal(eligibility.edits, 0, "unchanged eligibility does not repost or reping");
  data.rosterMemberships.push({ season_id: "s5", team_id: "t1", status: "active", roster_slot: 7 });
  await context.reconcileS5Eligibility(guild);
  assert.equal(messagesSent, eligibilityCount);
  assert.equal(eligibility.edits, 1);
  assert.match(eligibility.payload.embeds[0].toJSON().description, /\*\*7\/12 roster players\*\*/);
  assert.equal(eligibility.payload.allowedMentions.users.length, 0);
  data.rosterMemberships.pop();
  await context.handleS5ApplicationButton(interaction("enter:t1", "456"));
  assert.equal(team.registration_status, "eligible", "only current captain can enter");
  data.rosterMemberships.pop();
  await context.handleS5ApplicationButton(interaction("enter:t1"));
  assert.equal(team.registration_status, "eligible", "entry must recheck the current roster");
  await context.reconcileS5Eligibility(guild);
  assert.equal(team.registration_status, "temp"); assert.equal(eligibility.payload.components.length, 0);
  data.rosterMemberships.push({ season_id: "s5", team_id: "t1", status: "active", roster_slot: 6 });
  await context.reconcileS5Eligibility(guild);
  for (let i = 1; i <= 8; i++) data.seasonTeams.push({ season_id: "s5", team_id: `occupied${i}`, status: "active", registration_status: "enrolled", teams_slot_number: i });
  await context.handleS5ApplicationButton(interaction("enter:t1"));
  assert.equal(team.registration_status, "eligible", "full TEAMS page must not partially enroll");
  data.seasonTeams.pop();
  data.people.push({ id: "p456", discord_id: "456" });
  data.teams.push({ id: "t2", name: "Second", discord_role_id: "902" });
  roles.set("902", { id: "902", setName: async () => {} });
  const competitor = { season_id: "s5", team_id: "t2", status: "active", registration_status: "eligible", name_status: "green", captain_person_id: "p456" };
  data.seasonTeams.push(competitor);
  for (let i = 1; i <= 6; i++) data.rosterMemberships.push({ season_id: "s5", team_id: "t2", status: "active", roster_slot: i });
  await Promise.all([context.handleS5ApplicationButton(interaction("enter:t1")),
    context.handleS5ApplicationButton(interaction("enter:t2", "456")), context.handleS5ApplicationButton(interaction("enter:t1"))]);
  assert.equal(team.registration_status, "enrolled"); assert.equal(team.name_status, "blue"); assert.equal(team.teams_slot_number, 8);
  assert(team.entered_at); assert.equal(sheetSyncs, 2, "submission and one successful entry synchronize sheets");
  assert.equal(competitor.registration_status, "eligible", "two captains cannot both claim the final TEAMS slot");

  state.s5_application_next_number = 42;
  await context.handleSendAppCommand(interaction("panel"));
  assert.equal(state.s5_application_next_number, 1, "sendapp resets the Season V application counter");
  assert.equal(bannerChannels.at(-1), "10000926117601638");
  assert.equal(state.application_panel.channelId, "10000926117601638");
  const transaction = { season_id: "s5", type: "sign", team_id: "t1", to_team_id: "t1" };
  assert(context.transactionDescription(data, transaction).includes("University"));
  assert.equal(context.transactionEmbedPayload(data, transaction).embeds[0].fields.find((field) => field.name === "Team").value, "<@&901>");
  assert.equal(context.teamEnrollmentEmbedPayload(data, { ...transaction, type: "team_enrollment" }).embeds[0].fields[0].value, "<@&901>");
  assert.equal(context.transactionEmbedPayload(data, { ...transaction, season_id: "s4" }).embeds[0].fields.find((field) => field.name === "Team").value, "**University**");
  assert(!context.transactionDescription(data, { ...transaction, season_id: "s4" }).includes("<@&"));
  const roleTeam = data.teams[0];
  for (const type of ["sign", "release", "leave", "transfer", "force_add", "force_remove", "force_roster",
    "team_update", "team_icon", "team_enrollment", "captain_transfer", "captain_change", "vice_change", "roster_update"]) {
    const record = { ...transaction, type, from_team_id: "t1", roster_slot: 3 };
    assert(!context.transactionDescription(data, record).includes("<@&"), type);
    assert(!context.transactionDescription(data, { ...record, season_id: "s4" }).includes("<@&"), `S4 ${type}`);
  }
  channels.set("orphan", { id: "orphan", name: "s5-app-99", topic: "AVL S5 application owner: 789" });
  await context.handleSerializedApplicationButton(interaction("open", "789"), context.openS5Application);
  assert.equal(channelCreates, 1, "recover an unrecorded existing ticket instead of creating another");
  assert(state.s5_applications.some((entry) => entry.channel_id === "orphan" && entry.owner_id === "789"));
  state.s5_applications.push({ owner_id: "890", channel_id: "unavailable", status: "open" });
  const fetchChannel = guild.channels.fetch;
  guild.channels.fetch = async () => { throw Object.assign(new Error("Missing Access"), { code: 50001 }); };
  await context.handleSerializedApplicationButton(interaction("open", "890"), context.openS5Application);
  guild.channels.fetch = fetchChannel;
  assert.equal(channelCreates, 1, "a transient or permission error must not create duplicate tickets");
  await context.processApplicationDeleteJobs(new Date(job.dueAt.getTime() - 1));
  assert(channels.has(app.channel_id), "ticket remains open until the deadline");
  const mismatched = { ...job, payload: { ...job.payload, owner_id: "other-owner" } };
  jobs.set("mismatch", mismatched);
  job.completed = true;
  await context.processApplicationDeleteJobs(new Date(job.dueAt.getTime() + 1));
  assert(mismatched.completed && channels.has(app.channel_id), "stale deletion cannot delete another owner's ticket");
  job.completed = false;
  await context.processApplicationDeleteJobs(new Date(job.dueAt.getTime() + 1));
  assert(!channels.has(app.channel_id), "scheduled job deletes the ticket after five minutes");
  assert.equal(state.s5_applications[0].status, "closed"); assert(job.completed);
  // New panels use modal entry; existing ticket buttons above remain functional.
  assert.equal(state.application_panel.workflow, 'modal');
  const panel = [...messages.values()].find(message => message.kind === 'season5Applications');
  assert.equal(panel.payload.components[0].toJSON().components[0].custom_id, 's5app:modal:open');
  const opening = interaction('modal:open', 'new-captain');
  opening.showModal = async modal => { assert(!opening.deferred); opening.modal = modal; };
  await context.handleS5ApplicationButton(opening);
  assert.equal(opening.modal.title, 'Team Application');
  const legacyOpening = interaction('open', 'new-captain');
  legacyOpening.showModal = async modal => { assert(!legacyOpening.deferred); legacyOpening.modal = modal; };
  await context.handleS5ApplicationButton(legacyOpening);
  assert.equal(legacyOpening.modal.title, 'Team Application', 'older public buttons open the modal');
  assert.equal(channelCreates, 1, 'opening a modal does not create a ticket');
  context.resolveBrickColor = async value => { if (value !== '1004') throw Error('Unknown Roblox BrickColor');
    return { brickColor: 1004, name: 'Really red', hex: '#FF0000' }; };
  const notifications = new discord.Collection();
  let failNotification = false;
  context.activeClient.user = { id: 'bot' };
  context.fetchTextChannelById = async id => ({ id, messages: { fetch: async () => notifications }, send: async payload => {
    const message = { id: String(notifications.size + 1), author: { id: 'bot' }, nonce: payload.nonce, payload };
    notifications.set(message.id, message);
    if (failNotification) { failNotification = false; throw Error('Ambiguous Discord send'); }
    return message;
  } });
  let nextModal = 100;
  const modalSubmission = (fields, user = 'new-captain') => Object.assign(interaction('modal:submit', user), {
    id: String(++nextModal), fields: { getTextInputValue: key => fields[key], getUploadedFiles: () => fields.icon ? new discord.Collection([["icon", fields.icon]]) : null }
  });
  const invalid = modalSubmission({ name: 'x'.repeat(21), brick: 'words', hex: 'not hex' });
  await context.submitS5ApplicationModal(invalid);
  assert.equal(roleCreates, 1, 'invalid fields never create a team role');
  assert.equal(notifications.size, 1);
  assert.equal(invalid.replies.at(-1).embeds[0].color, 0xF13A68);
  assert(invalid.replies.at(-1).embeds[0].fields.slice(0, 3).every(field => field.value.startsWith('❌')));
  const image = await require('sharp')({ create: { width: 2, height: 2, channels: 3, background: '#FF0000' } }).png().toBuffer();
  context.require = require;
  context.fetchAttachmentBuffer = async () => image;
  context.archiveTeamIconAttachment = async () => ({ icon_archive_message_id: 'archived-icon', icon_url: 'https://cdn.discordapp.com/attachments/1/2/icon.png' });
  const validFields = { name: 'University Two', brick: '1004', hex: 'ff0000', icon: { contentType: 'image/png', size: image.length } };
  context.uniqueSeasonTeamId = () => 'modal-team';
  const success = modalSubmission(validFields), duplicate = modalSubmission(validFields);
  failNotification = true;
  await Promise.all([context.submitS5ApplicationModal(success), context.submitS5ApplicationModal(duplicate)]);
  assert.equal(roleCreates, 2, 'concurrent modal submissions create exactly one new team');
  assert.equal(channelCreates, 1, 'submissions never create tickets');
  assert.equal(success.replies.at(-1).embeds[0].color, 0xFBB304, 'Council name review remains pending');
  assert.equal(duplicate.replies.at(-1).embeds[0].toJSON().title, 'Application unavailable');
  assert.equal(notifications.size, 2, 'ambiguous notification sends recover without reposting');
  const registered = state.s5_applications.find(entry => entry.channel_id === `modal:${success.id}`);
  assert.equal(registered.status, 'submitted'); assert.equal(registered.closes_at, null);
  assert(!jobs.has(`application.delete:${registered.channel_id}`), 'the public panel must never be scheduled for deletion');
  assert.equal(data.teams.find(entry => entry.id === 'modal-team').hex_color, '#FF0000');
  registered.notification_message_id = null;
  await context.reconcileS5SubmittedApplications();
  assert.equal(notifications.size, 2, 'restart reconciliation recovers notification by nonce');
  const blocked = interaction('modal:open', 'new-captain');
  blocked.showModal = async () => { throw Error('Must reject duplicate applicants'); };
  await context.handleS5ApplicationButton(blocked);
  assert.match(blocked.replies[0].content, /already/);
  state.application_enabled = false;
  const closed = modalSubmission(validFields, 'late-captain');
  await context.submitS5ApplicationModal(closed);
  assert.match(closed.replies[0].embeds[0].toJSON().description, /closed/);
  assert.equal(roleCreates, 2, 'closing applications also rejects already-open modals');
  state.application_enabled = true;
  context.uniqueSeasonTeamId = () => 'icon-team';
  const withIcon = modalSubmission(validFields, 'icon-captain');
  withIcon.fields.getUploadedFiles = () => new discord.Collection([['icon', { contentType: 'image/png', size: image.length }]]);
  await context.submitS5ApplicationModal(withIcon);
  assert.equal(roleCreates, 3);
  assert.equal(withIcon.replies.at(-1).embeds[0].thumbnail.url, 'https://cdn.discordapp.com/attachments/1/2/icon.png');
  context.fetchAttachmentBuffer = async () => Buffer.from('invalid image');
  const badIcon = modalSubmission(validFields, 'bad-icon-captain');
  badIcon.fields.getUploadedFiles = withIcon.fields.getUploadedFiles;
  await context.submitS5ApplicationModal(badIcon);
  assert.equal(roleCreates, 3, 'an undecodable image never creates a team');
  assert.match(badIcon.replies.at(-1).embeds[0].fields[3].value, /❌/);
  const owner = '10000320369529050';
  data.people.push({ id: 'owner-person', discord_id: owner });
  const mockcity = { season_id: 's5', team_id: 'mockcity', captain_person_id: 'owner-person', status: 'active' };
  data.seasonTeams.push(mockcity);
  const beforePreview = JSON.stringify([data, [...roles.keys()], [...jobs.keys()], sheetSyncs]);
  state.application_enabled = false;
  const previewOpen = interaction('modal:open', owner);
  previewOpen.showModal = async modal => { previewOpen.modal = modal; };
  await context.handleS5ApplicationButton(previewOpen);
  assert.equal(previewOpen.modal.title, 'Team Application', 'owner captain can open preview even with applications closed');
  previewOpen.customId = 's5app:open'; previewOpen.modal = null;
  await context.handleS5ApplicationButton(previewOpen);
  assert.equal(previewOpen.modal.title, 'Team Application', 'owner preview also works through old buttons');
  const previewSuccess = modalSubmission(validFields, owner);
  context.fetchAttachmentBuffer = async () => image;
  context.archiveTeamIconAttachment = async () => { throw Error('Previews must not upload archived icons'); };
  previewSuccess.fields.getUploadedFiles = () => new discord.Collection([['icon', {
    url: 'https://cdn.discordapp.com/attachments/1/2/preview.png', contentType: 'image/png', size: image.length
  }]]);
  await context.submitS5ApplicationModal(previewSuccess);
  const simulated = previewSuccess.replies.at(-1).embeds[0];
  assert.match(simulated.title, /^Preview/); assert.equal(simulated.color, 0xFBB304);
  assert.equal(simulated.thumbnail.url, 'https://cdn.discordapp.com/attachments/1/2/preview.png');
  assert.match(simulated.description, /No team, role, roster or spreadsheet changes/);
  assert(!simulated.description.includes('Your temporary team has been created'));
  assert.equal(notifications.last().payload.embeds[0].title, simulated.title, 'preview is also posted publicly');
  const previewFailure = modalSubmission({ name: '', brick: 'words', hex: 'no' }, owner);
  await context.submitS5ApplicationModal(previewFailure);
  assert.match(previewFailure.replies.at(-1).embeds[0].title, /^Preview/);
  assert.equal(previewFailure.replies.at(-1).embeds[0].color, 0xF13A68);
  assert.equal(JSON.stringify([data, [...roles.keys()], [...jobs.keys()], sheetSyncs]), beforePreview, 'previews never mutate league state or create roles/jobs');
  assert.equal(roleCreates, 3);
  mockcity.status = 'inactive'; state.application_enabled = true;
  context.archiveTeamIconAttachment = async () => ({ icon_archive_message_id: 'owner-icon', icon_url: 'https://cdn.discordapp.com/attachments/1/2/owner.png' });
  context.uniqueSeasonTeamId = () => 'owner-new-team';
  const ownerTeamless = modalSubmission(validFields, owner);
  await context.submitS5ApplicationModal(ownerTeamless);
  assert.equal(roleCreates, 4, 'the teamless owner uses real registration');
  assert(!ownerTeamless.replies.at(-1).embeds[0].title.startsWith('Preview'));
  let downloads = 0, archives = 0;
  const verificationMember = { roles: { cache: new Map() } };
  context.validateBloxlinkVerified = async () => verificationMember;
  context.fetchAttachmentBuffer = async () => { downloads++; return image; };
  context.archiveTeamIconAttachment = async () => { archives++; return { icon_archive_message_id: 'new-icon' }; };
  async function expectPolicyRejection(user, reason) {
    const rolesBefore = roleCreates, publishedBefore = notifications.size;
    const attempt = modalSubmission(validFields, user);
    await context.submitS5ApplicationModal(attempt);
    assert.equal(roleCreates, rolesBefore);
    assert.equal(notifications.size, publishedBefore + 1, 'eligibility rejection is posted once');
    assert.match(notifications.last().payload.embeds[0].description, reason);
    assert.equal(attempt.replies.at(-1).embeds[0].color, 0xF13A68);
  }
  verificationMember.roles.cache.set('locked', { id: 'locked', name: 'Roster Locked' });
  await expectPolicyRejection('live-locked-captain', /roster locked/i);
  verificationMember.roles.cache.clear();
  state.roster_locked_discord_ids = ['personal-lock'];
  await expectPolicyRejection('personal-lock', /roster locked/i);
  state.transactions_open = false;
  await expectPolicyRejection('closed-window', /closed/i);
  state.transactions_open = true;
  state.transaction_window_team_ids = ['existing-team'];
  await expectPolicyRejection('scoped-window', /team-specific/i);
  state.transaction_window_team_ids = [];
  assert.equal(downloads, 0, 'initial eligibility failures never touch uploaded bytes');
  assert.equal(archives, 0);

  let resumeDownload, startDownload;
  const started = new Promise(resolve => { startDownload = resolve; });
  context.fetchAttachmentBuffer = async () => {
    assert.equal(context.transactionGate.busy, false, 'unrelated roster transactions stay available during downloads');
    startDownload();
    return new Promise(resolve => { resumeDownload = () => resolve(image); });
  };
  const delayed = modalSubmission(validFields, 'during-download');
  const processing = context.submitS5ApplicationModal(delayed);
  await started;
  await context.transactionGate.runClosure(async () => { state.transactions_open = false; });
  resumeDownload();
  await processing;
  assert.equal(archives, 0, 'eligibility is checked again before archiving');
  assert.equal(roleCreates, 4);
  assert.match(notifications.last().payload.embeds[0].description, /closed/i);

  state.transactions_open = true;
  let firstArchive, resumeArchive;
  const archiving = new Promise(resolve => { firstArchive = resolve; });
  context.fetchAttachmentBuffer = async () => image;
  context.archiveTeamIconAttachment = async () => {
    assert.equal(context.transactionGate.busy, false, 'Discord uploads also release the roster queue');
    firstArchive();
    return new Promise(resolve => { resumeArchive = () => resolve({ icon_archive_message_id: 'archive-in-progress' }); });
  };
  const late = modalSubmission(validFields, 'during-archive');
  const submitting = context.submitS5ApplicationModal(late);
  await archiving;
  await context.transactionGate.runQueued(async () => { state.roster_locked_discord_ids = ['during-archive']; });
  resumeArchive();
  await submitting;
  assert.equal(roleCreates, 4, 'a personal lock while the upload was in flight prevents a founding role');
  assert.match(notifications.last().payload.embeds[0].description, /roster locked/i);
  const count = notifications.size;
  await context.submitS5ApplicationModal(late);
  assert.equal(notifications.size, count, 'replaying the same modal returns the original rejection');

  console.log("Season V duplicate application, submission recovery, captain entry, and transaction format tests passed.");
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
