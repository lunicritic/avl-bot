// Patch a freshly pulled Railway Function locally. Deployment is a separate step.
// Never replace the Interface source snapshot or modify its worker.
const fs = require("node:fs");
const path = require("node:path");
const contract = require("../src/ai-contract");

function routeSource() {
  return fs.readFileSync(path.join(__dirname, "../examples/ai-gateway-route.txt"), "utf8")
    .replace("__AVL_CONTRACT__", JSON.stringify(contract));
}
function patchGateway(source) {
  const start = "  // BEGIN AVL DISCORD ROUTE (managed by AVL Bot)";
  const end = "  // END AVL DISCORD ROUTE";
  if (source.includes(start)) {
    if (!source.includes(end)) throw Error("Incomplete existing AVL route; inspect before patching.");
    const before = source.slice(0, source.indexOf(start));
    const after = source.slice(source.indexOf(end) + end.length).replace(/^\r?\n/, "");
    return before + routeSource() + after;
  }
  const marker = "  if(path.startsWith('/admin/'))";
  if (source.split(marker).length !== 2 || !source.includes("async function connection()") || !source.includes("async function jsonBody(")) throw Error("Gateway layout changed; inspect before patching.");
  return source.replace(marker, routeSource() + marker);
}
if (require.main === module) {
  const filename = process.argv[2];
  if (!filename) throw Error("Usage: node scripts/prepare-ai-gateway.js <freshly-pulled-function.ts>");
  fs.writeFileSync(filename, patchGateway(fs.readFileSync(filename, "utf8")));
  console.log("Prepared AVL-only route; existing gateway routes preserved.");
}
module.exports = { patchGateway, routeSource };
