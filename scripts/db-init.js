require("dotenv").config();

const {
  acquireRuntimeLock,
  closePool,
  ensureSchema
} = require("../src/database");

async function main() {
  if (!await acquireRuntimeLock()) {
    throw new Error("The AVL bot is running. Stop it before changing the database schema.");
  }

  await ensureSchema();
  console.log("Postgres schema is ready.");
}

main()
  .catch((error) => {
    console.error("Failed to initialise Postgres schema.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
