const assert = require("assert");
const fs = require("fs");
const path = require("path");

const {
  buildSeasonRosterValueUpdates,
  buildSeasonTeamHeaderUpdates,
  TEAM_LAYOUT_SLOTS
} = require("../src/sheets");
const {
  buildRosterAvailabilityColorSlots,
  buildCurrentSeasonTeamRosterSlots,
  buildCurrentSeasonTeamHeaderSlots
} = require("../src/team-sheet-projection");

function fixtureData() {
  return {
    season: { id: "s4" },
    teams: [
      {
        id: "team_samplegold",
        name: "Samplegold",
        brick_color: 1004,
        hex_color: "#A61B1B",
        spreadsheet_text_color: "White"
      },
      {
        id: "team_sampleblue",
        name: "Sampleblue",
        brick_color: 1006,
        hex_color: "#FF5900",
        spreadsheet_text_color: "#000000"
      }
    ],
    people: [
      { id: "captain", roblox_username: "CaptainRoblox", display_name: "Captain" },
      { id: "player", roblox_username: "PlayerRoblox", display_name: "Player" },
      { id: "fallback", display_name: "DisplayFallback", discord_id: "123456789" }
    ],
    rosterMemberships: [
      {
        id: "membership-captain",
        season_id: "s4",
        team_id: "team_samplegold",
        person_id: "captain",
        role: "captain",
        roster_slot: 1,
        status: "active"
      },
      {
        id: "membership-player",
        season_id: "s4",
        team_id: "team_samplegold",
        person_id: "player",
        role: "player",
        roster_slot: 3,
        status: "active"
      },
      {
        id: "membership-closed",
        season_id: "s4",
        team_id: "team_samplegold",
        person_id: "fallback",
        role: "player",
        roster_slot: 4,
        status: "closed"
      },
      {
        id: "membership-fallback",
        season_id: "s4",
        team_id: "team_sampleblue",
        person_id: "fallback",
        role: "vice_captain",
        roster_slot: 2,
        status: "active"
      }
    ],
    seasonTeams: [
      {
        season_id: "s4",
        team_id: "team_samplegold",
        status: "active",
        slot_number: 1,
        captain_slot_text: null
      },
      {
        season_id: "s4",
        team_id: "team_sampleblue",
        status: "active",
        slot_number: 6
      }
    ]
  };
}

function testProjectionUsesPersistedTeamBranding() {
  const slots = buildCurrentSeasonTeamHeaderSlots(fixtureData(), "s4");

  assert.deepStrictEqual(slots[0], {
    slot: 1,
    teamName: "Samplegold",
    teamText: "Samplegold | 1004",
    hexColor: "#A61B1B",
    textColorHex: "#FFFFFF"
  });
  assert.deepStrictEqual(slots[5], {
    slot: 6,
    teamName: "Sampleblue",
    teamText: "Sampleblue | 1006",
    hexColor: "#FF5900",
    textColorHex: "#000000"
  });
  assert.strictEqual(slots.length, 8);
}

function testHeaderUpdatesCannotTouchRosterCells() {
  const slots = buildCurrentSeasonTeamHeaderSlots(fixtureData(), "s4");
  const { valueUpdates, formatRequests } = buildSeasonTeamHeaderUpdates(slots, {
    title: "TEAMS",
    sheetId: 42
  });
  const updatedRanges = valueUpdates.map((item) => item.range);
  const rosterRanges = TEAM_LAYOUT_SLOTS.map((item) => `TEAMS!${item.rosterRange}`);

  assert(updatedRanges.includes("TEAMS!B8"));
  assert(updatedRanges.includes("TEAMS!F25"));
  assert(updatedRanges.every((range) => !range.startsWith("MAIN!")));
  assert.strictEqual(valueUpdates.length, 8);
  assert.strictEqual(formatRequests.length, 8);
  assert(rosterRanges.every((range) => !updatedRanges.includes(range)));
  assert(!JSON.stringify({ valueUpdates, formatRequests }).includes("#2B2727"));

  for (const request of formatRequests) {
    const range = request.repeatCell.range;
    assert.strictEqual(range.endRowIndex - range.startRowIndex, 1);
    assert.strictEqual(range.endColumnIndex - range.startColumnIndex, 1);
    assert.strictEqual(
      request.repeatCell.fields,
      "userEnteredFormat(backgroundColor,textFormat.foregroundColor,textFormat.bold)"
    );
  }

  const firstFormat = formatRequests[0].repeatCell.cell.userEnteredFormat;
  assert(Math.abs(firstFormat.backgroundColor.red - 166 / 255) < 1e-9);
  assert(Math.abs(firstFormat.backgroundColor.green - 27 / 255) < 1e-9);
  assert(Math.abs(firstFormat.backgroundColor.blue - 27 / 255) < 1e-9);
}

function testOnlyExplicitHeaderSlotsAreWritten() {
  const samplegold = buildCurrentSeasonTeamHeaderSlots(fixtureData(), "s4")[0];
  const { valueUpdates, formatRequests } = buildSeasonTeamHeaderUpdates([samplegold], {
    title: "TEAMS",
    sheetId: 42
  });

  assert.deepStrictEqual(valueUpdates, [
    { range: "TEAMS!B8", values: [["Samplegold | 1004"]] }
  ]);
  assert.strictEqual(formatRequests.length, 1);
}

function testRosterProjectionWritesOnlyRosterValues() {
  const slots = buildCurrentSeasonTeamRosterSlots(fixtureData(), "s4");
  const updates = buildSeasonRosterValueUpdates(slots, { title: "TEAMS" });

  assert.strictEqual(slots.length, 8);
  assert.deepStrictEqual(slots[0].rosterValues.slice(0, 4), [
    "CaptainRoblox",
    "",
    "PlayerRoblox",
    ""
  ]);
  assert.deepStrictEqual(slots[5].rosterValues.slice(0, 3), [
    "",
    "DisplayFallback",
    ""
  ]);
  assert.deepStrictEqual(
    updates.map((item) => item.range),
    TEAM_LAYOUT_SLOTS.map((item) => `TEAMS!${item.rosterRange}`)
  );
  assert(updates.every((item) => item.values.length === 13));
  assert.deepStrictEqual(Object.keys(updates[0]).sort(), ["range", "values"]);
  assert(
    !JSON.stringify(updates).includes("userEnteredFormat"),
    "roster value synchronization must not alter roster-lock formatting"
  );
}

function testEliminatedCaptainPlaceholderUsesOnlyEmptyCaptainSlot() {
  const data = fixtureData();
  data.seasonTeams[0].captain_slot_text = "[ELIMINATED]";
  data.rosterMemberships[0].status = "transferred";
  const slots = buildCurrentSeasonTeamRosterSlots(data, "s4");

  assert.deepStrictEqual(slots[0].rosterValues.slice(0, 4), [
    "[ELIMINATED]",
    "",
    "PlayerRoblox",
    ""
  ]);

  data.rosterMemberships[0].status = "active";
  assert.strictEqual(
    buildCurrentSeasonTeamRosterSlots(data, "s4")[0].rosterValues[0],
    "CaptainRoblox",
    "an active Captain must take precedence over an old placeholder"
  );
}

function testRosterAvailabilityColorsFollowDiscordMembership() {
  const data = fixtureData();
  data.people[0].discord_id = "captain-discord";
  data.people[1].discord_id = "player-discord";
  const slots = buildRosterAvailabilityColorSlots(
    data,
    new Set(["player-discord", "123456789"]),
    "s4"
  );

  assert.deepStrictEqual(slots[0].rosterTextColors.slice(0, 4), [
    "#FFFF00",
    null,
    "#E5EDFF",
    null
  ]);
  assert.deepStrictEqual(slots[5].rosterTextColors.slice(0, 3), [
    null,
    "#E5EDFF",
    null
  ]);
  assert.strictEqual(slots.length, 8);
}

function testRosterMutationSyncIsEnabled() {
  const source = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
  const rosterSync = /async function syncTeamsSheetWarning\(\) \{[\s\S]*?async function syncCurrentSeasonTeamHeadersWarning/.exec(source);
  const teamEdit = /async function handleAvlTeamEditCommand[\s\S]*?async function handleTeamIconCommand/.exec(source);

  assert(rosterSync, "expected ordinary roster synchronization helper");
  assert(rosterSync[0].includes("buildCurrentSeasonTeamRosterSlots"));
  assert(rosterSync[0].includes("syncSeasonRosterValues"));
  assert(rosterSync[0].includes("syncRosterAvailabilityColors"));
  assert(teamEdit, "expected /avlteamedit handler source");
  assert(teamEdit[0].includes("syncCurrentSeasonTeamHeadersWarning()"));
  assert(!teamEdit[0].includes("syncTeamsSheetWarning()"));
  assert.match(
    source,
    /client\.once\("clientReady"[\s\S]*?syncCurrentSeasonTeamHeadersWarning\(\)/,
    "startup must reconcile persisted team branding back to the header-only projection"
  );
  assert.match(
    source,
    /client\.once\("clientReady"[\s\S]*?const rosterSheetsWarning = await syncTeamsSheetWarning\(\)/,
    "startup must repair visible roster values from persisted memberships"
  );
}

testProjectionUsesPersistedTeamBranding();
testHeaderUpdatesCannotTouchRosterCells();
testOnlyExplicitHeaderSlotsAreWritten();
testRosterProjectionWritesOnlyRosterValues();
testEliminatedCaptainPlaceholderUsesOnlyEmptyCaptainSlot();
testRosterAvailabilityColorsFollowDiscordMembership();
testRosterMutationSyncIsEnabled();

console.log("Team header sheet synchronization regression checks passed.");
