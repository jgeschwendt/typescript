# dandori

@jlg/dandori, private: the `dandori` bin keys the tree, skips each gate whose pass is logged at that key and runs the rest by c/p; the consumer's `dandori.config.ts` names the gates.

## Invariants

- **Stamp soundness.** A gate is skipped only when its pass was logged at the same key (tree hash, a hash of each configured input, platform-arch). That holds only while every stamped gate is deterministic and reads nothing outside the key but `node_modules` installed from the lockfile and the mise-pinned tools: a gate that reads anything else is `stamp: false`, or its input joins `inputs`.
- **Passes only.** Only a pass is a stamp; a failure is logged for the order's failure estimate and always re-runs.
- **Tree key.** The key's tree is `git write-tree` after `git add -A` into an mtime-preserving copy of the index, so the real index is never written, Git's racy-clean check still sees a same-second edit, and a dirty tree's key equals `HEAD^{tree}` once that exact state is committed: the pass the agent loop earns is the stamp pre-push finds.
