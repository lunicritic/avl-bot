const { createHash } = require("crypto");
const fs = require("fs");

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function attachmentSourceSignature(source) {
  if (Buffer.isBuffer(source)) {
    return { type: "buffer", sha256: sha256(source) };
  }

  if (typeof source === "string" && fs.existsSync(source)) {
    return { type: "file", sha256: sha256(fs.readFileSync(source)) };
  }

  if (typeof source === "string") {
    return { type: "reference", value: source };
  }

  return { type: "value", value: source ?? null };
}

function fileSignature(file) {
  if (typeof file === "string" || Buffer.isBuffer(file)) {
    return attachmentSourceSignature(file);
  }

  if (!file || typeof file !== "object") {
    return attachmentSourceSignature(file);
  }

  return {
    attachment: attachmentSourceSignature(file.attachment),
    description: file.description || null,
    name: file.name || null,
    spoiler: Boolean(file.spoiler)
  };
}

function serialisableComponents(components) {
  return (components || []).map((component) =>
    typeof component?.toJSON === "function" ? component.toJSON() : component
  );
}

function createMessagePayloadSignature({ content, components, files }) {
  return sha256(
    JSON.stringify({
      content: content ?? "",
      components: serialisableComponents(components),
      files: (files || []).map(fileSignature)
    })
  );
}

function createMessageAttachmentSignature(files) {
  return sha256(JSON.stringify((files || []).map(fileSignature)));
}

module.exports = {
  createMessageAttachmentSignature,
  createMessagePayloadSignature
};
