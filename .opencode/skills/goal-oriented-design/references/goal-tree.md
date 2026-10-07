# Product Goal Tree

This tree currently records only the mobile-reader outcomes explicitly requested by the user. The broader product hierarchy remains uninitialized; do not infer or adopt additional product goals without human approval through `/init-goals`.

Goals describe durable user or product outcomes across implementation boundaries, not services, packages, APIs, tables, or tasks. Keep the hierarchy concise and link deeper context to authoritative project documentation.

## Statuses

- `target`: intended but not implemented.
- `partial`: only part of the outcome is implemented.
- `untested`: implemented, but required end-to-end proof is missing.
- `done`: implemented and required end-to-end proof exists.

Assess mixed branches conservatively: a parent remains `partial` when an essential child is incomplete or unproven.

## G1 — Uninterrupted mobile reader mode

**partial —** On a mobile device, a user can hide both the app header and navigator and read to the end of the complete story without seeing either again unless they choose to reveal them. Reader mode remains scrollable and supports ordinary reading interactions without unexpectedly restoring either control.

“Reader mode” is not an explicit toggle or a separately selected mode. It describes the uninterrupted reading state a user enters naturally when they start reading and perform the first predictable reading action: **scrolling down in a content view**. Entering this state must not require a separate mode switch or manually hiding each control; ordinary reading then preserves the hidden controls until a deliberate reveal action.

- **partial — G1.1 — Hidden reader controls stay hidden during ordinary reading:** After the user hides both the header and navigator, ordinary content scrolling in either direction and most screen interactions do not reveal either. Upward scrolling to recheck a name, description, or earlier paragraphs is normal reader-mode behavior and must not reveal the header. A reveal gesture that must start at a specific screen location designated for the header or navigator is acceptable, as in the original interaction; this is distinct from ordinary content scrolling. Scroll direction alone must not reveal controls. Exact gesture locations and dimensions are not prescribed here.
- **untested — G1.2 — Chapter progression preserves uninterrupted reading:** Clicking **Next Chapter** advances to the next chapter and returns the reader to the top of that chapter without revealing the header or navigator. With both hidden, the user can repeat this transition through the complete story without having to hide either again.

Authority: explicit user direction in the mobile reader-mode clarification of 2026-10-07. “Full reader” describes hidden app controls, not a requirement to hide native browser chrome or invoke an OS fullscreen API.

Implementation status: mobile ordinary upward scrolling does not request header reveal, and header/navigator reveal gestures are location-gated. G1.1 remains `partial`: cancellation regression tests expose unwanted reveal after canceled edge gestures followed by ordinary content touches. Existing regression setup manually closes the navigator before scrolling; it does not establish natural entry into reader mode by scrolling down alone. G1.2 is `untested`: independent fixture-based regression tests cover reachable Next Chapter controls, previously visited destinations, top-of-chapter arrival, and hidden controls through every chapter to the story end, but qualifying production-environment E2E proof is missing. Native iOS gesture/scroll-lock behavior remains unverified. Fixture-based coverage is not a claim of complete goal satisfaction.

Automated proof references and coverage gaps: [Product proof inventory](e2e-proof.md#mobile-reader-mode-g1).

## Broader initialization

After explicit human approval through `/init-goals`, add the overarching product outcome and other numbered descendants. Preserve the approved reader-mode requirements when integrating this branch into that hierarchy.

Maintain separate root trees for independent libraries and link them rather than nesting their technical details here.
