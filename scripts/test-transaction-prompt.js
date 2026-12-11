const assert = require("assert");

const {
  isOpenTransactionPromptDelivery,
  messageHasTransactionPrompt,
  transactionPromptAcceptCustomId,
  transactionPromptJobId
} = require("../src/transaction-prompt");

assert.strictEqual(
  transactionPromptAcceptCustomId("snake_transfer", "txn-1"),
  "snake_transfer:accept:txn-1"
);
assert.strictEqual(
  transactionPromptJobId("txn-1", "prompt-2"),
  "transaction-prompt:txn-1:prompt-2"
);
assert.throws(
  () => transactionPromptAcceptCustomId("unknown", "txn-1"),
  /Unsupported transaction prompt kind/
);

for (const status of ["pending", "sending"]) {
  assert.strictEqual(isOpenTransactionPromptDelivery({ status }), true);
}

for (const status of [undefined, "delivered", "cancelled", "failed"]) {
  assert.strictEqual(isOpenTransactionPromptDelivery({ status }), false);
}

assert.strictEqual(
  messageHasTransactionPrompt(
    {
      components: [
        {
          components: [
            { data: { custom_id: "captain_transfer:accept:txn-3" } }
          ]
        }
      ]
    },
    "captain_transfer",
    "txn-3"
  ),
  true
);
assert.strictEqual(
  messageHasTransactionPrompt(
    {
      components: [
        {
          components: [
            { customId: "roster_add_consent:deny:txn-4" }
          ]
        }
      ]
    },
    "roster_add_consent",
    "txn-4"
  ),
  false
);

console.log("Transaction prompt tests passed.");
