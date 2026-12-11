const path = require("path");

require("dotenv").config();

const { closePool } = require("../src/database");
const { initDataStore, loadData, normaliseId } = require("../src/data");
const {
  SPACER_MESSAGE,
  formatStageLabel,
  renderMatchCard,
  renderRoundFooter,
  renderRoundIntro
} = require("../src/renderers");

function usage() {
  return [
    "Usage:",
    "  node scripts/preview-commence.js <stage> <round> [match_number]",
    "",
    "Examples:",
    "  node scripts/preview-commence.js qualifiers 2",
    "  node scripts/preview-commence.js playoffs 1",
    "  node scripts/preview-commence.js playoffs 4  # Grand Finals",
    "  node scripts/preview-commence.js playoffs 5  # Bracket reset"
  ].join("\n");
}

function printMessage(index, label, content) {
  console.log(`\n========== Discord Message ${index}: ${label} ==========`);
  console.log(content);
}

function roundHeaderAssetPath(season, match) {
  const header = season.round_header_images?.[match.stage_type]?.[String(match.round_number || 1)];
  const headerPath = header?.path ? String(header.path).trim() : null;

  if (!headerPath) {
    return null;
  }

  return path.isAbsolute(headerPath)
    ? headerPath
    : path.join(__dirname, "..", headerPath);
}

const [, , rawStage, rawRound, rawMatchNumber] = process.argv;

if (!rawStage || !rawRound) {
  console.error(usage());
  process.exit(1);
}

const stage = normaliseId(rawStage);
const round = Number(rawRound);
const matchNumber = rawMatchNumber ? Number(rawMatchNumber) : null;

if (!Number.isInteger(round)) {
  console.error("Round must be a whole number.");
  process.exit(1);
}

if (rawMatchNumber && !Number.isInteger(matchNumber)) {
  console.error("Match number must be a whole number.");
  process.exit(1);
}

async function main() {
  await initDataStore({ ensureSchema: false });

  const data = loadData();
  const internalStage = stage === "playoffs" && round >= 4 ? "grand_finals" : stage;
  const internalRound = stage === "playoffs" && round >= 4 ? round - 3 : round;
  const matches = data.matches.filter((match) => {
    if (match.season_id !== data.season.id) {
      return false;
    }

    if (normaliseId(match.stage_type) !== internalStage) {
      return false;
    }

    if ((match.round_number || 0) !== internalRound) {
      return false;
    }

    if (matchNumber && (match.match_number || 0) !== matchNumber) {
      return false;
    }

    return true;
  });

  if (matches.length === 0) {
    console.error("No matches matched that stage and round.");
    process.exitCode = 1;
    return;
  }

  let index = 1;
  const sampleMatch = matches[0];

  console.log(`Previewing #league-matchups for ${formatStageLabel(sampleMatch)}.`);
  console.log("This does not send anything to Discord.");

  const headerPath = roundHeaderAssetPath(data.season, sampleMatch);

  if (headerPath) {
    printMessage(index, "round header image", headerPath);
    index += 1;
  }

  printMessage(index, "round intro", renderRoundIntro(data, sampleMatch, matches));
  index += 1;

  for (let matchIndex = 0; matchIndex < matches.length; matchIndex += 1) {
    printMessage(index, matches[matchIndex].reference_id || matches[matchIndex].id, renderMatchCard(data, matches[matchIndex], {
      plainTeamNames: data.state.season_messages_frozen
    }));
    index += 1;

    if (matchIndex < matches.length - 1) {
      printMessage(index, "spacer", SPACER_MESSAGE);
      index += 1;
    }
  }

  printMessage(index, "round footer", renderRoundFooter(data, sampleMatch));
}

main()
  .catch((error) => {
    console.error("Failed to preview commence output.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
