const assert = require("assert");
const { buildResultPayloadFromInteraction } = require("../src/bot");

const match = { series_type: "BO3", team_a_id: "sampleblue", team_b_id: "democlub13" };
const existing = {
  sets: [
    { team_a_score: 26, team_b_score: 24 },
    { team_a_score: 15, team_b_score: 25 },
    { team_a_score: 25, team_b_score: 10 }
  ],
  quote: "Saved quote",
  staff: { main_referee: "123", side_referees: [] },
  wmvp_user_ids: ["456"],
  lmvp_user_ids: ["789"]
};
function interaction(values) {
  return {
    user: { id: "123" },
    options: {
      getString: (name) => values[name] ?? null,
      getUser: () => null,
      getMember: () => null
    }
  };
}
const snapshot = JSON.stringify(existing);
const edited = buildResultPayloadFromInteraction(match, interaction({ set_3: "17-25" }), existing);
assert.deepStrictEqual(edited.sets.slice(0, 2), existing.sets.slice(0, 2));
assert.deepStrictEqual(edited.sets[2], { team_a_score: 17, team_b_score: 25 });
assert.strictEqual(edited.winner_team_id, "democlub13");
assert.strictEqual(edited.team_b_sets, 2);
assert.strictEqual(edited.quote, existing.quote);
assert.deepStrictEqual(edited.staff, { ...existing.staff, recorder: null, streamer: null });
assert.strictEqual(JSON.stringify(existing), snapshot);
assert.deepStrictEqual(
  buildResultPayloadFromInteraction(match, interaction({ quote: "New quote" }), existing).sets,
  existing.sets
);
assert.throws(() => buildResultPayloadFromInteraction(match, interaction({ set_3: "17-25" })), /without gaps/);
assert.throws(() => buildResultPayloadFromInteraction(match, interaction({ set_3: "25-24" }), existing), /2 points/);
assert.throws(() => buildResultPayloadFromInteraction(match, interaction({ set_4: "25-17" }), existing), /BO3 cannot include Set 4/);
assert.throws(() => buildResultPayloadFromInteraction(
  match, interaction({ set_5: "25-17" }), { ...existing, sets: existing.sets.slice(0, 1) }
), /BO3 cannot include Set 5/);
assert.throws(() => buildResultPayloadFromInteraction(
  { ...match, series_type: "BO5" }, interaction({ set_3: "17-25" }),
  { ...existing, sets: [existing.sets[0], { team_a_score: 25, team_b_score: 15 }, existing.sets[2]] }
), /needs 3 set wins/);
assert.throws(() => buildResultPayloadFromInteraction(
  { ...match, series_type: "BO5" }, interaction({ set_3: "17-25" }),
  { ...existing, sets: existing.sets.slice(0, 1) }
), /without gaps/);
console.log("Result edits preserve omitted sets and validate the complete merged score.");
