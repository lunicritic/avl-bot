process.env.BORDER_ROLE_IDS = "fixture-teams,fixture-legacy,fixture-end,fixture-status,fixture-custom";
process.env.LEGACY_END_ROLE_ID = "fixture-end";
process.env.REACTION_ROLES_CHANNEL_ID = "fixture-reactions";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const config = require("../src/config");
config.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "avl-match-policy-"));
config.roles.council = "council";
const { mayScoreMatch, resultAuthorityFields, verifiedLegacyMain } = require("../src/match-authority");
const { matchScoreAuthority, saveResultBuilderSimulationEmbedTemplate, resultBuilderSimulationEditorRows } = require("../src/bot");
const { saveState, loadState } = require("../src/data");
const { stickyRoles, BORDER_ROLE_IDS } = require("../src/member-roles");
const { seasonFiveRoundReleaseError, S5_COMPETITION } = require("../src/season-five-competition");
const { reconcileSeasonDocument } = require("../src/season-lifecycle");

try {
  const mentions = require("../src/renderers").resultAllowedMentions(
    { teams: [{ id: "one", discord_role_id: "team-role" }] }, { team_a_id: "one" },
    { quote: "<@unrelated> <@&administrators>", wmvp_user_id: "player", staff: { main_referee: "ref" } });
  assert.deepEqual(mentions, { parse: [], users: ["player", "ref"], roles: ["team-role"] });
  const start = "2026-01-01T01:00:00.000Z";
  const close = "2026-01-01T01:00:01.000Z";
  const later = "2026-01-01T01:00:02.000Z";
  const match = { id: "match", completed_at: close };
  const actor = (id, roles = []) => ({ user: { id }, member: { roles }, memberPermissions: { has: () => true } });
  const data = { state: {}, assignments: [{ match_id: "match", role_type: "main_referee", discord_user_id: "ref" }] };
  const can = (source, record = null) => mayScoreMatch(matchScoreAuthority(source, data, match, record));
  assert(can(actor("ref")));
  assert(!can(actor("other", ["referee", "Event Manager"])));
  assert(can(actor("admin", ["council"])));
  const first = resultAuthorityFields("ref", null, "ref", false);
  first.staff = { main_referee: "credit-only" };
  assert(!can(actor("credit-only"), first));
  assert(can(actor("ref"), first));
  data.assignments[0].discord_user_id = "reassigned";
  assert(!can(actor("ref"), first));
  assert(can(actor("reassigned"), first));
  const corrected = { ...first, ...resultAuthorityFields("credit-only", first, "councillor", true, close) };
  assert(!can(actor("reassigned"), JSON.parse(JSON.stringify(corrected))));
  assert(can(actor("councillor", ["council"]), corrected));
  assert.deepEqual(resultAuthorityFields("credit-only", corrected, "other", true, later).council_edit_lock, corrected.council_edit_lock);
  const legacy = { staff: { main_referee: "ref" }, submitted_at: start, updated_at: close, last_edited_by_user_id: "ref" };
  const builder = { match_id: "match", completed_at: close, officials: { main_referee: "ref" } };
  const history = { state: { result_builders: [builder] } };
  assert.equal(verifiedLegacyMain(history, match, legacy, "ref"), "ref");
  assert.equal(verifiedLegacyMain(history, match, { ...legacy, updated_at: later }, "ref"), null);
  assert.equal(verifiedLegacyMain(history, match, { ...legacy, last_edited_by_user_id: "councillor" }, "ref"), null);
  assert.equal(verifiedLegacyMain({state:{}}, match, legacy, "ref"), null);
  const snap = { match_id: "match", published_at: "2025-12-31T23:00:00Z", assignment_snapshot: [{ role_type:"main_referee", discord_user_id:"ref" }] };
  assert.equal(verifiedLegacyMain({ state:{ posts:[snap] } }, match, {...legacy, updated_at:start}, "ref"), "ref");
  assert.equal(verifiedLegacyMain({ state:{ posts:[{...snap, updated_at:later}] } }, match, {...legacy, updated_at:start}, "ref"), null);

  saveState({ result_builder_embed_templates: { Score: { title:"Production" } }, result_builder_simulation: {} });
  const editor = { template_key: "Score", draft: { title:"Practice" }, changed_fields:["title"] };
  saveResultBuilderSimulationEmbedTemplate(editor);
  assert.equal(loadState().result_builder_embed_templates.Score.title, "Production");
  assert.equal(loadState().result_builder_simulation_templates.Score.title, "Practice");
  saveResultBuilderSimulationEmbedTemplate(editor, true);
  assert.equal(loadState().result_builder_embed_templates.Score.title, "Practice");
  const buttons = e => resultBuilderSimulationEditorRows(e).flatMap(row => row.toJSON().components.map(c=>c.label));
  assert(!buttons(editor).includes("Publish live"));
  assert(buttons({...editor, can_publish:true}).includes("Publish live"));
  const roles = new Map([
    [BORDER_ROLE_IDS[1],{position:8}], [BORDER_ROLE_IDS[2],{position:1}],
    ["renamed1",{id:"renamed1",name:"New title",position:5}], ["renamed2",{id:"renamed2",name:"New title 2",position:5}],
    ["cosmetic",{id:"cosmetic",name:"Cosmetic",position:4}]
  ]);
  const tracked = stickyRoles(roles,[{role_id:"renamed1"}],["renamed1","renamed2"]);
  assert(!tracked.has("renamed1") && !tracked.has("renamed2") && tracked.has("cosmetic"));
  const season = {id:"s5", qualifiers_rounds:3, status:"registration"};
  const field = {season,state:{}, seasonTeams: Array.from({length:6},(_,i)=>({season_id:"s5",team_id:String(i),playoff_seed:i+1,registration_status:"enrolled",status:"active"})),
    matches: [1,2,3,4].map(round=>({season_id:"s5",stage_type:"qualifiers",round_number:round,status:"completed"}))};
  // A populated S5 round must not cause the S4 bracket generator to invent the next fixtures.
  const { writeFileSync } = require("node:fs");
  writeFileSync(path.join(config.dataDir, "season.json"), JSON.stringify(season));
  const completedPlayoffs = [1, 2].map(i => ({
    id: "fixture-" + i, season_id: "s5", stage_type: "playoffs", round_number: 1,
    match_number: i, status: "completed", winner_team_id: "winner-" + i, loser_team_id: "loser-" + i
  }));
  writeFileSync(path.join(config.dataDir, "matches.json"), JSON.stringify(completedPlayoffs));
  assert.equal(require("../src/playoffs").syncPlayoffBracket(), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(config.dataDir, "matches.json"))), completedPlayoffs);
  const migration = reconcileSeasonDocument(field);
  for (const [k,v] of Object.entries(S5_COMPETITION)) assert.equal(migration.season[k],v);
  assert.equal(reconcileSeasonDocument({...field, season:migration.season}).changed,false);
  assert.equal(seasonFiveRoundReleaseError(field,"qualifiers",4,[]), null);
  assert(seasonFiveRoundReleaseError(field,"qualifiers",5,[]));
  assert.equal(seasonFiveRoundReleaseError(field,"playoffs",1,[{team_a_id:"2",team_b_id:"3"}]),null);
  assert(seasonFiveRoundReleaseError(field,"playoffs",1,[{team_a_id:"outside"}]));
  assert(seasonFiveRoundReleaseError({...field,matches:field.matches.slice(0,3)},"playoffs",1,[]));
  assert(seasonFiveRoundReleaseError({...field,seasonTeams:field.seasonTeams.slice(1)},"playoffs",1,[]));
  console.log("Match authority, historical edits, rehearsal publication, sticky exclusions and S5 four-round/top-six checks passed.");
} finally { fs.rmSync(config.dataDir, { recursive:true, force:true }); }
