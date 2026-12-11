const { isPostgresBackendEnabled, query } = require("./database");
const { randomUUID } = require("crypto");

const MEMORY_JOBS = new Map();
const RUNNING_JOB_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_CLAIM_LIMIT = 10;
const MAX_CLAIM_LIMIT = 100;

function validMaxAttempts(value) {
  if (value === undefined || value === null) {
    return null;
  }

  if (!Number.isInteger(value) || value < 1) {
    throw new TypeError("Scheduled job maxAttempts must be a positive integer or null.");
  }

  return value;
}

function validDate(value, label) {
  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    throw new TypeError(`${label} must be a valid date.`);
  }

  return date;
}

function validClaimLimit(value) {
  if (!Number.isInteger(value)) {
    throw new TypeError("Scheduled job claim limit must be an integer.");
  }

  if (value < 1 || value > MAX_CLAIM_LIMIT) {
    throw new RangeError(
      `Scheduled job claim limit must be between 1 and ${MAX_CLAIM_LIMIT}.`
    );
  }

  return value;
}

function claimOptions(optionsOrNow, legacyLimit) {
  if (
    optionsOrNow === undefined ||
    optionsOrNow === null ||
    optionsOrNow instanceof Date ||
    typeof optionsOrNow === "string" ||
    typeof optionsOrNow === "number"
  ) {
    return {
      now: optionsOrNow ?? undefined,
      limit: validClaimLimit(legacyLimit ?? DEFAULT_CLAIM_LIMIT)
    };
  }

  if (typeof optionsOrNow !== "object" || Array.isArray(optionsOrNow)) {
    throw new TypeError("Scheduled job claim options must be an object.");
  }

  return {
    now: optionsOrNow.now,
    limit: validClaimLimit(optionsOrNow.limit ?? DEFAULT_CLAIM_LIMIT)
  };
}

function normaliseJob(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    type: row.job_type,
    dueAt: new Date(row.due_at),
    payload: row.payload || {},
    status: row.status,
    attempts: Number(row.attempts || 0),
    maxAttempts:
      row.max_attempts === null || row.max_attempts === undefined
        ? null
        : Number(row.max_attempts),
    claimToken: row.claim_token || null,
    lockedAt: row.locked_at ? new Date(row.locked_at) : null,
    completedAt: row.completed_at ? new Date(row.completed_at) : null,
    lastError: row.last_error || null
  };
}

function assertJob(job) {
  if (!job?.id || !job?.type) {
    throw new TypeError("A scheduled job requires id and type.");
  }

  const dueAt = validDate(job.dueAt, `Scheduled job ${job.id} due time`);
  const maxAttempts = validMaxAttempts(job.maxAttempts);

  return { ...job, dueAt, maxAttempts };
}

async function upsertScheduledJob(job) {
  const nextJob = assertJob(job);

  if (!isPostgresBackendEnabled()) {
    const existing = MEMORY_JOBS.get(nextJob.id);
    const dueChanged = existing?.dueAt?.getTime() !== nextJob.dueAt.getTime();
    const failedJobCanResume =
      existing?.status === "failed" &&
      (nextJob.maxAttempts === null || existing.attempts < nextJob.maxAttempts);
    const resetExecution = !existing || dueChanged || failedJobCanResume;
    const stored = {
      ...existing,
      id: nextJob.id,
      type: nextJob.type,
      dueAt: nextJob.dueAt,
      payload: nextJob.payload || {},
      status: resetExecution ? "pending" : existing.status,
      attempts: existing?.attempts || 0,
      maxAttempts: nextJob.maxAttempts,
      lockedAt: resetExecution ? null : existing.lockedAt,
      claimToken: resetExecution ? null : existing.claimToken,
      completedAt: resetExecution ? null : existing.completedAt,
      lastError: resetExecution ? null : existing.lastError
    };
    MEMORY_JOBS.set(stored.id, stored);
    return stored;
  }

  const result = await query(
    `
      INSERT INTO league_jobs (id, job_type, due_at, payload, max_attempts)
      VALUES ($1, $2, $3, $4::jsonb, $5)
      ON CONFLICT (id)
      DO UPDATE SET
        job_type = EXCLUDED.job_type,
        due_at = EXCLUDED.due_at,
        payload = EXCLUDED.payload,
        max_attempts = EXCLUDED.max_attempts,
        status = CASE
          WHEN league_jobs.due_at IS DISTINCT FROM EXCLUDED.due_at THEN 'pending'
          WHEN league_jobs.status = 'failed' AND (
            EXCLUDED.max_attempts IS NULL
            OR league_jobs.attempts < EXCLUDED.max_attempts
          ) THEN 'pending'
          ELSE league_jobs.status
        END,
        locked_at = CASE
          WHEN league_jobs.due_at IS DISTINCT FROM EXCLUDED.due_at THEN NULL
          WHEN league_jobs.status = 'failed' AND (
            EXCLUDED.max_attempts IS NULL
            OR league_jobs.attempts < EXCLUDED.max_attempts
          ) THEN NULL
          ELSE league_jobs.locked_at
        END,
        claim_token = CASE
          WHEN league_jobs.due_at IS DISTINCT FROM EXCLUDED.due_at THEN NULL
          WHEN league_jobs.status = 'failed' AND (
            EXCLUDED.max_attempts IS NULL
            OR league_jobs.attempts < EXCLUDED.max_attempts
          ) THEN NULL
          ELSE league_jobs.claim_token
        END,
        completed_at = CASE
          WHEN league_jobs.due_at IS DISTINCT FROM EXCLUDED.due_at THEN NULL
          WHEN league_jobs.status = 'failed' AND (
            EXCLUDED.max_attempts IS NULL
            OR league_jobs.attempts < EXCLUDED.max_attempts
          ) THEN NULL
          ELSE league_jobs.completed_at
        END,
        last_error = CASE
          WHEN league_jobs.due_at IS DISTINCT FROM EXCLUDED.due_at THEN NULL
          WHEN league_jobs.status = 'failed' AND (
            EXCLUDED.max_attempts IS NULL
            OR league_jobs.attempts < EXCLUDED.max_attempts
          ) THEN NULL
          ELSE league_jobs.last_error
        END,
        updated_at = now()
      RETURNING *
    `,
    [
      nextJob.id,
      nextJob.type,
      nextJob.dueAt.toISOString(),
      JSON.stringify(nextJob.payload || {}),
      nextJob.maxAttempts
    ]
  );

  return normaliseJob(result.rows[0]);
}

async function ensureScheduledJob(job) {
  const nextJob = assertJob(job);

  if (!isPostgresBackendEnabled()) {
    const existing = MEMORY_JOBS.get(nextJob.id);

    if (existing) {
      return { ...existing };
    }

    return upsertScheduledJob(nextJob);
  }

  const result = await query(
    `
      WITH inserted AS (
        INSERT INTO league_jobs (id, job_type, due_at, payload, max_attempts)
        VALUES ($1, $2, $3, $4::jsonb, $5)
        ON CONFLICT (id) DO NOTHING
        RETURNING *
      )
      SELECT * FROM inserted
      UNION ALL
      SELECT * FROM league_jobs WHERE id = $1
      LIMIT 1
    `,
    [
      nextJob.id,
      nextJob.type,
      nextJob.dueAt.toISOString(),
      JSON.stringify(nextJob.payload || {}),
      nextJob.maxAttempts
    ]
  );

  return normaliseJob(result.rows[0]);
}

async function claimDueJobs(type, optionsOrNow, legacyLimit) {
  if (typeof type !== "string" || !type.trim()) {
    throw new TypeError("Scheduled job claim type must be a non-empty string.");
  }

  const options = claimOptions(optionsOrNow, legacyLimit);
  const explicitClaimAt = options.now === undefined || options.now === null
    ? null
    : validDate(options.now, "Scheduled job claim time");
  const claimAt = explicitClaimAt || new Date();
  const claimToken = randomUUID();

  if (!isPostgresBackendEnabled()) {
    const staleBefore = claimAt.getTime() - RUNNING_JOB_TIMEOUT_MS;
    const claimed = [...MEMORY_JOBS.values()]
      .filter((job) =>
        job.type === type &&
        job.dueAt <= claimAt &&
        (job.status === "pending" ||
          (job.status === "running" && (job.lockedAt?.getTime() || 0) <= staleBefore))
      )
      .sort((left, right) => left.dueAt - right.dueAt)
      .slice(0, options.limit);

    for (const job of claimed) {
      job.status = "running";
      job.lockedAt = claimAt;
      job.claimToken = claimToken;
      job.attempts += 1;
    }

    return claimed.map((job) => ({ ...job }));
  }

  const result = await query(
    `
      WITH claim_clock AS (
        SELECT COALESCE($2::timestamptz, clock_timestamp()) AS claimed_at
      ),
      due AS (
        SELECT jobs.id, claim_clock.claimed_at
        FROM league_jobs AS jobs
        CROSS JOIN claim_clock
        WHERE jobs.job_type = $1
          AND jobs.due_at <= claim_clock.claimed_at
          AND (
            jobs.status = 'pending'
            OR (
              jobs.status = 'running'
              AND jobs.locked_at <= claim_clock.claimed_at - interval '5 minutes'
            )
        )
        ORDER BY jobs.due_at, jobs.id
        LIMIT $3
        FOR UPDATE OF jobs SKIP LOCKED
      )
      UPDATE league_jobs AS jobs
      SET status = 'running',
          attempts = jobs.attempts + 1,
          claim_token = $4,
          locked_at = due.claimed_at,
          last_error = NULL,
          updated_at = now()
      FROM due
      WHERE jobs.id = due.id
      RETURNING jobs.*
    `,
    [
      type,
      explicitClaimAt ? explicitClaimAt.toISOString() : null,
      options.limit,
      claimToken
    ]
  );

  return result.rows.map(normaliseJob);
}

async function completeJob(jobId, claimToken, completedAt) {
  const explicitCompletedAt = completedAt === undefined || completedAt === null
    ? null
    : validDate(completedAt, "Scheduled job completion time");

  if (!isPostgresBackendEnabled()) {
    const job = MEMORY_JOBS.get(jobId);

    if (!job) {
      return null;
    }

    if (job.status !== "running" || job.claimToken !== claimToken) {
      return null;
    }

    Object.assign(job, {
      status: "completed",
      completedAt: explicitCompletedAt || new Date(),
      lockedAt: null,
      claimToken: null,
      lastError: null
    });
    return { ...job };
  }

  const result = await query(
    `
      UPDATE league_jobs
      SET status = 'completed',
          completed_at = COALESCE($3::timestamptz, clock_timestamp()),
          locked_at = NULL,
          claim_token = NULL,
          last_error = NULL, updated_at = now()
      WHERE id = $1 AND status = 'running' AND claim_token = $2
      RETURNING *
    `,
    [jobId, claimToken, explicitCompletedAt?.toISOString() || null]
  );

  return normaliseJob(result.rows[0]);
}

async function retryJobAfter(jobId, claimToken, error, delayMs) {
  if (!Number.isFinite(delayMs) || delayMs < 0) {
    throw new TypeError("Scheduled job retry delay must be a non-negative number.");
  }

  const message = String(error?.message || error || "Unknown job error").slice(0, 4000);

  if (!isPostgresBackendEnabled()) {
    return retryJob(
      jobId,
      claimToken,
      error,
      new Date(Date.now() + delayMs)
    );
  }

  const result = await query(
    `
      UPDATE league_jobs
      SET status = CASE
            WHEN max_attempts IS NOT NULL AND attempts >= max_attempts THEN 'failed'
            ELSE 'pending'
          END,
          due_at = clock_timestamp() + ($3::double precision * interval '1 millisecond'),
          locked_at = NULL,
          claim_token = NULL,
          last_error = $4,
          updated_at = now()
      WHERE id = $1 AND status = 'running' AND claim_token = $2
      RETURNING *
    `,
    [jobId, claimToken, delayMs, message]
  );

  return normaliseJob(result.rows[0]);
}

async function retryJob(jobId, claimToken, error, dueAt) {
  const message = String(error?.message || error || "Unknown job error").slice(0, 4000);
  const nextDueAt = validDate(dueAt, "Scheduled job retry time");

  if (!isPostgresBackendEnabled()) {
    const job = MEMORY_JOBS.get(jobId);

    if (!job || ["completed", "cancelled"].includes(job.status)) {
      return null;
    }

    if (job.status !== "running" || job.claimToken !== claimToken) {
      return null;
    }

    Object.assign(job, {
      status:
        job.maxAttempts !== null && job.attempts >= job.maxAttempts
          ? "failed"
          : "pending",
      dueAt: nextDueAt,
      lockedAt: null,
      claimToken: null,
      lastError: message
    });
    return { ...job };
  }

  const result = await query(
    `
      UPDATE league_jobs
      SET status = CASE
            WHEN max_attempts IS NOT NULL AND attempts >= max_attempts THEN 'failed'
            ELSE 'pending'
          END,
          due_at = $3, locked_at = NULL,
          claim_token = NULL, last_error = $4, updated_at = now()
      WHERE id = $1 AND status = 'running' AND claim_token = $2
      RETURNING *
    `,
    [jobId, claimToken, nextDueAt.toISOString(), message]
  );

  return normaliseJob(result.rows[0]);
}

async function cancelJob(jobId) {
  if (!isPostgresBackendEnabled()) {
    const job = MEMORY_JOBS.get(jobId);

    if (!job || ["completed", "cancelled"].includes(job.status)) {
      return null;
    }

    job.status = "cancelled";
    job.lockedAt = null;
    job.claimToken = null;
    return { ...job };
  }

  const result = await query(
    `
      UPDATE league_jobs
      SET status = 'cancelled', locked_at = NULL, claim_token = NULL, updated_at = now()
      WHERE id = $1 AND status NOT IN ('completed', 'cancelled')
      RETURNING *
    `,
    [jobId]
  );

  return normaliseJob(result.rows[0]);
}

async function restoreCancelledJob(jobId) {
  if (!isPostgresBackendEnabled()) {
    const job = MEMORY_JOBS.get(jobId);

    if (!job || job.status !== "cancelled") {
      return job ? { ...job } : null;
    }

    Object.assign(job, {
      status: "pending",
      lockedAt: null,
      claimToken: null,
      completedAt: null,
      lastError: null
    });
    return { ...job };
  }

  const result = await query(
    `
      WITH restored AS (
        UPDATE league_jobs
        SET status = 'pending', locked_at = NULL, claim_token = NULL,
            completed_at = NULL, last_error = NULL, updated_at = now()
        WHERE id = $1 AND status = 'cancelled'
        RETURNING *
      )
      SELECT * FROM restored
      UNION ALL
      SELECT * FROM league_jobs WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM restored)
      LIMIT 1
    `,
    [jobId]
  );

  return normaliseJob(result.rows[0]);
}

function clearMemoryJobs() {
  MEMORY_JOBS.clear();
}

module.exports = {
  cancelJob,
  claimDueJobs,
  clearMemoryJobs,
  completeJob,
  ensureScheduledJob,
  restoreCancelledJob,
  retryJobAfter,
  retryJob,
  upsertScheduledJob
};
