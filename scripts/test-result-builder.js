const assert = require("assert");

const {
  ACTIVE_RESULT_BUILDER_STATUSES,
  RESULT_BUILDER_COMMENCE_JOB_TYPE,
  RESULT_BUILDER_LINK_JOB_TYPE,
  RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE,
  RESULT_BUILDER_START_JOB_TYPE,
  activeResultBuilder,
  activeResultBuilders,
  builderSetWins,
  parseBuilderSetScore,
  resultBuilderForMatch,
  resultBuilderJobId,
  resultBuilderSchedule,
  resultBuilderRoute,
  resultBuilderWinnerDecided,
  upsertResultBuilderRecord
} = require("../src/result-builder");
const {
  createCommands,
  finalSetupChecksDescription,
  firstSubBoxDescription,
  manualSetupCommandLines,
  mapCleanupDescription,
  matchRulesQuickCheckDescription,
  preMatchPlayerInspectionDescription,
  refreshedMatchLinkNotice,
  resultBuilderLeadershipSummary,
  resultBuilderScoreDescription,
  resultBuilderMatchLinkContent,
  resultBuilderMatchLinkPromptDescription,
  resultBuilderQuoterUsername,
  resultBuilderResultWithCurrentOfficials,
  secondSubBoxDescription,
  scorePromptRow
} = require("../src/bot");

const start = Date.parse("2026-08-22T09:00:00.000Z") / 1000;
const data = {
  season: { id: "s4" },
  matches: [
    {
      id: "enabled",
      season_id: "s4",
      status: "scheduled",
      start_timestamp: start,
      team_a_id: "a",
      team_b_id: "b"
    },
    {
      id: "disabled",
      season_id: "s4",
      status: "scheduled",
      start_timestamp: start,
      team_a_id: "a",
      team_b_id: "b"
    }
  ]
};

const jobs = resultBuilderSchedule(data, ["enabled"]);
assert.deepStrictEqual(jobs.map((job) => job.type), [
  RESULT_BUILDER_START_JOB_TYPE,
  RESULT_BUILDER_LINK_JOB_TYPE,
  RESULT_BUILDER_COMMENCE_JOB_TYPE
]);
assert.strictEqual(jobs[0].dueAt.toISOString(), "2026-08-22T08:30:00.000Z");
assert.strictEqual(jobs[1].dueAt.toISOString(), "2026-08-22T08:50:00.000Z");
assert.strictEqual(jobs[2].dueAt.toISOString(), "2026-08-22T09:00:00.000Z");
assert.strictEqual(
  resultBuilderSchedule(data).length,
  6,
  "omitting an allowlist must schedule every eligible league match"
);

assert.deepStrictEqual(parseBuilderSetScore(" 25  -  19 "), {
  team_a_score: 25,
  team_b_score: 19
});
assert.deepStrictEqual(parseBuilderSetScore("16:25"), {
  team_a_score: 16,
  team_b_score: 25
});
assert.throws(() => parseBuilderSetScore("25 to 19"), /team A - team B/);

const splitSets = [
  { team_a_score: 25, team_b_score: 19 },
  { team_a_score: 20, team_b_score: 25 }
];
assert.deepStrictEqual(builderSetWins(splitSets), { teamA: 1, teamB: 1 });
assert.strictEqual(resultBuilderWinnerDecided("BO3", splitSets), false);
assert.strictEqual(
  resultBuilderWinnerDecided("BO3", [
    ...splitSets,
    { team_a_score: 25, team_b_score: 21 }
  ]),
  true
);
assert.strictEqual(
  resultBuilderWinnerDecided("BO3", [
    { team_a_score: 25, team_b_score: 10 },
    { team_a_score: 25, team_b_score: 11 }
  ]),
  true
);

let state = upsertResultBuilderRecord({}, {
  match_id: "enabled",
  status: "awaiting_score",
  sets: []
});
assert.strictEqual(resultBuilderForMatch(state, "enabled").status, "awaiting_score");
assert.strictEqual(activeResultBuilder(state).match_id, "enabled");
state = upsertResultBuilderRecord(state, {
  match_id: "enabled-2",
  status: "awaiting_initial_link"
});
assert.deepStrictEqual(activeResultBuilders(state).map((builder) => builder.match_id), [
  "enabled",
  "enabled-2"
]);
assert.deepStrictEqual(resultBuilderRoute({ secondaryMatchIds: ["enabled-2"] }, "enabled"), {
  key: "primary",
  slotIndex: 1,
  officialsChannelKind: "resultBuilder",
  matchLinksChannelKind: "matchLinks",
  matchLinksWebhookKind: "matchLinks"
});
assert.strictEqual(
  resultBuilderRoute({ secondaryMatchIds: ["enabled-2"] }, "enabled-2").officialsChannelKind,
  "resultBuilder2"
);
assert.deepStrictEqual(
  resultBuilderRoute({
    slots: [{
      key: "slot1",
      officialsChannelKind: "resultBuilder",
      matchLinksChannelKind: "matchLinks",
      matchLinksWebhookKind: "matchLinks"
    }, {
      key: "slot2",
      officialsChannelKind: "resultBuilder2",
      matchLinksChannelKind: "matchLinks2",
      matchLinksWebhookKind: "matchLinks2"
    }, {
      key: "slot3",
      officialsChannelKind: "resultBuilder3",
      matchLinksChannelKind: "matchLinks3",
      matchLinksWebhookKind: "matchLinks3"
    }]
  }, "enabled-3", 3),
  {
    key: "slot3",
    slotIndex: 3,
    officialsChannelKind: "resultBuilder3",
    matchLinksChannelKind: "matchLinks3",
    matchLinksWebhookKind: "matchLinks3"
  }
);
state = upsertResultBuilderRecord(state, {
  match_id: "enabled",
  status: "hidden"
});
assert.strictEqual(resultBuilderForMatch(state, "enabled").status, "hidden");
assert.strictEqual(activeResultBuilder(state).match_id, "enabled-2");
state = upsertResultBuilderRecord(state, { match_id: "enabled-2", status: "hidden" });
assert.strictEqual(activeResultBuilder(state), null);

for (const setupStatus of [
  "awaiting_setup_macro",
  "awaiting_autohotkey",
  "awaiting_manual_setup",
  "awaiting_setup_commands",
  "awaiting_map_cleanup",
  "awaiting_sub_box_one",
  "awaiting_sub_box_two",
  "awaiting_setup_confirmation"
]) {
  assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has(setupStatus));
}
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("awaiting_initial_link"));
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("awaiting_match_link"));
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("awaiting_setup_start"));
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("awaiting_preflight_link"));
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("preflight_confirmed"));
assert.ok(ACTIVE_RESULT_BUILDER_STATUSES.has("awaiting_result_preview"));
assert.strictEqual(
  resultBuilderJobId(RESULT_BUILDER_PREFLIGHT_HIDE_JOB_TYPE, "enabled"),
  "result-builder:preflight-hide:enabled"
);

const commandNames = new Set(createCommands().map((command) => command.name));
for (const commandName of ["setlink", "resultofficials", "resultmvps"]) {
  assert.ok(commandNames.has(commandName), `/${commandName} must be registered`);
}
const resultMvps = createCommands().find((command) => command.name === "resultmvps");
const setLink = createCommands().find((command) => command.name === "setlink");
assert.deepStrictEqual(setLink.options.map((option) => option.name), ["link", "owner"]);
assert.strictEqual(setLink.options[0].required, true);
assert.strictEqual(setLink.options[1].required, false);
assert.strictEqual(setLink.options[1].type, 6);
assert.deepStrictEqual(resultMvps.options.map((option) => option.name), [
  "wmvp",
  "lmvp",
  "wmvp_2",
  "lmvp_2"
]);
for (const option of resultMvps.options) {
  assert.strictEqual(option.required, false);
  assert.strictEqual(option.type, 6, `${option.name} must be a Discord user option`);
}

const preservedPreview = resultBuilderResultWithCurrentOfficials({
  sets: [{ team_a_score: 0, team_b_score: 25 }],
  quote: "Submitted quote",
  winner_team_id: "b",
  staff: { main_referee: "old", side_referees: [], recorder: "old", streamer: null }
}, {
  main_referee: "main",
  side_referee: "side",
  recorder: "recorder",
  streamer: "streamer"
});
assert.deepStrictEqual(preservedPreview, {
  sets: [{ team_a_score: 0, team_b_score: 25 }],
  quote: "Submitted quote",
  winner_team_id: "b",
  staff: {
    main_referee: "main",
    side_referees: ["side"],
    recorder: "recorder",
    streamer: "streamer"
  }
});

const linkData = {
  season: { league_name: "AVL", season_roman: "IV" },
  teams: [
    { id: "a", name: "Samplecity", emoji: "<:samplecity:1>", discord_role_id: "111" },
    { id: "b", name: "DemoClub14", emoji: "<:democlub14:2>", discord_role_id: "222" }
  ]
};
const linkMatch = {
  id: "enabled",
  team_a_id: "a",
  team_b_id: "b",
  stage_type: "qualifiers",
  round_number: 3,
  match_number: 2,
  start_timestamp: start
};
const promptDescription = resultBuilderMatchLinkPromptDescription(linkData, linkMatch);
assert.match(promptDescription, /Thank you for claiming \*\*Samplecity VS\. DemoClub14\*\*!/);
assert.match(promptDescription, /Use `\/setlink` and paste/);
assert.match(promptDescription, /optionally select the server owner/);
assert.doesNotMatch(promptDescription, /roll|region is \*\*OCE\*\*/i);
const linkContent = resultBuilderMatchLinkContent(
  linkData,
  linkMatch,
  {
    match_link: "https://www.roblox.com/share?code=test&type=Server",
    ps_owner_user_id: "333",
    officials: {
      main_referee: "333",
      side_referee: null,
      recorder: "444",
      streamer: null
    }
  }
);
assert.match(linkContent, /`AVL Season IV - Round III Qualifiers: Match 2`/);
assert.match(linkContent, /# <:samplecity:1> Samplecity VS\. DemoClub14 <:democlub14:2>/);
assert.match(linkContent, /Main Referee: <@333>/);
assert.match(linkContent, /Side Referee: N\/A/);
assert.match(linkContent, /-# \|\|<@&111><@&222>\|\|/);
assert.match(linkContent, /> <https:\/\/www\.roblox\.com\/share\?code=test&type=Server>/);
assert.doesNotMatch(linkContent, /\]\(<https:\/\/www\.roblox\.com/);
const firstRefreshContent = resultBuilderMatchLinkContent(
  linkData,
  linkMatch,
  {
    match_link: "https://www.roblox.com/share?code=refreshed&type=Server",
    captain_link_level: 1,
    officials: {}
  }
);
assert.match(firstRefreshContent, /Captains, Vice Captains, and assigned match officials/);
const secondRefreshContent = resultBuilderMatchLinkContent(
  linkData,
  linkMatch,
  {
    match_link: "https://www.roblox.com/share?code=refreshed-again&type=Server",
    captain_link_level: 2,
    officials: {}
  }
);
assert.match(secondRefreshContent, /Captains and assigned match officials/);

const button = scorePromptRow("enabled", {
  status: "awaiting_score",
  captain_link_level: 0,
  sets: []
}).toJSON().components[0];
assert.strictEqual(button.label, "Refresh Link");
assert.strictEqual(button.disabled, false);
const disabledButton = scorePromptRow("enabled", {
  status: "awaiting_captain_link",
  captain_link_level: 0,
  pending_captain_link_level: 1,
  sets: []
}).toJSON().components[0];
assert.strictEqual(disabledButton.disabled, true);
const secondButton = scorePromptRow("enabled", {
  status: "awaiting_score",
  captain_link_level: 1,
  sets: []
}).toJSON().components[0];
assert.strictEqual(secondButton.label, "Refresh Link (2)");

const leadershipData = {
  ...linkData,
  seasonTeams: [{
    season_id: "s4",
    team_id: "a",
    status: "active",
    captain_person_id: "captain",
    vice_captain_person_ids: ["vice"]
  }],
  people: [
    { id: "captain", roblox_username: "CaptainUser", roblox_display_name: "Captain Display" },
    { id: "vice", roblox_username: "ViceUser", roblox_display_name: "Vice Display" },
    { id: "quoter", discord_id: "333", roblox_username: "exampleoperator", display_name: "crit" }
  ]
};
const leadershipSummary = resultBuilderLeadershipSummary(leadershipData, {
  season_id: "s4",
  team_a_id: "a",
  team_b_id: "b"
});
assert.match(leadershipSummary, /Samplecity:\*\* Captain Display \(C\) · Vice Display \(Vice Captain\)/);
assert.doesNotMatch(leadershipSummary, /@CaptainUser|@ViceUser/);
const scoreDescription = resultBuilderScoreDescription(leadershipData, {
  season_id: "s4",
  team_a_id: "a",
  team_b_id: "b"
}, 1, { teamA: 0, teamB: 0 });
assert.match(scoreDescription, /Send the final score for \*\*Set 1\*\* as `25-19`/);
assert.match(scoreDescription, /\*\*Left:\*\* <:samplecity:1> Samplecity/);
assert.match(scoreDescription, /\*\*Series:\*\* 0–0/);
assert.doesNotMatch(scoreDescription, /Team A \/ left score|Current sets|Calls/);

assert.match(mapCleanupDescription(), /First Court.*Third Court.*SpawnLocation/s);
assert.match(mapCleanupDescription(), /`-40, 1, 0`/);
const firstBox = firstSubBoxDescription({ name: "Samplecity", hex_color: "#A61B1B" });
const secondBox = secondSubBoxDescription({ name: "DemoClub14", hex_color: "#09C9CF" });
assert.match(firstBox, /`-50, 0, 37`/);
assert.match(firstBox, /`13\.99, 1\.36, 26\.99`/);
assert.match(firstBox, /team-colour thumbnail/);
assert.doesNotMatch(firstBox, /166, 27, 27|#A61B1B/);
assert.doesNotMatch(firstBox, /189, 132, 255/);
assert.match(secondBox, /`-50, 0, -36`/);
assert.match(secondBox, /team-colour thumbnail/);
assert.doesNotMatch(secondBox, /9, 201, 207|#09C9CF/);
assert.doesNotMatch(secondBox, /248, 248, 248/);
assert.match(secondBox, /backtick/);
assert.match(finalSetupChecksDescription(), /Footprints.*Hitfeed.*Charsuno/s);

const setupCommands = manualSetupCommandLines(
  { name: "Samplecity", brick_color: 1004 },
  { name: "DemoClub14", brick_color: 1010 },
  { brickColor: 1032 },
  ["MainRef", "Recorder"],
  ["SamplecityPlayer"],
  ["DemoClub14Player"]
);
assert.deepStrictEqual(setupCommands.slice(0, 3), [
  'cteam "Samplecity" 1004', 'cteam "DemoClub14" 1010', 'cteam "Referees & Media" 1032'
]);
assert.match(setupCommands[3], /^run f3x me && spectate && footprints on && hitfeed/);
assert.match(setupCommands[3], /pickups lock && autosetup "Samplecity" "DemoClub14" && physics default && backrowjump off$/);
assert.match(setupCommands[4], /^run unff all && team SamplecityPlayer "Samplecity" && team DemoClub14Player "DemoClub14"/);
assert.match(setupCommands[4], /tadmin MainRef && tadmin Recorder$/);

const inspection = preMatchPlayerInspectionDescription();
assert.match(inspection, /reverify it through \*\*Bloxlink\*\* and run `\/avlupdate`/);
assert.match(inspection, /Tommy RH.*Tommy LH/s);
assert.match(inspection, /Default blocky body parts/);
const quickRules = matchRulesQuickCheckDescription();
assert.match(quickRules, /Exactly \*\*6 players\*\*/);
assert.match(quickRules, /2 timeouts and 2 challenges per set/);
assert.match(quickRules, /120 seconds/);

const firstRefreshNotice = refreshedMatchLinkNotice(linkData, linkMatch, 1);
assert.match(firstRefreshNotice, /^\|\|<@&111><@&222>\|\|/);
assert.match(firstRefreshNotice, /## Match Link has been refreshed!\n/);
assert.match(firstRefreshNotice, /only \*\*Captains\*\*, \*\*Vice Captains\*\*, and \*\*match officials\*\*/);
const secondRefreshNotice = refreshedMatchLinkNotice(linkData, linkMatch, 2);
assert.match(secondRefreshNotice, /## Match Link has been refreshed! \(2\)/);
assert.match(secondRefreshNotice, /Vice Captains can no longer view this link/);
assert.match(secondRefreshNotice, /only \*\*Captains\*\* and \*\*match officials\*\*/);

const botSource = require("fs").readFileSync(require("path").join(__dirname, "..", "src", "bot.js"), "utf8");
const productionBuilderSection = botSource.slice(
  botSource.indexOf("function officialsConfirmationRow"),
  botSource.indexOf("function currentResultBuilderSimulationContext")
);
assert.ok(!productionBuilderSection.includes('label: "Timeskip"'));
assert.ok(!productionBuilderSection.includes('"Timeskip"'));
assert.match(productionBuilderSection, /verifiedMatchWebhook[\s\S]*replyToRefreshedMatchLink/);
assert.match(productionBuilderSection, /reverify it through \*\*Bloxlink\*\* and run `\/avlupdate`/);
const resultOfficialsHandler = botSource.slice(
  botSource.indexOf("async function handleResultOfficials"),
  botSource.indexOf("async function handleResultMvps")
);
assert.match(resultOfficialsHandler, /requiresOfficialsConfirmation/);
assert.match(resultOfficialsHandler, /sendResultBuilderResultPreview/);
assert.doesNotMatch(
  resultOfficialsHandler,
  /updateResultBuilder\(match\.id, \{\s*officials,\s*status: "awaiting_officials_confirmation"/
);
const officialReconciliation = botSource.slice(
  botSource.indexOf("async function reconcileResultBuilderOfficials"),
  botSource.indexOf("async function refreshResultBuilderIdentities")
);
assert.match(officialReconciliation, /trackAsLastMessage: false/);
const resultFinalizer = botSource.slice(
  botSource.indexOf("async function finalizeResultBuilder"),
  botSource.indexOf("async function disableResultBuilderScoreControls")
);
assert.ok(
  resultFinalizer.indexOf("await flushDataStore()") < resultFinalizer.indexOf("enqueueResultPost(matchId)"),
  "the authoritative result must be committed before it can be published"
);
assert.match(botSource, /restorePendingResultBuilderPreviews/);
assert.strictEqual(
  resultBuilderQuoterUsername(leadershipData, { id: "333", username: "crit" }),
  "exampleoperator"
);

console.log("Result builder tests passed.");
