const assert = require("assert");

const { createKeyedMutex } = require("../src/keyed-mutex");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

async function testSameKeyFifoWithoutOverlap() {
  const mutex = createKeyedMutex();
  const releaseFirst = deferred();
  const firstStarted = deferred();
  const events = [];
  let active = 0;
  let maximumActive = 0;

  const run = (number, waitFor = null) => mutex.run("transactions", async () => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    events.push(`start:${number}`);

    if (number === 1) {
      firstStarted.resolve();
    }

    if (waitFor) {
      await waitFor.promise;
    }

    events.push(`end:${number}`);
    active -= 1;
    return number;
  });

  const first = run(1, releaseFirst);
  const second = run(2);
  const third = run(3);

  await firstStarted.promise;
  assert.deepStrictEqual(events, ["start:1"]);
  releaseFirst.resolve();

  assert.deepStrictEqual(await Promise.all([first, second, third]), [1, 2, 3]);
  assert.strictEqual(maximumActive, 1, "tasks sharing a key must not overlap");
  assert.deepStrictEqual(events, [
    "start:1",
    "end:1",
    "start:2",
    "end:2",
    "start:3",
    "end:3"
  ]);
}

async function testDifferentKeysRunInParallel() {
  const mutex = createKeyedMutex();
  const release = deferred();
  const alphaStarted = deferred();
  const betaStarted = deferred();
  let active = 0;
  let maximumActive = 0;

  const run = (key, started) => mutex.run(key, async () => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    started.resolve();
    await release.promise;
    active -= 1;
  });

  const alpha = run("match:alpha", alphaStarted);
  const beta = run("match:beta", betaStarted);

  await Promise.all([alphaStarted.promise, betaStarted.promise]);
  assert.strictEqual(active, 2, "different keys should be active at the same time");
  release.resolve();
  await Promise.all([alpha, beta]);
  assert.strictEqual(maximumActive, 2);
}

async function testThrowReleasesNextTask() {
  const mutex = createKeyedMutex();
  const events = [];
  const first = mutex.run("pickem:close", async () => {
    events.push("first");
    throw new Error("close failed");
  });
  const second = mutex.run("pickem:close", async () => {
    events.push("second");
    return "recovered";
  });

  await assert.rejects(first, /close failed/);
  assert.strictEqual(await second, "recovered");
  assert.deepStrictEqual(events, ["first", "second"]);

  assert.strictEqual(
    await mutex.run("pickem:close", async () => "still available"),
    "still available"
  );
}

async function main() {
  await testSameKeyFifoWithoutOverlap();
  await testDifferentKeysRunInParallel();
  await testThrowReleasesNextTask();
  console.log("Keyed mutex tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
