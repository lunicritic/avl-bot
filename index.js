require("dotenv").config();

const { logger: console } = require('./src/safe-logger');
const { start, stop } = require("./src/bot");
const {
  acquireRuntimeLock,
  closePool
} = require("./src/database");
const {
  flushDataStore,
  initDataStore,
  loadDataStoreDocuments,
  loadState,
  mutateState,
  queueDataStoreAuditEvent,
  saveDataStoreDocuments,
  validateAllDataStoreDocuments,
  validateDocument
} = require("./src/data");
const { runOperationalMigrations } = require("./src/operational-migrations");
const { planSeasonFiveTransition } = require("./src/season-five-transition");

function numberFromEnv(name, fallback, options = {}) {
  const raw = process.env[name];
  const value = raw === undefined || raw === null || raw === "" ? fallback : Number(raw);
  const min = Number(options.min ?? 0);

  if (!Number.isFinite(value) || value < min) {
    return fallback;
  }

  return value;
}

const STARTUP_RETRY_MS = numberFromEnv("STARTUP_RETRY_MS", 30000, { min: 5000 });

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function shutdown() {
  let persistenceError = null;

  await stop();

  try {
    await flushDataStore();
  } catch (error) {
    persistenceError ||= error;
  }

  try {
    await closePool({ permanent: true });
  } catch (error) {
    persistenceError ||= error;
  }

  if (persistenceError) {
    throw persistenceError;
  }
}

process.once("SIGINT", () => {
  shutdown().then(
    () => process.exit(0),
    (error) => {
      console.error("Shutdown could not safely persist bot state.");
      console.error(error);
      process.exit(1);
    }
  );
});

process.once("SIGTERM", () => {
  shutdown().then(
    () => process.exit(0),
    (error) => {
      console.error("Shutdown could not safely persist bot state.");
      console.error(error);
      process.exit(1);
    }
  );
});

process.on("unhandledRejection", (error) => {
  console.error("Unhandled promise rejection.");
  console.error(error);
  process.exit(1);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught exception.");
  console.error(error);
  process.exit(1);
});

async function boot() {
  for (;;) {
    try {
      if (!await acquireRuntimeLock()) {
        throw new Error("Another AVL bot runtime currently owns the PostgreSQL writer lock.");
      }

      await initDataStore();
      const transition = planSeasonFiveTransition(loadDataStoreDocuments());
      if (transition.changed) {
        saveDataStoreDocuments({ season: transition.documents.season, state: transition.documents.state });
        queueDataStoreAuditEvent("season.five_started", null, { previous_season_id: "s4", season_id: "s5" });
        await flushDataStore();
      }
      await runOperationalMigrations({
        flushDataStore,
        loadDataStoreDocuments,
        loadState,
        mutateState,
        queueDataStoreAuditEvent,
        saveDataStoreDocuments,
        validateDocument
      });
      validateAllDataStoreDocuments();
      await start();
      return;
    } catch (error) {
      console.error("Failed to start AVL bot.");
      console.error(error);

      try {
        await stop();
      } catch (stopError) {
        throw new AggregateError(
          [error, stopError],
          "Failed startup work could not be quiesced before releasing PostgreSQL ownership."
        );
      }

      await closePool();
      console.error(`Retrying in ${STARTUP_RETRY_MS}ms.`);
      await sleep(STARTUP_RETRY_MS);
    }
  }
}

boot().catch((error) => {
  console.error("AVL bot stopped unexpectedly during boot.");
  console.error(error);
  process.exit(1);
});
