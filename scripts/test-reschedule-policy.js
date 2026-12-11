const assert = require("assert");

const {
  SEASON_FOUR_GRAND_FINAL_DEADLINE_TIMESTAMP,
  followingThursdayRescheduleDeadline,
  isSeasonFourGrandFinalRescheduleException,
  rescheduleDeadlineForMatch
} = require("../src/reschedule-policy");
const { renderRoundFooter } = require("../src/renderers");

const weekendMatch = {
  season_id: "s5",
  stage_type: "qualifiers",
  round_number: 1,
  start_timestamp: Date.parse("2027-01-09T07:00:00.000Z") / 1000
};
const followingThursdayAtEleven = Date.parse("2027-01-14T13:00:00.000Z") / 1000;

assert.strictEqual(
  followingThursdayRescheduleDeadline(weekendMatch.start_timestamp),
  followingThursdayAtEleven,
  "new rounds must use Thursday 11 PM Brisbane time"
);
assert.strictEqual(rescheduleDeadlineForMatch(weekendMatch), followingThursdayAtEleven);

const legacyDeadline = Date.parse("2027-01-14T11:00:00.000Z") / 1000;
assert.strictEqual(
  rescheduleDeadlineForMatch({
    ...weekendMatch,
    reschedule_deadline_timestamp: legacyDeadline
  }),
  legacyDeadline,
  "existing round deadlines must not be broadened retroactively"
);

const seasonFourGrandFinal = {
  season_id: "s4",
  stage_type: "grand_finals",
  round_number: 1,
  start_timestamp: Date.parse("2026-09-19T07:00:00.000Z") / 1000,
  reschedule_deadline_timestamp: Date.parse("2026-09-24T11:00:00.000Z") / 1000
};

assert.strictEqual(isSeasonFourGrandFinalRescheduleException(seasonFourGrandFinal), true);
assert.strictEqual(
  rescheduleDeadlineForMatch(seasonFourGrandFinal),
  SEASON_FOUR_GRAND_FINAL_DEADLINE_TIMESTAMP,
  "Season IV Grand Finals must use the one-off 1 October deadline"
);
assert.strictEqual(
  isSeasonFourGrandFinalRescheduleException({ ...seasonFourGrandFinal, season_id: "s3" }),
  false
);
assert.strictEqual(
  isSeasonFourGrandFinalRescheduleException({ ...seasonFourGrandFinal, stage_type: "playoffs" }),
  false
);
assert.strictEqual(
  isSeasonFourGrandFinalRescheduleException({ ...seasonFourGrandFinal, round_number: 2 }),
  false,
  "the bracket reset must not inherit the one-off deadline"
);

const narrowFooter = renderRoundFooter({ season: { id: "s4" } }, seasonFourGrandFinal);
assert.ok(narrowFooter.includes("Grand Finals will be reschedulable up to <t:1790852400:F>."));
assert.ok(narrowFooter.includes("announced in <#10000314440013642>"));
assert.ok(!narrowFooter.includes("Round I matches"));

const broadFooter = renderRoundFooter({ season: { id: "s5" } }, weekendMatch);
assert.ok(
  broadFooter.includes(
    `Round I matches can be rescheduled up to <t:${followingThursdayAtEleven}:F>.`
  )
);
assert.ok(broadFooter.includes("announced in `#updates`"));
assert.ok(!broadFooter.includes("Live BO3 coinflip"));

console.log("Reschedule policy checks passed.");
