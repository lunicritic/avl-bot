const { logger: console } = require('./safe-logger');
const { Pool } = require("pg");

let pool = null;
let runtimeLockClient = null;
let runtimeLockName = null;
let runtimeLockListeners = null;
let databaseShutdown = false;
let poolClosing = false;

function guardCheckedOutClient(client) {
  let clientError = null;
  const onError = (error) => {
    clientError ||= error;
  };

  client.on("error", onError);

  return {
    detach() {
      client.off("error", onError);
    },
    get error() {
      return clientError;
    }
  };
}

function detachRuntimeLockListeners(client) {
  if (!runtimeLockListeners || runtimeLockListeners.client !== client) {
    return;
  }

  client.off("error", runtimeLockListeners.onError);
  client.off("end", runtimeLockListeners.onEnd);
  clearInterval(runtimeLockListeners.heartbeatTimer);
  runtimeLockListeners = null;
}

function loseRuntimeLock(client, error) {
  if (runtimeLockClient !== client) {
    return;
  }

  detachRuntimeLockListeners(client);
  runtimeLockClient = null;
  runtimeLockName = null;

  try {
    client.release(true);
  } catch {
    // The broken client may already have been removed from the pool.
  }

  const fatalError = new Error(
    "The PostgreSQL session holding the AVL runtime lock was lost."
  );
  fatalError.cause = error;

  process.nextTick(() => {
    throw fatalError;
  });
}

function attachRuntimeLockListeners(client) {
  const onError = (error) => loseRuntimeLock(client, error);
  const onEnd = () => loseRuntimeLock(
    client,
    new Error("PostgreSQL ended the runtime-lock session.")
  );

  const listeners = {
    client,
    heartbeatInFlight: false,
    heartbeatTimer: null,
    onEnd,
    onError
  };
  const heartbeatMs = timeoutFromEnv("POSTGRES_LOCK_HEARTBEAT_MS", 10000);

  listeners.heartbeatTimer = setInterval(async () => {
    if (listeners.heartbeatInFlight || runtimeLockClient !== client) {
      return;
    }

    listeners.heartbeatInFlight = true;

    try {
      await client.query("SELECT 1");
    } catch (error) {
      loseRuntimeLock(client, error);
    } finally {
      listeners.heartbeatInFlight = false;
    }
  }, heartbeatMs);
  listeners.heartbeatTimer.unref?.();

  runtimeLockListeners = listeners;
  client.once("error", onError);
  client.once("end", onEnd);
}

function getDatabaseUrl() {
  return process.env.DATABASE_URL || null;
}

function isPostgresBackendEnabled() {
  return String(process.env.DATA_BACKEND || "").toLowerCase() === "postgres";
}

function timeoutFromEnv(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function getPool() {
  if (databaseShutdown || poolClosing) {
    throw new Error("PostgreSQL access is closed for bot shutdown.");
  }

  if (!pool) {
    const connectionString = getDatabaseUrl();

    if (!connectionString) {
      throw new Error("DATABASE_URL is required when DATA_BACKEND=postgres.");
    }

    const queryTimeout = timeoutFromEnv("POSTGRES_QUERY_TIMEOUT_MS", 15000);
    pool = new Pool({
      connectionString,
      keepAlive: true,
      keepAliveInitialDelayMillis: timeoutFromEnv(
        "POSTGRES_KEEPALIVE_DELAY_MS",
        10000
      ),
      connectionTimeoutMillis: timeoutFromEnv(
        "POSTGRES_CONNECT_TIMEOUT_MS",
        10000
      ),
      query_timeout: queryTimeout,
      statement_timeout: queryTimeout
    });
    pool.on("error", (error) => {
      console.error("An idle PostgreSQL pool connection failed.");
      console.error(error);
    });
  }

  return pool;
}

async function query(text, params = []) {
  return getPool().query(text, params);
}

async function closePool(options = {}) {
  let releaseError = null;
  let poolError = null;
  const permanent = options.permanent === true;
  poolClosing = true;
  databaseShutdown ||= permanent;

  try {
    try {
      await releaseRuntimeLock();
    } catch (error) {
      releaseError = error;
    }

    if (pool) {
      const currentPool = pool;
      pool = null;

      try {
        await currentPool.end();
      } catch (error) {
        poolError = error;
      }
    }
  } finally {
    poolClosing = false;
  }

  if (releaseError) {
    console.error("Failed to explicitly release the PostgreSQL runtime lock; the closed session released it.");
    console.error(releaseError);
  }

  if (poolError) {
    throw poolError;
  }
}

async function acquireRuntimeLock(name = "avl-bot-runtime") {
  if (!isPostgresBackendEnabled()) {
    return true;
  }

  if (runtimeLockClient) {
    return runtimeLockName === name;
  }

  const client = await getPool().connect();
  const clientGuard = guardCheckedOutClient(client);
  let clientGuardAttached = true;
  const releaseClient = (destroy = false) => {
    try {
      client.release(destroy || Boolean(clientGuard.error));
    } finally {
      clientGuard.detach();
      clientGuardAttached = false;
    }
  };

  try {
    const result = await client.query(
      "SELECT pg_try_advisory_lock(hashtext($1)) AS acquired",
      [name]
    );

    if (clientGuard.error) {
      throw clientGuard.error;
    }

    if (!result.rows[0]?.acquired) {
      releaseClient();
      return false;
    }

    runtimeLockClient = client;
    runtimeLockName = name;
    attachRuntimeLockListeners(client);
    clientGuard.detach();
    clientGuardAttached = false;
    return true;
  } catch (error) {
    if (runtimeLockClient === client) {
      detachRuntimeLockListeners(client);
      runtimeLockClient = null;
      runtimeLockName = null;
    }

    if (clientGuardAttached) {
      releaseClient(true);
    }

    throw error;
  }
}

async function releaseRuntimeLock() {
  if (!runtimeLockClient) {
    return;
  }

  const client = runtimeLockClient;
  const name = runtimeLockName;
  const clientGuard = guardCheckedOutClient(client);
  let destroyed = false;
  detachRuntimeLockListeners(client);
  runtimeLockClient = null;
  runtimeLockName = null;

  try {
    await client.query("SELECT pg_advisory_unlock(hashtext($1))", [name]);

    if (clientGuard.error) {
      throw clientGuard.error;
    }
  } catch (error) {
    destroyed = true;
    throw error;
  } finally {
    try {
      client.release(destroyed || Boolean(clientGuard.error));
    } finally {
      clientGuard.detach();
    }
  }
}

async function ensureSchema() {
  await query(`
    CREATE OR REPLACE FUNCTION league_document_is_valid(
      document_name TEXT,
      document_data JSONB
    )
    RETURNS BOOLEAN
    LANGUAGE plpgsql
    IMMUTABLE
    AS $$
    BEGIN
      IF document_name IN ('season', 'state') THEN
        RETURN jsonb_typeof(document_data) = 'object';
      END IF;

      IF jsonb_typeof(document_data) <> 'array' THEN
        RETURN FALSE;
      END IF;

      IF document_name = 'transactions' THEN
        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE jsonb_typeof(item) <> 'object'
            OR COALESCE(item->>'id', '') = ''
            OR COALESCE(item->>'season_id', '') = ''
            OR COALESCE(item->>'type', '') = ''
            OR COALESCE(item->>'status', '') = ''
            OR NOT (
              COALESCE(item->>'from_team_id', '') <> ''
              OR COALESCE(item->>'to_team_id', '') <> ''
              OR COALESCE(item->>'team_id', '') <> ''
            )
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          GROUP BY item->>'id'
          HAVING COUNT(*) > 1
        ) THEN
          RETURN FALSE;
        END IF;
      END IF;

      IF document_name = 'people' THEN
        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE jsonb_typeof(item) <> 'object'
            OR COALESCE(item->>'id', '') = ''
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          GROUP BY item->>'id'
          HAVING COUNT(*) > 1
        ) OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE COALESCE(item->>'discord_id', '') <> ''
          GROUP BY item->>'discord_id'
          HAVING COUNT(*) > 1
        ) THEN
          RETURN FALSE;
        END IF;
      END IF;

      IF document_name = 'roster_memberships' THEN
        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE jsonb_typeof(item) <> 'object'
            OR COALESCE(item->>'id', '') = ''
            OR COALESCE(item->>'season_id', '') = ''
            OR COALESCE(item->>'team_id', '') = ''
            OR COALESCE(item->>'person_id', '') = ''
            OR COALESCE(item->>'status', '') = ''
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          GROUP BY item->>'id'
          HAVING COUNT(*) > 1
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
          GROUP BY item->>'season_id', item->>'person_id'
          HAVING COUNT(*) > 1
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
            AND item->'roster_slot' IS NOT NULL
            AND jsonb_typeof(item->'roster_slot') <> 'null'
            AND NOT CASE
              WHEN COALESCE(item->>'roster_slot', '') ~ '^[0-9]+$'
              THEN (item->>'roster_slot')::INTEGER BETWEEN 1 AND 13
              ELSE FALSE
            END
        ) OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
            AND item->>'role' = 'captain'
            AND COALESCE(item->>'roster_slot', '') <> '1'
        ) OR EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
            AND item->>'role' = 'vice_captain'
            AND COALESCE(item->>'roster_slot', '') <> '2'
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
          GROUP BY item->>'season_id', item->>'team_id'
          HAVING COUNT(*) > 13
        ) THEN
          RETURN FALSE;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM jsonb_array_elements(document_data) AS item
          WHERE item->>'status' = 'active'
            AND item->'roster_slot' IS NOT NULL
            AND jsonb_typeof(item->'roster_slot') <> 'null'
          GROUP BY
            item->>'season_id',
            item->>'team_id',
            item->>'roster_slot'
          HAVING COUNT(*) > 1
        ) THEN
          RETURN FALSE;
        END IF;
      END IF;

      RETURN TRUE;
    END
    $$;

    CREATE TABLE IF NOT EXISTS league_documents (
      name TEXT PRIMARY KEY,
      data JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT league_documents_known_shape CHECK (
        (name IN ('season', 'state') AND jsonb_typeof(data) = 'object')
        OR
        (name NOT IN ('season', 'state') AND jsonb_typeof(data) = 'array')
      )
    );

    CREATE TABLE IF NOT EXISTS brick_colors (
      brick_color INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      red SMALLINT NOT NULL CHECK (red BETWEEN 0 AND 255),
      green SMALLINT NOT NULL CHECK (green BETWEEN 0 AND 255),
      blue SMALLINT NOT NULL CHECK (blue BETWEEN 0 AND 255),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE UNIQUE INDEX IF NOT EXISTS brick_colors_name_lower_idx
      ON brick_colors (lower(name));

    CREATE TABLE IF NOT EXISTS league_jobs (
      id TEXT PRIMARY KEY,
      job_type TEXT NOT NULL,
      due_at TIMESTAMPTZ NOT NULL,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'running', 'completed', 'cancelled', 'failed')),
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER,
      claim_token TEXT,
      locked_at TIMESTAMPTZ,
      completed_at TIMESTAMPTZ,
      last_error TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    CREATE INDEX IF NOT EXISTS league_jobs_due_idx
      ON league_jobs (job_type, status, due_at);

    ALTER TABLE league_jobs
      ADD COLUMN IF NOT EXISTS claim_token TEXT;

    ALTER TABLE league_jobs
      ADD COLUMN IF NOT EXISTS max_attempts INTEGER;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_jobs_max_attempts_check'
          AND conrelid = 'league_jobs'::regclass
      ) THEN
        ALTER TABLE league_jobs
          ADD CONSTRAINT league_jobs_max_attempts_check
          CHECK (max_attempts IS NULL OR max_attempts > 0) NOT VALID;
      END IF;

      ALTER TABLE league_jobs
        VALIDATE CONSTRAINT league_jobs_max_attempts_check;
    END
    $$;

    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_jobs_status_check'
          AND conrelid = 'league_jobs'::regclass
          AND pg_get_constraintdef(oid) NOT LIKE '%failed%'
      ) THEN
        ALTER TABLE league_jobs DROP CONSTRAINT league_jobs_status_check;
      END IF;

      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_jobs_status_check'
          AND conrelid = 'league_jobs'::regclass
      ) THEN
        ALTER TABLE league_jobs
          ADD CONSTRAINT league_jobs_status_check
          CHECK (status IN ('pending', 'running', 'completed', 'cancelled', 'failed'));
      END IF;
    END
    $$;

    CREATE TABLE IF NOT EXISTS league_command_usage (
      discord_event_id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      command_name TEXT NOT NULL,
      user_id TEXT NOT NULL,
      guild_id TEXT,
      channel_id TEXT,
      sent_at TIMESTAMPTZ NOT NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS league_command_usage_user_time
      ON league_command_usage (user_id, sent_at);
    CREATE TABLE IF NOT EXISTS league_command_counts (
      user_id TEXT NOT NULL,
      command_name TEXT NOT NULL,
      usage_count BIGINT NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, command_name)
    );
    CREATE TABLE IF NOT EXISTS league_format_reviews (
      channel_id TEXT NOT NULL,
      format_id TEXT NOT NULL,
      message_id TEXT,
      revision TEXT,
      validated_by TEXT,
      validated_at TIMESTAMPTZ,
      PRIMARY KEY (channel_id, format_id)
    );

    CREATE TABLE IF NOT EXISTS league_audit_log (
      id BIGSERIAL PRIMARY KEY,
      event_type TEXT NOT NULL,
      actor_id TEXT,
      payload JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_documents_known_shape'
          AND conrelid = 'league_documents'::regclass
      ) THEN
        ALTER TABLE league_documents
          ADD CONSTRAINT league_documents_known_shape CHECK (
            (name IN ('season', 'state') AND jsonb_typeof(data) = 'object')
            OR
            (name NOT IN ('season', 'state') AND jsonb_typeof(data) = 'array')
          ) NOT VALID;
        ALTER TABLE league_documents
          VALIDATE CONSTRAINT league_documents_known_shape;
      END IF;
    END
    $$;

    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_documents_valid_v3'
          AND conrelid = 'league_documents'::regclass
      ) THEN
        ALTER TABLE league_documents
          ADD CONSTRAINT league_documents_valid_v3
          CHECK (league_document_is_valid(name, data)) NOT VALID;
      END IF;

      ALTER TABLE league_documents
        VALIDATE CONSTRAINT league_documents_valid_v3;

      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'league_documents_valid_v2'
          AND conrelid = 'league_documents'::regclass
      ) THEN
        ALTER TABLE league_documents
          DROP CONSTRAINT league_documents_valid_v2;
      END IF;
    END
    $$;
  `);
}

async function readDocuments(names) {
  const result = await query(
    "SELECT name, data FROM league_documents WHERE name = ANY($1::text[])",
    [names]
  );

  return new Map(result.rows.map((row) => [row.name, row.data]));
}

async function upsertDocument(name, data) {
  await query(
    `
      INSERT INTO league_documents (name, data, updated_at)
      VALUES ($1, $2::jsonb, now())
      ON CONFLICT (name)
      DO UPDATE SET data = EXCLUDED.data, updated_at = now()
    `,
    [name, JSON.stringify(data)]
  );
}

async function upsertDocumentsWithAudit(documents, auditEvents = []) {
  const client = await getPool().connect();
  const clientGuard = guardCheckedOutClient(client);
  let destroyClient = false;

  try {
    await client.query("BEGIN");

    for (const [name, data] of documents) {
      await client.query(
        `
          INSERT INTO league_documents (name, data, updated_at)
          VALUES ($1, $2::jsonb, now())
          ON CONFLICT (name)
          DO UPDATE SET data = EXCLUDED.data, updated_at = now()
        `,
        [name, JSON.stringify(data)]
      );
    }

    for (const event of auditEvents) {
      await client.query(
        `
          INSERT INTO league_audit_log (event_type, actor_id, payload)
          VALUES ($1, $2, $3::jsonb)
        `,
        [
          event.eventType,
          event.actorId || null,
          JSON.stringify(event.payload || {})
        ]
      );
    }

    await client.query("COMMIT");

    if (clientGuard.error) {
      throw clientGuard.error;
    }
  } catch (error) {
    destroyClient = true;
    await client.query("ROLLBACK").catch(() => null);
    throw error;
  } finally {
    try {
      client.release(destroyClient || Boolean(clientGuard.error));
    } finally {
      clientGuard.detach();
    }
  }
}

async function upsertDocuments(documents) {
  return upsertDocumentsWithAudit(documents, []);
}

async function appendAuditEvent(eventType, actorId = null, payload = {}) {
  const result = await query(
    `
      INSERT INTO league_audit_log (event_type, actor_id, payload)
      VALUES ($1, $2, $3::jsonb)
      RETURNING id, event_type, actor_id, payload, created_at
    `,
    [eventType, actorId, JSON.stringify(payload)]
  );

  return result.rows[0];
}

function normaliseBrickColor(row) {
  if (!row) {
    return null;
  }

  return {
    brickColor: row.brick_color,
    name: row.name,
    rgb: {
      r: row.red,
      g: row.green,
      b: row.blue
    },
    hex: `#${[row.red, row.green, row.blue]
      .map((channel) => channel.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()}`
  };
}

async function upsertBrickColors(colors) {
  if (!Array.isArray(colors) || colors.length === 0) {
    return 0;
  }

  const payload = colors.map((color) => ({
    brick_color: color.brickColor,
    name: color.name,
    red: color.rgb.r,
    green: color.rgb.g,
    blue: color.rgb.b
  }));

  const result = await query(
    `
      INSERT INTO brick_colors (brick_color, name, red, green, blue, updated_at)
      SELECT brick_color, name, red, green, blue, now()
      FROM jsonb_to_recordset($1::jsonb) AS color(
        brick_color INTEGER,
        name TEXT,
        red SMALLINT,
        green SMALLINT,
        blue SMALLINT
      )
      ON CONFLICT (brick_color)
      DO UPDATE SET
        name = EXCLUDED.name,
        red = EXCLUDED.red,
        green = EXCLUDED.green,
        blue = EXCLUDED.blue,
        updated_at = now()
      RETURNING brick_color
    `,
    [JSON.stringify(payload)]
  );

  return result.rowCount;
}

async function getBrickColor(value) {
  const numericValue = Number(value);
  const result = Number.isInteger(numericValue)
    ? await query(
        "SELECT brick_color, name, red, green, blue FROM brick_colors WHERE brick_color = $1",
        [numericValue]
      )
    : await query(
        "SELECT brick_color, name, red, green, blue FROM brick_colors WHERE lower(name) = lower($1)",
        [String(value)]
      );

  return normaliseBrickColor(result.rows[0]);
}

async function searchBrickColors(search = "") {
  const result = await query(
    `
      SELECT brick_color, name, red, green, blue
      FROM brick_colors
      WHERE $1 = '' OR name ILIKE '%' || $1 || '%'
      ORDER BY brick_color
    `,
    [String(search).trim()]
  );

  return result.rows.map(normaliseBrickColor);
}

module.exports = {
  acquireRuntimeLock,
  appendAuditEvent,
  closePool,
  ensureSchema,
  getBrickColor,
  isPostgresBackendEnabled,
  query,
  readDocuments,
  releaseRuntimeLock,
  searchBrickColors,
  upsertBrickColors,
  upsertDocument,
  upsertDocuments,
  upsertDocumentsWithAudit
};
