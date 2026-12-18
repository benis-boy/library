---
name: goals
description: "Orchestrator only: explicit goal alignment or Claim Brief requests, or material uncertainty or conflict about product intent, preserved behavior, or acceptance that requires goal context."
metadata:
  opencode/autoinvoke: false
---

# Goals

Use this workflow only as Orchestrator. Decide by the material question, not the size of the edit or whether you delegate. Skip typos and bounded fixes with clear behavior. Load it even for a one-line fallback change if the expected behavior is unclear and goal context is needed to resolve it. `/discover-goals` has its own discovery and approval procedure and does not require this skill.

1. **Read narrowly.** Reuse supplied context and consult only the entries in the canonical [goal tree](../../docs/goals.md) and [proof inventory](../../docs/goal-proof.md) and supporting sources needed for the question. If a relevant record cannot be found, report the gap rather than assuming a requirement or creating a record.
2. **Reconcile intent and evidence.** Cite the source and stable ID when available, and restate the relevant observable **Given / When / Then** criterion. Preserve its status: a **Fact** is confirmed behavior or a constraint; an **Approved outcome** is intended behavior, not proof it works; a **Proposed outcome** is not approved. Check for material contradictions or omissions across the current request, records, assignments and observations. Honor authorized corrections and distinguish them from observations, proposals or stale evidence. A passing test does not approve policy. Take unresolved material intent or authority to the user instead of silently choosing a requirement or weakening a check.
3. **Build and route a transient Claim Brief when requested or needed to carry goal context into work.** Include the observable outcome, source and claim ID where available, behavior to preserve, scope and limits, required and available evidence, and snapshot identity where evidence depends on it. Keep it in the conversation or assignment, not a durable record. Give each child only the relevant portion with its outcome or question. Leave procedure to the owner and preserve Verifier's independent challenge within scope; the brief is neither proof nor authorization to expand work.
4. **Keep the brief current.** Reconcile results with the latest authorized intent and snapshot. On material correction, revise the affected portions, tell assignees what changed and which evidence is stale, and obtain fresh evidence where needed, independently when required.

Stop once the decision and any necessary handoff are supported, or the remaining material gap is named. This is a read-only goal workflow; it does not authorize goal-record writes, behavior or test changes, or scope expansion. Follow `/discover-goals` approval rules for project goal-record changes.

## Project proof contract

Preserve the tree's hierarchy, IDs, approval status and exemptions. The proof inventory records stable test IDs, commands, environments, ownership, qualification and gaps, never run history, dates, results, counts, temporary artifacts, session details or source line numbers.

- `target` means intended but not implemented; `partial` means only part is implemented; `untested` means implemented but missing qualifying coverage or applicable successful execution evidence. `done` requires implementation, all remaining qualifying coverage and applicable successful executions, with no known outcome defects or remaining required failures. A parent stays partial if an essential child is incomplete or lacks required proof.
- Each leaf normally requires multiple automated tests covering meaningfully distinct failures, including at least one E2E test exercising production implementations and real required service boundaries, locally, in CI, staging or production. Different executors are not distinct coverage. Tests create and clean up their prerequisites. Mocks can support other checks but cannot replace a required E2E dependency. Assert the outcome, not just a response or render; composed transitions must assert the shared intermediate identity and contract.
- Keep descriptive test kind separate from qualification and applicable successful execution. Reassess affected evidence after implementation, test, dependency or environment changes. Include indirect impacts through shared contracts and record stable selectors, transition mappings, ownership and gaps in the proof inventory, not run history.
- Only explicit user instructions waive test creation or execution, by default for that task alone. Skipping execution does not waive authoring or establish success. Only an explicit goal-scoped exemption changes standing requirements; record its scope, exempt requirements and supplied rationale in the inventory subject to `/discover-goals` approval. Report unchecked risks and assess all remaining requirements.
