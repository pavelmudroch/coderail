---
id: "0001"
slug: "keep-coderail-release-binaries-standalone-with-local-deno-packages"
title: "Keep Coderail release binaries standalone with local Deno packages"
status: "closed"
created_at: "2026-12-02T08:39:56.850Z"
updated_at: "2026-12-02T08:45:42.111Z"
dependencies: []
reason: "done"
---

# Keep Coderail release binaries standalone with local Deno packages

Keep the release executable and compiled resource probe independent of the development npm installation. This protects the application before the Biome migration enables local package installation.

## Tasks

1. [x] Exercise the compile boundary in packaging acceptance
2. [x] Apply application-only npm embedding to release and smoke compiles

## Task details

### 1. Exercise the compile boundary in packaging acceptance

Update the resource probe compile in the opt-in acceptance test to use `--node-modules-dir=none --exclude-unused-npm`. Exercise release packaging and native smoke checks with a source fixture configured for automatic local npm installation and containing an unused npm dependency. Reuse the existing acceptance paths for application startup and installed resources.

- **Expected outcome.** Acceptance covers the native executable and resource probe as well as a release package for a different target. The check can distinguish packages reachable from the application from the unused dependency.
- **Validation.** With `CODERAIL_PACKAGE_ACCEPTANCE=1`, run the existing packaging acceptance checks. Confirm the native artifact starts and initializes a project in an isolated installation, the resource probe reads installed assets, and the other target passes its package checks. Confirm the compile inventory or equivalent artifact evidence excludes the unused dependency.

### 2. Apply application-only npm embedding to release and smoke compiles

Pass `--node-modules-dir=none --exclude-unused-npm` to the production compile in `tools/internal/package-build.ts` and the probe compile in `tools/internal/smoke-package.ts`. Preserve Deno's target-specific resolution for npm dependencies reachable from the application and keep the existing release snapshot and runtime-resource behavior.

- **Expected outcome.** Release and smoke compiles use the application graph even when `deno.json` enables local npm installation. The installed executable runs standalone.
- **Validation.** Run the established package and native smoke checks with the pinned compiler. Confirm the native executable works outside the checkout with only system tools on PATH and that the different-target artifact passes distribution checks. Use the acceptance case from task 1 to verify the embedding boundary.

## References

- [Ready idea](../../plans/replace-bun-style-tooling-with-deno-managed-biome/IDEA.md)
- [Production compiler](../../../tools/internal/package-build.ts)
- [Native smoke checks](../../../tools/internal/smoke-package.ts)
- [Opt-in packaging acceptance](../../../tests/tools/package-real.test.ts)
- [Deno compile options](https://docs.deno.com/runtime/reference/cli/compile/)
