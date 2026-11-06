# Council of Experts: Design and Operating Model

> This is a reusable design companion for the optional `/init-council` workflow. It is not an
> initialized project council, active routing policy, or evidence that runtime capabilities work.

## Purpose and scope

A council can explore a consequential, open-ended, cross-disciplinary question and synthesize
specialist advice beyond the project's ordinary implementation/review/testing workflow. It should
add meaningful evidence or reduce a material blind spot. Routine factual questions, bounded
technical questions, and owned implementation work normally belong with Design or one relevant
specialist. Reassess value against coordination, latency, and model/resource cost; preserve a
simpler workflow if the council adds little.

This document describes a selected future design, not an installed council. The actual project
subject, roster, registration, runtime recognition, root-session availability, and direct
consultation transport remain to be established by the separately invoked command and evidence.
The initializer is [`.opencode/commands/init-council.md`](../commands/init-council.md); an authored
command or guide alone does not generate definitions or notes.

## Separate responsibilities

The intended arrangement has two distinct roots: Design coordinates approved product work; a
future `council/Manager` coordinates advisory research and relevant expert members. Design may ask
the manager a bounded question and receive a correlated answer. Council advice does not dispatch
implementation or silently expand a user's task. A council-originated implementation proposal
reaches Design only as a user-authorized bounded brief. Neither root should be launched as the
other's child. This is a design constraint, not proof OpenCode provides the required root-to-root
transport.

| Participant | Intended responsibility | Boundary |
| --- | --- | --- |
| User | Sets task scope and resolves consequential choices outside any expressly delegated remit. | Advice is not authorization for new work or real spending. |
| `council/Manager` | Selects relevant members, synthesizes evidence, answers bounded consultations, and curates assigned derived notes. | Does not implement, run tests, edit agent definitions, dispatch Design, or claim approval. |
| Council experts | Bounded specialist analysis and targeted research; may propose sourced note amendments. | Advisory leaf work only; no implementation, tests, delegation, or instruction edits. |
| Design | Plans and coordinates user-authorized product work and established verification. | Retains delivery ownership; council guidance does not expand scope. |

The exact Design decision remit is not inferred here. Existing project goals and proof records are
not a council responsibility or dependency; no goal/proof access is granted by this design.

## Initialization and readiness lifecycle

When a user explicitly invokes `/init-council <subject or ambition>`, a suitable initialization
should:

1. Infer candidate advisory scope from the supplied subject and project evidence; do not make the
   user restate known repository facts or infer authority they did not grant.
2. Research the subject online-first and broadly enough to cover predictable, decision-relevant
   issues. Use high-quality current primary sources where possible; local code/config informs
   applicability but is not a substitute for subject research. Report unavailable sources and
   material coverage gaps honestly.
3. Derive a bounded roster from relevant expertise and evidence, curate shared and member-specific
   sourced notes, and explain material coverage gaps. A substantive source-aware expert is needed
   for an existing codebase; inspect a focused representative scope, not the whole repository.
4. Present prepared alternatives only for consequential choices. Routine, reversible research and
   in-scope work should not become a questionnaire or repeated approval ceremony.
5. Keep authored assets, generated definitions/notes, runtime registration, root-session
   availability, and operational consultation transport as separate milestones.

For refresh, inspect existing outputs and supported findings. Assess actual project coverage and
research only material new or uncertain questions; do not overwrite local definitions or prune a
roster automatically. A definition or note is not runtime memory, and a link does not prove a new
session loaded it.

## Knowledge and consultation contracts

Keep three sources distinct: stable role/instruction definitions (maintained by the assigned
agent-instruction owner), curated derived knowledge notes, and canonical project records plus
actual implementation/configuration. Notes should cite sources, retain uncertainty and material
disagreement, and never become competing architecture truth. Update only affected current notes;
do not invent version ledgers, persistent model memory, or automatic change propagation.

A useful bounded consultation includes the task/request identity, owner, one concrete question,
relevant facts and constraints, stop condition, and sensible finite effort limits for that
task/initiative. A response is correlated to that request and distinguishes observations, sources,
inference, uncertainty, gaps, and recommendation. Retries and follow-ups share the same finite
allowance; changing IDs or opening another session for the same work cannot reset it. Use at most
one focused follow-up for an actual decision-critical conflict. A new task has no implicit memory
of earlier work.

```text
Design (root) -- bounded consultation --> council/Manager (separate root)
Design (root) <-- correlated advice or blocker -- council/Manager
Council proposal --> User authorization --> bounded Design brief
```

The diagram is an intended authority model, not an implemented interface. A prompt saying “do not
loop,” an assumed permission inheritance rule, or a manual user-carried message does not prove the
requested direct transport. Until supported transport and correct routing/correlation are
demonstrated, report that behavior as unavailable or unverified rather than claiming readiness.

## Evidence and limits

OpenCode docs describe agent modes/permissions and command behavior, but those facts alone do not
establish independent root-to-root dispatch, live registration of a newly authored definition,
or a context-dependent reciprocal-loop guard. Selective consultation is a design hypothesis, not
an established quality or cost improvement. Retain material disagreement; do not require debate
or consensus for its own sake. Council advice never replaces required independent review, backend
verification, frontend/browser verification, or product proof.

The actual council for this project is currently absent and uninitialized. If later requested,
consider whether an advisory remit over the book-library/reader product, Patreon authorization,
hosted comments/Redis boundary, and safe content publishing would add value; this is a suggested
subject for human confirmation, not a preapproved roster or generated output. Verify the
`/init-council` command and responsible agent are available before offering that invocation.
