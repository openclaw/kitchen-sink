# Changelog

## Unreleased

- Keep the automated SDK refresh immediate for OpenClaw and Plugin Inspector while giving newly resolved third-party packages seven days to age.

- Update Hono and domutils in the development fixture and use htmlparser2 12 for LinkeDOM.

- Use patched parse5 for the OpenClaw 2026.12.17 development fixture and refresh the lockfile after SDK generation updates the minimum host.

- Keep SDK refreshes working when the host no longer exposes the compaction provider registrar.

- Development: use the tiny AWS Crabbox class and automatic root disk sizing for routine checks.

- Patch minimatch in the development dependency graph.

- Give routine npm and GitHub Actions updates a seven-day Dependabot cooldown.

- Pin GitHub Actions to immutable release commits so the seven-day cooldown controls version changes.

- Read hooks from the OpenClaw 2026.12.8 SDK's combined handler map, including hooks declared in imported types. Refresh the generated fixture, Plugin Inspector, and expected diagnostics for invalid registrations.

- Use the shared Crabbox skill for maintainer proof instead of a vendored workflow copy; document installation and preserve repository approval rules.

- Stage daily CodeQL scans for main after verified scanner-ownership cutover while preserving pull-request coverage.

## 0.4.2 - 2026-11-05

**Highlights:** Patch development-tool security issues with npm 12.2.2, minimatch, and Zod updates, and enforce signed release tags.

- Update development and release npm tooling to 12.2.2 for its patched bundled Undici, and pin patched minimatch and Zod versions in the development dependency graph.
- Enforce the existing SSH-signed release-tag policy before package validation, publishing, and draft creation; reject tag replacements even when their source commit is unchanged. Branch dry runs still work before a tag exists.

Known limitation: 33 moderate audit findings remain inside npm's own bundled development dependencies. These are not runtime dependencies of the published plugin.

[npm version](https://www.npmjs.com/package/@openclaw/kitchen-sink/v/0.4.2) · [Registry tarball](https://registry.npmjs.org/@openclaw/kitchen-sink/-/kitchen-sink-0.4.2.tgz) · [Integrity metadata](https://registry.npmjs.org/@openclaw/kitchen-sink/0.4.2) · [Release validation and publishing](https://github.com/openclaw/kitchen-sink/actions/workflows/release.yml)

## 0.4.1 - 2026-10-20

**Highlights:** Restore OpenClaw SDK update compatibility and ship development-dependency security fixes.

- Fix SDK updates to OpenClaw 2026.10.5 by recognizing the intentionally invalid agent-executor controller probe only when that registrar is present.
- Update bundled development npm and the CI/release toolchain to 12.2.1, fixing seven transitive dependency security alerts; add a release validation dry run that never publishes.
- Update development dependencies to `brace-expansion` 5.0.12, the Anthropic SDK 0.131.0, and MCP SDK 1.32.1 with its OAuth client security fix. Thanks @dependabot for the brace-expansion update.
- Refresh the OpenClaw 2026.10.5 surface and development dependencies to Anthropic SDK 0.136.0 and uuid 14.0.3.
- Update the fixture to OpenClaw 2026.10.1, read its tuple-based manifest contracts, adapt host checks to asynchronous activation and owned views, and cover storage-provider diagnostics. Update bundled development npm and the CI lane to 12.2.0.
- Keep asynchronous middleware-host test cleanup isolated from the caller's OpenClaw home and state.
- Keep installed-host checks compatible with OpenClaw 2026.9.7 by handling the retired detached-task registry and deriving new registrar diagnostics from the generated SDK surface.

[npm version](https://www.npmjs.com/package/@openclaw/kitchen-sink/v/0.4.1) · [Registry tarball](https://registry.npmjs.org/@openclaw/kitchen-sink/-/kitchen-sink-0.4.1.tgz) · [Integrity metadata](https://registry.npmjs.org/@openclaw/kitchen-sink/0.4.1) · [CI](https://github.com/openclaw/kitchen-sink/actions/runs/39475804890) · [Release validation](https://github.com/openclaw/kitchen-sink/actions/runs/39475812917)

## 0.4.0 - 2026-09-25

- Add the authenticated `kitchen.resources` Gateway method with bounded CPU, Buffer, and timer calibration controls. Service stop releases held resources.
- Require OpenClaw `2026.9.5` or newer and refresh the generated plugin surface for that SDK.
- Fix realtime transcription retaining all audio until close and losing byte counts when callers transfer the input buffer.
