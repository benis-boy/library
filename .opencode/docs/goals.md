# Product goals

These are approved product outcomes, not descriptions of implementation. For automated coverage and outstanding verification requirements, see [Goal proof](goal-proof.md).

## G1 — Uninterrupted mobile reading

**Approved outcome · partial**

**Given** a reader is reading a chapter on a mobile device,\
**When** they scroll down through the content,\
**Then** they naturally enter unobstructed reading without activating a separate mode or manually dismissing controls.

Reading remains unobstructed across ordinary interactions and chapter transitions. Controls remain recoverable through deliberate user intent.

### G1.1 — Predictable, recoverable header

**Approved outcome · partial**

**Given** the reader is scrolling through a chapter,\
**When** their scrolling direction and accumulated travel change,\
**Then** the header responds predictably and settles fully visible or hidden after scrolling and momentum finish.

#### G1.1.1 — Header available on startup

**Approved outcome · untested**

**Given** a fresh reader startup,\
**When** the chapter becomes available,\
**Then** the header is visible and usable.

Chapter arrival is not necessarily a fresh startup. Restored-session and re-entry behavior remain open.

#### G1.1.2 — Downward reading hides the header

**Approved outcome · untested**

**Given** a visible header,\
**When** the reader scrolls downward through content,\
**Then** the header follows that movement toward hidden without requiring manual dismissal.

Any partial view settles to a fully hidden or visible state after scrolling and momentum finish.

#### G1.1.3 — Insufficient upward travel preserves hidden controls

**Approved outcome · untested**

**Given** the header is hidden,\
**When** accumulated upward travel remains below the qualification threshold,\
**Then** no part of the header becomes visible.

Waiting or moving slowly does not independently qualify upward intent. A sufficiently long, fast movement may qualify.

#### G1.1.4 — Header recovery at the content top

**Approved outcome · untested**

**Given** the header is hidden near the content top,\
**When** the reader reaches the top before qualifying for reveal,\
**Then** the header remains hidden without leaving a gap.

**Given** the reader has reached the content top,\
**When** continued upward effort exceeds the qualification threshold,\
**Then** the header begins revealing even though the content position cannot change further.

#### G1.1.5 — Header recovery at any depth

**Approved outcome · untested**

**Given** a hidden header at any chapter depth,\
**When** accumulated upward travel exceeds the qualification threshold,\
**Then** the header follows the qualifying movement without requiring a gesture from a designated screen location.

### G1.2 — Chapter progression preserves reading state

**Approved outcome · untested**

**Given** the header and navigator are hidden,\
**When** the reader selects Next Chapter,\
**Then** the correct next chapter opens at its top with both controls remaining hidden.

This behavior continues through the complete story. Programmatic chapter arrival does not constitute startup or upward reveal intent.

### G1.3 — The navigator appears only when requested

**Approved outcome · untested**

**Given** the navigator is hidden,\
**When** the reader scrolls in either direction, interacts with content or changes header visibility,\
**Then** the navigator remains hidden.

**Given** the navigator is hidden,\
**When** the reader deliberately requests it,\
**Then** the navigator becomes available.

Entering unobstructed reading requires no manual navigator dismissal.

### Specification

[Mobile reader header and navigator specification](../../docs/mobile-header-spec.md) defines the detailed behavior and selected motion policy.

## G2 — Keep your place across interruptions

**Approved outcome — partial**

**Given** a reader partway through a chapter, **when** they interrupt reading and return, **then** they can continue without hunting for their place or reloading the app.

### G2.1 — Return to the same passage

**Approved outcome — partial**

**Given** a readable chapter, **when** the reader dismisses navigation, rotates the viewport, or goes Home and continues with or without changing reading settings, **then** the same chapter and passage remain in view, settings apply, and reading can continue. Deliberate chapter changes and comment jumps retain their own destinations.

### G2.2 — Recover from detours and failed loads

**Approved outcome — partial**

**Given** a reader opening a notification, comment or attachment, or waiting for a chapter, **when** they dismiss the overlay, retry a failed load or select another chapter, **then** the intended destination remains usable, stale results do not take over and the reader can scroll again without a reload.

## G3 — Navigate a book without stepping through chapters
**Approved outcome — done**

### G3.1 — Find the current chapter
**Fact — done**

**Given** a loaded chapter, **when** the reader opens the navigator, including after changing chapters, **then** the current book’s list highlights the current chapter, not the previous one.

### G3.2 — Jump directly by touch
**Fact — done**

**Given** a mobile reader with the header visible, **when** they tap the navigator button and choose another accessible chapter, **then** the drawer closes and the route and displayed content match that choice, without a swipe or intermediate chapter visits.
