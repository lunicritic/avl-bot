const MERGE_DUPLICATE_DISCORD_PEOPLE_MIGRATION_ID =
  "2026-08-10-merge-duplicate-discord-people-v1";

const DATA_DOCUMENT_KEYS = {
  season: "season",
  people: "people",
  teams: "teams",
  season_teams: "seasonTeams",
  roster_memberships: "rosterMemberships",
  transactions: "transactions",
  team_ignores: "teamIgnores",
  matches: "matches",
  assignments: "assignments",
  results: "results",
  reschedules: "reschedules",
  oce_rings: "oceRings",
  state: "state"
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isPersonIdKey(key) {
  return key === "person_id" || key.endsWith("_person_id");
}

function isPersonIdsKey(key) {
  return key === "person_ids" || key.endsWith("_person_ids");
}

function replacePersonReferences(value, replacements, parentKey = "") {
  if (Array.isArray(value)) {
    if (isPersonIdsKey(parentKey)) {
      return [...new Set(value.map((item) => replacements.get(item) || item))];
    }

    return value.map((item) => replacePersonReferences(item, replacements));
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (isPersonIdKey(key) && typeof item === "string") {
        return [key, replacements.get(item) || item];
      }

      return [key, replacePersonReferences(item, replacements, key)];
    })
  );
}

function countPersonReferences(value, personId, parentKey = "") {
  if (Array.isArray(value)) {
    if (isPersonIdsKey(parentKey)) {
      return value.filter((item) => item === personId).length;
    }

    return value.reduce(
      (count, item) => count + countPersonReferences(item, personId),
      0
    );
  }

  if (!value || typeof value !== "object") {
    return 0;
  }

  return Object.entries(value).reduce((count, [key, item]) => {
    if (isPersonIdKey(key) && item === personId) {
      return count + 1;
    }

    return count + countPersonReferences(item, personId, key);
  }, 0);
}

function hasMetadataValue(value) {
  if (value === null || value === undefined || value === "") {
    return false;
  }

  if (Array.isArray(value)) {
    return value.length > 0;
  }

  return true;
}

function mergePersonMetadata(canonical, duplicates) {
  const merged = clone(canonical);

  for (const person of duplicates) {
    for (const [key, value] of Object.entries(person)) {
      if (["id", "discord_id", "display_name"].includes(key)) {
        continue;
      }

      if (!hasMetadataValue(merged[key]) && hasMetadataValue(value)) {
        merged[key] = clone(value);
      }
    }
  }

  if (duplicates.some((person) => person.requires_roster_add_consent === true)) {
    merged.requires_roster_add_consent = true;
  }

  return merged;
}

function documentsFromData(data) {
  return Object.fromEntries(
    Object.entries(DATA_DOCUMENT_KEYS).map(([documentName, dataKey]) => [
      documentName,
      clone(data[dataKey])
    ])
  );
}

function planDuplicateDiscordPeopleDocuments(inputDocuments) {
  const documents = clone(inputDocuments);
  const people = Array.isArray(documents.people) ? documents.people : [];
  const memberships = Array.isArray(documents.roster_memberships)
    ? documents.roster_memberships
    : [];
  const activePersonIds = new Set(
    memberships
      .filter((membership) => membership.status === "active")
      .map((membership) => membership.person_id)
  );
  const groups = new Map();

  people.forEach((person, index) => {
    if (!person.discord_id) {
      return;
    }

    const group = groups.get(person.discord_id) || [];
    group.push({ index, person });
    groups.set(person.discord_id, group);
  });

  const replacements = new Map();
  const canonicalById = new Map();
  const merges = [];
  const referenceDocuments = Object.fromEntries(
    Object.entries(documents).filter(([name]) => name !== "people")
  );

  for (const [discordId, group] of groups) {
    if (group.length < 2) {
      continue;
    }

    const activeMembers = group.filter(({ person }) =>
      activePersonIds.has(person.id)
    );

    if (activeMembers.length > 1) {
      throw new Error(
        `Cannot merge Discord identity ${discordId}: multiple duplicate people have active memberships.`
      );
    }

    const ranked = [...group].sort((left, right) => {
      const activeDifference =
        Number(activePersonIds.has(right.person.id)) -
        Number(activePersonIds.has(left.person.id));

      if (activeDifference !== 0) {
        return activeDifference;
      }

      const referenceDifference =
        countPersonReferences(referenceDocuments, right.person.id) -
        countPersonReferences(referenceDocuments, left.person.id);

      return referenceDifference || left.index - right.index;
    });
    const canonical = ranked[0].person;
    const removed = ranked.slice(1).map(({ person }) => person);
    const merged = mergePersonMetadata(canonical, removed);
    canonicalById.set(canonical.id, merged);

    for (const person of removed) {
      replacements.set(person.id, canonical.id);
    }

    merges.push({
      discordId,
      canonicalPersonId: canonical.id,
      removedPersonIds: removed.map((person) => person.id)
    });
  }

  if (merges.length === 0) {
    return { applied: false, documents, merges: [] };
  }

  documents.people = people
    .filter((person) => !replacements.has(person.id))
    .map((person) => canonicalById.get(person.id) || person);

  for (const [name, value] of Object.entries(documents)) {
    if (name !== "people") {
      documents[name] = replacePersonReferences(value, replacements);
    }
  }

  return { applied: true, documents, merges };
}

function planDuplicateDiscordPeople(data) {
  return planDuplicateDiscordPeopleDocuments(documentsFromData(data));
}

module.exports = {
  DATA_DOCUMENT_KEYS,
  MERGE_DUPLICATE_DISCORD_PEOPLE_MIGRATION_ID,
  planDuplicateDiscordPeople,
  planDuplicateDiscordPeopleDocuments,
  replacePersonReferences
};
