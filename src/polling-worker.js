const { logger: console } = require('./safe-logger');
function createPollingWorker(options) {
  const {
    name,
    intervalMs,
    run,
    now = () => new Date(),
    onError = (error) => {
      console.error(`${name} failed.`);
      console.error(error);
    },
    setIntervalFn = setInterval,
    clearIntervalFn = clearInterval
  } = options;

  if (!name || typeof run !== "function") {
    throw new TypeError("A polling worker requires a name and run function.");
  }

  if (!Number.isFinite(intervalMs) || intervalMs <= 0) {
    throw new TypeError(`${name} requires a positive polling interval.`);
  }

  let timer = null;
  let running = false;
  let rerunRequested = false;
  let stopped = false;

  const tick = async () => {
    if (stopped) {
      return false;
    }

    if (running) {
      rerunRequested = true;
      return false;
    }

    running = true;

    try {
      do {
        rerunRequested = false;

        try {
          await run(now());
        } catch (error) {
          onError(error);
        }
      } while (rerunRequested && !stopped);
    } finally {
      running = false;
    }

    return true;
  };

  return {
    get running() {
      return running;
    },
    start() {
      if (timer) {
        return;
      }

      stopped = false;
      timer = setIntervalFn(() => void tick(), intervalMs);
      void tick();
    },
    stop() {
      stopped = true;
      rerunRequested = false;

      if (timer) {
        clearIntervalFn(timer);
        timer = null;
      }
    },
    tick
  };
}

module.exports = { createPollingWorker };
