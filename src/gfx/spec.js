const { safeId } = require("./io");

function object(value, allowed, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${label} must be an object.`);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`Unknown ${label} field: ${key}`);
}
function number(value, min, max, label) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) throw new Error(`${label} must be a number from ${min} to ${max}.`);
}
function vector(value, label, min = -1000, max = 1000) {
  if (!Array.isArray(value) || value.length !== 3) throw new Error(`${label} must have three numbers.`);
  value.forEach((item) => number(item, min, max, label));
}
function choice(value, choices, label) {
  if (!choices.includes(value)) throw new Error(`${label} must be one of: ${choices.join(", ")}.`);
}
function colour(value) {
  if (typeof value !== "string" || !/^#[0-9a-f]{6}$/i.test(value)) throw new Error("Colours must be #RRGGBB.");
}
function text(value, label) { if (typeof value !== "string" || !value.trim() || value.length > 4000) throw new Error(`${label} must be a nonempty string (max 4000 characters).`); }
function transform(value = {}) {
  object(value, ["position", "rotation", "scale"], "transform");
  if (value.position) vector(value.position, "position");
  if (value.rotation) vector(value.rotation, "rotation degrees", -360, 360);
  if (value.scale != null) number(value.scale, 0.01, 100, "scale");
}
function pose(value) {
  if (typeof value === "string") return choice(value, ["neutral", "hero", "challenge"], "pose");
  object(value, ["preset", "bones"], "pose");
  if (value.preset) pose(value.preset);
  if (value.bones) {
    if (typeof value.bones !== "object" || Array.isArray(value.bones)) throw new Error("pose.bones must map control names to Euler degrees.");
    for (const [bone, rotation] of Object.entries(value.bones)) { text(bone, "bone name"); vector(rotation, "bone rotation", -360, 360); }
  }
}

function validateScene(input) {
  const spec = structuredClone(input);
  object(spec, ["schema_version", "id", "composition", "subjects", "camera", "lighting", "environment", "branding", "render", "reference", "notes"], "scene_spec");
  if (spec.schema_version !== 1) throw new Error("scene_spec.schema_version must be 1.");
  safeId(spec.id);
  spec.composition ??= "two_player_editorial";
  choice(spec.composition, ["two_player_editorial", "solo_editorial", "custom"], "composition");
  if (!Array.isArray(spec.subjects) || spec.subjects.length > 4) throw new Error("subjects must be an array of at most four prepared subjects.");
  const ids = new Set();
  for (const subject of spec.subjects) {
    object(subject, ["id", "manifest_path", "side", "pose", "transform"], "subject");
    safeId(subject.id);
    if (ids.has(subject.id)) throw new Error(`Duplicate subject ${subject.id}.`);
    ids.add(subject.id);
    text(subject.manifest_path, "subject.manifest_path");
    if (subject.side) choice(subject.side, ["left", "right", "centre"], "side");
    if (subject.pose) pose(subject.pose);
    transform(subject.transform);
  }
  spec.camera ??= { preset: "low" };
  object(spec.camera, ["preset", "position", "target", "lens"], "camera");
  if (spec.camera.preset) choice(spec.camera.preset, ["low", "eye_level", "portrait"], "camera.preset");
  if (spec.camera.position) vector(spec.camera.position, "camera.position");
  if (spec.camera.target) vector(spec.camera.target, "camera.target");
  if (spec.camera.lens != null) number(spec.camera.lens, 12, 200, "camera.lens");
  spec.lighting ??= { preset: "dramatic_playoff", colours: ["#2575FF", "#FF354F"] };
  object(spec.lighting, ["preset", "colours", "strength"], "lighting");
  if (spec.lighting.preset) choice(spec.lighting.preset, ["dramatic_playoff", "studio"], "lighting.preset");
  if (spec.lighting.colours) {
    if (!Array.isArray(spec.lighting.colours) || spec.lighting.colours.length !== 2) throw new Error("lighting.colours requires two team colours.");
    spec.lighting.colours.forEach(colour);
  }
  if (spec.lighting.strength != null) number(spec.lighting.strength, 0.01, 10, "lighting.strength");
  spec.environment ??= { preset: "studio", colour: "#121620" };
  object(spec.environment, ["preset", "colour", "path", "strength"], "environment");
  if (spec.environment.preset) choice(spec.environment.preset, ["studio", "transparent", "hdri"], "environment.preset");
  if (spec.environment.colour) colour(spec.environment.colour);
  if (spec.environment.preset === "hdri") text(spec.environment.path, "environment.path");
  if (spec.environment.strength != null) number(spec.environment.strength, 0, 10, "environment.strength");
  spec.branding ??= [];
  if (!Array.isArray(spec.branding) || spec.branding.length > 20) throw new Error("branding must be an array of at most 20 image planes.");
  for (const item of spec.branding) {
    object(item, ["id", "path", "position", "rotation", "width"], "branding");
    safeId(item.id); text(item.path, "branding.path");
    if (item.position) vector(item.position, "branding.position");
    if (item.rotation) vector(item.rotation, "branding.rotation", -360, 360);
    if (item.width != null) number(item.width, 0.01, 100, "branding.width");
  }
  spec.render = { width: 1920, height: 1080, preview_scale: 0.5, preview_samples: 16, final_samples: 96, ...spec.render };
  object(spec.render, ["width", "height", "preview_scale", "preview_samples", "final_samples"], "render");
  for (const key of ["width", "height"]) {
    number(spec.render[key], 64, 8192, key);
    if (!Number.isInteger(spec.render[key])) throw new Error(`${key} must be an integer.`);
  }
  number(spec.render.preview_scale, 0.1, 1, "preview_scale");
  for (const key of ["preview_samples", "final_samples"]) number(spec.render[key], 1, 4096, key);
  if (spec.reference) {
    object(spec.reference, ["path", "notes"], "reference");
    text(spec.reference.path, "reference.path");
    if (spec.reference.notes) text(spec.reference.notes, "reference.notes");
  }
  if (spec.notes) text(spec.notes, "notes");
  return spec;
}

function reviseSpec(previous, revision) {
  object(revision, ["scene_id", "expected_revision", "set", "subjects", "add_subjects", "remove_subjects"], "revision_spec");
  if (revision.scene_id !== previous.id) throw new Error("Revision scene_id does not match the scene.");
  if (!Number.isInteger(revision.expected_revision) || revision.expected_revision < 1) throw new Error("expected_revision is required.");
  const next = structuredClone(previous);
  if (revision.set) {
    object(revision.set, ["composition", "camera", "lighting", "environment", "branding", "render", "reference", "notes"], "revision.set");
    for (const [key, value] of Object.entries(revision.set)) {
      next[key] = ["camera", "lighting", "environment", "render"].includes(key) ? { ...next[key], ...value } : value;
    }
  }
  if (revision.remove_subjects) {
    if (!Array.isArray(revision.remove_subjects)) throw new Error("remove_subjects must be an array of subject ids.");
    for (const id of revision.remove_subjects) if (!next.subjects.some((subject) => subject.id === id)) throw new Error(`Unknown subject ${id}.`);
    next.subjects = next.subjects.filter((subject) => !revision.remove_subjects.includes(subject.id));
  }
  if (revision.subjects) {
    if (!Array.isArray(revision.subjects)) throw new Error("revision.subjects must be an array.");
    for (const patch of revision.subjects) {
      const subject = next.subjects.find((item) => item.id === patch.id);
      if (!subject) throw new Error(`Unknown subject ${patch.id}.`);
      const nextTransform = patch.transform ? { ...subject.transform, ...patch.transform } : subject.transform;
      Object.assign(subject, patch, ...(nextTransform ? [{ transform: nextTransform }] : []));
    }
  }
  if (revision.add_subjects) {
    if (!Array.isArray(revision.add_subjects)) throw new Error("add_subjects must be an array.");
    next.subjects.push(...revision.add_subjects);
  }
  return validateScene(next);
}

module.exports = { reviseSpec, validateScene };
