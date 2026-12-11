const fs = require("fs/promises");
const sharp = require("sharp");

const CORNY = [
  /one (?:team|player|side) (?:will|must)/i, /only one/i, /destiny/i, /legacy/i, /battle/i, /warriors?/i,
  /rise(?:s|n)?\b/i, /glory/i, /epic/i, /showdown/i, /clash/i, /history (?:will|is about to)/i,
  /the stage is set/i, /all eyes/i, /who will/i, /(?:prove|show) the world/i, /more than (?:a|just)/i
];
const CATEGORY_ORDER = ["style_coherence", "composition", "visual_hierarchy", "subject_emphasis", "lighting", "typography", "spacing_pacing", "effects_usage", "editorial_copy", "post_readiness"];

function clamp(value) { return Math.max(0, Math.min(10, Math.round(value * 10) / 10)); }
function issue(category, severity, message, action, patch = null) { return { category, severity, message, action, ...(patch ? { patch } : {}) }; }
function allCopy(spec) { return [spec.copy.eyebrow, spec.copy.headline, spec.copy.subheadline, ...(spec.copy.editorial_lines || []), spec.copy.footer].filter(Boolean); }

async function imageSignals(file) {
  const source = sharp(await fs.readFile(file)), metadata = await source.metadata();
  const image = source.removeAlpha().resize(256, 144, { fit: "fill" });
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  let lumSum = 0, lumSq = 0, saturation = 0, edges = 0;
  const luminance = new Float32Array(info.width * info.height);
  for (let p = 0, i = 0; i < data.length; i += 3, p++) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    luminance[p] = l; lumSum += l; lumSq += l * l; saturation += Math.max(r, g, b) - Math.min(r, g, b);
  }
  for (let y = 1; y < info.height; y++) for (let x = 1; x < info.width; x++) {
    const i = y * info.width + x;
    edges += Math.abs(luminance[i] - luminance[i - 1]) + Math.abs(luminance[i] - luminance[i - info.width]);
  }
  const count = luminance.length, mean = lumSum / count;
  return { width: metadata.width, height: metadata.height, aspect_ratio: metadata.width / metadata.height,
    mean_luminance: mean / 255, contrast: Math.sqrt(Math.max(0, lumSq / count - mean * mean)) / 128,
    saturation: saturation / count / 255, edge_density: edges / ((info.width - 1) * (info.height - 1) * 510) };
}

async function subjectCoverage(players, zones, output) {
  const values = [];
  for (let index = 0; index < Math.min(players.length, zones.length); index++) {
    const meta = await sharp(players[index].subject).metadata();
    const zone = zones[index];
    const scale = Math.min(zone[2] * output.width / meta.width, zone[3] * output.height / meta.height) * 0.92 * (players[index].scale ?? 1);
    const area = meta.width * scale * meta.height * scale / (output.width * output.height);
    values.push(Math.min(1, area));
  }
  return values;
}

async function evaluateSpecial({ spec, image_path, layout, finish_stack = [] }) {
  const signals = await imageSignals(image_path);
  const copy = allCopy(spec);
  const totalWords = copy.join(" ").trim().split(/\s+/).filter(Boolean).length;
  const headlineWords = spec.copy.headline.trim().split(/\s+/).length;
  const longest = Math.max(...copy.map((line) => line.length), 0);
  const corny = CORNY.filter((pattern) => pattern.test(copy.join(" "))).map((pattern) => pattern.source);
  const coverages = await subjectCoverage(spec.players, layout.subject_zones, spec.output);
  const dominant = Math.max(...coverages, 0), smallest = coverages.length ? Math.min(...coverages) : 0;
  const stack = finish_stack;
  const effectAmount = stack.reduce((sum, effect) => sum + (effect.amount ?? effect.opacity ?? 0), 0);
  const effectKinds = new Set(stack.map((effect) => effect.type));
  const issues = [];
  if (totalWords > 38) issues.push(issue("editorial_copy", "high", `${totalWords} words makes the editorial message feel written-out.`, "Cut to a headline, one stakes line, and essential attribution."));
  else if (totalWords > 26) issues.push(issue("editorial_copy", "medium", `${totalWords} words slows the read.`, "Remove one supporting line or shorten the subheadline."));
  if (headlineWords > 8) issues.push(issue("editorial_copy", "high", `The ${headlineWords}-word headline is too long for a punchy first read.`, "Reduce the headline to one short idea."));
  else if (headlineWords > 6) issues.push(issue("editorial_copy", "medium", `The ${headlineWords}-word headline lacks display-type pace.`, "Cut the headline to six words or fewer."));
  if (longest > 72) issues.push(issue("typography", "medium", `A ${longest}-character line will compress or dominate its box.`, "Break the thought into a shorter display line in the spec."));
  if (corny.length) issues.push(issue("editorial_copy", "high", "Copy uses stock hype language that can read as AI-authored.", "Replace the flagged narration with a factual stake, result, round, or player achievement."));
  if (dominant < 0.18) issues.push(issue("subject_emphasis", "high", "The primary subject is too small for an editorial focal point.", "Increase the primary player's scale by 10–15%.", { players: [{ index: coverages.indexOf(dominant), scale_delta: 0.12 }] }));
  if (coverages.length > 1 && smallest < dominant * 0.55) issues.push(issue("composition", "medium", "Opposing subjects have an accidental size imbalance.", "Increase the smaller subject unless the imbalance is an intentional focus choice.", { players: [{ index: coverages.indexOf(smallest), scale_delta: 0.1 }] }));
  if (signals.contrast < 0.32) issues.push(issue("lighting", "high", "The output has flat tonal separation.", "Use the dramatic_playoff finish or increase lighting separation before adding more copy.", { effects: { preset: "dramatic_playoff" } }));
  if (signals.contrast > 0.92) issues.push(issue("style_coherence", "medium", "Tonal contrast is clipping toward a harsh assembled look.", "Reduce glow/overlay strength or use editorial_clean finishing."));
  if (effectAmount > 1.35 || stack.length > 9) issues.push(issue("effects_usage", "high", "The finish stack is too strong or crowded.", "Remove the lowest-purpose effect and keep one texture, one light treatment, and one grade."));
  if (effectKinds.has("grain") && stack.find((effect) => effect.type === "grain")?.amount > 0.2) issues.push(issue("effects_usage", "medium", "Grain is strong enough to compete with faces and type.", "Lower grain amount below 0.2."));
  if (signals.saturation < 0.07) issues.push(issue("style_coherence", "low", "The piece is nearly monochrome.", "Confirm this is intentional; otherwise add one restrained team-colour accent."));
  if (signals.edge_density > 0.19) issues.push(issue("spacing_pacing", "medium", "Fine detail is dense across the frame.", "Quiet one background region around the headline or primary face."));
  if (Math.abs(signals.aspect_ratio - 16 / 9) > 0.02) issues.push(issue("composition", "high", "The exported image is outside the required 16:9 frame.", "Export on the configured 16:9 canvas without stretching the composition."));
  if (!spec.copy.subheadline && !spec.copy.editorial_lines.length) issues.push(issue("visual_hierarchy", "low", "The headline has no concise context line.", "Add one factual round, achievement, or stakes line."));

  const penalties = Object.fromEntries(CATEGORY_ORDER.map((category) => [category, 0]));
  for (const item of issues) penalties[item.category] += { low: 0.6, medium: 1.3, high: 2.4 }[item.severity];
  const bases = {
    style_coherence: 8.4, composition: 8.2, visual_hierarchy: spec.copy.subheadline ? 8.5 : 7.8,
    subject_emphasis: 7.3 + Math.min(1.2, dominant * 3), lighting: 7.2 + Math.min(1.3, signals.contrast),
    typography: 8.4, spacing_pacing: 8.2, effects_usage: spec.effects.enabled ? 8.5 : 7.6,
    editorial_copy: totalWords <= 26 && !corny.length ? 9 : 8, post_readiness: 8.3
  };
  const scores = Object.fromEntries(CATEGORY_ORDER.map((category) => [category, clamp(bases[category] - penalties[category])]));
  scores.post_readiness = clamp(Object.values(scores).reduce((sum, value) => sum + value, 0) / CATEGORY_ORDER.length - issues.filter((item) => item.severity === "high").length * 0.25);
  const overall = clamp(Object.values(scores).reduce((sum, value) => sum + value, 0) / CATEGORY_ORDER.length);
  const severityRank = { high: 0, medium: 1, low: 2 };
  const priorities = [...issues].sort((a, b) => severityRank[a.severity] - severityRank[b.severity]).slice(0, 3);
  const ready = overall >= 7.5 && !issues.some((item) => item.severity === "high");
  return {
    schema_version: 1, evaluator: "structured_heuristic_v1", image_path, scores, overall_score: overall,
    verdict: ready ? "post_ready" : overall >= 6.5 ? "revise" : "not_ready", confidence: 0.72,
    major_issues: issues, apply_first: priorities.map((item) => ({ category: item.category, action: item.action })),
    auto_revision: { safe_patches: priorities.map((item) => item.patch).filter(Boolean), copy_requires_editor: issues.some((item) => item.category === "editorial_copy") },
    signals: { ...signals, total_copy_words: totalWords, headline_words: headlineWords, longest_copy_line: longest, subject_coverage: coverages, finish_effect_count: stack.length, reference_provided: Boolean(spec.reference) },
    limitations: ["Heuristic evaluation measures composition signals and spec discipline; it does not understand faces, reference-image intent, or taste like a vision model.", "Copy flags are pattern-based and should be reviewed in context."],
    extension_point: "A future vision evaluator can emit this same schema and feed the existing revision stage."
  };
}

module.exports = { CATEGORY_ORDER, evaluateSpecial, imageSignals };
