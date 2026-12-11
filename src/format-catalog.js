// Read-only syntax inspection: never execute handlers or their business mutations.
const fs = require("fs");
const path = require("path");
const acorn = require("acorn");
const { createHash } = require("crypto");

function walk(node, visit, parents = []) {
  if (!node || typeof node !== "object") return;
  if (node.type) visit(node, parents);
  for (const [key, value] of Object.entries(node)) {
    if (["start", "end", "loc"].includes(key)) continue;
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit, [...parents, node]));
    else if (value?.type) walk(value, visit, [...parents, node]);
  }
}

function scanFormats(source, filename) {
  const tree = acorn.parse(source, { ecmaVersion: "latest", sourceType: "script", locations: true });
  const bindings = [];
  walk(tree, (node, parents) => {
    if (node.type === "VariableDeclarator" && node.id.type === "Identifier") {
      bindings.push({ name: node.id.name, value: node.init, scope: [...parents].reverse().find((p) => /Function/.test(p.type)) || tree });
    }
  });
  const raw = (node) => source.slice(node?.start, node?.end);
  const placeholder = (node) => `[${raw(node).replace(/\s+/g, " ").slice(0, 100)}]`;
  function evaluate(node, scope, seen = new Set()) {
    if (!node || seen.has(node)) return placeholder(node);
    seen = new Set([...seen, node]);
    switch (node.type) {
      case "Literal": return node.value;
      case "TemplateLiteral": return node.quasis.map((part, i) => part.value.cooked + (node.expressions[i] ? textValue(evaluate(node.expressions[i], scope, seen)) : "")).join("");
      case "Identifier": {
        const binding = bindings.findLast((item) => item.name === node.name && item.scope === scope && item.value?.start < node.start) ||
          bindings.findLast((item) => item.name === node.name && item.scope === tree);
        return binding ? evaluate(binding.value, scope, seen) : placeholder(node);
      }
      case "MemberExpression": {
        if (node.object.name === "ButtonStyle") return { Primary: 1, Secondary: 2, Success: 3, Danger: 4, Link: 5 }[node.property.name];
        const object = evaluate(node.object, scope, seen);
        const key = node.computed ? evaluate(node.property, scope, seen) : node.property.name;
        if (object && typeof object === "object" && key in object) return object[key];
        break;
      }
      case "ArrayExpression": return node.elements.map((item) => evaluate(item, scope, seen));
      case "ObjectExpression": return Object.fromEntries(node.properties.filter((p) => p.type === "Property").map((p) => [p.key.name || p.key.value, evaluate(p.value, scope, seen)]));
      case "ConditionalExpression": return `${textValue(evaluate(node.consequent, scope, seen))} / ${textValue(evaluate(node.alternate, scope, seen))}`;
      case "BinaryExpression": if (node.operator === "+") return textValue(evaluate(node.left, scope, seen)) + textValue(evaluate(node.right, scope, seen)); break;
      case "CallExpression": {
        const method = node.callee.property?.name;
        const receiver = node.callee.object;
        if (method === "join") {
          const value = evaluate(receiver, scope, seen);
          if (Array.isArray(value)) return value.map(textValue).join(node.arguments[0]?.value ?? ",");
        }
        if (node.callee.name === "joinLines") return textValue(evaluate(node.arguments[0], scope, seen));
        if (node.callee.name === "createPayload") return { content: evaluate(node.arguments[0], scope, seen) };
        if (node.callee.name === "resultBuilderEmbed") return builderSample(node.arguments[0], node.arguments[1], node.arguments[2], scope, seen);
        if (["setCustomId", "setLabel", "setStyle", "setDisabled", "setURL", "addComponents"].includes(method)) {
          const component = evaluate(receiver, scope, seen);
          if (component && typeof component === "object") {
            const value = evaluate(node.arguments[0], scope, seen);
            if (method === "addComponents") component.components = node.arguments.flatMap((arg) => evaluate(arg, scope, seen)).filter((c) => c?.type === 2);
            else component[{ setCustomId: "custom_id", setLabel: "label", setStyle: "style", setDisabled: "disabled", setURL: "url" }[method]] = value;
            return component;
          }
        }
        if (/^set(?:Title|Description|Color|Footer|Author|Thumbnail|Image|URL|Timestamp)$/.test(method || "") || method === "addFields") {
          const embed = evaluate(receiver, scope, seen);
          if (embed && typeof embed === "object" && !Array.isArray(embed)) {
            const key = method.slice(3).toLowerCase();
            if (["title", "description"].includes(key)) embed[key] = textValue(evaluate(node.arguments[0], scope, seen));
            if (key === "color") { const color = evaluate(node.arguments[0], scope, seen); if (typeof color === "number") embed.color = color; }
            if (["footer", "author"].includes(key)) { const value = evaluate(node.arguments[0], scope, seen); if (typeof value === "object") embed[key] = value; }
            if (method === "addFields") embed.fields = node.arguments.flatMap((arg) => evaluate(arg, scope, seen)).filter((f) => f?.name && f?.value);
            return embed;
          }
        }
        break;
      }
      case "NewExpression":
        if (node.callee.name === "EmbedBuilder") return node.arguments[0] ? evaluate(node.arguments[0], scope, seen) : {};
        if (node.callee.name === "ButtonBuilder") return { type: 2, style: 2, disabled: true };
        if (node.callee.name === "ActionRowBuilder") return { type: 1, components: [] };
        break;
    }
    return placeholder(node);
  }
  function textValue(value) {
    if (Array.isArray(value)) return value.map(textValue).join("\n");
    return typeof value === "object" ? "[dynamic payload]" : String(value ?? "");
  }
  function builderSample(title, description, optionsNode, scope, seen = new Set()) {
    const optionsValue = optionsNode ? evaluate(optionsNode, scope, seen) : {};
    const options = optionsValue && typeof optionsValue === "object" ? optionsValue : {};
    const colorBinding = bindings.find((item) => item.name === "RESULT_BUILDER_COLORS" && item.scope === tree);
    const colors = colorBinding ? evaluate(colorBinding.value, tree, seen) : {};
    return {
      title: textValue(evaluate(title, scope, seen)), description: textValue(evaluate(description, scope, seen)),
      color: Number.isInteger(options.color) ? options.color : colors.primary,
      timestamp: "2030-03-17T17:46:40.000Z",
      ...(Array.isArray(options.fields) ? { fields: options.fields.filter((field) => field?.name && field?.value) } : {}),
      ...(typeof options.footer === "string" ? { footer: { text: options.footer } } : {}),
      ...(typeof options.image === "string" && /^https?:\/\//.test(options.image) ? { image: { url: options.image } } : {})
    };
  }
  const formats = [];
  const ordinals = new Map();
  function add(node, parents, value, kind) {
    const scope = [...parents].reverse().find((p) => /Function/.test(p.type));
    const functionName = scope?.id?.name || [...parents].reverse().find((p) => p.type === "VariableDeclarator")?.id?.name || "module";
    const key = `${filename}:${functionName}:${kind}`;
    const ordinal = (ordinals.get(key) || 0) + 1;
    ordinals.set(key, ordinal);
    let payload;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      if (value.embeds || value.content || value.components) payload = { content: value.content ? textValue(value.content) : undefined, embeds: Array.isArray(value.embeds) ? value.embeds.filter((e) => e && typeof e === "object") : undefined,
        components: Array.isArray(value.components) ? value.components.filter((c) => c?.type === 1) : undefined };
      else if (value.title || value.description || value.fields) payload = { embeds: [value] };
    }
    if (!payload) payload = { content: textValue(value) };
    if (!payload.content && !payload.embeds?.length && !payload.components?.length) return;
    formats.push({ id: createHash("sha256").update(`${key}:${ordinal}`).digest("hex").slice(0, 16),
      label: `${functionName} · ${kind} ${ordinal}`, source: `${filename}:${node.loc.start.line}`,
      payload, expression: raw(node) });
  }
  walk(tree, (node, parents) => {
    const scope = [...parents].reverse().find((p) => /Function/.test(p.type)) || tree;
    if (node.type === "VariableDeclarator" && /(?:CONTENT|MESSAGE|NOTICE|PROMPT|DESCRIPTION)$/.test(node.id.name || "") && node.init) {
      add(node, parents, evaluate(node.init, scope), "constant-message");
    }
    if (node.type === "CallExpression") {
      const method = node.callee.property?.name;
      const name = node.callee.name;
      if (["send", "reply", "editReply", "followUp", "edit"].includes(method) && node.arguments[0]) {
        // Discord publication/reply sites; exclude filesystem/sheet/service edits.
        if (/interaction|message|channel|webhook|notice|panel|output|post/i.test(raw(node.callee.object))) add(node, parents, evaluate(node.arguments[0], scope), method);
      }
      if (name === "replyResultBuilder" && node.arguments.length >= 3) add(node, parents, builderSample(node.arguments[1], node.arguments[2], node.arguments[3], scope), "builder-reply");
      if (name === "resultBuilderEmbed") add(node, parents, evaluate(node, scope), "builder-embed");
      if (method === "setDescription" && !parents.some((p) => p.type === "CallExpression" && /setDescription|setTitle|send|reply/.test(p.callee?.property?.name || ""))) add(node, parents, evaluate(node, scope), "embed");
    }
    if (node.type === "ReturnStatement" && node.argument && /render|EmbedPayload|PollPayload|PreviewPayload|Description|Content|Notice|PermissionMessage/i.test(scope.id?.name || "")) {
      add(node, parents, evaluate(node.argument, scope), "renderer-return");
    }
    // Supplemental branches retain placeholders, error strings, and partial renderer
    // lines even when a runtime loop or data lookup cannot be evaluated statically.
    if (["TemplateLiteral", "Literal"].includes(node.type) && (node.type === "TemplateLiteral" || typeof node.value === "string")) {
      const functionName = scope.id?.name || "";
      const string = node.type === "Literal" ? node.value : node.quasis.map((q) => q.value.cooked).join("");
      const isPresentation = /render|Embed|Payload|permission|Error|Denial|Description|Content|Notice/i.test(functionName);
      const isError = parents.some((p) => p.type === "NewExpression" && p.callee.name === "Error");
      if ((isPresentation || isError) && string.length > 15 && /\s/.test(string) && !/https?:\/\//.test(string)) add(node, parents, evaluate(node, scope), isError ? "error" : "template-branch");
    }
  });
  return formats;
}

async function buildFormatCatalog(root = path.join(__dirname, "..")) {
  const entries = fs.readdirSync(path.join(root, "src")).filter((name) => name.endsWith(".js") && !["format-catalog.js", "superdump.js", "command-usage.js", "renderer-samples.js"].includes(name))
    .flatMap((name) => scanFormats(fs.readFileSync(path.join(root, "src", name), "utf8"), `src/${name}`));
  const overridesPath = path.join(root, "assets", "format-review-overrides.json");
  const overrides = JSON.parse(fs.readFileSync(overridesPath, "utf8"));
  entries.unshift(...require("./renderer-samples").rendererSamples());
  const { applicationMessage, PANEL_CONTENT, WELCOME_CONTENT } = require("./season-five-application-messages");
  for (const [variant, content] of [["panel", PANEL_CONTENT], ["welcome", WELCOME_CONTENT]]) {
    entries.push({ id: `s5-application-${variant}`, label: `Season V application · ${variant}`, source: "src/season-five-application-messages.js", payload: { content } });
  }
  const application = { owner_id: "10000330552157042", name: "Alpha", brick_color: 23, brick_name: "Bright blue", brick_hex: "#0D69AC", hex_color: "#0D69AC",
    icon_url: "https://example.invalid/asset/12" };
  for (const [variant, step, options] of [
    ["name", 1, {}], ["name-recorded", 1, { recordedStep: 1 }], ["brick", 2, {}], ["brick-recorded", 2, { recordedStep: 2 }],
    ["hex", 3, {}], ["hex-recorded", 3, { recordedStep: 3 }], ["hex-skipped", 3, { recordedStep: 3, skipped: true }],
    ["icon", 4, {}], ["icon-recorded", 4, { recordedStep: 4 }], ["confirm", 5, {}]
  ]) {
    const payload = await applicationMessage({ ...application, step }, { theme: "[Season V theme]", ...options });
    if (!options.recordedStep && step > 1) {
      const buttons = [{ type: 2, style: 2, label: "Go Back", custom_id: "format_sample:back" }];
      if (step === 3) buttons.push({ type: 2, style: 2, label: "Skip", custom_id: "format_sample:skip" });
      if (step === 5) buttons.unshift({ type: 2, style: 3, label: "Submit", custom_id: "format_sample:submit" });
      payload.components.push({ type: 1, components: buttons });
    }
    entries.push({ id: `s5-application-${variant}`, label: `Season V application · ${variant}`, source: "assets/season-v/application-messages.json", payload });
  }
  for (const season of ["season-iv", "season-v"]) {
    const directory = path.join(root, "assets", season);
    for (const name of fs.readdirSync(directory).filter((name) => /^AVL_S[45]_(?:BANNER|[QP]_)/.test(name))) {
      const relative = `assets/${season}/${name}`;
      entries.push({ id: createHash("sha256").update(relative).digest("hex").slice(0, 16), label: `Automatic artwork · ${name}`,
        source: relative, payload: { files: [{ attachment: path.join(directory, name), name }] } });
    }
  }
  return entries.map((entry) => ({ ...entry, payload: overrides[entry.id] || entry.payload }));
}

async function applySavedTemplates(catalog, templates, resolveAssets) {
  const { applyEditableResultBuilderEmbed, resolveResultBuilderEmbedTemplate } = require("./result-builder-simulation");
  for (const entry of catalog) {
    for (let index = 0; index < (entry.payload.embeds || []).length; index++) {
      const embed = entry.payload.embeds[index];
      if (!templates[embed.title]) continue;
      const template = resolveResultBuilderEmbedTemplate(templates[embed.title], {
        team_a_name: "Alpha", team_b_name: "Bravo", start_timestamp: 1900000000
      });
      entry.payload.embeds[index] = applyEditableResultBuilderEmbed(embed, await resolveAssets(template));
    }
  }
  return catalog;
}

module.exports = { scanFormats, buildFormatCatalog, applySavedTemplates };
