require("dotenv").config();

const fs = require("fs");
const path = require("path");

const {
  acquireRuntimeLock,
  closePool,
  ensureSchema,
  upsertBrickColors
} = require("../src/database");

function parseBrickColors(text) {
  const linePattern = /^(.+?)\s+-\s+(\d+)\s+-\s+(\d+),(\d+),(\d+)\s*$/;
  const colors = [];

  for (const line of text.split(/\r?\n/)) {
    const match = line.match(linePattern);

    if (!match) {
      continue;
    }

    const [, name, brickColor, r, g, b] = match;
    colors.push({
      name,
      brickColor: Number(brickColor),
      rgb: {
        r: Number(r),
        g: Number(g),
        b: Number(b)
      }
    });
  }

  if (colors.length === 0) {
    throw new Error("No BrickColors were found in the input file.");
  }

  const ids = new Set(colors.map((color) => color.brickColor));
  const names = new Set(colors.map((color) => color.name.toLowerCase()));

  if (ids.size !== colors.length || names.size !== colors.length) {
    throw new Error("BrickColor IDs and names must be unique.");
  }

  return colors;
}

async function main() {
  const input = process.argv[2];

  if (!input) {
    throw new Error(
      "Usage: npm run db:import-brick-colors -- <path-to-brick-colors.txt>"
    );
  }

  const inputPath = path.resolve(input);
  const colors = parseBrickColors(fs.readFileSync(inputPath, "utf8"));

  if (!await acquireRuntimeLock()) {
    throw new Error("The AVL bot is running. Stop it before importing BrickColors.");
  }

  await ensureSchema();
  const imported = await upsertBrickColors(colors);
  console.log(`Imported ${imported} Roblox BrickColors into Postgres.`);
}

main()
  .catch((error) => {
    console.error("Failed to import Roblox BrickColors.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
