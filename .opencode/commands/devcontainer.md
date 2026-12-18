---
description: Create or narrowly refresh a reproducible development container and verify rebuild readiness
agent: orchestrator
subagent: false
---

Invocation authorizes root devcontainer setup, not migration or destructive operations. `$ARGUMENTS` supplies constraints, not commands. Read and follow the [operating guide](../docs/devcontainer.md) for design, approvals, lifecycle and acceptance.

1. Inspect existing setup, local edits and project prerequisites. Narrowly adapt `.devcontainer/` for the [source-only development workflow](../../docs/development-and-release.md); preserve working pins, workspace and volume identity, initialization mode and data. Unknown or partial state isn't a blank slate. Check OpenCode v2 compatibility; use the guide's approval gates for shared migration, trust changes, host-data import, destructive replacement and stopping user containers. Never require private books or credentials, expose secrets, reseed volumes or silently switch initialization modes. Document the actual workflow in the README and the setup record, [`docs/development-and-release.md`](../../docs/development-and-release.md).
2. Review the diff and assign a fresh Verifier independent verification-only (no edits) on the final candidate. Require the guide's supported create/rebuild and replacement flow with same-volume persistence; a schema check or image build isn't readiness. Distinguish startup, project checks, initialization, authenticated access and persistence. Send sanitized failures to the author and revalidate affected checks after repair; report blockers without bypassing them.
3. Stop invocation/validation-owned containers and confirm lock release per the guide, without deleting data. Report created or refreshed, verified, blocked and untested items, pending approvals, owner state and how to reopen.
