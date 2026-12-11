function createTransactionGate() {
  let ownerToken = null;
  let pendingClosures = 0;
  const closureWaiters = [];
  const queuedWaiters = [];

  function releaseOwner(token) {
    if (!ownerToken || ownerToken !== token) {
      return false;
    }

    // Transaction closures retain their existing priority over administrative
    // reconciliation work that arrived while a mutation was active.
    const nextWaiter = closureWaiters.shift() || queuedWaiters.shift();

    if (nextWaiter) {
      const nextToken = Symbol("transaction-gate-owner");
      ownerToken = nextToken;
      nextWaiter(createLease(nextToken));
    } else {
      ownerToken = null;
    }

    return true;
  }

  function createLease(token) {
    let released = false;

    return {
      release() {
        if (released) {
          return false;
        }

        released = true;
        return releaseOwner(token);
      }
    };
  }

  function acquireNow() {
    const token = Symbol("transaction-gate-owner");
    ownerToken = token;
    return createLease(token);
  }

  function waitForClosureLease() {
    if (!ownerToken) {
      return Promise.resolve(acquireNow());
    }

    return new Promise((resolve) => {
      closureWaiters.push(resolve);
    });
  }

  function waitForQueuedLease() {
    if (!ownerToken && pendingClosures === 0) {
      return Promise.resolve(acquireNow());
    }

    return new Promise((resolve) => {
      queuedWaiters.push(resolve);
    });
  }

  return {
    get busy() {
      return Boolean(ownerToken);
    },
    get closureRequested() {
      return pendingClosures > 0;
    },
    tryAcquire() {
      if (ownerToken || pendingClosures > 0) {
        return null;
      }

      return acquireNow();
    },
    async runClosure(task, options = {}) {
      if (typeof task !== "function") {
        throw new TypeError("A transaction closure requires a task function.");
      }

      if (options.onWait !== undefined && typeof options.onWait !== "function") {
        throw new TypeError("Transaction closure onWait must be a function.");
      }

      pendingClosures += 1;
      let lease = null;

      try {
        if (ownerToken && options.onWait) {
          await options.onWait();
        }

        lease = await waitForClosureLease();
        return await task();
      } finally {
        lease?.release();
        pendingClosures -= 1;
      }
    },
    async runQueued(task, options = {}) {
      if (typeof task !== "function") {
        throw new TypeError("A queued transaction task requires a task function.");
      }

      if (options.onWait !== undefined && typeof options.onWait !== "function") {
        throw new TypeError("Transaction queue onWait must be a function.");
      }

      let lease = null;

      try {
        if ((ownerToken || pendingClosures > 0) && options.onWait) {
          await options.onWait();
        }

        lease = await waitForQueuedLease();
        return await task();
      } finally {
        lease?.release();
      }
    }
  };
}

module.exports = { createTransactionGate };
