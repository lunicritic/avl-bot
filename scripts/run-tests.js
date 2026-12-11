const path = require("path");
const { spawnSync } = require("child_process");

const testFiles = [
  "test-self-service-roles.js",
  "test-sensitive-output.js",
  "test-result-builder-access.js",
  "test-role-colour-recovery.js",
  "test-community-replacement.js",
  "test-publication-recovery.js",
  "test-ring-role-presentation.js",
  "test-season-five-application-modal.js",
  "test-ai-agent-tools.js",
  "test-troll-ring-history.js",
  "test-ai-routing.js",
  "test-channel-introduction-review.js",
  "test-discord-ai.js",
  "test-player-country.js",
  "test-player-status.js",
  "test-channel-headers.js",
  "test-command-usage.js",
  "test-captains-list.js",
  "test-superdump.js",
  "test-member-count-channel.js",

  "test-gfx.js",
  "test-gfx-template.js",
  "test-gfx-special.js",
  "test-automatic-message-reactions.js",
  "test-description-generator.js",
  "test-customupdate-matchups.js",
  "test-captain-state-reconciliation.js",
  "test-data-store-refresh.js",
  "test-evilping.js",
  "test-identity-migrations.js",
  "test-job-store.js",
  "test-keyed-mutex.js",
  "test-match-setup-script.js",
  "test-officials-workflow.js",
  "test-match-branding.js",
  "test-operational-migrations.js",
  "test-pickem-gfx-archive.js",
  "test-pickups-team-command.js",
  "test-polling-worker.js",
  "test-playoff-sheets.js",
  "test-playoff-presentation.js",
  "test-qualifier-sheet-sync.js",
  "test-qualifier-sheets.js",
  "test-role-policy.js",
  "test-role-reconciliation.js",
  "test-result-builder.js",
  "test-resultsedit.js",
  "test-result-builder-simulation.js",
  "test-round-availability.js",
  "test-roster-lock-audit.js",
  "test-roster-lock-sheet-reader.js",
  "test-roster-transactions.js",
  "test-reschedule-policy.js",
  "test-scheduling-policy.js",
  "test-season-lifecycle.js",
  "test-season-four-archive.js",
  "test-season-four-full-archive.js",
  "test-season-five.js",
  "test-season-five-role-order.js",
  "test-s5-workflow-reliability.js",
  "test-sheet-text-fit.js",
  "test-season-five-sheet-recovery.js",
  "test-season-five-launch.js",
  "test-season-five-team-buttons.js",
  "test-season-five-workflow.js",
  "test-match-authority.js",
  "test-roster-release-policy.js",
  "test-webhook-branding.js",
  "test-season-five-application-messages.js",
  "test-season-five-disband-recovery.js",
  "test-transaction-team-names.js",
  "test-transaction-roster-display.js",
  "test-team-icon-archive.js",
  "test-sheet-image-reindex.js",
  "test-sheet-value-boundary.js",
  "test-sheet-image-refresh.js",
  "test-team-sheet-sync.js",
  "test-transaction-gate.js",
  "test-transaction-log.js",
  "test-transaction-publication.js",
  "test-transaction-lock-jobs.js",
  "test-permanent-transaction-closure.js",
  "test-transaction-permissions.js",
  "test-transaction-prompt.js",
  "test-transaction-policy.js"
];

for (const testFile of testFiles) {
  const result = spawnSync(process.execPath, [path.join(__dirname, testFile)], {
    cwd: path.join(__dirname, ".."),
    stdio: "inherit"
  });

  if (result.status !== 0) {
    console.error(`${testFile} failed (exit ${result.status}, signal ${result.signal || "none"}).`);
    if (result.error) console.error(result.error.message);
    process.exit(result.status || 1);
  }
}

console.log(`Passed ${testFiles.length} test scripts.`);
