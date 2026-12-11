const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const rootDir = path.join(__dirname, "..");
const files = [path.join(rootDir, "index.js")];

function collect(directoryPath) {
  for (const entry of fs.readdirSync(directoryPath, { withFileTypes: true })) {
    if (entry.isFile() && entry.name.endsWith(".js")) {
      files.push(path.join(directoryPath, entry.name));
    } else if (entry.isDirectory()) {
      collect(path.join(directoryPath, entry.name));
    }
  }
}

for (const directory of ["src", "scripts"]) collect(path.join(rootDir, directory));

for (const file of files) {
  const result = spawnSync(process.execPath, ["--check", file], {
    cwd: rootDir,
    stdio: "inherit"
  });

  if (result.status !== 0) {
    process.exit(result.status || 1);
  }
}

console.log(`Syntax checked ${files.length} JavaScript files.`);
