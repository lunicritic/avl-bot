const RESULT_BUILDER_SIMULATION_VERSION = 9;

// Discord's sendable embed surface. Video/provider/type and image dimensions
// are response-only properties, so they are deliberately not offered here.
const RESULT_BUILDER_EMBED_EDIT_FIELDS = Object.freeze([
  { key: "title", label: "Title", limit: 256 },
  { key: "text", label: "Description", limit: 4096 },
  { key: "embed_url", label: "Title URL", limit: 2048, url: true },
  { key: "color", label: "Colour", color: true },
  { key: "timestamp", label: "Embed Timestamp", timestamp: true },
  { key: "author", label: "Author", limit: 256 },
  { key: "author_url", label: "Author URL", limit: 2048, url: true },
  { key: "author_icon", label: "Author Icon", limit: 2048, url: true, image: true },
  { key: "thumbnail_image", label: "Thumbnail Image", limit: 2048, url: true, image: true },
  { key: "main_image", label: "Main Image", limit: 2048, url: true, image: true },
  { key: "footer", label: "Footer", limit: 2048 },
  { key: "footer_icon", label: "Footer Icon", limit: 2048, url: true, image: true }
]);

const RESULT_BUILDER_EMBED_FIELD_EDIT_FIELDS = Object.freeze([
  { key: "name", label: "Field Title", limit: 256 },
  { key: "value", label: "Field Text", limit: 1024 },
  { key: "inline", label: "Inline", boolean: true }
]);

const RESULT_BUILDER_SIMULATION_ACTIVE_STATUSES = new Set([
  "awaiting_officials_confirmation",
  "awaiting_officials_edit",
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
  "awaiting_recorder_lighting_checks",
  "awaiting_link_release",
  "awaiting_commence",
  "awaiting_score",
  "awaiting_refresh_link",
  "awaiting_mvps",
  "awaiting_quote",
  "awaiting_result_preview"
]);

const DEFAULT_SIMULATION_SET_SCORES = Object.freeze([
  { team_a_score: 25, team_b_score: 21 },
  { team_a_score: 22, team_b_score: 25 },
  { team_a_score: 25, team_b_score: 19 },
  { team_a_score: 25, team_b_score: 23 },
  { team_a_score: 15, team_b_score: 12 }
]);

function resultBuilderSimulation(state) {
  const simulation = state?.result_builder_simulation;
  return simulation && typeof simulation === "object" ? simulation : null;
}

function upsertResultBuilderSimulation(state, fields) {
  const current = resultBuilderSimulation(state) || {};
  return {
    ...state,
    result_builder_simulation: {
      ...current,
      ...fields,
      version: RESULT_BUILDER_SIMULATION_VERSION,
      updated_at: new Date().toISOString()
    }
  };
}

function isActiveResultBuilderSimulation(simulation) {
  return Boolean(simulation && RESULT_BUILDER_SIMULATION_ACTIVE_STATUSES.has(simulation.status));
}

function nextSimulationSetScore(sets) {
  const index = Math.min((sets || []).length, DEFAULT_SIMULATION_SET_SCORES.length - 1);
  return { ...DEFAULT_SIMULATION_SET_SCORES[index] };
}

function resultBuilderSimulationCustomId(action) {
  return `result_builder_sim:${action}`;
}

function parseResultBuilderSimulationCustomId(customId) {
  const [prefix, ...actionParts] = String(customId || "").split(":");
  const action = actionParts.join(":");
  return prefix === "result_builder_sim" && action ? action : null;
}

function editableResultBuilderEmbed(embed) {
  const source = typeof embed?.toJSON === "function" ? embed.toJSON() : (embed || {});
  const fields = Array.isArray(source.fields) ? source.fields : [];
  return {
    title: source.title || null,
    text: source.description || null,
    embed_url: source.url || null,
    color: Number.isInteger(source.color) ? source.color : null,
    timestamp: source.timestamp || null,
    author: source.author?.name || null,
    author_url: source.author?.url || null,
    author_icon: source.author?.icon_url || null,
    fields: fields.map((field) => ({
      name: field.name || null,
      value: field.value || null,
      inline: Boolean(field.inline)
    })),
    thumbnail_image: source.thumbnail?.url || null,
    main_image: source.image?.url || null,
    footer: source.footer?.text || null,
    footer_icon: source.footer?.icon_url || null
  };
}

function applyEditableResultBuilderEmbed(embed, editable) {
  const source = typeof embed?.toJSON === "function" ? embed.toJSON() : (embed || {});
  const resolved = { ...editableResultBuilderEmbed(source), ...(editable || {}) };
  const result = { ...source };

  if (resolved.title) result.title = resolved.title;
  else delete result.title;
  if (resolved.text) result.description = resolved.text;
  else delete result.description;
  if (resolved.embed_url) result.url = resolved.embed_url;
  else delete result.url;
  if (Number.isInteger(resolved.color)) result.color = resolved.color;
  else delete result.color;
  if (resolved.timestamp) result.timestamp = resolved.timestamp;
  else delete result.timestamp;

  const authorName = resolved.author || null;
  const authorIcon = resolved.author_icon || null;
  const authorUrl = resolved.author_url || null;
  if (authorName || authorIcon || authorUrl) {
    result.author = {
      name: authorName || "\u200b",
      ...(authorIcon ? { icon_url: authorIcon } : {}),
      ...(authorUrl ? { url: authorUrl } : {})
    };
  } else {
    delete result.author;
  }

  let fields = Array.isArray(resolved.fields) ? resolved.fields.map((field) => ({ ...field })) : [];
  // Preserve confirmed templates from editor version 8.
  for (const number of [1, 2]) {
    const legacyKeys = [`f${number}_title`, `f${number}_text`, `f${number}_inline`];
    if (legacyKeys.some((key) => Object.hasOwn(editable || {}, key))) {
      while (fields.length < number) fields.push({ name: null, value: null, inline: false });
      fields[number - 1] = {
        name: Object.hasOwn(editable, `f${number}_title`)
          ? editable[`f${number}_title`]
          : fields[number - 1].name,
        value: Object.hasOwn(editable, `f${number}_text`)
          ? editable[`f${number}_text`]
          : fields[number - 1].value,
        inline: Object.hasOwn(editable, `f${number}_inline`)
          ? editable[`f${number}_inline`]
          : fields[number - 1].inline
      };
    }
  }
  for (const [rawIndex, fieldPatch] of Object.entries(editable?.field_overrides || {})) {
    const index = Number(rawIndex);
    if (!Number.isInteger(index) || index < 0 || index >= 25) continue;
    while (fields.length <= index) fields.push({ name: null, value: null, inline: false });
    fields[index] = { ...fields[index], ...fieldPatch };
  }
  fields = fields.slice(0, 25).map((field) => ({
    name: field.name || "\u200b",
    value: field.value || "\u200b",
    inline: Boolean(field.inline)
  }));
  if (fields.length > 0) result.fields = fields;
  else delete result.fields;

  if (resolved.thumbnail_image) result.thumbnail = { url: resolved.thumbnail_image };
  else delete result.thumbnail;
  if (resolved.main_image) result.image = { url: resolved.main_image };
  else delete result.image;
  if (resolved.footer || resolved.footer_icon) {
    result.footer = {
      text: resolved.footer || "\u200b",
      ...(resolved.footer_icon ? { icon_url: resolved.footer_icon } : {})
    };
  } else {
    delete result.footer;
  }
  return result;
}

function validateResultBuilderEmbedValue(field, rawValue) {
  if (!field) throw new Error("That embed property is not editable.");
  const trimmed = String(rawValue || "").trim();
  if (/^n\/?a$/i.test(trimmed)) return null;
  if (!trimmed) throw new Error(`Send a value for ${field.label}, or send N/A to leave it empty.`);
  if (field.boolean) {
    if (/^(true|yes|on)$/i.test(trimmed)) return true;
    if (/^(false|no|off)$/i.test(trimmed)) return false;
    throw new Error(`${field.label} must be True or False.`);
  }
  if (field.color) {
    const value = /^#?[\da-f]{6}$/i.test(trimmed)
      ? Number.parseInt(trimmed.replace(/^#/, ""), 16)
      : Number(trimmed);
    if (!Number.isInteger(value) || value < 0 || value > 0xffffff) {
      throw new Error(`${field.label} must be a six-digit hex colour such as #FFDBB7, a Discord decimal colour, or N/A.`);
    }
    return value;
  }
  if (field.timestamp) {
    if (/^(NOW|MATCHUP(?:[+-]\d+)?)$/i.test(trimmed)) return trimmed.toUpperCase();
    const timestamp = new Date(trimmed);
    if (Number.isNaN(timestamp.getTime())) {
      throw new Error(`${field.label} must be NOW, MATCHUP, MATCHUP+10, an ISO date/time, or N/A.`);
    }
    return timestamp.toISOString();
  }
  if (trimmed.length > field.limit) {
    throw new Error(`${field.label} must be ${field.limit.toLocaleString("en-AU")} characters or fewer.`);
  }
  if (field.url) {
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`${field.label} must be an http(s) URL, or N/A.`);
    }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      throw new Error(`${field.label} must be an http(s) URL, or N/A.`);
    }
  }
  return trimmed;
}

function validateResultBuilderEmbedEdit(fieldKey, rawValue) {
  return validateResultBuilderEmbedValue(
    RESULT_BUILDER_EMBED_EDIT_FIELDS.find((candidate) => candidate.key === fieldKey),
    rawValue
  );
}

function expandResultBuilderTemplateTokens(value, context = {}) {
  if (Array.isArray(value)) return value.map((item) => expandResultBuilderTemplateTokens(item, context));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [
      key,
      expandResultBuilderTemplateTokens(item, context)
    ]));
  }
  if (typeof value !== "string") return value;
  const startTimestamp = Math.floor(Number(context.start_timestamp || 0));
  const matchup = [context.team_a_name, context.team_b_name].filter(Boolean).join(" VS. ");
  let expanded = matchup ? value.replace(/Team VS\. Team/gi, matchup) : value;
  if (startTimestamp > 0) {
    expanded = expanded.replace(/<:([tTdDfFR])([+-]\d+)?>/g, (_match, style, offset) => {
      const timestamp = startTimestamp + Number(offset || 0) * 60;
      return `<t:${timestamp}:${style}>`;
    });
  }
  return expanded;
}

function resolveResultBuilderEmbedTemplate(template, context = {}) {
  const resolved = expandResultBuilderTemplateTokens(template, context);
  if (typeof resolved.timestamp === "string") {
    const matchup = /^MATCHUP([+-]\d+)?$/i.exec(resolved.timestamp);
    if (matchup && Number(context.start_timestamp) > 0) {
      resolved.timestamp = new Date(
        (Number(context.start_timestamp) + Number(matchup[1] || 0) * 60) * 1000
      ).toISOString();
    } else if (/^NOW$/i.test(resolved.timestamp)) {
      resolved.timestamp = new Date().toISOString();
    }
  }
  return resolved;
}

module.exports = {
  DEFAULT_SIMULATION_SET_SCORES,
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
};
