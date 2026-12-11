require('dotenv').config({ quiet: true });
const fs = require('fs'), path = require('path');
const { REST, Routes } = require('discord.js');
const config = require('../src/config');
const { countryRoleOrderPlan } = require('../src/country-role-order');
async function main() {
  const rest = new REST({version:'10',timeout:15000}).setToken(config.discord.token);
  const route = Routes.guildRoles(config.discord.guildId);
  const roles = await rest.get(route), plan = countryRoleOrderPlan(roles);
  console.log(JSON.stringify({ count: plan.flags.length, order: plan.flags.map(r => r.name) }));
  if (!process.argv.includes('--apply')) return;
  const output = path.join(config.rootDir,'backups',`country-role-order-${Date.now()}.json`);
  fs.mkdirSync(path.dirname(output),{recursive:true});fs.writeFileSync(output,JSON.stringify(roles,null,2));
  await rest.patch(route,{body:plan.positions,reason:'Group country flags OCE, Asia, North America, Europe, South America, International'});
  const fresh = await rest.get(route), ids = new Set(plan.flags.map(r=>r.id));
  const actual = fresh.filter(r=>ids.has(r.id)).sort((a,b)=>b.position-a.position);
  if (actual.some((r,i)=>r.id!==plan.flags[i].id || (i>0 && actual[i-1].position-r.position!==1))) throw new Error('Country roles are not contiguous in the intended order.');
  const before = roles.filter(r=>!ids.has(r.id)).sort((a,b)=>a.position-b.position).map(r=>r.id);
  const after = fresh.filter(r=>!ids.has(r.id)).sort((a,b)=>a.position-b.position).map(r=>r.id);
  if(JSON.stringify(before)!==JSON.stringify(after)) throw new Error('Unrelated role order changed.');
  console.log(`Verified ${actual.length} contiguous country roles. Backup: ${output}`);
}
main().catch(e=>{console.error(e.message);process.exitCode=1});
