# Bootstrap and Reconcile Agent Setup

Use this guide from the **destination repository root** when a person asks to adopt or update
[agentic-dev-template-2026](https://github.com/benis-boy/agentic-dev-template-2026). This is a
review and routing procedure, not permission to overwrite the destination, change global
configuration, install dependencies, migrate a runtime, initialize goals, or scaffold a product.
For a known existing installation, use [`update.md`](update.md). For first adoption, consult the
source's pinned [`install.md`](https://github.com/benis-boy/agentic-dev-template-2026/blob/caad52285128f5797f955fa2395ff9e0231cd2b8/install.md)
and adapt its decisions to the destination; this file does not reproduce first-install steps.
Keep this guide, `update.md`, and the non-secret `docs/template-setup.md` record available.

## 1. Pin the source and protect the destination

1. Establish a trustworthy source checkout outside the destination. Record repository identity,
   exact commit, cleanliness, and a commit-pinned permalink. Do not fetch a moving branch behind
   the request, clone over/inside the destination, import source `.git`, or silently substitute a
   revision. Stop and ask if source provenance cannot be established.
2. Inspect destination identity, root, index/worktree state, existing setup record, runtime/config,
   project instructions, agent/skill/command/docs layout, product context, and applicable tests.
   Preserve staged, unstaged, and untracked work; never stage, reset, clean, or commit.
3. Classify the destination as **new/empty**, **existing app—first adoption**, or **existing
   template—reconciliation** using provenance evidence. If evidence conflicts, ask instead of
   choosing a route by assumption. Existing installations use `update.md`, not first-install
   side-effects.
4. Separate setup-only scope from any product implementation. Preserve the request verbatim and
   do not scaffold or change shipped app behavior without separate authorization.

## 2. Review and approve a bounded plan before writes

Show the destination classification; exact paths and behavior to change; source-to-target mapping;
relocated links; local/staged changes to preserve; runtime compatibility; agent/permission effects;
environment and global/dependency impacts; unresolved assumptions; and validation ownership. Ask
about material conflicts or authority gaps before editing. Do not change global configuration,
install/upgrade runtimes or dependencies, authenticate, copy credentials/sessions, or invoke
optional initialization workflows without their applicable explicit authorization.

The source revision's distributable root guides are `bootstrap.md` and `update.md`; current
companion design guides are under `.opencode/docs/`. Source-only material is not destination
product context. In particular, do not copy source README/AGENTS placeholders, source
`.devcontainer`, `.opencode/rules/template-maintainers.md` or its config instruction entry,
`.opencode/docs/template-onboarding.md`, or the deferred E2E runner plan as an active workflow.
Resolve absent companions with pinned source links, not dangling local paths. Preserve destination
facts and policies rather than replacing them with template examples.

## 3. Check runtime and permission compatibility

Inspect the exact installed OpenCode release and its matching configuration/agent/permission
contracts. This project's current configuration uses native V2 fields. Do not merge V2 active
configuration or agent shapes into a V1 runtime; any runtime upgrade requires its own approved
decision. A structurally compatible file is not proof of runtime loading, model selection, role
adherence, authentication, or successful inference.

The destination root permission policy intentionally allows the catchall, then denies all skill
loads, and explicitly denies `goal-oriented-design`. Role definitions may grant only their
approved exact skills after these broad denials. This is not a broad skill grant or a technical
security boundary for other actions. Preserve unrelated local/global policy and review ordered
rules and per-agent effects before changing them. Do not restore legacy `subagent_depth` in native
V2 configuration or infer a new runtime setting.

## 4. Keep setup and product readiness separate

Use `docs/template-setup.md` as the durable, non-secret continuation record. Preserve its original
request, provenance, approvals, prior evidence, and goal state; update only affected statuses and
the exact next action. Never store secrets, private auth paths, or session data there.

Track these independently: workflow assets and link checks; runtime/config compatibility and
reload; environment readiness; optional council authoring versus actual council outputs/runtime
availability; existing goals; exact checks; and any authorized product outcome. A command or guide
is a reusable asset, not proof it is registered, invoked, or that its feature exists. Ask for a
restart/fresh session only after compatible changes when runtime recognition must be confirmed.

For this existing project, preserve the approved G1 mobile-reader outcome and its proof boundaries;
do not rerun `/init-goals` or alter goal records as part of setup reconciliation. Optional council
initialization and devcontainer work are separate, conditional follow-ups; neither runs
automatically. Never copy this source repository's container or infer environment readiness from
its contents.

## 5. Validate and report honestly

Use only checks authorized for the exact changed scope; do not invoke publishing workflows or
unrelated application suites for a documentation/config reconciliation. Confirm changed local
references resolve, permissions and native config semantics are intentional, and the final diff
contains only approved files. Keep independent verification separate from author self-review and
respect the project's distinct backend and frontend/browser test owners. Do not run authentication,
inference, service, container, installation, or setup workflows as incidental verification.

Report completed paths, mappings, retained adaptations, exact checks/results, runtime/reload and
role-registration evidence, and all unknowns. Do not claim activation, model readiness, council
availability, environment readiness, or product proof from authored files alone.
