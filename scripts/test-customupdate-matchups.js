const assert = require("assert");

const {
  currentPublicationMatch,
  publicationLinkMatches,
  canonicalGuildEmoji,
  createCommands,
  currentSeasonNativePickemPollCount,
  sampleblueBrandingEmojiRepairPlan,
  isAllStarsMatch,
  isSampleblueCustomUpdatePost,
  mergePickemGfxMetadata,
  pickemGfxFile,
  pickemPollPayload,
  replaceSampleblueEmojiPlaceholders,
  selectGuildEmoji,
  validatedYoutubeUrl
} = require("../src/bot");
const {
  renderPickemAnnouncement,
  renderPickemCloseNotice,
  renderLeagueStatsPost,
  renderLeagueVodPost,
  renderRescheduleRequest
} = require("../src/renderers");

const teamA = {
  id: "team-a",
  name: "Alpha",
  emoji: "<:alpha:10000853846249649>",
  discord_role_id: "10000794860233790"
};
const teamB = {
  id: "team-b",
  name: "Bravo",
  emoji: "<a:bravo:10000362356407372>",
  discord_role_id: "10000027526983998"
};
const match = {
  id: "s4-q-r1-m1",
  reference_id: "S4-Q-R1-M1",
  season_id: "s4",
  stage: "qualifiers",
  round: 1,
  match_number: 1,
  series_type: "BO3",
  team_a_id: teamA.id,
  team_b_id: teamB.id,
  start_timestamp: 1785686400
};
const data = {
  season: {
    id: "s4",
    league_name: "AVL",
    season_roman: "IV",
    timezone: "Australia/Brisbane",
    matchups_channel_name: "league-matchups",
    updates_channel_name: "updates"
  },
  teams: [teamA, teamB],
  matches: [match, { id: "s3-q-r1-m1", season_id: "s3" }],
  reschedule_requests: [],
  state: {
    posts: [
      { kind: "matchup", match_id: match.id, message_id: "matchup-message" },
      {
        kind: "pickem_announcement",
        match_id: match.id,
        message_id: "pickem-message",
        pickem_gfx: { credit_user_id: "10001044796536032" }
      },
      { kind: "reschedule_request", match_id: match.id, message_id: "reschedule-message" },
      { kind: "pickem_poll", match_id: match.id, message_id: "poll-message" },
      { kind: "pickem_close_notice", match_id: match.id, message_id: "close-message" },
      { kind: "matchup", match_id: "s3-q-r1-m1", message_id: "old-message" },
      { kind: "matchup", match_id: match.id, message_id: null }
    ]
  }
};

assert.strictEqual(currentSeasonNativePickemPollCount(data), 1);

const emojis = [
  { id: "111", name: "alpha", animated: false },
  { id: "222", name: "bravo", animated: true },
  { id: "333", name: "duplicate", animated: false },
  { id: "444", name: "duplicate", animated: false }
];
assert.strictEqual(selectGuildEmoji(emojis, "<:alpha:111>").id, "111");
assert.strictEqual(selectGuildEmoji(emojis, "222").id, "222");
assert.strictEqual(selectGuildEmoji(emojis, ":alpha:").id, "111");
assert.strictEqual(canonicalGuildEmoji(emojis[0]), "<:alpha:111>");
assert.strictEqual(canonicalGuildEmoji(emojis[1]), "<a:bravo:222>");
assert.throws(() => selectGuildEmoji(emojis, "duplicate"), /More than one/);
assert.throws(() => selectGuildEmoji(emojis, "999"), /does not belong/);

const pickem = renderPickemAnnouncement(data, match);
assert.match(
  pickem,
  /# <:alpha:10000853846249649> Alpha VS\. Bravo <a:bravo:10000362356407372>/
);
assert.match(
  pickem,
  /\[AVL Season IV Spreadsheet > Teams\]\(<https:\/\/example\.invalid\/configure\/s4-public-sheet-url>\)/
);
assert.ok(!pickem.includes("edit?usp=sharing"));
assert.ok(pickem.includes(`To be played on <t:${match.start_timestamp}:F> <t:${match.start_timestamp}:R>.`));
assert.ok(pickem.endsWith("-# *GFX Credits: <@10001044796536032>*"));
assert.strictEqual(
  renderPickemCloseNotice(match),
  `Poll closes on <t:${match.start_timestamp}:F> <t:${match.start_timestamp}:R>.`
);

const mediaResult = {
  vod_url: "https://www.youtube.com/watch?v=abc123",
  stats_url: "https://example.com/stats/match-1",
  stat_tracker_user_id: "10000494508622215",
  staff: { recorder: "10000937559359712" }
};
assert.match(
  renderLeagueVodPost(data, match, mediaResult),
  /<:alpha:10000853846249649> Alpha VS\. Bravo <a:bravo:10000362356407372>/
);
assert.match(renderLeagueStatsPost(data, match, mediaResult), /Stat Tracker: <@10000494508622215>/);

const previewSource = require("fs").readFileSync(
  require.resolve("./preview-commence"),
  "utf8"
);
assert.doesNotMatch(previewSource, /renderRoundAnnouncement/);
assert.doesNotMatch(
  require("fs").readFileSync(require.resolve("../src/bot"), "utf8"),
  /upsertRoundAnnouncementPost/
);

const poll = pickemPollPayload(data, match, match.start_timestamp);
assert.deepStrictEqual(poll.answers, [
  { text: "Alpha", emoji: { name: "alpha", id: "10000853846249649" } },
  { text: "Bravo", emoji: { name: "bravo", id: "10000362356407372" } }
]);

const reschedule = renderRescheduleRequest(data, match, {
  id: "request-1",
  requester_user_id: "10001044796536032",
  requester_role_label: "Council",
  new_timestamp: match.start_timestamp + 3600,
  status: "pending"
});
assert.match(
  reschedule,
  /## <:alpha:10000853846249649> \*\*Alpha\*\* VS\. \*\*Bravo\*\* <a:bravo:10000362356407372>/
);
assert.ok(!reschedule.match(/## .*<@&/), "role mentions must not be in the reschedule matchup line");
assert.ok(
  reschedule.endsWith(
    "-# \u200E \u200E\n-# ||<@&10000794860233790><@&10000027526983998>||\n-# \u200E \u200E"
  ),
  "pending reschedules must have one spacer before and after the team role pings"
);

const willOfArc = {
  id: "will-of-arc",
  name: "THE WILL OF ARC",
  emoji: "<:thewillofarc:10000894242886925>",
  discord_role_id: "10001024276007694"
};
const samplegold = {
  id: "samplegold",
  name: "Samplegold",
  emoji: "<:samplegold:10000726194040764>",
  discord_role_id: "10000163716902293"
};
const roundTwoMatch = {
  id: "s4-q-r2-m3",
  season_id: "s4",
  stage_type: "qualifiers",
  round_number: 2,
  match_number: 3,
  series_type: "BO3",
  team_a_id: willOfArc.id,
  team_b_id: samplegold.id
};
const roundTwoData = {
  ...data,
  teams: [willOfArc, samplegold]
};
const separator = "\u23AF".repeat(52);
assert.strictEqual(
  renderRescheduleRequest(roundTwoData, roundTwoMatch, {
    id: "round-two-request",
    requester_user_id: "10000009175639481",
    requester_team_id: samplegold.id,
    requester_role_label: "Captain",
    new_timestamp: 1786867200,
    status: "pending"
  }),
  [
    "`AVL Season IV - Round II Qualifiers: Match 3 [BO3]`",
    "# Match Reschedule Request",
    "## <:thewillofarc:10000894242886925> **THE WILL OF ARC** VS. **Samplegold** <:samplegold:10000726194040764>",
    "<@10000009175639481> from **Samplegold [Captain]** has requested to reschedule the match to a new time.",
    "### Status: Pending \u23F3",
    separator,
    "### \u{1F4C5} Requested Time: <t:1786867200:F>",
    "-# Global Date: Sunday, 16/08/2026",
    "-# Global Time: 6:00 PM GMT+10",
    "-# Reference: <t:1786867200:R>",
    "-# \u200E \u200E ",
    separator,
    "## Do you agree to reschedule the match to this time?",
    "Note: Captains and Vice Captains can accept or deny the reschedule request.",
    "-# \u200E \u200E",
    "-# ||<@&10001024276007694><@&10000163716902293>||",
    "-# \u200E \u200E"
  ].join("\n")
);

const commandNames = createCommands().map((command) => command.name);
assert.ok(!commandNames.includes("teamemoji"));
assert.ok(commandNames.includes("pickemsgfx"));
assert.ok(commandNames.includes("avlcommence"));

const teamEditCommand = createCommands()
  .find((command) => command.name === "avlteamedit")
  .toJSON();
const teamEditEmojiOption = teamEditCommand.options.find(
  (option) => option.name === "emoji"
);
assert.ok(teamEditEmojiOption, "/avlteamedit must expose the emoji option");
assert.strictEqual(teamEditEmojiOption.required, false);

const customUpdateCommand = createCommands()
  .find((command) => command.name === "customupdate")
  .toJSON();
assert.match(customUpdateCommand.description, /refresh sampleblue emojis/i);

const sampleteam = {
  id: "team-sampleteam",
  name: "Sampleblue",
  emoji: "<:sampleblue:2>",
  icon_url: "https://cdn.discordapp.com/attachments/archive/sampleblue.png"
};
const historicalMatch = {
  id: "s4-q-r1-m2",
  team_a_id: sampleteam.id,
  team_b_id: teamB.id,
  status: "completed",
  completed_at: "2026-08-08T10:00:00.000Z"
};
const futureSampleblueMatch = {
  ...historicalMatch,
  id: "s4-q-r2-m1",
  status: "scheduled"
};
const sampleblueData = {
  ...data,
  season: { ...data.season, id: "s4" },
  teams: [sampleteam, teamB],
  matches: [historicalMatch, futureSampleblueMatch],
  transactions: []
};
historicalMatch.season_id = "s4";
historicalMatch.team_branding = {
  team_a: {
    id: sampleteam.id,
    name: "Sampleblue",
    emoji: "<:sampleblue:old>",
    icon_url: sampleteam.icon_url
  },
  team_b: {
    id: teamB.id,
    name: teamB.name,
    emoji: teamB.emoji,
    icon_url: null
  }
};
futureSampleblueMatch.season_id = "s4";
const currentSampleblueEmoji = "<:sampleblue:10000085244037802>";
const repairPlan = sampleblueBrandingEmojiRepairPlan(
  sampleblueData,
  sampleteam.id,
  currentSampleblueEmoji
);
assert.deepStrictEqual(repairPlan, [{
  matchId: historicalMatch.id,
  team_branding: {
    team_a: {
      id: sampleteam.id,
      name: "Sampleblue",
      emoji: currentSampleblueEmoji,
      icon_url: sampleteam.icon_url
    },
    team_b: {
      id: teamB.id,
      name: "Bravo",
      emoji: "<a:bravo:10000362356407372>",
      icon_url: null
    }
  }
}]);
for (const kind of [
  "matchup",
  "pickem_announcement",
  "result",
  "reschedule_request",
  "vod",
  "stats",
  "update",
  "reminder_day_match",
  "reminder_one_hour"
]) {
  assert.strictEqual(
    isSampleblueCustomUpdatePost(
      sampleblueData,
      { kind, match_id: historicalMatch.id },
      sampleteam.id
    ),
    true,
    `${kind} must be refreshed for Sampleblue`
  );
}
assert.strictEqual(
  isSampleblueCustomUpdatePost(
    sampleblueData,
    { kind: "pickem_close_notice", match_id: futureSampleblueMatch.id },
    sampleteam.id
  ),
  false
);

assert.strictEqual(
  validatedYoutubeUrl("https://youtu.be/6aMfb-SLxds"),
  "https://www.youtube.com/watch?v=6aMfb-SLxds"
);
assert.strictEqual(
  validatedYoutubeUrl("https://youtu.be/6aMfb-SLxds?si=tracking"),
  "https://www.youtube.com/watch?v=6aMfb-SLxds"
);
assert.strictEqual(
  validatedYoutubeUrl("https://www.youtube.com/watch?v=6aMfb-SLxds"),
  "https://www.youtube.com/watch?v=6aMfb-SLxds"
);
assert.throws(() => validatedYoutubeUrl("https://youtu.be/"), /identify a YouTube video/);

assert.strictEqual(
  replaceSampleblueEmojiPlaceholders(
    "<:sampleblue:111> Sampleblue :sampleblue: \\:sampleblue: <:other:222>",
    currentSampleblueEmoji
  ),
  `${currentSampleblueEmoji} Sampleblue ${currentSampleblueEmoji} ${currentSampleblueEmoji} <:other:222>`
);
assert.strictEqual(
  replaceSampleblueEmojiPlaceholders(currentSampleblueEmoji, currentSampleblueEmoji),
  currentSampleblueEmoji
);

const pickemsGfxCommand = createCommands()
  .find((command) => command.name === "pickemsgfx")
  .toJSON();
assert.deepStrictEqual(
  pickemsGfxCommand.options.map((option) => [option.name, Boolean(option.required)]),
  [["id", true], ["gfx", false], ["credit", false], ["alt", false]]
);
assert.strictEqual(pickemsGfxCommand.options[1].type, 11);
assert.strictEqual(pickemsGfxCommand.options[2].type, 6);
assert.strictEqual(pickemsGfxCommand.options[3].type, 3);

assert.strictEqual(isAllStarsMatch({ stage_type: "all_stars" }), true);
assert.strictEqual(isAllStarsMatch({ stage_type: "All Stars" }), true);
assert.strictEqual(isAllStarsMatch({ stage_type: "qualifiers" }), false);

assert.deepStrictEqual(
  pickemGfxFile(
    {
      url: "https://cdn.discordapp.com/attachments/example/gfx.png",
      name: "gfx.png",
      contentType: "image/png"
    },
    "Accessible match graphic"
  ),
  {
    attachment: "https://cdn.discordapp.com/attachments/example/gfx.png",
    name: "gfx.png",
    description: "Accessible match graphic"
  }
);
assert.throws(
  () => pickemGfxFile({ url: "https://example.com/file.txt", name: "file.txt" }),
  /must be an image/
);

const initialGfx = {
  attachment_id: "attachment-1",
  filename: "gfx.png",
  credit_user_id: "credit-1",
  alt_text: "Original alt"
};
assert.deepStrictEqual(
  mergePickemGfxMetadata(initialGfx, { creditUserId: "credit-2" }, "updated"),
  {
    ...initialGfx,
    credit_user_id: "credit-2",
    updated_at: "updated"
  }
);
assert.deepStrictEqual(
  mergePickemGfxMetadata(initialGfx, { altText: "New alt" }, "updated"),
  {
    ...initialGfx,
    alt_text: "New alt",
    updated_at: "updated"
  }
);

console.log("Pick'em, team refresh, and announcement rendering tests passed.");

const archive = { season: { id: "s5" }, matches: [
  { id: "live", season_id: "s5" }, { id: "old", season_id: "s2" },
  { id: "import", season_id: "s5", historical_only: true }
] };
assert.equal(currentPublicationMatch(archive, "live").id, "live");
for (const stale of ["old", "import", "missing"]) assert.equal(currentPublicationMatch(archive, stale), undefined);
const vod = "https://www.youtube.com/watch?v=nRPibwJue34";
assert(publicationLinkMatches("Rewatch <https://youtu.be/nRPibwJue34?t=30>", vod, "vod"));
assert(!publicationLinkMatches("https://example.org/?next=" + vod, vod, "vod"));
