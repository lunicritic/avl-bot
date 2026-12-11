const assert = require("assert");

const {
  RESCHEDULE_CUTOFF_SECONDS,
  isRescheduleCutoffReached,
  rescheduleCutoffDate,
  rescheduleCutoffTimestamp
} = require("../src/scheduling-policy");

const matchStart = Date.parse("2026-08-15T10:00:00.000Z") / 1000;
const cutoff = matchStart - RESCHEDULE_CUTOFF_SECONDS;

assert.strictEqual(rescheduleCutoffTimestamp(matchStart), cutoff);
assert.strictEqual(
  rescheduleCutoffDate(matchStart).getTime(),
  cutoff * 1000
);
assert.strictEqual(
  isRescheduleCutoffReached(matchStart, new Date(cutoff * 1000 - 1)),
  false,
  "reschedules must remain open one millisecond before the one-hour cutoff"
);
assert.strictEqual(
  isRescheduleCutoffReached(matchStart, new Date(cutoff * 1000)),
  true,
  "reschedules must close exactly at the one-hour cutoff"
);
assert.strictEqual(
  isRescheduleCutoffReached(null, new Date(0)),
  true,
  "missing schedules must fail closed"
);
assert.throws(
  () => isRescheduleCutoffReached(matchStart, "not-a-date"),
  /valid current time/
);

console.log("Scheduling policy tests passed.");
