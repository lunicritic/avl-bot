const OPEN_TRANSACTION_LOG_STATUSES = new Set(["pending", "sending"]);
const TRANSACTION_LOG_RECOVERY_WINDOW_MS = 5 * 60 * 1000;

function jsonValue(value) {
  return typeof value?.toJSON === "function" ? value.toJSON() : value;
}

function nullableString(value) {
  return value === undefined || value === null ? null : String(value);
}

function normalisedTimestamp(value) {
  if (value === undefined || value === null) {
    return null;
  }

  const timestamp = new Date(value);
  return Number.isFinite(timestamp.getTime())
    ? timestamp.toISOString()
    : String(value);
}

function embedAsset(asset) {
  const value = jsonValue(asset);
  return value?.url ? { url: String(value.url) } : null;
}

function embedAuthor(author) {
  const value = jsonValue(author);

  if (!value) {
    return null;
  }

  return {
    name: nullableString(value.name),
    url: nullableString(value.url),
    icon_url: nullableString(value.icon_url ?? value.iconURL)
  };
}

function embedFooter(footer) {
  const value = jsonValue(footer);

  if (!value) {
    return null;
  }

  return {
    text: nullableString(value.text),
    icon_url: nullableString(value.icon_url ?? value.iconURL)
  };
}

function normalisedEmbed(embed) {
  const value = jsonValue(embed) || {};

  return {
    title: nullableString(value.title),
    description: nullableString(value.description),
    url: nullableString(value.url),
    timestamp: normalisedTimestamp(value.timestamp),
    color: Number.isInteger(value.color) ? value.color : null,
    author: embedAuthor(value.author),
    footer: embedFooter(value.footer),
    image: embedAsset(value.image),
    thumbnail: embedAsset(value.thumbnail),
    fields: (value.fields || []).map((field) => {
      const normalisedField = jsonValue(field) || {};
      return {
        name: nullableString(normalisedField.name),
        value: nullableString(normalisedField.value),
        inline: normalisedField.inline === true
      };
    })
  };
}

function transactionLogPayloadFingerprint(payload) {
  return JSON.stringify({
    content: nullableString(payload?.content) || "",
    embeds: (payload?.embeds || []).map(normalisedEmbed)
  });
}

function deliverySequence(delivery) {
  const sequence = Number(delivery?.sequence);
  return Number.isSafeInteger(sequence) && sequence > 0
    ? sequence
    : Number.MAX_SAFE_INTEGER;
}

function compareTransactionLogDeliveries(left, right) {
  const sequenceDifference = deliverySequence(left) - deliverySequence(right);

  if (sequenceDifference !== 0) {
    return sequenceDifference;
  }

  const leftRequestedAt = new Date(left?.requested_at || 0).getTime();
  const rightRequestedAt = new Date(right?.requested_at || 0).getTime();
  const requestedAtDifference =
    (Number.isFinite(leftRequestedAt) ? leftRequestedAt : Number.MAX_SAFE_INTEGER) -
    (Number.isFinite(rightRequestedAt) ? rightRequestedAt : Number.MAX_SAFE_INTEGER);

  if (requestedAtDifference !== 0) {
    return requestedAtDifference;
  }

  return String(left?.id || "").localeCompare(String(right?.id || ""));
}

function firstOpenTransactionLogDelivery(transaction) {
  const deliveries = Array.isArray(transaction?.transaction_log_deliveries)
    ? transaction.transaction_log_deliveries
    : [];

  return [...deliveries]
    .sort(compareTransactionLogDeliveries)
    .find((delivery) => OPEN_TRANSACTION_LOG_STATUSES.has(delivery.status)) || null;
}

function nextTransactionLogDeliverySequence(deliveries = []) {
  const highestSequence = deliveries.reduce((highest, delivery) => {
    const sequence = deliverySequence(delivery);
    return sequence === Number.MAX_SAFE_INTEGER
      ? highest
      : Math.max(highest, sequence);
  }, 0);

  return highestSequence + 1;
}

function transactionLogJobId(transactionId, delivery) {
  const sequence = String(deliverySequence(delivery)).padStart(4, "0");
  return `transaction-log:${transactionId}:${sequence}:${delivery.id}`;
}

function messageCreatedTimestamp(message) {
  const numericTimestamp = Number(message?.createdTimestamp);

  if (Number.isFinite(numericTimestamp)) {
    return numericTimestamp;
  }

  const parsedTimestamp = new Date(message?.created_at || message?.createdAt || NaN).getTime();
  return Number.isFinite(parsedTimestamp) ? parsedTimestamp : null;
}

function findMatchingTransactionLogMessage(messages, options) {
  const attemptedTimestamp = new Date(options?.attemptedAt || NaN).getTime();

  if (!Number.isFinite(attemptedTimestamp)) {
    return null;
  }

  const windowMs = Number.isFinite(options?.recoveryWindowMs)
    ? Math.max(0, options.recoveryWindowMs)
    : TRANSACTION_LOG_RECOVERY_WINDOW_MS;
  const earliestTimestamp = attemptedTimestamp - windowMs;
  const latestTimestamp = attemptedTimestamp + windowMs;
  const fingerprint = transactionLogPayloadFingerprint(options?.payload);
  const candidates = typeof messages?.values === "function"
    ? [...messages.values()]
    : [...(messages || [])];

  return candidates.find((message) => {
    const createdTimestamp = messageCreatedTimestamp(message);
    return (
      String(message?.webhookId || "") === String(options?.webhookId || "") &&
      createdTimestamp !== null &&
      createdTimestamp >= earliestTimestamp &&
      createdTimestamp <= latestTimestamp &&
      transactionLogPayloadFingerprint({
        content: message.content,
        embeds: message.embeds
      }) === fingerprint
    );
  }) || null;
}

async function deliverTransactionLogMessage(delivery, operations) {
  if (delivery?.status === "sending") {
    const existingMessage = await operations.findExisting();

    if (existingMessage) {
      return { message: existingMessage, recovered: true };
    }
  }

  await operations.beforeSend();
  return {
    message: await operations.send(),
    recovered: false
  };
}

module.exports = {
  TRANSACTION_LOG_RECOVERY_WINDOW_MS,
  compareTransactionLogDeliveries,
  deliverTransactionLogMessage,
  findMatchingTransactionLogMessage,
  firstOpenTransactionLogDelivery,
  nextTransactionLogDeliverySequence,
  transactionLogJobId,
  transactionLogPayloadFingerprint
};
