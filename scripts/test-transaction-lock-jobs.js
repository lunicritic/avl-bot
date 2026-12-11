const assert = require("assert");

const {
  QUALIFIER_TRANSACTION_LOCK_JOB_TYPE,
  qualifierTransactionLockMessageContent,
  qualifierTransactionLockSchedule,
  transactionLockJobId
} = require("../src/transaction-lock-jobs");

const data = {
  season: { id: "s4" },
  teams: [
    { id: "clubred", name: "CLUBRED" },
    { id: "sampleclub", name: "Example United" },
    { id: "sampleblue", name: "Sampleblue" },
    { id: "dodgers", name: "Dodgers" }
  ],
  matches: [
    {
      id: "match-1",
      season_id: "s4",
      stage_type: "qualifiers",
      status: "scheduled",
      start_timestamp: Date.parse("2026-08-22T06:00:00.000Z") / 1000,
      team_a_id: "clubred",
      team_b_id: "sampleclub"
    },
    {
      id: "match-2",
      season_id: "s4",
      stage_type: "qualifiers",
      status: "scheduled",
      start_timestamp: Date.parse("2026-08-22T06:30:00.000Z") / 1000,
      team_a_id: "sampleblue",
      team_b_id: "dodgers"
    },
    {
      id: "playoff-match",
      season_id: "s4",
      stage_type: "playoffs",
      status: "scheduled",
      start_timestamp: Date.parse("2026-08-29T06:00:00.000Z") / 1000,
      team_a_id: "sampleblue",
      team_b_id: "clubred"
    },
    {
      id: "completed",
      season_id: "s4",
      stage_type: "qualifiers",
      status: "completed",
      start_timestamp: Date.parse("2026-08-21T06:00:00.000Z") / 1000,
      team_a_id: "clubred",
      team_b_id: "sampleblue"
    },
    {
      id: "unscheduled",
      season_id: "s4",
      stage_type: "qualifiers",
      status: "scheduled",
      start_timestamp: null,
      team_a_id: "clubred",
      team_b_id: "sampleblue"
    }
  ]
};

const jobs = qualifierTransactionLockSchedule(data);
assert.strictEqual(jobs.length, 3);
assert.strictEqual(jobs[0].id, transactionLockJobId("match-1"));
assert.strictEqual(jobs[0].type, QUALIFIER_TRANSACTION_LOCK_JOB_TYPE);
assert.strictEqual(jobs[0].dueAt.toISOString(), "2026-08-22T05:00:00.000Z");
assert.strictEqual(jobs[1].dueAt.toISOString(), "2026-08-22T05:30:00.000Z");
assert.strictEqual(jobs[2].id, transactionLockJobId("playoff-match"));
assert.strictEqual(jobs[2].dueAt.toISOString(), "2026-08-29T06:00:00.000Z");
assert.strictEqual(
  qualifierTransactionLockMessageContent(jobs[0].payload.team_names),
  "```\nTRANSACTIONS CLOSED FOR CLUBRED AND EXAMPLE UNITED\n```"
);
assert.strictEqual(
  qualifierTransactionLockMessageContent(jobs[1].payload.team_names),
  "```\nTRANSACTIONS CLOSED FOR SAMPLEBLUE AND DODGERS\n```"
);

console.log("Scheduled qualifier transaction closure tests passed.");
