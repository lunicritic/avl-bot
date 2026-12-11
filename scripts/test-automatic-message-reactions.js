const assert = require("assert");

const {
  addAutomaticMessageReactions
} = require("../src/automatic-message-reactions");

async function testIgnoresUnconfiguredChannels() {
  const reactions = [];
  const reacted = await addAutomaticMessageReactions({
    channelId: "elsewhere",
    react: async (emoji) => reactions.push(emoji)
  }, ["suggestions", "clips"]);

  assert.strictEqual(reacted, false);
  assert.deepStrictEqual(reactions, []);
}

async function testAddsBothReactionsWithoutSerialDelay() {
  const started = [];
  const resolvers = [];
  const reactionTask = addAutomaticMessageReactions({
    channelId: "suggestions",
    react: (emoji) => {
      started.push(emoji);
      return new Promise((resolve) => resolvers.push(resolve));
    }
  }, ["suggestions", "clips"]);

  await Promise.resolve();
  assert.deepStrictEqual(started, ["⭐", "❌"]);
  resolvers.forEach((resolve) => resolve());
  assert.strictEqual(await reactionTask, true);
}

async function testAttemptsBothReactionsWhenOneFails() {
  const attempted = [];

  await assert.rejects(
    addAutomaticMessageReactions({
      channelId: "clips",
      react: async (emoji) => {
        attempted.push(emoji);
        if (emoji === "⭐") {
          throw new Error("Missing Add Reactions permission");
        }
      }
    }, ["suggestions", "clips"]),
    (error) => error instanceof AggregateError && error.errors.length === 1
  );

  assert.deepStrictEqual(attempted, ["⭐", "❌"]);
}

async function run() {
  await testIgnoresUnconfiguredChannels();
  await testAddsBothReactionsWithoutSerialDelay();
  await testAttemptsBothReactionsWhenOneFails();
  console.log("Automatic message reaction tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
