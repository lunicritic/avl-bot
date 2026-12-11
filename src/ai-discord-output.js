const { randomUUID } = require('node:crypto');
const { EmbedBuilder, ModalBuilder, ActionRowBuilder, TextInputBuilder } = require('discord.js');
const NO_MENTIONS = { parse: [], repliedUser: false };
function string(value, max, label, empty = false) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max) throw Error(`Invalid ${label}; maximum ${max} characters.`);
  return value;
}
function url(value) {
  const u = new URL(value); if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) throw Error('Invalid public URL.'); return value;
}
function modalData(modal, id) {
  string(modal.title, 45, 'modal title');
  if (!Array.isArray(modal.fields) || modal.fields.length < 1 || modal.fields.length > 5) throw Error('Modal needs 1–5 text fields.');
  const ids = new Set();
  return new ModalBuilder().setCustomId(id).setTitle(modal.title).addComponents(modal.fields.map(field => {
    string(field.id, 50, 'field id'); if (ids.has(field.id)) throw Error('Duplicate field id.'); ids.add(field.id);
    const input = new TextInputBuilder().setCustomId(field.id).setLabel(string(field.label, 45, 'field label'))
      .setStyle(field.paragraph ? 2 : 1).setRequired(field.required !== false);
    if (field.value) input.setValue(string(field.value, 4000, 'field value'));
    return new ActionRowBuilder().addComponents(input);
  })).toJSON();
}
// Application-owned IDs prevent generated controls from invoking existing admin handlers.
function preparePayload(input, { actorId, channelId, requestId, controls, suppressLinks }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Message must be an object.');
  const payload = { allowedMentions: NO_MENTIONS };
  if (input.content) payload.content = suppressLinks(string(input.content, 2000, 'content'));
  if (payload.content?.length > 2000) throw Error('Content exceeds Discord limits after link formatting.');
  if (input.embeds?.length) {
    if (!Array.isArray(input.embeds) || input.embeds.length > 10) throw Error('Maximum 10 embeds per message.');
    payload.embeds = input.embeds.map(raw => {
      const embed = structuredClone(raw);
      for (const key of ['title','description']) if (embed[key]) embed[key] = suppressLinks(embed[key]);
      for (const field of embed.fields || []) { field.name = suppressLinks(field.name); field.value = suppressLinks(field.value); }
      if (embed.title !== undefined) string(embed.title, 256, 'embed title');
      if (embed.description !== undefined) string(embed.description, 4096, 'embed description');
      if (embed.footer) string(embed.footer.text, 2048, 'embed footer');
      if (embed.author) string(embed.author.name, 256, 'embed author');
      if (embed.fields && (!Array.isArray(embed.fields) || embed.fields.length > 25)) throw Error('Maximum 25 embed fields.');
      for (const field of embed.fields || []) { string(field.name, 256, 'field name'); string(field.value, 1024, 'field value'); }
      if (embed.color !== undefined && (!Number.isInteger(embed.color) || embed.color < 0 || embed.color > 0xFFFFFF)) throw Error('Invalid embed color.');
      for (const item of [embed, embed.image, embed.thumbnail, embed.author]) if (item?.url) url(item.url);
      for (const item of [embed.author, embed.footer]) if (item?.icon_url) url(item.icon_url);
      return new EmbedBuilder(embed).toJSON();
    });
    const size = payload.embeds.reduce((n, e) => n + (e.title?.length || 0) + (e.description?.length || 0) + (e.author?.name?.length || 0) + (e.footer?.text?.length || 0) + (e.fields || []).reduce((m,f) => m + f.name.length + f.value.length, 0), 0);
    if (size > 6000) throw Error('Embeds exceed 6,000 total characters; split across messages.');
  } else payload.flags = 4;
  if (input.actions?.length) {
    if (!Array.isArray(input.actions) || input.actions.length > 25) throw Error('Discord supports at most 25 buttons or five select rows per message.');
    const rows = [], buttons = [];
    for (const action of input.actions) {
      const label = string(action.label, 80, 'control label');
      if (action.url) { buttons.push({ type: 2, style: 5, label, url: url(action.url) }); continue; }
      const id = `avlai:${randomUUID().replaceAll('-', '')}`;
      const record = { actorId, channelId, requestId, label, instruction: string(action.instruction || label, 2000, 'control instruction'), created: Date.now() };
      if (action.modal) record.modal = modalData(action.modal, id);
      if (action.options) {
        if (record.modal || !Array.isArray(action.options) || !action.options.length || action.options.length > 25) throw Error('Select needs 1–25 options and cannot open a modal.');
        const options = action.options.map(o => ({ label: string(o.label, 100, 'option label'), value: string(o.value, 100, 'option value') }));
        if (new Set(options.map(o => o.value)).size !== options.length) throw Error('Duplicate select values.');
        record.options = options;
        rows.push({ type: 1, components: [{ type: 3, custom_id: id, placeholder: label, options }] });
      } else buttons.push({ type: 2, style: [1,2,3,4].includes(action.style) ? action.style : 1, label, custom_id: id });
      controls[id] = record;
    }
    for (let i = 0; i < buttons.length; i += 5) rows.push({ type: 1, components: buttons.slice(i, i + 5) });
    if (rows.length > 5) throw Error('Too many component rows.');
    payload.components = rows;
  }
  if (!payload.content && !payload.embeds?.length && !payload.components?.length) throw Error('Message is empty.');
  return payload;
}
module.exports = { preparePayload, modalData, string };
