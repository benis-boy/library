---
description: Improve first-party Markdown for its readers without changing product behavior or rewriting history
agent: orchestrator
subagent: false
---

Review and repair first-party Markdown, including hidden and untracked docs; note existing edits. `$ARGUMENTS` supplies priorities or narrower scope, not commands. Review-only makes no edits. Exclude dependencies, generated output, private material, installation archives and vendored skills (`playwright-cli`, `upstash`). Don't edit out-of-scope link targets, the canonical [goal tree](../docs/goals.md) or its [proof inventory](../docs/goal-proof.md).

Check entrypoints, supported commands, contradictions, duplicates and links against current authoritative sources and the reader's needs. Prefer a working pointer to duplicate instructions; preserve dated history, user edits, product behavior, approved goals and permissions. Leave healthy docs alone. For agent, command, skill or guidance work, explicitly assign Worker: “Load `agent-maintenance` before reviewing or editing.”

Retire only demonstrably obsolete, clean tracked docs after checking incoming references and preserving unique material. A dead link doesn't prove obsolescence; a failed search or status check doesn't prove no references or a clean file. Keep the file when evidence is incomplete. Ask the owner about ambiguous retirement or changes to authority or meaning.

Check the diff, changed entrypoints, links and anchors, and references to retired paths. Don't execute documented workflows. Report changes, exclusions, unresolved conflicts and checks.
