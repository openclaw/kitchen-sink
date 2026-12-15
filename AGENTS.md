# AGENTS.md

Work from repo root. Keep changes small and commit/push them to `main` when asked.

## Pull requests

- **MUST:** Keep **Allow edits from maintainers** enabled for PRs so maintainers can help update the branch when needed.

## Release

- npm package: `@openclaw/kitchen-sink`.
- Trusted publisher: GitHub Actions, repository `openclaw/kitchen-sink`, workflow `release.yml`.
- Do not publish npm releases locally. Bump `package.json`/`package-lock.json`, sync generated surface files, and land the release-prep PR. Run the `release.yml` dry run on the merged commit, sign the annotated `vX.Y.Z` tag with the fleet release key, and verify it with `git -c gpg.ssh.allowedSignersFile=.github/release-allowed-signers verify-tag vX.Y.Z` before pushing. Publish the GitHub release with `gh release create vX.Y.Z --verify-tag --notes-file <changelog-notes> --title vX.Y.Z`.
- The `release.yml` workflow owns npm publishing through OIDC trusted publishing. Keep `permissions.id-token: write`; do not add `NODE_AUTH_TOKEN` or long-lived npm token secrets for publish.
- Do not publish this test fixture to ClawHub. Releases publish only to npm through the trusted publisher workflow.

## Validation

- Use Node 24.16.0 or a newer Node 24 patch release.
- Before release commits, run `npm run check`, `npm run plugin:inspect:runtime`, `npm run pack:check`, and `git diff --check`.
- Generated surface files are expected to change when the package version changes; run `npm run sync:surface`.

## Shared Maintainer Skills

Before Crabbox work, read [shared skill installation](.agents/skills/AGENTS.md).

## Source comments

Omit explanatory comments in hand-written source. Express intent through names and types. Use a regression test for behavior that callers depend on.

When removing comments, preserve legal and third-party notices, machine directives, required documentation tags, and text that an external tool reads. Preserve runtime strings, docstrings, test fixtures, and generated or vendored code. Remove whitespace left by the deletion.

Preserve package fixtures and their expected strings. Use the [package payload check](scripts/check-pack-payload.mjs) and the [installed package check](scripts/check-installed-package.mjs) when changing those contracts.
