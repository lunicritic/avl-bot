const assert = require("assert/strict");
const { newTeamRolePosition, teamRoleOrderPlan } = require("../src/season-five-role-order");
const data = { season: { id: "s5" }, teams: [{ id: "old", discord_role_id: "100" }, { id: "new", discord_role_id: "200" },
  { id: "former", discord_role_id: "50" }], seasonTeams: [
  { season_id: "s5", team_id: "old", status: "active" }, { season_id: "s5", team_id: "new", status: "active" },
  { season_id: "s5", team_id: "former", status: "disbanded" }] };
const roles = new Map([["100", { id: "100", position: 30 }], ["200", { id: "200", position: 40 }],
  ["50", { id: "50", position: 35 }]]);
const divider = { position: 50 };
assert.equal(newTeamRolePosition(data, roles, divider), 29);
assert.deepEqual(teamRoleOrderPlan(data, roles, divider), [{ role: "100", position: 40 }, { role: "200", position: 30 }]);
for (const item of teamRoleOrderPlan(data, roles, divider)) roles.get(item.role).position = item.position;
assert.deepEqual(teamRoleOrderPlan(data, roles, divider), []);
assert.equal(roles.get("50").position, 35, "unrelated/former roles keep their position");
assert.equal(newTeamRolePosition({ ...data, seasonTeams: [] }, roles, divider), 49);
assert.deepEqual(teamRoleOrderPlan({ ...data, season: { id: "s4" } }, roles, divider), []);
roles.get("100").position = 51;
assert.throws(() => teamRoleOrderPlan(data, roles, divider), /below the Teams divider/);
console.log("Season V chronological team role ordering tests passed.");
