# typescript

Bun-workspace monorepo publishing to npm: the @jlg configs (oxlint, oxfmt, tsconfig) and the verax library, beside two private layers, hud and dandori. The packages ARE the product; changesets drive releases.

Gate: `mise run check`. Changeset: `bun run changeset`. The whole suite alone: `bun test --parallel . ./.changeset`.

## Invariants

- **Minimum bump.** Pre-1.0 every changeset is patch, breaking too, since apps pin exact versions. Major is forbidden until a deliberate 1.0: a major changeset fails ci's `check`, label or not. The guard's regexes (`.github/workflows/ci.yaml`) name every unscoped package (verax) beside `@jlg/*`.
- **Release approval.** The Version Packages PR stays a draft; changesets ride their own PRs, and the owner's ready-and-merge is what publishes. A minor or major version bump, and every verax bump, needs the `release:signed-off` label before ci's `check` passes. Agents never ready, label or merge it unless the owner asks for that release, and then only once every run on the `main` commit it is built on is green. (since 2026-12-31 · "main should be green before we release")

## Hazards

- **Version PR token.** The Version Packages PR opens with the release app token, never `GITHUB_TOKEN`: events `GITHUB_TOKEN` creates trigger no workflows, so the required check never runs and the PR never merges.
- **Root name.** The workspace root is named `jlg`, never `typescript`: changesets treats a workspace named like a dependency (`@jlg/tsconfig` peers on typescript) as satisfying it, reads its missing version, and every changeset command crashes with `ERR_INVALID_ARG_TYPE`.
