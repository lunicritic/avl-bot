const assert = require("assert");

const {
  permanentTransactionClosureCommences,
  transactionChannelKind,
  transactionsPermanentlyClosed
} = require("../src/bot");

const permanentlyClosed = { transactions_permanently_closed: true };
const open = { transactions_permanently_closed: false };

assert.strictEqual(transactionsPermanentlyClosed(permanentlyClosed), true);
assert.strictEqual(transactionsPermanentlyClosed(open), false);
assert.strictEqual(
  permanentTransactionClosureCommences({
    season_id: "s4",
    stage_type: "playoffs",
    round_number: 3
  }),
  true
);
assert.strictEqual(
  permanentTransactionClosureCommences({
    season_id: "s4",
    stage_type: "playoffs",
    round_number: 2
  }),
  false
);
assert.strictEqual(
  transactionChannelKind({}, open),
  "transactions",
  "ordinary transaction announcements use #transactions before the final closure"
);
assert.strictEqual(
  transactionChannelKind({}, permanentlyClosed),
  "customTransactions",
  "future transaction announcements move to #custom-transactions after the final closure"
);
assert.strictEqual(
  transactionChannelKind({ custom: true }, open),
  "customTransactions"
);

console.log("Permanent transaction closure routing tests passed.");
