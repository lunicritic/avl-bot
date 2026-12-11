const TRANSACTION_PROMPT_KINDS = new Set([
  "captain_transfer",
  "roster_add_consent",
  "snake_transfer"
]);

function requirePromptIdentifier(value, label) {
  const identifier = String(value || "").trim();

  if (!identifier) {
    throw new Error(`Missing ${label}.`);
  }

  return identifier;
}

function transactionPromptAcceptCustomId(kind, transactionId) {
  const promptKind = requirePromptIdentifier(kind, "transaction prompt kind");

  if (!TRANSACTION_PROMPT_KINDS.has(promptKind)) {
    throw new Error(`Unsupported transaction prompt kind: ${promptKind}`);
  }

  return `${promptKind}:accept:${requirePromptIdentifier(transactionId, "transaction ID")}`;
}

function transactionPromptJobId(transactionId, deliveryId) {
  return [
    "transaction-prompt",
    requirePromptIdentifier(transactionId, "transaction ID"),
    requirePromptIdentifier(deliveryId, "transaction prompt delivery ID")
  ].join(":");
}

function messageHasTransactionPrompt(message, kind, transactionId) {
  const expectedId = transactionPromptAcceptCustomId(kind, transactionId);

  return (message?.components || []).some((row) =>
    (row.components || []).some(
      (component) =>
        (component.customId || component.data?.custom_id) === expectedId
    )
  );
}

function isOpenTransactionPromptDelivery(delivery) {
  return ["pending", "sending"].includes(delivery?.status);
}

module.exports = {
  TRANSACTION_PROMPT_KINDS,
  isOpenTransactionPromptDelivery,
  messageHasTransactionPrompt,
  transactionPromptAcceptCustomId,
  transactionPromptJobId
};
