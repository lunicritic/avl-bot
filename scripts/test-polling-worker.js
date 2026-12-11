const assert = require("assert");

const { createPollingWorker } = require("../src/polling-worker");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

async function testNonOverlapAndRequestedRerun() {
  const firstRunStarted = deferred();
  const releaseFirstRun = deferred();
  const observedTimes = [];
  let activeRuns = 0;
  let maximumActiveRuns = 0;
  let runCount = 0;
  const clockTimes = [
    new Date("2026-08-10T06:00:00.000Z"),
    new Date("2026-08-10T06:00:01.000Z")
  ];
  const worker = createPollingWorker({
    name: "non-overlap-test",
    intervalMs: 1000,
    now: () => clockTimes[Math.min(runCount, clockTimes.length - 1)],
    run: async (now) => {
      runCount += 1;
      activeRuns += 1;
      maximumActiveRuns = Math.max(maximumActiveRuns, activeRuns);
      observedTimes.push(now.toISOString());

      if (runCount === 1) {
        firstRunStarted.resolve();
        await releaseFirstRun.promise;
      }

      activeRuns -= 1;
    }
  });

  const initialTick = worker.tick();
  await firstRunStarted.promise;
  assert.strictEqual(worker.running, true);

  assert.strictEqual(
    await worker.tick(),
    false,
    "an overlapping tick must request a rerun rather than start another run"
  );
  assert.strictEqual(
    await worker.tick(),
    false,
    "multiple overlapping ticks should remain coalesced"
  );

  releaseFirstRun.resolve();
  assert.strictEqual(await initialTick, true);
  assert.strictEqual(runCount, 2, "overlapping ticks must produce one follow-up run");
  assert.strictEqual(maximumActiveRuns, 1, "a worker must never overlap its own runs");
  assert.deepStrictEqual(observedTimes, [
    "2026-08-10T06:00:00.000Z",
    "2026-08-10T06:00:01.000Z"
  ]);
  assert.strictEqual(worker.running, false);
}

async function testIndependentFailureIsolation() {
  const errors = [];
  let failingWorkerRuns = 0;
  let healthyWorkerRuns = 0;
  const failingWorker = createPollingWorker({
    name: "failing-domain",
    intervalMs: 1000,
    run: async () => {
      failingWorkerRuns += 1;
      throw new Error("pickem close failed");
    },
    onError: (error) => errors.push(error.message)
  });
  const healthyWorker = createPollingWorker({
    name: "healthy-domain",
    intervalMs: 1000,
    run: async () => {
      healthyWorkerRuns += 1;
    }
  });

  const [failedTickResult, healthyTickResult] = await Promise.all([
    failingWorker.tick(),
    healthyWorker.tick()
  ]);

  assert.strictEqual(failedTickResult, true, "a handled worker failure must finish its tick");
  assert.strictEqual(healthyTickResult, true);
  assert.strictEqual(failingWorkerRuns, 1);
  assert.strictEqual(healthyWorkerRuns, 1, "one worker's failure must not block another worker");
  assert.deepStrictEqual(errors, ["pickem close failed"]);
  assert.strictEqual(failingWorker.running, false);
  assert.strictEqual(healthyWorker.running, false);

  await healthyWorker.tick();
  assert.strictEqual(healthyWorkerRuns, 2, "the healthy worker must remain usable afterward");
}

async function testStopSuppressesQueuedRerun() {
  const started = deferred();
  const release = deferred();
  let runCount = 0;
  const worker = createPollingWorker({
    name: "shutdown-test",
    intervalMs: 1000,
    run: async () => {
      runCount += 1;

      if (runCount === 1) {
        started.resolve();
        await release.promise;
      }
    }
  });
  const firstTick = worker.tick();
  await started.promise;
  assert.strictEqual(await worker.tick(), false);
  worker.stop();
  release.resolve();
  await firstTick;
  assert.strictEqual(runCount, 1, "stop must discard a queued rerun");
  assert.strictEqual(await worker.tick(), false, "a stopped worker must not run manually");
}

async function main() {
  await testNonOverlapAndRequestedRerun();
  await testIndependentFailureIsolation();
  await testStopSuppressesQueuedRerun();
  console.log("Polling worker tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
