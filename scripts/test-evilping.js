process.env.RESULT_BUILDER_SIMULATION_CONTROLLER_USER_ID = "10000320369529050";
process.env.ROUND_RELEASE_REMINDER_USER_ID = "10000320369529050";
const assert = require("assert");

const { buildEvilPingMessages, createCommands } = require("../src/bot");

function run() {
  const evilPing = createCommands()
    .map((command) => command.toJSON())
    .find((command) => command.name === "evilping");

  assert.ok(evilPing, "evilping command should be registered");
  assert.deepStrictEqual(
    evilPing.options.map((option) => ({ name: option.name, type: option.type, required: option.required })),
    [{ name: "role", type: 8, required: true }]
  );

  assert.deepStrictEqual(
    buildEvilPingMessages(["10000320369529050", "10000320369529050", "10000320369529050"]),
    ["-# ||<@10000320369529050><@10000320369529050><@10000320369529050>||"]
  );
  assert.deepStrictEqual(buildEvilPingMessages([]), []);

  const chunks = buildEvilPingMessages(["111", "222", "333"], 22);
  assert.deepStrictEqual(chunks, ["-# ||<@111><@222>||", "-# ||<@333>||"]);
  assert.ok(chunks.every((message) => message.length <= 22));

  console.log("Evil ping tests passed.");
}

try {
  run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
