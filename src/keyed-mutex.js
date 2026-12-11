class KeyedMutex {
  constructor() {
    this.tails = new Map();
  }

  async run(key, task) {
    if (key === undefined || key === null) {
      throw new TypeError("A keyed mutex requires a key.");
    }

    if (typeof task !== "function") {
      throw new TypeError("A keyed mutex requires a task function.");
    }

    const previous = this.tails.get(key) || Promise.resolve();
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });

    this.tails.set(key, current);
    await previous;

    try {
      return await task();
    } finally {
      release();

      if (this.tails.get(key) === current) {
        this.tails.delete(key);
      }
    }
  }
}

function createKeyedMutex() {
  return new KeyedMutex();
}

module.exports = { createKeyedMutex, KeyedMutex };
