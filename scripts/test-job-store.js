const assert = require("assert");

process.env.DATA_BACKEND = "json";

const {
  claimDueJobs,
  cancelJob,
  clearMemoryJobs,
  completeJob,
  ensureScheduledJob,
  restoreCancelledJob,
  retryJobAfter,
  retryJob,
  upsertScheduledJob
} = require("../src/job-store");

async function testExactDueBoundary() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T03:00:00.000Z");
  await upsertScheduledJob({
    id: "pickem-close:boundary",
    type: "pickem_close",
    dueAt,
    payload: { matchId: "match-boundary" }
  });

  assert.deepStrictEqual(
    await claimDueJobs("pickem_close", { now: new Date(dueAt.getTime() - 1) }),
    [],
    "a job must not run one millisecond before its due time"
  );

  const claimed = await claimDueJobs("pickem_close", { now: dueAt });
  assert.strictEqual(claimed.length, 1, "a job must be claimable exactly at its due time");
  assert.strictEqual(claimed[0].id, "pickem-close:boundary");
  assert.strictEqual(claimed[0].attempts, 1);
  assert.ok(claimed[0].claimToken);

  const completed = await completeJob(claimed[0].id, claimed[0].claimToken, dueAt);
  assert.strictEqual(completed.status, "completed");
  assert.strictEqual(completed.completedAt.getTime(), dueAt.getTime());
  assert.deepStrictEqual(
    await claimDueJobs("pickem_close", { now: new Date(dueAt.getTime() + 1) }),
    [],
    "a completed job must not be claimed again"
  );
}

async function testClaimTokenProtectionAndReclaim() {
  clearMemoryJobs();

  const firstClaimAt = new Date("2026-08-10T04:00:00.000Z");
  await upsertScheduledJob({
    id: "playoff-headers:lease",
    type: "playoff_headers",
    dueAt: firstClaimAt,
    payload: {}
  });

  const [firstClaim] = await claimDueJobs("playoff_headers", { now: firstClaimAt });
  assert.ok(firstClaim.claimToken);
  assert.strictEqual(
    await completeJob(firstClaim.id, "not-the-owner", firstClaimAt),
    null,
    "a worker must not complete another worker's claim"
  );
  assert.strictEqual(
    await retryJob(
      firstClaim.id,
      "not-the-owner",
      new Error("not owned"),
      new Date(firstClaimAt.getTime() + 1000)
    ),
    null,
    "a worker must not retry another worker's claim"
  );

  assert.deepStrictEqual(
    await claimDueJobs(
      "playoff_headers",
      { now: new Date(firstClaimAt.getTime() + 5 * 60 * 1000 - 1) }
    ),
    [],
    "a live lease must not be reclaimed before five minutes"
  );

  const [reclaimed] = await claimDueJobs(
    "playoff_headers",
    { now: new Date(firstClaimAt.getTime() + 5 * 60 * 1000) }
  );
  assert.ok(reclaimed, "a stale lease must be reclaimable at the timeout boundary");
  assert.notStrictEqual(reclaimed.claimToken, firstClaim.claimToken);
  assert.strictEqual(reclaimed.attempts, 2);
  assert.strictEqual(
    await completeJob(firstClaim.id, firstClaim.claimToken),
    null,
    "the superseded claim token must stay invalid after reclaim"
  );

  const completed = await completeJob(reclaimed.id, reclaimed.claimToken);
  assert.strictEqual(completed.status, "completed");
}

async function testRetryAtExactBoundary() {
  clearMemoryJobs();

  const firstDueAt = new Date("2026-08-10T05:00:00.000Z");
  const retryDueAt = new Date("2026-08-10T05:00:30.000Z");
  await upsertScheduledJob({
    id: "result-publish:retry",
    type: "result_publish",
    dueAt: firstDueAt,
    payload: { matchId: "match-retry" }
  });

  const [firstClaim] = await claimDueJobs("result_publish", { now: firstDueAt });
  const retried = await retryJob(
    firstClaim.id,
    firstClaim.claimToken,
    new Error("temporary Discord failure"),
    retryDueAt
  );

  assert.strictEqual(retried.status, "pending");
  assert.strictEqual(retried.attempts, 1);
  assert.strictEqual(retried.lastError, "temporary Discord failure");
  assert.strictEqual(retried.dueAt.getTime(), retryDueAt.getTime());
  assert.strictEqual(retried.claimToken, null);
  assert.strictEqual(retried.lockedAt, null);

  assert.deepStrictEqual(
    await claimDueJobs("result_publish", {
      now: new Date(retryDueAt.getTime() - 1)
    }),
    [],
    "a retried job must wait for its new due time"
  );

  const [secondClaim] = await claimDueJobs("result_publish", { now: retryDueAt });
  assert.ok(secondClaim, "a retried job must be claimable exactly at its new due time");
  assert.strictEqual(secondClaim.attempts, 2);
  assert.notStrictEqual(secondClaim.claimToken, firstClaim.claimToken);
}

async function testClaimAndRetryValidation() {
  clearMemoryJobs();

  await assert.rejects(
    claimDueJobs("pickem_close", { now: "not-a-date" }),
    /claim time must be a valid date/
  );
  await assert.rejects(
    claimDueJobs("pickem_close", { limit: 0 }),
    /claim limit must be between 1 and 100/
  );
  await assert.rejects(
    claimDueJobs("pickem_close", { limit: 101 }),
    /claim limit must be between 1 and 100/
  );
  await assert.rejects(
    claimDueJobs("pickem_close", { limit: 1.5 }),
    /claim limit must be an integer/
  );
  await assert.rejects(
    upsertScheduledJob({
      id: "pickem-close:invalid-max-attempts",
      type: "pickem_close",
      dueAt: new Date(),
      maxAttempts: 0
    }),
    /maxAttempts must be a positive integer or null/
  );
  await assert.rejects(
    upsertScheduledJob({
      id: "pickem-close:fractional-max-attempts",
      type: "pickem_close",
      dueAt: new Date(),
      maxAttempts: 1.5
    }),
    /maxAttempts must be a positive integer or null/
  );

  const dueAt = new Date("2026-08-10T07:00:00.000Z");
  await upsertScheduledJob({
    id: "pickem-close:invalid-retry",
    type: "pickem_close",
    dueAt,
    payload: {}
  });
  const [claimed] = await claimDueJobs("pickem_close", { now: dueAt, limit: 1 });

  await assert.rejects(
    retryJob(claimed.id, claimed.claimToken, new Error("temporary"), "not-a-date"),
    /retry time must be a valid date/
  );
  await assert.rejects(
    retryJobAfter(claimed.id, claimed.claimToken, new Error("temporary"), -1),
    /retry delay must be a non-negative number/
  );
  const completed = await completeJob(claimed.id, claimed.claimToken, dueAt);
  assert.strictEqual(completed.status, "completed");
}

async function testRetryDelayUsesRetryTime() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T08:00:00.000Z");
  await upsertScheduledJob({
    id: "application-delete:delayed-retry",
    type: "application_delete",
    dueAt,
    payload: {}
  });
  const [claimed] = await claimDueJobs("application_delete", { now: dueAt });
  const originalDateNow = Date.now;

  try {
    Date.now = () => dueAt.getTime() + 90_000;
    const retried = await retryJobAfter(
      claimed.id,
      claimed.claimToken,
      new Error("temporary Discord failure"),
      30_000
    );

    assert.strictEqual(
      retried.dueAt.getTime(),
      dueAt.getTime() + 120_000,
      "retry delay must start when the retry is recorded, not when the job was claimed"
    );
  } finally {
    Date.now = originalDateNow;
  }
}

async function testEnsureDoesNotOverrideRetryOrClaim() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T08:30:00.000Z");
  const definition = {
    id: "transaction-log:ensure",
    type: "transaction_log",
    dueAt,
    payload: { transactionId: "transaction" }
  };
  await ensureScheduledJob(definition);
  const [claimed] = await claimDueJobs("transaction_log", { now: dueAt });
  const retryAt = new Date(dueAt.getTime() + 30_000);
  await retryJob(
    claimed.id,
    claimed.claimToken,
    new Error("temporary"),
    retryAt
  );
  const ensured = await ensureScheduledJob(definition);
  assert.strictEqual(ensured.status, "pending");
  assert.strictEqual(
    ensured.dueAt.getTime(),
    retryAt.getTime(),
    "reconciliation must preserve a job's retry delay"
  );
  assert.deepStrictEqual(
    await claimDueJobs("transaction_log", {
      now: new Date(retryAt.getTime() - 1)
    }),
    []
  );
}

async function testDurableTransactionOpeningIsIdempotent() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T08:38:00.000Z");
  const definition = {
    id: "transactions.open:s4:qualifiers:2",
    type: "transactions.open",
    dueAt,
    payload: {
      stage_type: "qualifiers",
      round_number: 2,
      scheduled_open_at: dueAt.toISOString()
    }
  };
  const scheduled = await ensureScheduledJob(definition);

  assert.strictEqual(scheduled.status, "pending");
  assert.deepStrictEqual(
    await claimDueJobs("transactions.open", { now: new Date(dueAt.getTime() - 1) }),
    [],
    "the delayed transaction opening must not run before the eight-minute due time"
  );

  const [claimed] = await claimDueJobs("transactions.open", { now: dueAt });
  await completeJob(claimed.id, claimed.claimToken, dueAt);
  const afterRestartReconciliation = await ensureScheduledJob(definition);

  assert.strictEqual(afterRestartReconciliation.status, "completed");
  assert.deepStrictEqual(
    await claimDueJobs("transactions.open", { now: new Date(dueAt.getTime() + 60_000) }),
    [],
    "restart or duplicate commencement must not recreate a completed opening event"
  );
}

async function testCancellationDoesNotRewriteCompletedJobs() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T08:40:00.000Z");
  await upsertScheduledJob({
    id: "legacy-round-publication:completed",
    type: "round.publication",
    dueAt,
    payload: {}
  });
  const [claimed] = await claimDueJobs("round.publication", { now: dueAt });
  await completeJob(claimed.id, claimed.claimToken, dueAt);

  assert.strictEqual(
    await cancelJob(claimed.id),
    null,
    "retiring obsolete jobs must preserve completed historical job records"
  );
}

async function testCancelledJobCanBeRestoredWithoutRewritingActiveJobs() {
  clearMemoryJobs();

  const dueAt = new Date("2026-08-10T08:45:00.000Z");
  const definition = {
    id: "pickem-close:restore",
    type: "pickem_close",
    dueAt,
    payload: { matchId: "match-restore" }
  };
  await ensureScheduledJob(definition);
  await cancelJob(definition.id);

  const restored = await restoreCancelledJob(definition.id);
  assert.strictEqual(restored.status, "pending");
  assert.strictEqual(restored.dueAt.getTime(), dueAt.getTime());
  assert.deepStrictEqual(restored.payload, definition.payload);

  const [claimed] = await claimDueJobs("pickem_close", { now: dueAt });
  assert.strictEqual(claimed.id, definition.id);
  assert.strictEqual(
    (await restoreCancelledJob(definition.id)).status,
    "running",
    "restoration must not steal or rewrite an active claim"
  );
}

async function testCriticalJobsRetryWithoutDefaultLimit() {
  clearMemoryJobs();

  let dueAt = new Date("2026-08-10T09:00:00.000Z");
  const scheduled = await upsertScheduledJob({
    id: "pickem-close:critical",
    type: "pickem_close",
    dueAt,
    payload: {}
  });

  assert.strictEqual(scheduled.maxAttempts, null);

  let retried = null;

  for (let attempt = 1; attempt <= 12; attempt += 1) {
    const [claimed] = await claimDueJobs("pickem_close", { now: dueAt });
    assert.ok(claimed, `attempt ${attempt} must be claimable`);
    dueAt = new Date(dueAt.getTime() + 30_000);
    retried = await retryJob(
      claimed.id,
      claimed.claimToken,
      new Error("temporary Discord outage"),
      dueAt
    );
    assert.strictEqual(retried.status, "pending");
  }

  assert.strictEqual(retried.attempts, 12);
  assert.strictEqual(retried.maxAttempts, null);
  assert.ok(
    (await claimDueJobs("pickem_close", { now: dueAt }))[0],
    "a critical job must remain claimable beyond ten failed attempts"
  );
}

async function testOptionalFailureLimitDeadLettersAndCanBeRaised() {
  clearMemoryJobs();

  let dueAt = new Date("2026-08-10T10:00:00.000Z");
  await upsertScheduledJob({
    id: "maintenance:poison",
    type: "transaction_expire",
    dueAt,
    payload: {},
    maxAttempts: 3
  });

  let retried = null;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const [claimed] = await claimDueJobs("transaction_expire", { now: dueAt });
    assert.ok(claimed, `attempt ${attempt} must be claimable`);
    dueAt = new Date(dueAt.getTime() + 30_000);
    retried = await retryJob(
      claimed.id,
      claimed.claimToken,
      new Error("permanent Discord permission failure"),
      dueAt
    );
  }

  assert.strictEqual(retried.status, "failed");
  assert.strictEqual(retried.attempts, 3);
  assert.strictEqual(retried.maxAttempts, 3);
  assert.deepStrictEqual(
    await claimDueJobs("transaction_expire", {
      now: new Date(dueAt.getTime() + 60_000)
    }),
    [],
    "a dead-lettered job must not monopolize later claims"
  );

  await upsertScheduledJob({
    id: "maintenance:healthy",
    type: "transaction_expire",
    dueAt,
    payload: {},
    maxAttempts: 3
  });
  const [healthy] = await claimDueJobs("transaction_expire", { now: dueAt });
  assert.strictEqual(
    healthy.id,
    "maintenance:healthy",
    "later jobs must remain claimable after a poison job is dead-lettered"
  );

  const resumed = await upsertScheduledJob({
    id: "maintenance:poison",
    type: "transaction_expire",
    dueAt,
    payload: {},
    maxAttempts: 4
  });
  assert.strictEqual(resumed.status, "pending");
  assert.strictEqual(resumed.maxAttempts, 4);

  const claimedAgain = (await claimDueJobs("transaction_expire", {
    now: dueAt,
    limit: 2
  })).find((job) => job.id === "maintenance:poison");
  assert.ok(claimedAgain, "raising an attempt cap must resume a failed job");

  dueAt = new Date(dueAt.getTime() + 30_000);
  const failedAgain = await retryJob(
    claimedAgain.id,
    claimedAgain.claimToken,
    new Error("still failing"),
    dueAt
  );
  assert.strictEqual(failedAgain.status, "failed");
  assert.strictEqual(failedAgain.attempts, 4);

  const unlimited = await upsertScheduledJob({
    id: "maintenance:poison",
    type: "transaction_expire",
    dueAt,
    payload: {}
  });
  assert.strictEqual(unlimited.status, "pending");
  assert.strictEqual(unlimited.maxAttempts, null);
}

async function main() {
  try {
    await testExactDueBoundary();
    await testClaimTokenProtectionAndReclaim();
    await testRetryAtExactBoundary();
    await testClaimAndRetryValidation();
    await testRetryDelayUsesRetryTime();
    await testEnsureDoesNotOverrideRetryOrClaim();
    await testDurableTransactionOpeningIsIdempotent();
    await testCancellationDoesNotRewriteCompletedJobs();
    await testCancelledJobCanBeRestoredWithoutRewritingActiveJobs();
    await testCriticalJobsRetryWithoutDefaultLimit();
    await testOptionalFailureLimitDeadLettersAndCanBeRaised();
    console.log("Job store tests passed.");
  } finally {
    clearMemoryJobs();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
