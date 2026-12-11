const assert = require("assert");

const {
  deliverTransactionLogMessage,
  findMatchingTransactionLogMessage,
  firstOpenTransactionLogDelivery,
  nextTransactionLogDeliverySequence,
  transactionLogJobId,
  transactionLogPayloadFingerprint
} = require("../src/transaction-log");

function testDeliveryOrdering() {
  const transaction = {
    transaction_log_deliveries: [
      { id: "third", sequence: 3, status: "pending" },
      { id: "done", sequence: 1, status: "delivered" },
      { id: "second", sequence: 2, status: "sending" },
      { id: "invalid", sequence: "invalid", status: "pending" }
    ]
  };

  assert.strictEqual(
    firstOpenTransactionLogDelivery(transaction)?.id,
    "second",
    "the lowest open sequence must be delivered first regardless of array order"
  );
  assert.strictEqual(
    firstOpenTransactionLogDelivery({
      transaction_log_deliveries: transaction.transaction_log_deliveries.map((delivery) => ({
        ...delivery,
        status: "delivered"
      }))
    }),
    null
  );
  assert.strictEqual(
    nextTransactionLogDeliverySequence([
      { sequence: 1 },
      { sequence: 7 },
      { sequence: "invalid" }
    ]),
    8,
    "new sequence numbers must follow the highest stored sequence, not the array length"
  );
  assert.strictEqual(
    transactionLogJobId("tx", { id: "delivery", sequence: 12 }),
    "transaction-log:tx:0012:delivery"
  );
}

function examplePayload(overrides = {}) {
  return {
    embeds: [
      {
        title: "Transaction Successful!",
        description: "Player joined Team A",
        url: "https://example.com/transaction",
        timestamp: "2026-08-10T01:02:03.000Z",
        color: 0x123456,
        author: {
          name: "Team A",
          icon_url: "https://example.com/team.png"
        },
        footer: {
          text: "Transaction made by Council",
          icon_url: "https://example.com/council.png"
        },
        thumbnail: { url: "https://example.com/player.png" },
        fields: [{ name: "Roster", value: "5/8", inline: true }],
        ...overrides
      }
    ]
  };
}

function testRenderedPayloadFingerprint() {
  const payload = examplePayload();
  const fetchedPayload = {
    content: "",
    embeds: [
      {
        toJSON() {
          return {
            ...payload.embeds[0],
            type: "rich",
            thumbnail: {
              ...payload.embeds[0].thumbnail,
              proxy_url: "https://media.discordapp.net/player.png",
              width: 150,
              height: 150
            }
          };
        }
      }
    ]
  };

  assert.strictEqual(
    transactionLogPayloadFingerprint(payload),
    transactionLogPayloadFingerprint(fetchedPayload),
    "Discord-added embed metadata must not break recovery"
  );

  for (const changedEmbed of [
    { color: 0x654321 },
    { url: "https://example.com/different" },
    { thumbnail: { url: "https://example.com/different.png" } },
    {
      author: {
        ...payload.embeds[0].author,
        icon_url: "https://example.com/different-author.png"
      }
    },
    { image: { url: "https://example.com/image.png" } }
  ]) {
    assert.notStrictEqual(
      transactionLogPayloadFingerprint(payload),
      transactionLogPayloadFingerprint(examplePayload(changedEmbed)),
      "every rendered embed attribute must participate in recovery matching"
    );
  }
}

function testFetchedWebhookRecoveryMatch() {
  const attemptedAt = "2026-08-10T01:02:00.000Z";
  const payload = examplePayload();
  const matchingMessage = {
    id: "matching",
    webhookId: "expected-webhook",
    createdTimestamp: new Date("2026-08-10T01:02:04.000Z").getTime(),
    content: "",
    embeds: payload.embeds
  };
  const messages = new Map([
    ["wrong-webhook", { ...matchingMessage, id: "wrong-webhook", webhookId: "other" }],
    [
      "too-late",
      {
        ...matchingMessage,
        id: "too-late",
        createdTimestamp: new Date("2026-08-10T01:08:00.000Z").getTime()
      }
    ],
    ["matching", matchingMessage]
  ]);

  assert.strictEqual(
    findMatchingTransactionLogMessage(messages, {
      webhookId: "expected-webhook",
      payload,
      attemptedAt
    }),
    matchingMessage
  );
  assert.strictEqual(
    findMatchingTransactionLogMessage(messages, {
      webhookId: "expected-webhook",
      payload,
      attemptedAt: null
    }),
    null,
    "an invalid attempt timestamp must not match an unrelated historical message"
  );
}

async function testMatchedMessageIsNotResent() {
  const calls = [];
  const existingMessage = { id: "already-sent" };
  const result = await deliverTransactionLogMessage(
    { status: "sending" },
    {
      findExisting: async () => {
        calls.push("recover");
        return existingMessage;
      },
      beforeSend: async () => calls.push("persist-sending"),
      send: async () => {
        calls.push("send");
        return { id: "duplicate" };
      }
    }
  );

  assert.deepStrictEqual(calls, ["recover"]);
  assert.strictEqual(result.message, existingMessage);
  assert.strictEqual(result.recovered, true);

  calls.length = 0;
  await deliverTransactionLogMessage(
    { status: "sending" },
    {
      findExisting: async () => {
        calls.push("recover");
        return null;
      },
      beforeSend: async () => calls.push("persist-sending"),
      send: async () => {
        calls.push("send");
        return { id: "new-message" };
      }
    }
  );
  assert.deepStrictEqual(
    calls,
    ["recover", "persist-sending", "send"],
    "the sending marker must be durable before the webhook call"
  );
}

async function main() {
  testDeliveryOrdering();
  testRenderedPayloadFingerprint();
  testFetchedWebhookRecoveryMatch();
  await testMatchedMessageIsNotResent();
  console.log("Transaction log tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
