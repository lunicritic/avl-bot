const assert = require("assert");
const fs = require("fs");
const path = require("path");

const { resultBuilderWinnerDecided } = require("../src/result-builder");
const {
  RESULT_BUILDER_EMBED_EDIT_FIELDS,
  RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS,
  RESULT_BUILDER_SIMULATION_ACTIVE_STATUSES,
  RESULT_BUILDER_SIMULATION_VERSION,
  applyEditableResultBuilderEmbed,
  editableResultBuilderEmbed,
  expandResultBuilderTemplateTokens,
  isActiveResultBuilderSimulation,
  nextSimulationSetScore,
  parseResultBuilderSimulationCustomId,
  resultBuilderSimulation,
  resultBuilderSimulationCustomId,
  resolveResultBuilderEmbedTemplate,
  upsertResultBuilderSimulation,
  validateResultBuilderEmbedEdit,
  validateResultBuilderEmbedValue
} = require("../src/result-builder-simulation");

let state = upsertResultBuilderSimulation({ untouched: true }, {
  run_id: "test-run",
  match_id: "s4-p-r1-m2",
  status: "awaiting_score",
  sets: []
});
assert.strictEqual(state.untouched, true);
assert.strictEqual(resultBuilderSimulation(state).version, RESULT_BUILDER_SIMULATION_VERSION);
assert.strictEqual(isActiveResultBuilderSimulation(resultBuilderSimulation(state)), true);
for (const setupStatus of [
  "awaiting_initial_link",
  "preflight_confirmed",
  "awaiting_autohotkey",
  "awaiting_setup_macro",
  "awaiting_manual_setup",
  "awaiting_setup_commands",
  "awaiting_map_cleanup",
  "awaiting_sub_box_one",
  "awaiting_sub_box_two",
  "awaiting_recorder_gameplay_checks",
  "awaiting_recorder_graphics_checks",
  "awaiting_recorder_lighting_checks"
]) {
  assert.ok(RESULT_BUILDER_SIMULATION_ACTIVE_STATUSES.has(setupStatus));
}
assert.ok(RESULT_BUILDER_SIMULATION_ACTIVE_STATUSES.has("awaiting_result_preview"));

const scores = [];
while (!resultBuilderWinnerDecided("BO5", scores)) {
  scores.push(nextSimulationSetScore(scores));
}
assert.deepStrictEqual(scores, [
  { team_a_score: 25, team_b_score: 21 },
  { team_a_score: 22, team_b_score: 25 },
  { team_a_score: 25, team_b_score: 19 },
  { team_a_score: 25, team_b_score: 23 }
]);

const timeskipId = resultBuilderSimulationCustomId("timeskip");
assert.strictEqual(timeskipId, "result_builder_sim:timeskip");
assert.strictEqual(parseResultBuilderSimulationCustomId(timeskipId), "timeskip");
assert.strictEqual(
  parseResultBuilderSimulationCustomId(resultBuilderSimulationCustomId("embed_field:main_image")),
  "embed_field:main_image"
);
assert.strictEqual(parseResultBuilderSimulationCustomId("result_builder:timeskip"), null);

assert.deepStrictEqual(
  RESULT_BUILDER_EMBED_EDIT_FIELDS.map((field) => field.key),
  [
    "title",
    "text",
    "embed_url",
    "color",
    "timestamp",
    "author",
    "author_url",
    "author_icon",
    "thumbnail_image",
    "main_image",
    "footer",
    "footer_icon"
  ]
);
assert.deepStrictEqual(
  RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS.map((field) => field.key),
  ["name", "value", "inline"]
);
const sourceEmbed = {
  title: "Editable Result",
  description: "Original text",
  color: 123,
  timestamp: "2026-09-11T00:00:00.000Z",
  url: "https://example.com/title",
  author: { name: "AVL", url: "https://example.com/author", icon_url: "https://example.com/author.png" },
  fields: [
    { name: "One", value: "First", inline: true },
    { name: "Two", value: "Second", inline: false }
  ],
  thumbnail: { url: "https://example.com/thumb.png" },
  image: { url: "https://example.com/main.png" },
  footer: { text: "Footer", icon_url: "https://example.com/footer.png" }
};
const editable = editableResultBuilderEmbed(sourceEmbed);
assert.strictEqual(editable.fields[0].inline, true);
assert.strictEqual(editable.main_image, "https://example.com/main.png");
const updatedEmbed = applyEditableResultBuilderEmbed(sourceEmbed, {
  ...editable,
  title: "Changed Title",
  author: null,
  author_icon: null,
  author_url: null,
  text: "Replacement text",
  fields: [{ name: null, value: null, inline: false }, editable.fields[1]],
  footer: null
});
assert.strictEqual(updatedEmbed.title, "Changed Title");
assert.strictEqual(updatedEmbed.description, "Replacement text");
assert.strictEqual(updatedEmbed.author, undefined);
assert.strictEqual(updatedEmbed.fields[0].name, "\u200b");
assert.strictEqual(updatedEmbed.fields[1].name, "Two");
assert.strictEqual(updatedEmbed.footer.text, "\u200b");
assert.strictEqual(updatedEmbed.footer.icon_url, "https://example.com/footer.png");
const partialUpdate = applyEditableResultBuilderEmbed(sourceEmbed, { footer: "Only this changed" });
assert.strictEqual(partialUpdate.description, "Original text");
assert.strictEqual(partialUpdate.fields[0].name, "One");
assert.strictEqual(partialUpdate.footer.text, "Only this changed");
const fieldPatchUpdate = applyEditableResultBuilderEmbed(sourceEmbed, {
  field_overrides: { 0: { inline: false } }
});
assert.strictEqual(fieldPatchUpdate.fields[0].name, "One");
assert.strictEqual(fieldPatchUpdate.fields[0].value, "First");
assert.strictEqual(fieldPatchUpdate.fields[0].inline, false);
const legacyClearedField = applyEditableResultBuilderEmbed(sourceEmbed, { f1_title: null });
assert.strictEqual(legacyClearedField.fields[0].name, "\u200b");
assert.strictEqual(legacyClearedField.fields[0].value, "First");
assert.strictEqual(validateResultBuilderEmbedEdit("footer", "N/A"), null);
assert.strictEqual(validateResultBuilderEmbedEdit("thumbnail_image", "https://example.com/new.png"), "https://example.com/new.png");
assert.throws(
  () => validateResultBuilderEmbedEdit("main_image", "not a URL"),
  /http\(s\) URL/
);
assert.strictEqual(validateResultBuilderEmbedEdit("color", "#FFDBB7"), 0xffdbb7);
assert.strictEqual(validateResultBuilderEmbedEdit("timestamp", "matchup+10"), "MATCHUP+10");
assert.strictEqual(
  validateResultBuilderEmbedValue(RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS[2], "yes"),
  true
);
const tokenContext = {
  team_a_name: "DemoClub14",
  team_b_name: "Samplecity",
  start_timestamp: 1800000000
};
assert.strictEqual(
  expandResultBuilderTemplateTokens(
    "Team VS. Team | <:R> | <:R+10> | <:t-30> | <:F>",
    tokenContext
  ),
  "DemoClub14 VS. Samplecity | <t:1800000000:R> | <t:1800000600:R> | <t:1799998200:t> | <t:1800000000:F>"
);
for (const style of ["t", "T", "d", "D", "f", "F", "R"]) {
  assert.strictEqual(
    expandResultBuilderTemplateTokens(`<:${style}>`, tokenContext),
    `<t:1800000000:${style}>`
  );
}
assert.strictEqual(
  resolveResultBuilderEmbedTemplate({ timestamp: "MATCHUP+10" }, tokenContext).timestamp,
  "2027-01-15T08:10:00.000Z"
);

state = upsertResultBuilderSimulation(state, { status: "completed" });
assert.strictEqual(isActiveResultBuilderSimulation(resultBuilderSimulation(state)), false);

const botSource = fs.readFileSync(path.join(__dirname, "..", "src", "bot.js"), "utf8");
const simulationSection = botSource.slice(
  botSource.indexOf("function currentResultBuilderSimulationContext"),
  botSource.indexOf("async function reconcileResultBuilderJobs")
);
for (const forbiddenMutation of [
  "upsertAssignment(",
  "upsertResult(",
  "updateMatch(",
  "permissionOverwrites",
  "syncQualifierSheet",
  "syncTeamsSheet",
  "enqueueResultPost("
]) {
  assert.ok(!simulationSection.includes(forbiddenMutation), `simulation must not call ${forbiddenMutation}`);
}
for (const visibleSimulationLabel of [
  "SIMULATION —",
  "SIMULATION -",
  "Simulated visibility",
  "Simulation only",
  "sandbox simulation"
]) {
  assert.ok(
    !simulationSection.includes(visibleSimulationLabel),
    `simulation messages must not expose ${visibleSimulationLabel}`
  );
}
const simulationFinalizer = botSource.slice(
  botSource.indexOf("async function postResultBuilderSimulationResultPreview"),
  botSource.indexOf("async function beginResultBuilderSimulation")
);
assert.ok(simulationFinalizer.includes("renderResultPost"));
assert.ok(simulationFinalizer.includes("channel.send"));
assert.ok(!simulationFinalizer.includes("upsertResult("));
assert.ok(!simulationFinalizer.includes("updateMatch("));
assert.ok(!simulationFinalizer.includes("enqueueResultPost("));
assert.ok(!simulationFinalizer.includes("upsertResultPost("));

assert.match(simulationSection, /label: "Restart"/);
assert.match(simulationSection, /label: "Edit"/);
assert.match(simulationSection, /result_builder_embed_templates/);
assert.match(simulationSection, /propagateResultBuilderEmbedTemplate/);
assert.match(simulationSection, /archiveResultBuilderEmbedImage/);
assert.match(simulationSection, /migrateResultBuilderEmbedTemplateAssets/);
assert.match(simulationSection, /startResultBuilderSimulationEmbedEditor/);
assert.match(botSource, /async function sendResultBuilderMessage[\s\S]*?await renderConfiguredResultBuilderEmbed/);
assert.doesNotMatch(simulationSection, /SAMPLEBLUE KILLERS vs Samplecity/);
assert.strictEqual(
  (simulationSection.match(/resultBuilderSimulationTimeskipButton\(\)/g) || []).length,
  4,
  "Timeskip should appear only in its declaration and the three timer-based prompts"
);
const configSource = fs.readFileSync(path.join(__dirname, "..", "src", "config.js"), "utf8");
assert.match(configSource, /RESULT_BUILDER_SIMULATION_MATCH_ID \|\| "s4-p-r3-m6"/);
assert.match(configSource, /RESULT_BUILDER_SIMULATION_RUN_ID \|\| "global-live-embed-editor-v9"/);

console.log("Result builder simulation tests passed.");
