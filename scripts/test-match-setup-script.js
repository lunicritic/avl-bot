const assert = require("assert");
const { inflateSync } = require("zlib");
const {
  FALLBACK_REFEREE_BRICK_COLOR,
  chooseRefereeBrickColor,
  matchSetupCommandLines,
  parseHexRgb,
  rgbDistance,
  teamColourSwatch
} = require("../src/match-setup-script");

const crimson = { brickColor: 1, rgb: { r: 151, g: 0, b: 0 } };
const gold = { brickColor: 2, rgb: { r: 239, g: 184, b: 56 } };
const blue = { brickColor: 3, rgb: { r: 9, g: 137, b: 207 } };
const white = { brickColor: 4, rgb: { r: 255, g: 255, b: 255 } };
const black = { brickColor: 5, rgb: { r: 0, g: 0, b: 0 } };
const pale = { brickColor: 6, rgb: { r: 230, g: 230, b: 220 } };
assert.deepStrictEqual(parseHexRgb("#0989CF"), blue.rgb);
assert.strictEqual(parseHexRgb("invalid"), null);
assert.ok(Math.abs(rgbDistance(crimson.rgb, blue.rgb) - 285.9755) < 0.001);
assert.strictEqual(chooseRefereeBrickColor(crimson, gold, [crimson, gold, white, pale, black, blue]).brickColor, 3);

// The reported Samplecity/DemoClub13 colours previously favoured white.
const samplecity = { brickColor: 140, rgb: { r: 3, g: 32, b: 90 } };
const democlub13 = { brickColor: 21, rgb: { r: 196, g: 40, b: 28 } };
for (const catalogue of [[white, pale, blue, gold], [], [white, pale]]) {
  const selected = chooseRefereeBrickColor(samplecity, democlub13, catalogue);
  assert.ok(rgbDistance(selected.rgb, white.rgb) >= 180);
  assert.ok(rgbDistance(selected.rgb, samplecity.rgb) >= 100);
  assert.ok(rgbDistance(selected.rgb, democlub13.rgb) >= 100);
}
const sameColour = { brickColor: 999, rgb: crimson.rgb };
assert.notStrictEqual(chooseRefereeBrickColor(crimson, gold, [sameColour, blue]).brickColor, 999);
const lime = FALLBACK_REFEREE_BRICK_COLOR;
assert.notStrictEqual(chooseRefereeBrickColor(lime, blue, []).brickColor, lime.brickColor);
assert.deepStrictEqual(chooseRefereeBrickColor({ rgb: null }, gold, []), { ...lime, fallback: true });
assert.deepStrictEqual(lime.rgb, { r: 0, g: 255, b: 0 });

const commands = matchSetupCommandLines(
  { name: "SAMPLEBLUE KILLERS", brick_color: 1006 },
  { name: "Samplecity", brick_color: 140 },
  { brickColor: 333 },
  ["MainRef", "Recorder", "Recorder", "invalid official!"],
  ["First_Player", "First_Player", "invalid player!"],
  ["Second_Player"]
);
assert.deepStrictEqual(commands.slice(0, 3), [
  'cteam "SAMPLEBLUE KILLERS" 1006', 'cteam "Samplecity" 140', 'cteam "Referees & Media" 333'
]);
assert.strictEqual(commands[3], 'run f3x me && spectate && footprints on && hitfeed && setcolor 1 1006 && setcolor 2 140 && setname 1 "SAMPLEBLUE KILLERS" && setname 2 "Samplecity" && pickups lock && autosetup "SAMPLEBLUE KILLERS" "Samplecity" && physics default && backrowjump off');
assert.strictEqual(commands[4], 'run unff all && team First_Player "SAMPLEBLUE KILLERS" && team Second_Player "Samplecity" && team MainRef "Referees & Media" && team Recorder "Referees & Media" && tadmin MainRef && tadmin Recorder');
assert.throws(() => matchSetupCommandLines({ name: 'Team" && kill all', brick_color: 1 }, { name: "Other", brick_color: 2 }, { brickColor: 3 }), /safely/);
assert.throws(() => matchSetupCommandLines({ name: "Team", brick_color: "1 && kill all" }, { name: "Other", brick_color: 2 }, { brickColor: 3 }), /BrickColor/);

const swatch = teamColourSwatch("#A61B1B");
assert.strictEqual(swatch.name, "team-colour-A61B1B.png");
assert.deepStrictEqual([...swatch.attachment.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
let pixel;
for (let offset = 8; offset < swatch.attachment.length;) {
  const size = swatch.attachment.readUInt32BE(offset);
  const type = swatch.attachment.toString("ascii", offset + 4, offset + 8);
  const data = swatch.attachment.subarray(offset + 8, offset + 8 + size);
  if (type === "IHDR") {
    assert.strictEqual(data.readUInt32BE(0), 1);
    assert.strictEqual(data.readUInt32BE(4), 1);
    assert.strictEqual(data[9], 2);
  }
  if (type === "IDAT") pixel = inflateSync(data);
  offset += size + 12;
}
assert.deepStrictEqual([...pixel], [0, 166, 27, 27]);
assert.throws(() => teamColourSwatch("invalid"), /hex colour/);
console.log("Match setup command and colour tests passed.");
