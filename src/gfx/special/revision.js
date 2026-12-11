const { presets } = require("./spec");

function applySafeRevision(input, evaluation) {
  const spec = structuredClone(input);
  const applied = [], ignored = [];
  for (const patch of evaluation?.auto_revision?.safe_patches || []) {
    if (patch.effects?.preset && !presets.finishes[patch.effects.preset]) ignored.push(`unknown effects preset ${patch.effects.preset}`);
    else if (patch.effects?.preset && spec.effects?.preset !== patch.effects.preset) {
      spec.effects = { ...spec.effects, preset: patch.effects.preset };
      applied.push(`effects.preset=${patch.effects.preset}`);
    }
    for (const playerPatch of patch.players || []) {
      if (!Number.isInteger(playerPatch.index) || playerPatch.index < 0 || playerPatch.index >= (spec.players?.length || 0) || !Number.isFinite(playerPatch.scale_delta)) {
        ignored.push("invalid player scale patch"); continue;
      }
      const player = spec.players[playerPatch.index];
      const delta = Math.max(-0.2, Math.min(0.2, playerPatch.scale_delta));
      player.scale = Math.min(2, Math.max(0.5, (player.scale ?? 1) + delta));
      applied.push(`players[${playerPatch.index}].scale=${player.scale}`);
    }
  }
  return { spec, applied, ignored, skipped_copy: Boolean(evaluation?.auto_revision?.copy_requires_editor) };
}

module.exports = { applySafeRevision };
