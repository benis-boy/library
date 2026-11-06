# Reconcile an Existing Agent-Setup Installation

Use this procedure from the destination repository root when reconciling an existing installation
of [agentic-dev-template-2026](https://github.com/benis-boy/agentic-dev-template-2026). Read
[`bootstrap.md`](bootstrap.md) and preserve/update [`docs/template-setup.md`](docs/template-setup.md).
The purpose is a reviewed, bounded merge—not a reset, blind recopy, first install, app change, or
runtime migration. Do not run `install.md` as an update procedure, initialize goals, invoke
optional setup commands, or repeat global installs/authentication/browser checks.

## 1. Establish evidence and preserve work

1. Confirm destination root and record working-tree/index state. Preserve all staged, unstaged, and
   untracked changes; do not stage, reset, clean, or commit. Retain the setup record's original
   request, source provenance, approvals, prior results, and environment/goal decisions.
2. Identify the source snapshot actually available. Record repository, exact commit and cleanliness;
   do not substitute a moving branch. Use the pinned revision link in the setup record as the
   provenance reference. If source identity or material intent is unclear, stop and ask.
3. Establish target provenance from credible setup history/baseline. Distinguish template-derived
   content from target-authored or uncertain content; a matching name or source absence alone is
   not evidence for deletion.
4. Inspect the exact target OpenCode release, current loaded configuration shape, relevant source
   and destination assets, and the targeted paths' references. Do not expose secrets or read
   irrelevant private content.

## 2. Reconcile behavior, not filenames

Map source behavior to the destination's layout and classify meaningful differences as compatible
template updates, project adaptations to retain, possible upstream improvements, or unresolved
conflicts. Resolve every relocated local link or use a commit-pinned upstream link where an asset
is intentionally absent. Do not replace whole files, delete target-only assets automatically, or
let a same-name source file silently win. Preserve accurate project facts, goals/proof, tools,
providers, commands, local permissions, and demonstrated improvements.

Current root assets are `bootstrap.md`, `update.md`, and `docs/template-setup.md`; distributable
companions are `.opencode/docs/{council-of-experts,devcontainer,opencode-v2-migration}.md`.
The setup record describes their project mapping and exclusions. Do not import source README/AGENTS
placeholders, `.devcontainer`, maintainer-only rule/onboarding files, or the deferred E2E runner
plan. The source's pinned installation guide is linked from `bootstrap.md`; it is not a local
destination file.

### Roles, routes, and permissions

Route agent-definition Markdown and assigned instruction maintenance to `agent-maintainer`;
Design owns cross-cutting integration and does not run tests. Worker owns bounded implementation,
focused tests, and scoped backend/service/script/config/static/backend-E2E execution. A verification-
only worker reports evidence and does not repair product or environment behavior. Frontend Tester
exclusively owns UI/browser/accessibility/frontend-static/E2E execution and its exact locator-edit
boundary; Reviewer remains read-only. Independent acceptance, when required, uses a fresh
non-author executor and never overlaps author edits. Follow current destination role definitions
and route metadata; written responsibilities are not technical access controls.

The root permission policy is catchall allow followed by wildcard skill deny and the explicit
`goal-oriented-design` deny. Approved exact role skill grants may override those broad skill denies
for that role. Preserve this deny-by-default skill behavior and unrelated policy; do not copy broad
source grants or weaken meaningful destination restrictions. Do not add a role registration for
the retired `backend-tester`.

When a positively identified obsolete role is in the reviewed scope, transfer its still-applicable
constraints, test boundaries, environment-stop rules, and references before removal. Preserve
destination-specific adaptations and ensure confirmed routes no longer select the retired role.
If provenance, transfer, or reference safety is uncertain, leave it intact and report the migration
partial rather than forcing deletion.

### Runtime and environment

This target's active config is native OpenCode V2. Inspect the exact runtime schema and semantics;
preserve unrelated fields and do not restore legacy `subagent_depth`. Never paste V2 fields into a
V1 runtime or silently install/upgrade one. A V1 migration is a separately approved scope. Native
file shape and model catalog presence are structural evidence only—not runtime loading, adherence,
authentication, or live inference proof.

Treat existing `.devcontainer` files as destination-owned. Do not copy upstream container assets,
invoke `/devcontainer`, build/start/rebuild containers, stage credentials, or change auth/runtime
state during reconciliation. Container readiness is unknown unless separately and safely checked
under explicit scope. Likewise, a council command/guide is not a generated council or proof of
runtime availability. Do not invoke `/init-council` during this reconciliation.

### Goals and product scope

Preserve initialized goal tree, proof inventory, index, evidence, and the approved G1 mobile-reader
outcome. Do not invoke `/init-goals`, infer goals, alter proof status, or change product docs for
this setup-only task. No application behavior is authorized by the template reconciliation itself.

## 3. Apply and validate the narrow merge

Make only reviewed changes within owned paths. Preserve concurrent/unrelated work. For each changed
path, verify its local links, intended role/permission semantics, and required runtime metadata.
Use exact focused checks only when relevant and authorized; do not run broad or unchanged test
cases, publishing workflows, app builds, authentication/inference, service, container, install, or
setup commands as incidental validation. Report a verification gap instead of expanding scope.

Keep author checks distinct from independent review/acceptance. Preserve the frontend/backend
ownership boundary and sanitized failure reporting. A failed verification is evidence, not
permission to repair environment or unrelated behavior.

## 4. Update the record and hand off

Update the existing `docs/template-setup.md` with mappings, decisions, independent status for
workflow assets/runtime/environment/council/goals/checks/product outcome, exact evidence, and the
first incomplete phase. Do not create a new ledger or claim command recognition from a written
definition. If compatible config/agent/skill/command changes need loading, request a restart and
fresh session only after final static checks; then confirm actual command/role recognition and
review inherited registration gaps. Never require optional council initialization or goal
rebaselining merely to complete setup reconciliation.

The final report identifies scope, retained adaptations, paths reconciled, exact checks and
results, provenance/runtime limits, unresolved decisions and risks, whether reload is pending, and
the exact conditional next action. Mark the work partial while an essential in-scope review,
validation, compatibility or activation gate remains unknown.
