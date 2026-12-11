const { logger: console } = require('./safe-logger');
const fs = require("fs");
const path = require("path");
const { AsyncLocalStorage } = require("async_hooks");

let rosterMembershipMutationPolicy = null;

function configureRosterMembershipMutationPolicy(policy) {
  if (policy !== null && typeof policy !== "function") {
    throw new TypeError("Roster membership mutation policy must be a function or null.");
  }

  rosterMembershipMutationPolicy = policy;
}

function assertRosterMembershipMutationAllowed(context) {
  if (rosterMembershipMutationPolicy) {
    rosterMembershipMutationPolicy(context);
  }
}

const config = require("./config");
const {
  ensureSchema,
  isPostgresBackendEnabled,
  readDocuments,
  upsertDocuments,
  upsertDocumentsWithAudit
} = require("./database");

const DOCUMENTS = [
  { name: "season", fileName: "season.json", fallback: {} },
  { name: "people", fileName: "people.json", fallback: [] },
  { name: "teams", fileName: "teams.json", fallback: [] },
  { name: "season_teams", fileName: "season_teams.json", fallback: [] },
  { name: "roster_memberships", fileName: "roster_memberships.json", fallback: [] },
  { name: "transactions", fileName: "transactions.json", fallback: [] },
  { name: "team_ignores", fileName: "team_ignores.json", fallback: [] },
  { name: "matches", fileName: "matches.json", fallback: [] },
  { name: "assignments", fileName: "assignments.json", fallback: [] },
  { name: "results", fileName: "results.json", fallback: [] },
  { name: "reschedules", fileName: "reschedules.json", fallback: [] },
  { name: "oce_rings", fileName: "oce_rings.json", fallback: [] },
  { name: "state", fileName: "state.json", fallback: null }
];

const DOCUMENT_BY_FILE = new Map(DOCUMENTS.map((document) => [document.fileName, document]));

const DEFAULT_STATE = {
  season_messages_frozen: false,
  role_icons_enabled: false,
  transactions_open: false,
  transactions_permanently_closed: false,
  transaction_window_team_ids: [],
  transaction_window_source_team_ids: [],
  transaction_window_team_names: [],
  scoped_transaction_window_open_pending: false,
  scoped_transaction_window_requested_at: null,
  posts: [],
  pending_updates: [],
  pending_results: [],
  pending_vods: [],
  pending_stats: [],
  pending_pickems: [],
  commenced_rounds: [],
  absent_guild_member_ids: [],
  pickem_votes: {},
  sent_reminders: [],
  webhook_cooldowns: {},
  daily_reminder_days: [],
  application_panel: null,
  application_enabled: true,
  application_next_number: 1,
  application_logs: [],
  s5_application_next_number: 1,
  s5_applications: [],
  s5_name_reviews: [],
  s5_flag_images: {},
  player_country_profiles: {},
  boost_history: {},
  role_colour_backups: {},
  completed_qualifier_transaction_lock_jobs: [],
  result_builders: [],
  playoff_auto: {
    jobs: []
  }
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function assertPlainObject(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError(`${label} must be a JSON object.`);
  }
}

function assertRequiredString(record, field, label) {
  if (typeof record?.[field] !== "string" || !record[field].trim()) {
    throw new TypeError(`${label}.${field} must be a non-empty string.`);
  }
}

function validateUniqueIds(records, documentName) {
  const ids = new Set();

  for (const [index, record] of records.entries()) {
    assertPlainObject(record, `${documentName}[${index}]`);
    assertRequiredString(record, "id", `${documentName}[${index}]`);

    if (ids.has(record.id)) {
      throw new Error(`${documentName} contains duplicate id ${record.id}.`);
    }

    ids.add(record.id);
  }
}

function validateRosterMemberships(memberships) {
  validateUniqueIds(memberships, "roster_memberships");
  const activePeople = new Map();
  const activeSlots = new Map();
  const activeTeamCounts = new Map();

  for (const [index, membership] of memberships.entries()) {
    const label = `roster_memberships[${index}]`;

    for (const field of ["season_id", "team_id", "person_id", "status"]) {
      assertRequiredString(membership, field, label);
    }

    if (membership.status !== "active") {
      continue;
    }

    const personKey = `${membership.season_id}:${membership.person_id}`;
    const existingPerson = activePeople.get(personKey);

    if (existingPerson) {
      throw new Error(
        `Active roster membership conflict for ${personKey}: ${existingPerson} and ${membership.id}.`
      );
    }

    activePeople.set(personKey, membership.id);

    const teamKey = `${membership.season_id}:${membership.team_id}`;
    const teamCount = (activeTeamCounts.get(teamKey) || 0) + 1;

    if (teamCount > 13) {
      throw new Error(`Active roster for ${teamKey} exceeds 13 players.`);
    }

    activeTeamCounts.set(teamKey, teamCount);

    const slot = Number(membership.roster_slot);

    if (membership.role === "captain" && slot !== 1) {
      throw new Error(`${label} assigns a Captain outside roster slot 1.`);
    }

    if (membership.role === "vice_captain" && slot !== 2) {
      throw new Error(`${label} assigns a Vice Captain outside roster slot 2.`);
    }

    if (membership.roster_slot == null) {
      continue;
    }

    if (!Number.isInteger(slot) || slot < 1 || slot > 13) {
      throw new TypeError(`${label}.roster_slot must be between 1 and 13 or null.`);
    }

    const slotKey = `${membership.season_id}:${membership.team_id}:${slot}`;
    const existingSlot = activeSlots.get(slotKey);

    if (existingSlot) {
      throw new Error(
        `Active roster slot conflict for ${slotKey}: ${existingSlot} and ${membership.id}.`
      );
    }

    activeSlots.set(slotKey, membership.id);
  }
}

function validateTransactions(transactions) {
  validateUniqueIds(transactions, "transactions");

  for (const [index, transaction] of transactions.entries()) {
    const label = `transactions[${index}]`;

    for (const field of ["season_id", "type", "status"]) {
      assertRequiredString(transaction, field, label);
    }

    if (!transaction.from_team_id && !transaction.to_team_id && !transaction.team_id) {
      throw new TypeError(`${label} must identify a source, destination, or subject team.`);
    }
  }
}

function validatePeople(people, options = {}) {
  validateUniqueIds(people, "people");

  if (options.allowDuplicateDiscordIds) {
    return;
  }

  const discordIds = new Set();

  for (const person of people) {
    if (!person.discord_id) {
      continue;
    }

    if (discordIds.has(person.discord_id)) {
      throw new Error(`people contains duplicate discord_id ${person.discord_id}.`);
    }

    discordIds.add(person.discord_id);
  }
}

function validateDocument(name, value, options = {}) {
  if (name === "season" || name === "state") {
    assertPlainObject(value, name);
    return;
  }

  if (!Array.isArray(value)) {
    throw new TypeError(`${name} must be a JSON array.`);
  }

  if (name === "people") {
    validatePeople(value, options);
  } else if (name === "roster_memberships") {
    validateRosterMemberships(value);
  } else if (name === "transactions") {
    validateTransactions(value);
  }
}

function dataFilePath(fileName) {
  return path.join(config.dataDir, fileName);
}

function seedDataFilePath(fileName) {
  return path.join(config.seedDataDir, fileName);
}

function readJsonFile(fileName, fallback) {
  const targetPath = dataFilePath(fileName);
  const seedPath = seedDataFilePath(fileName);

  if (!fs.existsSync(targetPath)) {
    if (fs.existsSync(seedPath)) {
      return readJsonPath(seedPath, fallback);
    }

    return clone(fallback);
  }

  return readJsonPath(targetPath, fallback);
}

function readJsonPath(targetPath, fallback) {
  const raw = fs.readFileSync(targetPath, "utf8");

  if (!raw.trim()) {
    return clone(fallback);
  }

  return JSON.parse(raw);
}

function writeJsonFile(fileName, value) {
  fs.mkdirSync(config.dataDir, { recursive: true });
  fs.writeFileSync(
    dataFilePath(fileName),
    `${JSON.stringify(value, null, 2)}\n`,
    "utf8"
  );
}

let postgresDocuments = null;
let postgresDocumentGenerations = null;
let postgresWriteDrain = null;
let postgresWriteError = null;
const pendingPostgresWrites = new Map();
const pendingPostgresAuditEvents = [];
const dataStoreUnitOfWorkStorage = new AsyncLocalStorage();
let activeDataStoreUnitOfWork = null;

function replacePostgresDocument(name, value) {
  postgresDocuments.set(name, value);
  postgresDocumentGenerations.set(
    name,
    Number(postgresDocumentGenerations.get(name) || 0) + 1
  );
}

function currentDataStoreUnitOfWork() {
  return dataStoreUnitOfWorkStorage.getStore() || null;
}

function queueDataStoreAfterCommit(task) {
  if (typeof task !== "function") {
    throw new TypeError("A data-store after-commit callback must be a function.");
  }

  const unitOfWork = currentDataStoreUnitOfWork();

  if (!unitOfWork) {
    return false;
  }

  unitOfWork.afterCommit.push(task);
  return true;
}

async function runDataStoreUnitOfWork(task, options = {}) {
  if (typeof task !== "function") {
    throw new TypeError("A data-store unit of work requires a task function.");
  }

  if (!isPostgresBackendEnabled()) {
    return task();
  }

  if (!postgresDocuments || !postgresDocumentGenerations) {
    throw new Error("PostgreSQL data store has not been initialized.");
  }

  const nested = currentDataStoreUnitOfWork();

  if (nested) {
    return task();
  }

  const requestedNames = [...new Set(options.documentNames || [])];
  const knownNames = new Set(DOCUMENTS.map((document) => document.name));

  if (requestedNames.length === 0) {
    throw new Error("A data-store unit of work requires at least one document name.");
  }

  for (const name of requestedNames) {
    if (!knownNames.has(name)) {
      throw new Error(`Cannot stage unknown data document: ${name}.`);
    }
  }

  if (activeDataStoreUnitOfWork) {
    throw new Error("Another data-store unit of work is already active.");
  }

  await flushDataStore();

  if (activeDataStoreUnitOfWork) {
    throw new Error("Another data-store unit of work started while waiting to flush.");
  }

  const unitOfWork = {
    afterCommit: [],
    auditEvents: [],
    baseDocuments: new Map(
      requestedNames.map((name) => [name, clone(postgresDocuments.get(name))])
    ),
    documentNames: new Set(requestedNames),
    generations: new Map(
      requestedNames.map((name) => [
        name,
        Number(postgresDocumentGenerations.get(name) || 0)
      ])
    ),
    stagedDocuments: new Map()
  };
  activeDataStoreUnitOfWork = unitOfWork;
  let result;
  let committed = false;

  try {
    result = await dataStoreUnitOfWorkStorage.run(unitOfWork, task);
    await flushDataStore();

    for (const name of unitOfWork.documentNames) {
      const expectedGeneration = unitOfWork.generations.get(name);
      const currentGeneration = Number(postgresDocumentGenerations.get(name) || 0);

      if (currentGeneration !== expectedGeneration) {
        throw new Error(
          `Data-store unit of work conflicted with a concurrent ${name} update.`
        );
      }
    }

    const writes = [...unitOfWork.stagedDocuments.entries()].map(([name, value]) => [
      name,
      clone(value)
    ]);

    if (writes.length > 0 || unitOfWork.auditEvents.length > 0) {
      if (unitOfWork.auditEvents.length > 0) {
        await upsertDocumentsWithAudit(writes, unitOfWork.auditEvents);
      } else {
        await upsertDocuments(writes);
      }
    }

    for (const [name, value] of writes) {
      replacePostgresDocument(name, clone(value));
    }

    committed = true;
  } finally {
    activeDataStoreUnitOfWork = null;
  }

  if (committed) {
    for (const callback of unitOfWork.afterCommit) {
      await callback();
    }
  }

  return result;
}

function startPostgresWriteDrain() {
  if (postgresWriteDrain) {
    return postgresWriteDrain;
  }

  postgresWriteDrain = Promise.resolve().then(async () => {
    while (pendingPostgresWrites.size > 0 || pendingPostgresAuditEvents.length > 0) {
      const writes = [...pendingPostgresWrites.entries()];
      const auditEvents = [...pendingPostgresAuditEvents];

      if (auditEvents.length > 0) {
        await upsertDocumentsWithAudit(writes, auditEvents);
      } else {
        await upsertDocuments(writes);
      }

      for (const [documentName, documentValue] of writes) {
        if (pendingPostgresWrites.get(documentName) === documentValue) {
          pendingPostgresWrites.delete(documentName);
        }
      }

      pendingPostgresAuditEvents.splice(0, auditEvents.length);
    }

    postgresWriteError = null;
  })
    .catch((error) => {
      postgresWriteError = error;
      console.error("Failed to save queued Postgres documents.");
      console.error(error);
    })
    .finally(() => {
      postgresWriteDrain = null;

      if (
        (pendingPostgresWrites.size > 0 || pendingPostgresAuditEvents.length > 0) &&
        !postgresWriteError
      ) {
        startPostgresWriteDrain();
      }
    });

  return postgresWriteDrain;
}

function queuePostgresWrite(name, value) {
  validateDocument(name, value);
  pendingPostgresWrites.set(name, clone(value));
  return startPostgresWriteDrain();
}

function queueDataStoreAuditEvent(eventType, actorId = null, payload = {}) {
  if (typeof eventType !== "string" || !eventType.trim()) {
    throw new TypeError("A data-store audit event requires a non-empty type.");
  }

  if (!isPostgresBackendEnabled()) {
    return null;
  }

  if (!postgresDocuments) {
    throw new Error("PostgreSQL data store has not been initialized.");
  }

  const event = {
    eventType: eventType.trim(),
    actorId: actorId || null,
    payload: clone(payload || {})
  };
  const unitOfWork = currentDataStoreUnitOfWork();

  if (unitOfWork) {
    unitOfWork.auditEvents.push(event);
    return event;
  }

  pendingPostgresAuditEvents.push(event);
  startPostgresWriteDrain();
  return pendingPostgresAuditEvents[pendingPostgresAuditEvents.length - 1];
}

async function flushDataStore() {
  while (
    pendingPostgresWrites.size > 0 ||
    pendingPostgresAuditEvents.length > 0 ||
    postgresWriteDrain
  ) {
    if (!postgresWriteDrain) {
      startPostgresWriteDrain();
    }

    await postgresWriteDrain;

    if (postgresWriteError) {
      throw postgresWriteError;
    }
  }
}

async function initDataStore(options = {}) {
  if (!isPostgresBackendEnabled()) {
    return;
  }

  if (postgresWriteDrain) {
    await postgresWriteDrain;
  }

  pendingPostgresWrites.clear();
  pendingPostgresAuditEvents.length = 0;
  postgresWriteError = null;
  postgresDocuments = null;
  postgresDocumentGenerations = null;

  if (options.ensureSchema !== false) {
    await ensureSchema();
  }

  const documentNames = DOCUMENTS.map((document) => document.name);
  const databaseDocuments = await readDocuments(documentNames);
  const missingDocuments = documentNames.filter(
    (name) => !databaseDocuments.has(name)
  );

  if (missingDocuments.length > 0) {
    throw new Error(
      `PostgreSQL is missing required league documents: ${missingDocuments.join(", ")}. Run the locked import/bootstrap command instead of restoring local fallback data.`
    );
  }

  postgresDocuments = new Map();
  postgresDocumentGenerations = new Map();

  for (const document of DOCUMENTS) {
    const value = databaseDocuments.get(document.name);

    const normalisedValue =
      document.name === "state" ? normaliseState(value) : clone(value);

    validateDocument(document.name, normalisedValue, {
      allowDuplicateDiscordIds: true
    });
    replacePostgresDocument(document.name, normalisedValue);
  }

  await flushDataStore();
}

async function refreshDataStoreDocuments(names) {
  if (!isPostgresBackendEnabled() || !postgresDocuments) {
    return;
  }

  const requestedNames = [...new Set(names || [])];

  if (requestedNames.length === 0) {
    return;
  }

  const knownNames = new Set(DOCUMENTS.map((document) => document.name));

  for (const name of requestedNames) {
    if (!knownNames.has(name)) {
      throw new Error(`Cannot refresh unknown data document: ${name}`);
    }
  }

  await flushDataStore();
  const refreshGenerations = new Map(
    requestedNames.map((name) => [
      name,
      Number(postgresDocumentGenerations.get(name) || 0)
    ])
  );
  const databaseDocuments = await readDocuments(requestedNames);
  const missingDocuments = requestedNames.filter(
    (name) => !databaseDocuments.has(name)
  );

  if (missingDocuments.length > 0) {
    throw new Error(
      `PostgreSQL is missing required league documents during refresh: ${missingDocuments.join(", ")}.`
    );
  }

  for (const name of requestedNames) {
    if (
      Number(postgresDocumentGenerations.get(name) || 0) !==
      refreshGenerations.get(name)
    ) {
      continue;
    }

    const value = databaseDocuments.get(name);
    validateDocument(name, value);
    replacePostgresDocument(
      name,
      name === "state" ? normaliseState(value) : clone(value)
    );
  }
}

async function refreshAllDataStoreDocuments() {
  await refreshDataStoreDocuments(DOCUMENTS.map((document) => document.name));
}

function readDataDocument(fileName, fallback, select = value => value) {
  const document = DOCUMENT_BY_FILE.get(fileName);

  if (postgresDocuments && document) {
    const unitOfWork = currentDataStoreUnitOfWork();

    if (unitOfWork?.documentNames.has(document.name)) {
      const value = unitOfWork.stagedDocuments.has(document.name)
        ? unitOfWork.stagedDocuments.get(document.name)
        : unitOfWork.baseDocuments.get(document.name);
      return clone(select(value ?? fallback));
    }

    return clone(select(postgresDocuments.get(document.name) ?? fallback));
  }

  if (isPostgresBackendEnabled() && document) {
    throw new Error("PostgreSQL data store has not been initialized.");
  }

  return select(readJsonFile(fileName, fallback));
}

function isDataStoreInitialized() {
  return !isPostgresBackendEnabled() || Boolean(postgresDocuments);
}

function writeDataDocument(fileName, value) {
  const document = DOCUMENT_BY_FILE.get(fileName);

  if (postgresDocuments && document) {
    validateDocument(document.name, value);
    const nextValue = clone(value);
    const unitOfWork = currentDataStoreUnitOfWork();

    if (unitOfWork?.documentNames.has(document.name)) {
      unitOfWork.stagedDocuments.set(document.name, nextValue);
      return;
    }

    replacePostgresDocument(document.name, nextValue);
    queuePostgresWrite(document.name, nextValue);
    return;
  }

  if (isPostgresBackendEnabled() && document) {
    throw new Error("PostgreSQL data store has not been initialized.");
  }

  if (document) {
    validateDocument(document.name, value);
  }

  writeJsonFile(fileName, value);
}

function normaliseState(state) {
  return {
    ...(state && typeof state === "object" && !Array.isArray(state) ? state : {}),
    season_messages_frozen: Boolean(state?.season_messages_frozen),
    role_icons_enabled: Boolean(state?.role_icons_enabled),
    transactions_open:
      typeof state?.transactions_open === "boolean"
        ? state.transactions_open
        : false,
    transactions_permanently_closed:
      state?.transactions_permanently_closed === true,
    transaction_window_team_ids: Array.isArray(state?.transaction_window_team_ids)
      ? [...new Set(
          state.transaction_window_team_ids
            .filter((teamId) => teamId != null)
            .map(String)
            .filter(Boolean)
        )]
      : [],
    transaction_window_source_team_ids: Array.isArray(
      state?.transaction_window_source_team_ids
    )
      ? [...new Set(
          state.transaction_window_source_team_ids
            .filter((teamId) => teamId != null)
            .map(String)
            .filter(Boolean)
        )]
      : [],
    transaction_window_team_names: Array.isArray(state?.transaction_window_team_names)
      ? [...new Set(
          state.transaction_window_team_names
            .filter((teamName) => teamName != null)
            .map(String)
            .filter(Boolean)
        )]
      : [],
    scoped_transaction_window_open_pending:
      state?.scoped_transaction_window_open_pending === true,
    scoped_transaction_window_requested_at:
      typeof state?.scoped_transaction_window_requested_at === "string"
        ? state.scoped_transaction_window_requested_at
        : null,
    posts: Array.isArray(state?.posts) ? state.posts : [],
    pending_updates: Array.isArray(state?.pending_updates) ? state.pending_updates : [],
    pending_results: Array.isArray(state?.pending_results) ? state.pending_results : [],
    pending_vods: Array.isArray(state?.pending_vods) ? state.pending_vods : [],
    pending_stats: Array.isArray(state?.pending_stats) ? state.pending_stats : [],
    pending_pickems: Array.isArray(state?.pending_pickems) ? state.pending_pickems : [],
    commenced_rounds: Array.isArray(state?.commenced_rounds)
      ? state.commenced_rounds.filter((entry) =>
        entry &&
        entry.season_id &&
        entry.stage_type &&
        Number.isInteger(Number(entry.round_number))
      )
      : [],
    absent_guild_member_ids: Array.isArray(state?.absent_guild_member_ids)
      ? [...new Set(state.absent_guild_member_ids.map(String).filter(Boolean))]
      : [],
    pickem_votes:
      state?.pickem_votes && typeof state.pickem_votes === "object"
        ? state.pickem_votes
        : {},
    sent_reminders: Array.isArray(state?.sent_reminders) ? state.sent_reminders : [],
    webhook_cooldowns:
      state?.webhook_cooldowns && typeof state.webhook_cooldowns === "object"
        ? state.webhook_cooldowns
        : {},
    daily_reminder_days: Array.isArray(state?.daily_reminder_days)
      ? state.daily_reminder_days
      : [],
    application_panel:
      state?.application_panel && typeof state.application_panel === "object"
        ? state.application_panel
        : null,
    application_enabled:
      typeof state?.application_enabled === "boolean"
        ? state.application_enabled
        : true,
    application_next_number:
      Number.isInteger(state?.application_next_number) && state.application_next_number >= 0
        ? state.application_next_number
        : 1,
    application_logs: Array.isArray(state?.application_logs)
      ? state.application_logs
      : [],
    s5_application_next_number: Number.isInteger(state?.s5_application_next_number) && state.s5_application_next_number > 0
      ? state.s5_application_next_number : 1,
    s5_applications: Array.isArray(state?.s5_applications) ? state.s5_applications : [],
    s5_name_reviews: Array.isArray(state?.s5_name_reviews) ? state.s5_name_reviews : [],
    s5_flag_images: state?.s5_flag_images && typeof state.s5_flag_images === "object" ? state.s5_flag_images : {},
    boost_history: state?.boost_history && typeof state.boost_history === "object" ? state.boost_history : {},
    role_colour_backups: state?.role_colour_backups && typeof state.role_colour_backups === "object" && !Array.isArray(state.role_colour_backups)
      ? state.role_colour_backups : {},
    completed_qualifier_transaction_lock_jobs: Array.isArray(
      state?.completed_qualifier_transaction_lock_jobs
    )
      ? state.completed_qualifier_transaction_lock_jobs
      : [],
    result_builders: Array.isArray(state?.result_builders)
      ? state.result_builders.filter(
          (builder) => builder && typeof builder === "object" && builder.match_id
        )
      : [],
    playoff_auto: {
      jobs: Array.isArray(state?.playoff_auto?.jobs) ? state.playoff_auto.jobs : []
    }
  };
}

function stageSortOrder(stageType) {
  const order = {
    qualifiers: 1,
    playoffs: 2,
    grand_finals: 3
  };

  return order[stageType] || 99;
}

function sortMatches(matches) {
  return [...matches].sort((left, right) => {
    const stageOrder = stageSortOrder(left.stage_type) - stageSortOrder(right.stage_type);

    if (stageOrder !== 0) {
      return stageOrder;
    }

    if ((left.round_number || 0) !== (right.round_number || 0)) {
      return (left.round_number || 0) - (right.round_number || 0);
    }

    return (left.match_number || 0) - (right.match_number || 0);
  });
}

function normaliseId(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function loadRosterAccessData() {
  return {
    season: readDataDocument("season.json", {}),
    people: readDataDocument("people.json", []),
    teams: readDataDocument("teams.json", []),
    seasonTeams: readDataDocument("season_teams.json", []),
    rosterMemberships: readDataDocument("roster_memberships.json", []),
  };
}

// Pre-queue component checks need only the matching request from the cached document.
function loadRosterRequest(kind, id) {
  return readDataDocument(kind === 'reschedule' ? 'reschedules.json' : 'transactions.json', [],
    records => records.find(record => record.id === id) || null);
}

function loadTeamRoleIds() {
  return readDataDocument("teams.json", [], teams => teams.map(team => team.discord_role_id).filter(Boolean));
}

function loadMemberRingRoles() {
  return readDataDocument("oce_rings.json", [], rings => rings.map(({ role_id }) => ({ role_id })));
}

function loadApplicationChannelIds() {
  return readDataDocument("state.json", DEFAULT_STATE, state => [
    ...(state.s5_applications || []), ...(state.application_logs || [])
  ].map(record => record.channel_id).filter(Boolean));
}

function loadData() {
  return {
    ...loadRosterAccessData(),
    transactions: readDataDocument("transactions.json", []),
    teamIgnores: readDataDocument("team_ignores.json", []),
    matches: sortMatches(readDataDocument("matches.json", [])),
    assignments: readDataDocument("assignments.json", []),
    results: readDataDocument("results.json", []),
    reschedules: readDataDocument("reschedules.json", []),
    oceRings: readDataDocument("oce_rings.json", []),
    state: normaliseState(readDataDocument("state.json", DEFAULT_STATE))
  };
}

function saveSeason(season) {
  writeDataDocument("season.json", season);
  return season;
}

function savePeople(people) {
  writeDataDocument("people.json", people);
  return people;
}

function saveTeams(teams) {
  writeDataDocument("teams.json", teams);
  return teams;
}

function saveSeasonTeams(seasonTeams) {
  writeDataDocument("season_teams.json", seasonTeams);
  return seasonTeams;
}

function saveRosterMemberships(rosterMemberships) {
  writeDataDocument("roster_memberships.json", rosterMemberships);
  return rosterMemberships;
}

function saveTransactions(transactions) {
  writeDataDocument("transactions.json", transactions);
  return transactions;
}

function saveTeamIgnores(teamIgnores) {
  writeDataDocument("team_ignores.json", teamIgnores);
  return teamIgnores;
}

function saveMatches(matches) {
  writeDataDocument("matches.json", matches);
}

function saveAssignments(assignments) {
  writeDataDocument("assignments.json", assignments);
}

function saveResults(results) {
  writeDataDocument("results.json", results);
}

function saveReschedules(reschedules) {
  writeDataDocument("reschedules.json", reschedules);
}

function loadState() {
  return normaliseState(readDataDocument("state.json", DEFAULT_STATE));
}

function saveState(nextState) {
  const normalised = normaliseState(nextState);
  writeDataDocument("state.json", normalised);
  return normalised;
}

function loadDataStoreDocuments() {
  return Object.fromEntries(
    DOCUMENTS.map((document) => [
      document.name,
      document.name === "state"
        ? normaliseState(readDataDocument(document.fileName, document.fallback))
        : readDataDocument(document.fileName, document.fallback)
    ])
  );
}

function saveDataStoreDocuments(documents) {
  if (!documents || typeof documents !== "object" || Array.isArray(documents)) {
    throw new TypeError("saveDataStoreDocuments requires a document object.");
  }

  for (const [name, value] of Object.entries(documents)) {
    const document = DOCUMENTS.find((candidate) => candidate.name === name);

    if (!document) {
      throw new Error(`Cannot save unknown data document: ${name}`);
    }

    writeDataDocument(document.fileName, value);
  }
}

function validateAllDataStoreDocuments() {
  for (const document of DOCUMENTS) {
    validateDocument(
      document.name,
      readDataDocument(document.fileName, document.fallback)
    );
  }
}

function mutateState(mutator) {
  if (typeof mutator !== "function") {
    throw new TypeError("mutateState requires an updater function.");
  }

  const current = loadState();
  const next = mutator(current);
  return saveState(next === undefined ? current : next);
}

function getPersonById(data, personId) {
  return data.people.find((person) => person.id === personId) || null;
}

function getTeamById(data, teamId) {
  return data.teams.find((team) => team.id === teamId) || null;
}

function teamBrandingSnapshot(team) {
  if (!team) {
    return null;
  }

  return {
    id: team.id,
    name: team.name || null,
    emoji: team.emoji || "",
    icon_url: team.icon_url || team.logo_url || team.thumbnail_url || null
  };
}

function completedMatchBrandingSnapshot(match, teams = readDataDocument("teams.json", [])) {
  const findTeam = (teamId) => teams.find((team) => team.id === teamId) || null;

  return {
    team_a: teamBrandingSnapshot(findTeam(match.team_a_id)),
    team_b: teamBrandingSnapshot(findTeam(match.team_b_id))
  };
}

const TEAM_BRANDING_FIELDS = ["name", "emoji", "icon_url", "logo_url", "thumbnail_url"];

function teamBrandingWillChange(team, nextFields) {
  return TEAM_BRANDING_FIELDS.some(
    (field) =>
      Object.prototype.hasOwnProperty.call(nextFields || {}, field) &&
      team[field] !== nextFields[field]
  );
}

// Older completed matches may predate team_branding. Capture their current
// identity immediately before the first later rebrand, rather than allowing a
// team refresh to make their historical projections resolve live branding.
function preserveMissingCompletedMatchBrandingForTeam(teamId, teams) {
  const matches = readDataDocument("matches.json", []);
  let changed = false;

  const nextMatches = matches.map((match) => {
    if (
      match.status !== "completed" ||
      (match.team_a_id !== teamId && match.team_b_id !== teamId)
    ) {
      return match;
    }

    const captured = completedMatchBrandingSnapshot(match, teams);
    const teamBranding = { ...(match.team_branding || {}) };
    let matchChanged = false;

    for (const side of ["team_a", "team_b"]) {
      if (!teamBranding[side] && captured[side]) {
        teamBranding[side] = captured[side];
        matchChanged = true;
      }
    }

    if (!matchChanged) {
      return match;
    }

    changed = true;
    return {
      ...match,
      team_branding: teamBranding,
      updated_at: new Date().toISOString()
    };
  });

  if (changed) {
    saveMatches(nextMatches);
  }
}

function getSeasonTeam(data, seasonId, teamId) {
  return (
    data.seasonTeams.find(
      (seasonTeam) =>
        seasonTeam.season_id === seasonId && seasonTeam.team_id === teamId
    ) || null
  );
}

function getCurrentSeasonTeam(data, teamId) {
  return getSeasonTeam(data, data.season.id, teamId);
}

function captainSourceForTeam(data, team) {
  return getCurrentSeasonTeam(data, team.id) || team || {};
}

function getViceCaptainPersonIds(team) {
  const ids = [];

  if (Array.isArray(team?.vice_captain_person_ids)) {
    ids.push(...team.vice_captain_person_ids);
  } else if (team?.vice_captain_person_id) {
    ids.push(team.vice_captain_person_id);
  }

  return ids.filter(Boolean);
}

function getCaptainContactsForTeam(data, teamIdOrTeam, options = {}) {
  const team =
    typeof teamIdOrTeam === "string"
      ? getTeamById(data, teamIdOrTeam)
      : teamIdOrTeam;

  if (!team) {
    return [];
  }

  const contacts = [];
  const absentGuildMemberIds = new Set(
    options.includeAbsentGuildMembers
      ? []
      : data.state?.absent_guild_member_ids || []
  );
  const captainSource = captainSourceForTeam(data, team);
  const captain = captainSource.captain_person_id
    ? getPersonById(data, captainSource.captain_person_id)
    : null;

  if (captain?.discord_id && !absentGuildMemberIds.has(captain.discord_id)) {
    contacts.push({
      role: "Captain",
      person: captain,
      discord_id: captain.discord_id
    });
  }

  for (const personId of getViceCaptainPersonIds(captainSource)) {
    const viceCaptain = getPersonById(data, personId);

    if (
      viceCaptain?.discord_id &&
      !absentGuildMemberIds.has(viceCaptain.discord_id)
    ) {
      contacts.push({
        role: "Vice Captain",
        person: viceCaptain,
        discord_id: viceCaptain.discord_id
      });
    }
  }

  return contacts;
}

function completedMatchLeadershipContactsSnapshot(match) {
  const data = {
    season: readDataDocument("season.json", {}),
    people: readDataDocument("people.json", []),
    teams: readDataDocument("teams.json", []),
    seasonTeams: readDataDocument("season_teams.json", []),
    state: readDataDocument("state.json", {})
  };
  const snapshot = {};

  for (const [side, teamId] of [
    ["team_a", match.team_a_id],
    ["team_b", match.team_b_id]
  ]) {
    const contacts = getCaptainContactsForTeam(data, teamId, {
      includeAbsentGuildMembers: true
    }).map((contact) => ({
      role: contact.role,
      discord_id: contact.discord_id
    }));

    if (contacts.length > 0) {
      snapshot[side] = contacts;
    }
  }

  return Object.keys(snapshot).length > 0 ? snapshot : null;
}

function getCaptainRoleForTeamUser(data, teamId, userId) {
  const contact = getCaptainContactsForTeam(data, teamId).find(
    (item) => item.discord_id === userId
  );

  return contact?.role || null;
}

function getAssignmentsForMatch(data, matchId) {
  return data.assignments.filter((assignment) => assignment.match_id === matchId);
}

function getAssignment(data, matchId, roleType) {
  return getAssignmentsForMatch(data, matchId).find(
    (assignment) => assignment.role_type === roleType
  ) || null;
}

function assignmentDiscordId(data, assignment) {
  if (!assignment) {
    return null;
  }

  if (assignment.discord_user_id) {
    return assignment.discord_user_id;
  }

  if (!assignment.person_id) {
    return null;
  }

  const person = getPersonById(data, assignment.person_id);
  return person ? person.discord_id : null;
}

function getResultForMatch(data, matchId) {
  return data.results.find((result) => result.match_id === matchId) || null;
}

function getRescheduleRequestById(data, requestId) {
  return data.reschedules.find((request) => request.id === requestId) || null;
}

function findMatchByReference(data, rawReference) {
  const rawValue = String(rawReference || "").trim();
  const beforeSeparator = rawValue.split(" - ")[0].trim();
  const reference = normaliseId(beforeSeparator || rawValue);

  return data.matches.find((match) => {
    if (match.season_id !== data.season.id) {
      return false;
    }

    const candidates = [match.id, match.reference_id, ...(match.aliases || [])];
    return candidates.map(normaliseId).includes(reference);
  }) || null;
}

function updateMatch(matchId, nextFields) {
  const matches = readDataDocument("matches.json", []);
  const index = matches.findIndex((match) => match.id === matchId);

  if (index < 0) {
    throw new Error(`Cannot update missing match: ${matchId}`);
  }

  const existing = matches[index];
  const enteringCompleted = nextFields?.status === "completed" && existing.status !== "completed";
  const brandingSnapshot = existing.team_branding ||
    (enteringCompleted ? completedMatchBrandingSnapshot(existing) : null);
  const leadershipContactsSnapshot = existing.leadership_contact_snapshots ||
    (enteringCompleted ? completedMatchLeadershipContactsSnapshot(existing) : null);

  matches[index] = {
    ...existing,
    ...nextFields,
    ...(brandingSnapshot ? { team_branding: brandingSnapshot } : {}),
    ...(leadershipContactsSnapshot
      ? { leadership_contact_snapshots: leadershipContactsSnapshot }
      : {}),
    updated_at: new Date().toISOString()
  };

  saveMatches(matches);
  return matches[index];
}

function upsertMatch(matchId, nextFields) {
  const matches = readDataDocument("matches.json", []);
  const index = matches.findIndex((match) => match.id === matchId);
  const now = new Date().toISOString();
  const updated = {
    ...(index >= 0 ? matches[index] : { id: matchId, created_at: now }),
    ...nextFields,
    id: matchId,
    updated_at: now
  };

  if (index >= 0) {
    matches[index] = updated;
  } else {
    matches.push(updated);
  }

  saveMatches(matches);
  return updated;
}

function upsertAssignment(matchId, roleType, nextFields) {
  const assignments = readDataDocument("assignments.json", []);
  const index = assignments.findIndex(
    (assignment) => assignment.match_id === matchId && assignment.role_type === roleType
  );

  const existing =
    index >= 0
      ? assignments[index]
      : {
          match_id: matchId,
          role_type: roleType,
          person_id: null,
          discord_user_id: null
        };

  const updated = {
    ...existing,
    ...nextFields,
    match_id: matchId,
    role_type: roleType,
    updated_at: new Date().toISOString()
  };

  if (index >= 0) {
    assignments[index] = updated;
  } else {
    assignments.push(updated);
  }

  saveAssignments(assignments);
  return updated;
}

function clearAssignment(matchId, roleType) {
  return upsertAssignment(matchId, roleType, {
    person_id: null,
    discord_user_id: null,
    display_name: null,
    claimed_at: null
  });
}

function clearAllAssignmentsForMatch(matchId) {
  const assignments = readDataDocument("assignments.json", []);
  let changed = false;

  const nextAssignments = assignments.map((assignment) => {
    if (assignment.match_id !== matchId) {
      return assignment;
    }

    changed = true;
    return {
      ...assignment,
      person_id: null,
      discord_user_id: null,
      display_name: null,
      claimed_at: null,
      updated_at: new Date().toISOString()
    };
  });

  if (changed) {
    saveAssignments(nextAssignments);
  }

  return nextAssignments.filter((assignment) => assignment.match_id === matchId);
}

function upsertResult(matchId, nextFields) {
  const results = readDataDocument("results.json", []);
  const index = results.findIndex((result) => result.match_id === matchId);
  const updated = {
    ...(index >= 0 ? results[index] : { match_id: matchId }),
    ...nextFields,
    match_id: matchId,
    updated_at: new Date().toISOString()
  };

  if (index >= 0) {
    results[index] = updated;
  } else {
    results.push(updated);
  }

  saveResults(results);
  return updated;
}

function upsertRescheduleRequest(requestId, nextFields) {
  const reschedules = readDataDocument("reschedules.json", []);
  const index = reschedules.findIndex((request) => request.id === requestId);
  const updated = {
    ...(index >= 0 ? reschedules[index] : { id: requestId }),
    ...nextFields,
    id: requestId,
    updated_at: new Date().toISOString()
  };

  if (index >= 0) {
    reschedules[index] = updated;
  } else {
    reschedules.push(updated);
  }

  saveReschedules(reschedules);
  return updated;
}

function getTrackedPost(state, predicateOrKind, matchId = null) {
  if (typeof predicateOrKind === "function") {
    return state.posts.find(predicateOrKind) || null;
  }

  return (
    state.posts.find(
      (post) => post.kind === predicateOrKind && (matchId === null || post.match_id === matchId)
    ) || null
  );
}

function getTrackedPosts(state, predicate) {
  return typeof predicate === "function" ? state.posts.filter(predicate) : [...state.posts];
}

function appendStatePost(postRecord) {
  const state = loadState();
  const entry = {
    ...postRecord,
    state_post_id:
      postRecord.state_post_id ||
      `${postRecord.kind}:${postRecord.match_id || "global"}:${Date.now()}`
  };

  state.posts.push(entry);
  saveState(state);
  return entry;
}

function upsertStatePost(postRecord, uniqueKeys = ["kind", "match_id"]) {
  const state = loadState();
  const index = state.posts.findIndex((existing) =>
    uniqueKeys.every((key) => existing[key] === postRecord[key])
  );

  if (index >= 0) {
    state.posts[index] = {
      ...state.posts[index],
      ...postRecord
    };
  } else {
    state.posts.push(postRecord);
  }

  saveState(state);
  return postRecord;
}

function recordReminderSent(matchId, reminderType, extra = {}) {
  const state = loadState();
  const record = {
    ...extra,
    match_id: matchId,
    reminder_type: reminderType,
    sent_at: new Date().toISOString()
  };

  state.sent_reminders.push(record);
  saveState(state);
  return record;
}

function clearReminderSent(matchId, reminderType) {
  const state = loadState();
  const nextReminders = state.sent_reminders.filter(
    (item) => !(item.match_id === matchId && item.reminder_type === reminderType)
  );

  if (nextReminders.length !== state.sent_reminders.length) {
    state.sent_reminders = nextReminders;
    saveState(state);
  }

  return state;
}

function hasReminderBeenSent(data, matchId, reminderType) {
  return data.state.sent_reminders.some(
    (item) =>
      item.match_id === matchId &&
      item.reminder_type === reminderType &&
      !item.date_key
  );
}

function hasDailyReminderBeenSent(data, dateKey) {
  return data.state.daily_reminder_days.includes(dateKey);
}

function clearDailyReminderSent(dateKey) {
  const state = loadState();

  if (state.daily_reminder_days.includes(dateKey)) {
    state.daily_reminder_days = state.daily_reminder_days.filter((item) => item !== dateKey);
    saveState(state);
  }

  return state;
}

function markDailyReminderSent(dateKey) {
  const state = loadState();

  if (!state.daily_reminder_days.includes(dateKey)) {
    state.daily_reminder_days.push(dateKey);
    saveState(state);
  }

  return state;
}

function getWebhookCooldown(state, channelKey) {
  return Number(state.webhook_cooldowns?.[channelKey] || 0);
}

function setWebhookCooldown(channelKey, nextTimestamp) {
  const state = loadState();
  state.webhook_cooldowns[channelKey] = nextTimestamp;
  saveState(state);
  return nextTimestamp;
}

function getCaptainIdsForTeam(data, teamId) {
  return getCaptainContactsForTeam(data, teamId).map((contact) => contact.discord_id);
}

function getTeamCaptainingMatch(data, match, userId) {
  const teamAIds = getCaptainIdsForTeam(data, match.team_a_id);
  const teamBIds = getCaptainIdsForTeam(data, match.team_b_id);

  if (teamAIds.includes(userId)) {
    return match.team_a_id;
  }

  if (teamBIds.includes(userId)) {
    return match.team_b_id;
  }

  return null;
}

function updatePerson(personId, nextFields) {
  const people = readDataDocument("people.json", []);
  const index = people.findIndex((person) => person.id === personId);
  const updated = {
    ...(index >= 0 ? people[index] : { id: personId }),
    ...nextFields,
    id: personId,
    updated_at: new Date().toISOString()
  };

  if (index >= 0) {
    people[index] = updated;
  } else {
    people.push(updated);
  }

  savePeople(people);
  return updated;
}

function updateTeam(teamId, nextFields) {
  const teams = readDataDocument("teams.json", []);
  const index = teams.findIndex((team) => team.id === teamId);

  if (index < 0) {
    throw new Error(`Cannot update missing team: ${teamId}`);
  }

  if (teamBrandingWillChange(teams[index], nextFields)) {
    preserveMissingCompletedMatchBrandingForTeam(teamId, teams);
  }

  teams[index] = {
    ...teams[index],
    ...nextFields,
    updated_at: new Date().toISOString()
  };

  saveTeams(teams);
  return teams[index];
}

function upsertTeam(teamId, nextFields) {
  const teams = readDataDocument("teams.json", []);
  const index = teams.findIndex((team) => team.id === teamId);
  const now = new Date().toISOString();

  if (index >= 0 && teamBrandingWillChange(teams[index], nextFields)) {
    preserveMissingCompletedMatchBrandingForTeam(teamId, teams);
  }

  const updated = {
    ...(index >= 0 ? teams[index] : { id: teamId, created_at: now }),
    ...nextFields,
    id: teamId,
    updated_at: now
  };

  if (index >= 0) {
    teams[index] = updated;
  } else {
    teams.push(updated);
  }

  saveTeams(teams);
  return updated;
}

function updateSeasonTeam(seasonId, teamId, nextFields) {
  const seasonTeams = readDataDocument("season_teams.json", []);
  const index = seasonTeams.findIndex(
    (seasonTeam) =>
      seasonTeam.season_id === seasonId && seasonTeam.team_id === teamId
  );

  if (index < 0) {
    throw new Error(`Cannot update missing season team: ${seasonId}/${teamId}`);
  }

  seasonTeams[index] = {
    ...seasonTeams[index],
    ...nextFields,
    updated_at: new Date().toISOString()
  };

  saveSeasonTeams(seasonTeams);
  return seasonTeams[index];
}

function upsertSeasonTeam(seasonId, teamId, nextFields = {}) {
  const seasonTeams = readDataDocument("season_teams.json", []);
  const index = seasonTeams.findIndex(
    (seasonTeam) =>
      seasonTeam.season_id === seasonId && seasonTeam.team_id === teamId
  );
  const now = new Date().toISOString();
  const updated = {
    ...(index >= 0
      ? seasonTeams[index]
      : {
          id: `${seasonId}_${teamId}`,
          season_id: seasonId,
          team_id: teamId,
          status: "active",
          enrolled_at: now
        }),
    ...nextFields,
    season_id: seasonId,
    team_id: teamId,
    updated_at: now
  };

  if (index >= 0) {
    seasonTeams[index] = updated;
  } else {
    seasonTeams.push(updated);
  }

  saveSeasonTeams(seasonTeams);
  return updated;
}

function getActiveRosterMembership(data, seasonId, personId) {
  return (
    data.rosterMemberships.find(
      (membership) =>
        membership.season_id === seasonId &&
        membership.person_id === personId &&
        membership.status === "active"
    ) || null
  );
}

function getActiveRosterForTeam(data, seasonId, teamId) {
  return data.rosterMemberships.filter(
    (membership) =>
      membership.season_id === seasonId &&
      membership.team_id === teamId &&
      membership.status === "active"
  );
}

function addRosterMembership(nextFields, options = {}) {
  const memberships = readDataDocument("roster_memberships.json", []);
  const now = new Date().toISOString();
  const membership = {
    id: nextFields.id,
    season_id: nextFields.season_id,
    team_id: nextFields.team_id,
    person_id: nextFields.person_id,
    role: nextFields.role || "player",
    roster_slot: nextFields.roster_slot || null,
    status: "active",
    joined_at: nextFields.joined_at || now,
    left_at: null,
    created_at: now,
    updated_at: now
  };

  assertRosterMembershipMutationAllowed({
    operation: "add",
    memberships,
    currentMembership: null,
    nextMembership: membership,
    options
  });
  memberships.push(membership);
  saveRosterMemberships(memberships);
  return membership;
}

function updateRosterMembership(membershipId, nextFields = {}, options = {}) {
  const memberships = readDataDocument("roster_memberships.json", []);
  const index = memberships.findIndex((membership) => membership.id === membershipId);

  if (index < 0) {
    throw new Error(`Cannot update missing roster membership: ${membershipId}`);
  }

  const nextMembership = {
    ...memberships[index],
    ...nextFields,
    updated_at: new Date().toISOString()
  };
  assertRosterMembershipMutationAllowed({
    operation: "update",
    memberships,
    currentMembership: memberships[index],
    nextMembership,
    options
  });
  memberships[index] = nextMembership;

  saveRosterMemberships(memberships);
  return memberships[index];
}

function applyRosterMembershipChanges(changes = {}, options = {}) {
  const memberships = readDataDocument("roster_memberships.json", []);
  const updates = new Map(
    (changes.updates || []).map((update) => [update.id, update])
  );
  const now = new Date().toISOString();
  const updatedIds = new Set();
  const nextMemberships = memberships.map((membership) => {
    const update = updates.get(membership.id);

    if (!update) {
      return membership;
    }

    updatedIds.add(membership.id);
    const { id, ...nextFields } = update;
    const nextMembership = {
      ...membership,
      ...nextFields,
      updated_at: now
    };
    assertRosterMembershipMutationAllowed({
      operation: "update",
      memberships,
      currentMembership: membership,
      nextMembership,
      options
    });
    return nextMembership;
  });

  for (const membershipId of updates.keys()) {
    if (!updatedIds.has(membershipId)) {
      throw new Error(`Cannot update missing roster membership: ${membershipId}`);
    }
  }

  for (const nextFields of changes.additions || []) {
    const nextMembership = {
      id: nextFields.id,
      season_id: nextFields.season_id,
      team_id: nextFields.team_id,
      person_id: nextFields.person_id,
      role: nextFields.role || "player",
      roster_slot: nextFields.roster_slot || null,
      status: nextFields.status || "active",
      joined_at: nextFields.joined_at || now,
      left_at: nextFields.left_at || null,
      created_at: nextFields.created_at || now,
      updated_at: now
    };
    assertRosterMembershipMutationAllowed({
      operation: "add",
      memberships,
      currentMembership: null,
      nextMembership,
      options
    });
    nextMemberships.push(nextMembership);
  }

  saveRosterMemberships(nextMemberships);
  return nextMemberships;
}

function closeRosterMembership(membershipId, nextFields = {}, options = {}) {
  const memberships = readDataDocument("roster_memberships.json", []);
  const index = memberships.findIndex((membership) => membership.id === membershipId);

  if (index < 0) {
    throw new Error(`Cannot close missing roster membership: ${membershipId}`);
  }

  const now = new Date().toISOString();
  const nextMembership = {
    ...memberships[index],
    ...nextFields,
    status: nextFields.status || "inactive",
    left_at: nextFields.left_at || now,
    updated_at: now
  };
  assertRosterMembershipMutationAllowed({
    operation: "close",
    memberships,
    currentMembership: memberships[index],
    nextMembership,
    options
  });
  memberships[index] = nextMembership;

  saveRosterMemberships(memberships);
  return memberships[index];
}

function closeActiveRosterForTeam(seasonId, teamId, nextFields = {}, options = {}) {
  const memberships = readDataDocument("roster_memberships.json", []);
  const now = new Date().toISOString();
  const closed = [];

  const nextMemberships = memberships.map((membership) => {
    if (
      membership.season_id !== seasonId ||
      membership.team_id !== teamId ||
      membership.status !== "active"
    ) {
      return membership;
    }

    const updated = {
      ...membership,
      ...nextFields,
      status: nextFields.status || "inactive",
      left_at: nextFields.left_at || now,
      updated_at: now
    };

    assertRosterMembershipMutationAllowed({
      operation: "close",
      memberships,
      currentMembership: membership,
      nextMembership: updated,
      options
    });
    closed.push(updated);
    return updated;
  });

  if (closed.length > 0) {
    saveRosterMemberships(nextMemberships);
  }

  return closed;
}

function appendTransaction(transaction) {
  const transactions = readDataDocument("transactions.json", []);
  const now = new Date().toISOString();
  const record = {
    ...transaction,
    status: transaction.status || "approved",
    created_at: transaction.created_at || now,
    effective_at: transaction.effective_at || now
  };

  transactions.push(record);
  saveTransactions(transactions);
  return record;
}

function updateTransaction(transactionId, nextFields = {}) {
  const transactions = readDataDocument("transactions.json", []);
  const index = transactions.findIndex((transaction) => transaction.id === transactionId);

  if (index < 0) {
    throw new Error(`Cannot update missing transaction: ${transactionId}`);
  }

  transactions[index] = {
    ...transactions[index],
    ...nextFields,
    updated_at: new Date().toISOString()
  };

  saveTransactions(transactions);
  return transactions[index];
}

function upsertTeamIgnore(seasonId, teamId, userId, nextFields = {}) {
  const ignores = readDataDocument("team_ignores.json", []);
  const index = ignores.findIndex(
    (ignore) =>
      ignore.season_id === seasonId &&
      ignore.team_id === teamId &&
      ignore.discord_user_id === userId
  );
  const now = new Date().toISOString();
  const updated = {
    ...(index >= 0
      ? ignores[index]
      : {
          id: `ignore_${seasonId}_${teamId}_${userId}`,
          season_id: seasonId,
          team_id: teamId,
          discord_user_id: userId,
          created_at: now
        }),
    ...nextFields,
    season_id: seasonId,
    team_id: teamId,
    discord_user_id: userId,
    updated_at: now
  };

  if (index >= 0) {
    ignores[index] = updated;
  } else {
    ignores.push(updated);
  }

  saveTeamIgnores(ignores);
  return updated;
}

module.exports = {
  addRosterMembership,
  applyRosterMembershipChanges,
  appendTransaction,
  appendStatePost,
  assignmentDiscordId,
  clearAllAssignmentsForMatch,
  clearAssignment,
  clearDailyReminderSent,
  clearReminderSent,
  completedMatchBrandingSnapshot,
  closeActiveRosterForTeam,
  closeRosterMembership,
  configureRosterMembershipMutationPolicy,
  flushDataStore,
  findMatchByReference,
  getAssignment,
  getAssignmentsForMatch,
  getActiveRosterForTeam,
  getActiveRosterMembership,
  getCaptainContactsForTeam,
  getCaptainIdsForTeam,
  getCaptainRoleForTeamUser,
  getPersonById,
  getResultForMatch,
  getCurrentSeasonTeam,
  getRescheduleRequestById,
  getTeamById,
  getTeamCaptainingMatch,
  getTrackedPost,
  getTrackedPosts,
  getWebhookCooldown,
  getSeasonTeam,
  hasDailyReminderBeenSent,
  hasReminderBeenSent,
  initDataStore,
  isDataStoreInitialized,
  loadData,
  loadRosterAccessData,
  loadRosterRequest,
  loadTeamRoleIds,
  loadMemberRingRoles,
  loadApplicationChannelIds,
  loadDataStoreDocuments,
  loadState,
  markDailyReminderSent,
  mutateState,
  normaliseId,
  queueDataStoreAfterCommit,
  queueDataStoreAuditEvent,
  recordReminderSent,
  refreshDataStoreDocuments,
  refreshAllDataStoreDocuments,
  runDataStoreUnitOfWork,
  savePeople,
  saveDataStoreDocuments,
  saveRosterMemberships,
  saveSeason,
  saveSeasonTeams,
  saveState,
  saveTeams,
  saveTeamIgnores,
  saveTransactions,
  setWebhookCooldown,
  upsertAssignment,
  upsertMatch,
  upsertRescheduleRequest,
  upsertResult,
  upsertSeasonTeam,
  upsertStatePost,
  upsertTeam,
  upsertTeamIgnore,
  updatePerson,
  updateSeasonTeam,
  updateRosterMembership,
  updateTeam,
  updateTransaction,
  updateMatch,
  validateAllDataStoreDocuments,
  validateDocument
};
