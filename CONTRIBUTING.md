# Contributing to AVL Bot

1. Branch from the current public main and keep the pull request focused on one outcome.
2. Run npm run check, npm test, and git diff --check. Record any workflows tested separately and anything you could not verify.
3. For runtime, setup, dependency or permission changes, add a bullet under **Unreleased** in CHANGELOG.md in the same PR. Say what changed, who it affects, and whether they need to act. For covered internal-only changes, use a short **Internal** entry. Link public issues or PRs when useful.
4. Review the diff and check results. Squash merge focused PRs when their intermediate commits add little historical value. Give the PR a meaningful title.
5. On release, move the applicable notes into a dated or versioned section and reuse them in the GitHub release. Describe a change as live in AVL once its deployment has been verified. Link Discord announcements to the release or the relevant history entry.

When a change starts in the private AVL deployment, bring across reviewed code and a public-facing note. Keep member data, private configuration, runtime logs, backups and credentials outside the public project. Use sample or synthetic fixtures.

Keep the [development history](docs/history.md) anchor names stable. Existing Discord posts can link to a numbered anchor even when an entry’s heading changes.
