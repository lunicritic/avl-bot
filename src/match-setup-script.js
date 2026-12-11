const { deflateSync } = require("zlib");

const MATCH_SETUP_COMMANDS_URL = process.env.MATCH_SETUP_COMMANDS_URL || "(ask league staff)";

const FALLBACK_REFEREE_BRICK_COLOR = Object.freeze({
  brickColor: 1020,
  name: "Lime green",
  rgb: { r: 0, g: 255, b: 0 }
});

const FALLBACK_REFEREE_PALETTE = [
  FALLBACK_REFEREE_BRICK_COLOR,
  { brickColor: 1010, name: "Really blue", rgb: { r: 0, g: 0, b: 255 } },
  { brickColor: 1004, name: "Really red", rgb: { r: 255, g: 0, b: 0 } },
  { brickColor: 333, name: "Gold", rgb: { r: 239, g: 184, b: 56 } }
];

function validRgb(rgb) {
  return rgb && [rgb.r, rgb.g, rgb.b].every((channel) =>
    Number.isInteger(Number(channel)) && Number(channel) >= 0 && Number(channel) <= 255
  );
}

function parseHexRgb(value) {
  const match = String(value || "").trim().match(/^#?([0-9a-f]{6})$/i);
  if (!match) return null;
  return {
    r: Number.parseInt(match[1].slice(0, 2), 16),
    g: Number.parseInt(match[1].slice(2, 4), 16),
    b: Number.parseInt(match[1].slice(4, 6), 16)
  };
}

function rgbDistance(left, right) {
  if (!validRgb(left) || !validRgb(right)) return Number.NaN;
  return Math.sqrt(
    (Number(right.r) - Number(left.r)) ** 2 +
    (Number(right.g) - Number(left.g)) ** 2 +
    (Number(right.b) - Number(left.b)) ** 2
  );
}

function chooseRefereeBrickColor(teamAColor, teamBColor, candidates, fallback = false) {
  const teamAId = Number(teamAColor?.brickColor);
  const teamBId = Number(teamBColor?.brickColor);
  if (!validRgb(teamAColor?.rgb) || !validRgb(teamBColor?.rgb)) {
    return { ...FALLBACK_REFEREE_BRICK_COLOR, fallback: true };
  }

  const scored = (candidates || [])
    .filter((candidate) =>
      Number.isInteger(Number(candidate?.brickColor)) &&
      validRgb(candidate?.rgb) &&
      rgbDistance(candidate.rgb, { r: 255, g: 255, b: 255 }) >= 180 &&
      Number(candidate.brickColor) !== teamAId &&
      Number(candidate.brickColor) !== teamBId
    )
    .map((candidate) => {
      const distanceToA = rgbDistance(teamAColor.rgb, candidate.rgb);
      const distanceToB = rgbDistance(teamBColor.rgb, candidate.rgb);
      return {
        ...candidate,
        distanceToA,
        distanceToB,
        minimumDistance: Math.min(distanceToA, distanceToB),
        distanceImbalance: Math.abs(distanceToA - distanceToB)
      };
    })
    .filter((candidate) => candidate.minimumDistance >= 100)
    .sort((left, right) =>
      right.minimumDistance - left.minimumDistance ||
      left.distanceImbalance - right.distanceImbalance ||
      (right.distanceToA + right.distanceToB) - (left.distanceToA + left.distanceToB) ||
      Number(left.brickColor) - Number(right.brickColor)
    );

  if (scored[0]) return { ...scored[0], ...(fallback ? { fallback: true } : {}) };
  return fallback
    ? { ...FALLBACK_REFEREE_BRICK_COLOR, fallback: true }
    : chooseRefereeBrickColor(teamAColor, teamBColor, FALLBACK_REFEREE_PALETTE, true);
}

function pngChunk(type, data) {
  const tag = Buffer.from(type);
  const body = Buffer.concat([tag, data]);
  let crc = 0xffffffff;
  for (const byte of body) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([length, body, checksum]);
}

function teamColourSwatch(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) throw new Error("A colour swatch requires a valid six-digit team hex colour.");
  const header = Buffer.alloc(13);
  header.writeUInt32BE(1, 0);
  header.writeUInt32BE(1, 4);
  header[8] = 8;
  header[9] = 2;
  return {
    name: `team-colour-${String(hex).replace(/^#/, "").toUpperCase()}.png`,
    attachment: Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk("IHDR", header),
      pngChunk("IDAT", deflateSync(Buffer.from([0, rgb.r, rgb.g, rgb.b]))),
      pngChunk("IEND", Buffer.alloc(0))
    ])
  };
}

function commandTeamName(value) {
  const name = String(value || "").trim();
  if (!name || /["\r\n&]/.test(name)) {
    throw new Error("The team name contains characters that cannot be used safely in setup commands.");
  }
  return `"${name}"`;
}

function commandUsernames(players) {
  return [...new Set((players || []).map((player) => String(player || "").trim())
    .filter((player) => /^[A-Za-z0-9_]{3,20}$/.test(player)))];
}

function matchSetupCommandLines(teamA, teamB, refereeColor, officials, teamARoster, teamBRoster) {
  const left = commandTeamName(teamA.name);
  const right = commandTeamName(teamB.name);
  const ids = [teamA.brick_color, teamB.brick_color, refereeColor.brickColor].map(Number);
  if (!ids.every((id) => Number.isInteger(id) && id > 0)) {
    throw new Error("Match setup requires valid BrickColor IDs.");
  }
  const officialUsernames = commandUsernames(officials);
  return [
    `cteam ${left} ${ids[0]}`,
    `cteam ${right} ${ids[1]}`,
    `cteam "Referees & Media" ${ids[2]}`,
    ["run f3x me", "spectate", "footprints on", "hitfeed",
      `setcolor 1 ${ids[0]}`, `setcolor 2 ${ids[1]}`,
      `setname 1 ${left}`, `setname 2 ${right}`, "pickups lock",
      `autosetup ${left} ${right}`, "physics default", "backrowjump off"].join(" && "),
    ["run unff all",
      ...commandUsernames(teamARoster).map((username) => `team ${username} ${left}`),
      ...commandUsernames(teamBRoster).map((username) => `team ${username} ${right}`),
      ...officialUsernames.map((username) => `team ${username} "Referees & Media"`),
      ...officialUsernames.map((username) => `tadmin ${username}`)].join(" && ")
  ];
}

module.exports = {
  FALLBACK_REFEREE_BRICK_COLOR,
  MATCH_SETUP_COMMANDS_URL,
  chooseRefereeBrickColor,
  matchSetupCommandLines,
  parseHexRgb,
  rgbDistance,
  teamColourSwatch
};
