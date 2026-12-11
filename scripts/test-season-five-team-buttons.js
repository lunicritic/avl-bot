const assert = require("assert/strict");
const fs = require("fs");
const vm = require("vm");
const acorn = require("acorn");
const source = fs.readFileSync(require.resolve("../src/bot"), "utf8");
const names = new Set(["dispatchS5ApplicationButton", "reconcileS5TeamButtons"]);
const handlers = acorn.parse(source, { ecmaVersion: "latest" }).body.filter((node) =>
  node.type === "FunctionDeclaration" && names.has(node.id.name)).map((node) => source.slice(node.start, node.end));

async function main() {
  const team = { id: "t", name: "Elmwood" }, seasonTeam = { season_id: "s5", team_id: "t", status: "active", name_status: "yellow",
    registration_status: "temp", eligibility_message_id: "entry" };
  const data = { season: { id: "s5" }, teams: [team], seasonTeams: [seasonTeam] };
  let state = { s5_name_reviews: [] }, failEdit = false, edits = 0;
  const review = () => ({ id: "r", team_id: "t", name: "Elmwood", status: "pending", message_id: "review" });
  const messages = new Map(["review", "entry"].map((id) => [id, { components: [{ type: 1, components: [{ type: 2, disabled: false }] }],
    edit: async function (payload) { if (failEdit) throw new Error("Discord unavailable"); edits++; this.components = payload.components; } }]));
  const channel = { messages: { fetch: async (id) => messages.get(id) } };
  const context = vm.createContext({ console, S5_APPLICATION_PREFIX: "s5app:", config: { roles: { moderator: "red-mod" }, channels: { controlPanel: "control" } },
    loadData: () => data, loadState: () => state, saveState: (value) => { state = value; }, flushDataStore: async () => {},
    isCouncilOrAdmin: (interaction) => interaction.council, hasRole: (interaction, role) => interaction.roles.includes(role),
    userDisplayName: () => "Moderator", s5NameReviewMessage: async () => ({ components: [{ type: 1, components: [{ type: 2, disabled: true }] }] }),
    ensureEphemeralDeferred: async () => {}, getTeamById: () => team,
    updateSeasonTeam: (_season, _team, fields) => Object.assign(seasonTeam, fields),
    fetchTextChannelById: async () => channel, fetchBotChannel: async () => channel,
    syncS5ApplicationsWarning: async () => "", isUnknownDiscordResource: (error) => error.code === 10008
  });
  vm.runInContext(handlers.join("\n"), context);
  const interaction = (action, roles = []) => ({ customId: `s5app:${action}:r`, roles, user: { id: "mod" },
    message: messages.get("review"), replies: [], editReply: async function (value) { this.replies.push(value); } });
  for (const [action, status] of [["validate", "green"], ["deny", "red"]]) {
    state.s5_name_reviews = [review()];
    const input = interaction(action, ["red-mod"]);
    await context.dispatchS5ApplicationButton(input);
    assert.equal(seasonTeam.name_status, status);
  }
  state.s5_name_reviews = [review()];
  await context.dispatchS5ApplicationButton(interaction("validate"));
  assert.equal(state.s5_name_reviews[0].status, "pending", "unrelated roles cannot review");
  seasonTeam.status = "disbanded";
  messages.get("review").components = [{ type: 1, components: [{ type: 2, disabled: false }] }];
  failEdit = true;
  await assert.rejects(context.reconcileS5TeamButtons(), /Discord unavailable/);
  assert.equal(state.s5_name_reviews[0].status, "cancelled", "invalidate review before Discord edits");
  assert(!state.s5_name_reviews[0].buttons_disabled);
  failEdit = false;
  messages.get("review").components = [{ type: 1, components: [{ type: 2, disabled: false }] }];
  await context.reconcileS5TeamButtons();
  assert(messages.get("review").components[0].components[0].disabled);
  assert(messages.get("entry").components[0].components[0].disabled);
  const count = edits;
  await context.reconcileS5TeamButtons();
  assert.equal(edits, count, "successful cleanup is not edited again each poll");
  await context.dispatchS5ApplicationButton(interaction("validate", ["red-mod"]));
  assert.equal(seasonTeam.name_status, "red", "old review cannot modify disbanded team");
  state.s5_name_reviews = [review()]; // clicked before the cleanup worker
  await context.dispatchS5ApplicationButton(interaction("validate", ["red-mod"]));
  assert.equal(seasonTeam.name_status, "red");
  assert.equal(state.s5_name_reviews[0].status, "cancelled");
  console.log("Season V moderator review and durable disband-button cleanup tests passed.");
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
