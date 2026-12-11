const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { createTransactionGate } = require("../src/transaction-gate");
const { adaptQueuedInteraction } = require("../src/bot");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}

(async () => {
  {
    const gate = createTransactionGate();
    const first = gate.tryAcquire();

    assert.ok(first);
    assert.strictEqual(gate.busy, true);
    assert.strictEqual(gate.tryAcquire(), null);
    assert.strictEqual(first.release(), true);
    assert.strictEqual(first.release(), false);
    assert.strictEqual(gate.busy, false);

    const second = gate.tryAcquire();
    assert.ok(second);
    assert.strictEqual(second.release(), true);
  }

  {
    const gate = createTransactionGate();
    const activeMutation = gate.tryAcquire();
    const closureStarted = deferred();
    const finishClosure = deferred();
    let onWaitCalls = 0;

    const closing = gate.runClosure(
      async () => {
        closureStarted.resolve();
        await finishClosure.promise;
        return "closed";
      },
      {
        onWait: async () => {
          onWaitCalls += 1;
        }
      }
    );

    assert.strictEqual(gate.closureRequested, true);
    assert.strictEqual(gate.tryAcquire(), null);
    assert.strictEqual(onWaitCalls, 1);

    activeMutation.release();
    await closureStarted.promise;
    assert.strictEqual(gate.busy, true);
    assert.strictEqual(gate.tryAcquire(), null);

    finishClosure.resolve();
    assert.strictEqual(await closing, "closed");
    assert.strictEqual(gate.closureRequested, false);
    assert.strictEqual(gate.busy, false);
  }

  {
    const gate = createTransactionGate();
    const activeMutation = gate.tryAcquire();
    const refreshStarted = deferred();
    const finishRefresh = deferred();
    let refreshRan = false;

    const refresh = gate.runQueued(async () => {
      refreshRan = true;
      refreshStarted.resolve();
      await finishRefresh.promise;
    });

    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(refreshRan, false, "queued reconciliation must not race an active roster mutation");
    assert.strictEqual(
      gate.tryAcquire(),
      null,
      "ordinary public roster mutations must remain rejected while reconciliation is queued"
    );

    activeMutation.release();
    await refreshStarted.promise;
    assert.strictEqual(refreshRan, true, "queued reconciliation must start after the active mutation finishes");
    assert.strictEqual(
      gate.tryAcquire(),
      null,
      "ordinary public roster mutations must remain rejected while reconciliation owns the gate"
    );

    finishRefresh.resolve();
    await refresh;
    const laterPublicMutation = gate.tryAcquire();
    assert.ok(laterPublicMutation, "public mutations must resume after reconciliation releases the gate");
    laterPublicMutation.release();
  }

  {
    const gate = createTransactionGate();
    const activeMutation = gate.tryAcquire();
    const queuedStarted = deferred();
    const closureStarted = deferred();
    const finishClosure = deferred();
    const order = [];
    let queuedWaitNotices = 0;

    const queuedMutation = gate.runQueued(async () => {
      order.push("queued");
      queuedStarted.resolve();
    }, {
      onWait: async () => {
        queuedWaitNotices += 1;
      }
    });
    const closure = gate.runClosure(async () => {
      order.push("closure");
      closureStarted.resolve();
      await finishClosure.promise;
    });

    assert.strictEqual(queuedWaitNotices, 1, "a queued interaction must be acknowledged while it waits");
    activeMutation.release();
    await closureStarted.promise;
    assert.deepStrictEqual(order, ["closure"], "transaction closure must retain priority over queued mutations");

    finishClosure.resolve();
    await closure;
    await queuedStarted.promise;
    await queuedMutation;
    assert.deepStrictEqual(order, ["closure", "queued"]);
    assert.strictEqual(gate.busy, false);
  }

  {
    const gate = createTransactionGate();
    const activeMutation = gate.tryAcquire();
    const expected = new Error("defer failed");

    await assert.rejects(
      gate.runClosure(
        async () => {
          throw new Error("closure must not run");
        },
        {
          onWait: async () => {
            throw expected;
          }
        }
      ),
      expected
    );

    assert.strictEqual(gate.closureRequested, false);
    assert.strictEqual(gate.busy, true);
    activeMutation.release();
    assert.ok(gate.tryAcquire()?.release());
  }

  {
    const gate = createTransactionGate();
    const expected = new Error("close failed");

    await assert.rejects(
      gate.runClosure(async () => {
        throw expected;
      }),
      expected
    );

    assert.strictEqual(gate.closureRequested, false);
    assert.strictEqual(gate.busy, false);
    assert.ok(gate.tryAcquire()?.release());
  }

  {
    const gate = createTransactionGate();
    const activeMutation = gate.tryAcquire();
    const firstFinish = deferred();
    const secondFinish = deferred();
    const order = [];
    const firstClose = gate.runClosure(async () => {
      order.push("first");
      await firstFinish.promise;
    });
    const secondClose = gate.runClosure(async () => {
      order.push("second");
      await secondFinish.promise;
    });

    assert.strictEqual(gate.closureRequested, true);
    activeMutation.release();

    await new Promise((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(order, ["first"]);
    assert.strictEqual(gate.tryAcquire(), null);

    firstFinish.resolve();
    await firstClose;
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepStrictEqual(order, ["first", "second"]);
    assert.strictEqual(gate.closureRequested, true);

    secondFinish.resolve();
    await secondClose;
    assert.strictEqual(gate.closureRequested, false);
    assert.strictEqual(gate.busy, false);
  }

  const botSource = fs.readFileSync(
    path.join(__dirname, "..", "src", "bot.js"),
    "utf8"
  );
  const serializedButtonSource = botSource.slice(
    botSource.indexOf("async function handleSerializedTransactionButton"),
    botSource.indexOf("async function handleInteraction")
  );
  const interactionHandlerIndex = botSource.indexOf("async function handleInteraction");
  const interactionQueueSource = botSource.slice(
    interactionHandlerIndex,
    botSource.indexOf(
      "async function start()",
      interactionHandlerIndex
    )
  );

  assert.match(
    serializedButtonSource,
    /transactionGate\.runQueued[\s\S]*?onWait: \(\) => ensureEphemeralDeferred\(interaction\)/,
    "transaction and reschedule buttons must queue and acknowledge instead of rejecting contention"
  );
  assert.doesNotMatch(
    serializedButtonSource,
    /Please try again in a moment/,
    "transaction buttons must not tell users to retry when the gate is occupied"
  );
  assert.match(
    interactionQueueSource,
    /if \(!requiresTransactionLock\)[\s\S]*?transactionGate\.runQueued\(executeCommand,[\s\S]*?ensureEphemeralDeferred\(interaction\)/,
    "claims, reschedules, force transactions, and ordinary transactions must share the queued command path"
  );
  assert.doesNotMatch(
    interactionQueueSource,
    /Another roster or transaction update is being processed/,
    "transaction commands must not reject temporary queue contention"
  );

  {
    const calls = [];
    const interaction = {
      deferred: true,
      replied: false,
      editReply: async (payload) => calls.push(["editReply", payload]),
      deleteReply: async () => calls.push(["deleteReply"]),
      deferReply: async () => calls.push(["deferReply"]),
      reply: async (payload) => calls.push(["reply", payload]),
      update: async (payload) => calls.push(["update", payload]),
      message: {
        edit: async (payload) => {
          calls.push(["message.edit", payload]);
          return "updated";
        }
      }
    };

    adaptQueuedInteraction(interaction);
    await interaction.deferReply({ flags: 64 });
    await interaction.reply({ content: "queued reply", flags: 64 });
    const updated = await interaction.update({ content: "button update" });

    assert.strictEqual(updated, "updated");
    assert.deepStrictEqual(calls, [
      ["editReply", { content: "queued reply" }],
      ["message.edit", { content: "button update" }],
      ["deleteReply"]
    ]);
  }

  console.log("Transaction gate tests passed.");
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
