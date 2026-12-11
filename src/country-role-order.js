const { COUNTRY_FLAG_OPTIONS } = require('./country-flag-options');
function countryRoleOrderPlan(roles) {
  const ordered = [...roles].sort((a,b) => a.position-b.position || String(b.id).localeCompare(String(a.id)));
  const flags = COUNTRY_FLAG_OPTIONS.flatMap(option => ordered.filter(role =>
    role.name === option.emoji || (option.code === 'INT' && /^(?:🌐\s*)?international$/i.test(role.name.trim()))));
  const ids = new Set(flags.map(r => r.id));
  if (!flags.length) return { flags, positions: [] };
  if (flags.some(r => r.managed)) throw new Error('A country role is managed by an integration.');
  const top = Math.max(...flags.map(r => r.position));
  const others = ordered.filter(r => !ids.has(r.id));
  const boundary = others.findIndex(r => r.position > top);
  const index = boundary < 0 ? others.length : boundary;
  const desired = [...others.slice(0,index), ...flags.toReversed(), ...others.slice(index)];
  // Assign the entire affected span together. Moving only flags leaves other
  // roles interleaved because Discord processes role-position moves in order.
  return { flags, positions: desired.map((role, position) => ({ id: role.id, position }))
    .filter((entry, position) => position > 0 && (entry.position <= top || ids.has(entry.id))) };
}
module.exports = { countryRoleOrderPlan };
