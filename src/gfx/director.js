const fs = require("fs/promises");
const path = require("path");

function imageMime(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".png") return "image/png";
  if ([".jpg", ".jpeg"].includes(ext)) return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  throw new Error(`Unsupported image type for local director: ${ext || "unknown"}`);
}

async function imageDataUrl(file) {
  const absolute = path.resolve(file);
  const bytes = await fs.readFile(absolute);
  return `data:${imageMime(absolute)};base64,${bytes.toString("base64")}`;
}

function findImagePath(value) {
  if (typeof value === "string" && /\.(png|jpe?g|webp)$/i.test(value)) return value;
  if (Array.isArray(value)) {
    for (const item of value) { const found = findImagePath(item); if (found) return found; }
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) { const found = findImagePath(item); if (found) return found; }
  }
  return null;
}

function compactContext(context) {
  const teams = (context.teams || []).filter(Boolean).map((team) => ({
    id: team.id,
    name: team.name,
    hex_color: team.hex_color || team.brick_hex || null,
    captain: team.captain ? {
      id: team.captain.id,
      display_name: team.captain.display_name,
      roblox_username: team.captain.roblox_username
    } : null
  }));
  return {
    league: context.league,
    season: context.season ? {
      id: context.season.id,
      season_number: context.season.season_number,
      season_roman: context.season.season_roman
    } : null,
    match: context.match ? {
      id: context.match.id,
      reference_id: context.match.reference_id,
      stage_type: context.match.stage_type,
      round_number: context.match.round_number,
      match_number: context.match.match_number,
      series_type: context.match.series_type,
      team_a_id: context.match.team_a_id,
      team_b_id: context.match.team_b_id,
      status: context.match.status,
      subtitle: context.match.subtitle
    } : null,
    teams
  };
}

function compactScene(scene) {
  const spec = scene.spec || {};
  return {
    scene_id: scene.scene_id,
    revision: scene.revision,
    composition: spec.composition,
    subjects: (spec.subjects || []).map((subject) => ({
      id: subject.id,
      side: subject.side,
      pose: subject.pose,
      transform: subject.transform || null
    })),
    camera: spec.camera,
    lighting: spec.lighting,
    environment: spec.environment
  };
}

const REVISION_SCHEMA = {
  name: "gfx_revision",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: ["scene_id", "expected_revision"],
    properties: {
      scene_id: { type: "string" },
      expected_revision: { type: "integer", minimum: 1 },
      set: {
        type: "object",
        additionalProperties: false,
        properties: {
          camera: {
            type: "object", additionalProperties: false,
            properties: {
              preset: { type: "string", enum: ["low", "eye_level", "portrait"] },
              position: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
              target: { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } },
              lens: { type: "number", minimum: 12, maximum: 200 }
            }
          },
          lighting: {
            type: "object", additionalProperties: false,
            properties: {
              preset: { type: "string", enum: ["dramatic_playoff", "studio"] },
              colours: { type: "array", minItems: 2, maxItems: 2, items: { type: "string", pattern: "^#[0-9A-Fa-f]{6}$" } },
              strength: { type: "number", minimum: 0.01, maximum: 10 }
            }
          },
          environment: {
            type: "object", additionalProperties: false,
            properties: {
              preset: { type: "string", enum: ["studio", "transparent", "hdri"] },
              colour: { type: "string", pattern: "^#[0-9A-Fa-f]{6}$" },
              path: { type: "string" },
              strength: { type: "number", minimum: 0, maximum: 10 }
            }
          },
          notes: { type: "string", maxLength: 600 }
        }
      },
      subjects: {
        type: "array", maxItems: 4,
        items: {
          type: "object", additionalProperties: false, required: ["id"],
          properties: {
            id: { type: "string" },
            pose: {
              oneOf: [
                { type: "string", enum: ["neutral", "hero", "challenge"] },
                {
                  type: "object", additionalProperties: false,
                  properties: {
                    preset: { type: "string", enum: ["neutral", "hero", "challenge"] },
                    bones: {
                      type: "object",
                      additionalProperties: {
                        type: "array", minItems: 3, maxItems: 3, items: { type: "number", minimum: -360, maximum: 360 }
                      }
                    }
                  }
                }
              ]
            },
            transform: {
              type: "object", additionalProperties: false,
              properties: {
                position: { type: "array", minItems: 3, maxItems: 3, items: { type: "number", minimum: -1000, maximum: 1000 } },
                rotation: { type: "array", minItems: 3, maxItems: 3, items: { type: "number", minimum: -360, maximum: 360 } },
                scale: { type: "number", minimum: 0.01, maximum: 100 }
              }
            }
          }
        }
      }
    }
  }
};

class LocalGfxDirector {
  constructor({ baseUrl = process.env.LM_STUDIO_BASE_URL || "http://localhost:1234/v1", model = process.env.LM_STUDIO_MODEL } = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.model = model;
  }

  async listModels() {
    const response = await fetch(`${this.baseUrl}/models`, { signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error(`LM Studio model list failed: HTTP ${response.status}.`);
    return response.json();
  }

  async resolveModel() {
    if (this.model) return this.model;
    const models = await this.listModels();
    const id = models.data?.[0]?.id;
    if (!id) throw new Error("LM Studio is reachable but no model is loaded. Load a vision model or set LM_STUDIO_MODEL.");
    return id;
  }

  async revise({ context, scene, preview, reference, feedback = null }) {
    const previewPath = findImagePath(preview);
    if (!previewPath) throw new Error("Could not find preview image path in Blender render receipt.");
    const model = await this.resolveModel();
    const content = [
      {
        type: "text",
        text: [
          "You are the local visual director for an automated AVL esports GFX renderer.",
          "Compare the CURRENT Blender preview with the supplied visual reference.",
          "Return ONLY a valid revision using controls the renderer actually supports.",
          "IMPORTANT: you MUST make a MATERIAL visual change. Repeating an existing value is a failed revision.",
          "Make 2-4 high-impact changes. Prefer subject SCALE/POSITION/ROTATION and CAMERA framing/lens before merely restating pose presets.",
          "If the subjects are small/centered compared with the reference, enlarge and reposition them. If the reference is asymmetric, create asymmetry.",
          "Do not return only the current hero/challenge poses; those are already applied unless you actually change pose or bone values.",
          "Do not invent or change factual match information, player identity, team identity, round, stage, format, results or text.",
          "Do not copy words or branding from the reference image.",
          "Avoid general design commentary. Output concrete renderer changes only.",
          feedback ? `Previous attempt was rejected: ${feedback}` : null,
          `CURRENT values (do not simply repeat these): ${JSON.stringify(compactScene(scene))}`,
          `Match context: ${JSON.stringify(compactContext(context))}`
        ].filter(Boolean).join("\n")
      },
      { type: "image_url", image_url: { url: await imageDataUrl(previewPath) } }
    ];
    if (reference) content.push({ type: "image_url", image_url: { url: await imageDataUrl(reference) } });

    const body = {
      model,
      temperature: 0.35,
      max_tokens: 2400,
      messages: [{ role: "user", content }],
      response_format: { type: "json_schema", json_schema: REVISION_SCHEMA }
    };
    const response = await fetch(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10 * 60 * 1000)
    });
    if (!response.ok) throw new Error(`LM Studio director failed: HTTP ${response.status}: ${(await response.text()).slice(0, 1000)}`);
    const result = await response.json();
    const choice = result.choices?.[0];
    const message = choice?.message || {};
    const text = typeof message.content === "string" ? message.content
      : Array.isArray(message.content) ? message.content.map((part) => part?.text || "").join("")
      : null;
    if (!text) {
      const reasoning = message.reasoning_content || message.reasoning || null;
      const detail = [
        choice?.finish_reason ? `finish_reason=${choice.finish_reason}` : null,
        result.usage ? `usage=${JSON.stringify(result.usage)}` : null,
        reasoning ? "model produced reasoning but no final structured answer; increase output budget or disable reasoning for this API request" : null
      ].filter(Boolean).join("; ");
      throw new Error(`LM Studio returned no director output${detail ? `: ${detail}` : "."}`);
    }
    const revision = JSON.parse(text);
    revision.scene_id = scene.scene_id;
    revision.expected_revision = scene.revision;
    return { model, revision, usage: result.usage || null };
  }
}

module.exports = { LocalGfxDirector, findImagePath };
