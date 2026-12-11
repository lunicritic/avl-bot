const assert = require("assert");

const {
  rosterLockCell,
  TEAM_LAYOUT_SLOTS
} = require("../src/sheets");

// These RGB values are from the live Season IV TEAMS API response. Google
// returns the visible dark fills as normalized RGB floats, not hex strings.
const LOCKED_BROWN = {
  red: 0.16862746,
  green: 0.15294118,
  blue: 0.15294118
};
const NORMAL_BLUE = {
  red: 0.05882353,
  green: 0.09411765,
  blue: 0.1764706
};

{
  const locked = rosterLockCell({
    formattedValue: "Known Locked Player",
    effectiveFormat: { backgroundColor: LOCKED_BROWN },
    userEnteredFormat: { backgroundColor: LOCKED_BROWN }
  });
  const normal = rosterLockCell({
    formattedValue: "Known Unlocked Player",
    effectiveFormat: { backgroundColor: NORMAL_BLUE },
    userEnteredFormat: { backgroundColor: NORMAL_BLUE }
  });

  assert.deepStrictEqual(locked, {
    value: "Known Locked Player",
    rosterLocked: true
  }, "the live brown fill must be recognized as roster locked");
  assert.deepStrictEqual(normal, {
    value: "Known Unlocked Player",
    rosterLocked: false
  }, "the live dark-blue fill must remain unlocked");
}

{
  const locked = rosterLockCell({
    formattedValue: "Inherited Locked Player",
    effectiveFormat: { backgroundColor: LOCKED_BROWN }
  });

  assert.strictEqual(
    locked.rosterLocked,
    true,
    "effectiveFormat must drive lock detection when the visible fill is inherited"
  );
}

assert.deepStrictEqual(
  TEAM_LAYOUT_SLOTS.map(({ slot, rosterRange }) => ({ slot, rosterRange })),
  [
    { slot: 1, rosterRange: "C10:C22" },
    { slot: 2, rosterRange: "G10:G22" },
    { slot: 3, rosterRange: "K10:K22" },
    { slot: 4, rosterRange: "O10:O22" },
    { slot: 5, rosterRange: "C27:C39" },
    { slot: 6, rosterRange: "G27:G39" },
    { slot: 7, rosterRange: "K27:K39" },
    { slot: 8, rosterRange: "O27:O39" }
  ],
  "the reader must scan every Season IV team roster range"
);

console.log("Roster lock sheet-reader tests passed.");
