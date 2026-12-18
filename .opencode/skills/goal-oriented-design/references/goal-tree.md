# Product Goal Tree

This tree currently records only the mobile-reader outcomes explicitly requested by the user. The broader product hierarchy remains uninitialized; do not infer or adopt additional product goals without human approval through `/init-goals`.

Goals describe durable user or product outcomes across implementation boundaries, not services, packages, APIs, tables, or tasks. Keep the hierarchy concise and link deeper context to authoritative project documentation.

## Statuses

- `target`: intended but not implemented.
- `partial`: only part of the outcome is implemented.
- `untested`: implemented, but required qualifying coverage or applicable successful execution evidence is missing.
- `done`: implemented with all required qualifying coverage and applicable successful execution evidence, after any explicit goal-scoped [user exemption](../SKILL.md#user-waivers). Test presence alone is insufficient; waived proof is not passed proof.

Assess mixed branches conservatively: a parent remains `partial` when an essential child is incomplete or lacks remaining required proof. Reassess proof applicability after relevant implementation, test, dependency, or environment changes, not automatically on every commit or an arbitrary time interval. Known outcome defects or remaining required relevant failures cannot justify `done`.

## G1 — Uninterrupted mobile reader mode

**partial —** On mobile, users naturally enter unobstructed reading by scrolling down in content, without a mode switch or manually hiding either control. Insufficient upward corrections and ordinary interactions preserve hidden controls; qualifying upward intent restores the header at any depth, including continued effort beyond the content top. The navigator stays hidden unless deliberately requested. Users can progress through the complete story without chapter transitions unexpectedly restoring either control.

“Reader mode” is this implicit reading state, not a separate toggle. It does not require hiding native browser chrome or invoking an OS fullscreen API.

- **partial — G1.1 — Predictable, recoverable mobile header:** The header starts available, hides with downward scrolling, and reveals only after sufficient accumulated upward travel. Once qualified, movement follows scrolling and partial views settle fully hidden or visible after scrolling and gesture momentum finish. Recovery works at any depth, including continued upward effort beyond the content top, and a hidden header leaves no reserved gap there.
  - **untested — G1.1.1 — Header available on startup:** On fresh reader startup, the header is visible and usable. This is not a requirement to show it on every chapter arrival; restored-session and reader re-entry lifecycle details remain open.
  - **untested — G1.1.2 — Downward reading hides the header:** Scrolling down in content naturally carries the header toward hidden without a mode switch or manual close. A partial view settles to a full state after scrolling and gesture momentum finish, under the selected snapping policy.
  - **untested — G1.1.3 — Insufficient upward travel preserves a hidden header:** Before sufficient accumulated upward distance, no part of the header is painted. Waiting or slow movement that remains below the distance threshold does not reveal it; a quick, sufficiently long movement may qualify.
  - **untested — G1.1.4 — Continued upward effort recovers the header at the top without a gap:** A below-threshold upward run can reach the content top while the header stays hidden and leaves zero header gap. Continued upward effort accumulates distance and reveals the header after qualification, even when `scrollTop` no longer changes.
  - **untested — G1.1.5 — Sufficient upward travel recovers the header at any depth:** Accumulated upward distance beyond the threshold reveals the header without requiring a designated screen-origin gesture.
- **untested — G1.2 — Chapter progression preserves reader-control state:** **Next Chapter** advances chapter identity and lands at the destination's top while preserving a hidden header and navigator, through the end of the story. Programmatic chapter arrival is neither startup nor upward reveal intent.
- **untested — G1.3 — Hidden navigator stays hidden during ordinary reading:** The navigator remains hidden during ordinary content scrolling in either direction, content interactions, and header visibility changes. It appears only after a deliberate navigator reveal action. Natural entry into reading does not require manually closing it.

Current limitation: automated coverage exercises local near-top header-recovery arbitration, focus transfer, and chapter arrival through supporting interactions and production-preview Chromium input. Physical iOS Safari and Android Chrome remain unverified, including native momentum and gesture arbitration; production-preview coverage does not establish every header-control startup interaction, direct downward tracking/settling, or recovery at multiple real content depths. G1.2 also lacks required supporter-access boundary proof. These gaps keep the branch partial/untested; no branch is `done`.

Authoritative behavior detail: [Mobile header specification](../../../../docs/mobile-header-spec.md). Automated references and coverage gaps: [Product proof inventory](e2e-proof.md#mobile-reader-mode-g1).

## Broader initialization

After explicit human approval through `/init-goals`, add the overarching product outcome and other numbered descendants. Preserve the approved reader-mode requirements when integrating this branch into that hierarchy.

Maintain separate root trees for independent libraries and link them rather than nesting their technical details here.
