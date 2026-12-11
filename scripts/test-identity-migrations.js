const assert = require("assert");

const {
  planDuplicateDiscordPeopleDocuments
} = require("../src/identity-migrations");

const documents = {
  people: [
    {
      id: "historical",
      discord_id: "123",
      display_name: "Historical",
      roblox_username: "RobloxName",
      requires_roster_add_consent: true
    },
    {
      id: "active",
      discord_id: "123",
      display_name: "Current"
    },
    { id: "unrelated", discord_id: "456", display_name: "Unrelated" }
  ],
  roster_memberships: [
    {
      id: "membership",
      season_id: "s4",
      team_id: "team",
      person_id: "active",
      status: "active",
      roster_slot: 3,
      role: "player"
    }
  ],
  season_teams: [
    {
      captain_person_id: "historical",
      vice_captain_person_ids: ["historical", "active"]
    }
  ],
  transactions: [
    {
      person_id: "historical",
      nested: { previous_captain_person_id: "historical" }
    }
  ],
  state: {
    posts: [{ assignment_snapshot: [{ person_id: "historical" }] }]
  }
};

const plan = planDuplicateDiscordPeopleDocuments(documents);

assert.strictEqual(plan.applied, true);
assert.deepStrictEqual(plan.merges, [
  {
    discordId: "123",
    canonicalPersonId: "active",
    removedPersonIds: ["historical"]
  }
]);
assert.deepStrictEqual(
  plan.documents.people.map((person) => person.id),
  ["active", "unrelated"]
);
assert.strictEqual(plan.documents.people[0].display_name, "Current");
assert.strictEqual(plan.documents.people[0].roblox_username, "RobloxName");
assert.strictEqual(plan.documents.people[0].requires_roster_add_consent, true);
assert.strictEqual(plan.documents.season_teams[0].captain_person_id, "active");
assert.deepStrictEqual(plan.documents.season_teams[0].vice_captain_person_ids, ["active"]);
assert.strictEqual(plan.documents.transactions[0].person_id, "active");
assert.strictEqual(
  plan.documents.transactions[0].nested.previous_captain_person_id,
  "active"
);
assert.strictEqual(
  plan.documents.state.posts[0].assignment_snapshot[0].person_id,
  "active"
);

assert.throws(
  () => planDuplicateDiscordPeopleDocuments({
    people: [
      { id: "one", discord_id: "789" },
      { id: "two", discord_id: "789" }
    ],
    roster_memberships: [
      { person_id: "one", status: "active" },
      { person_id: "two", status: "active" }
    ]
  }),
  /multiple duplicate people have active memberships/
);

console.log("Identity migration tests passed.");
