# Product Proof Inventory

This is a current inventory of automated test references for approved goals, not a validation log. Do not record execution dates, run results, test counts, historical changes, session/tool availability, temporary artifacts, or source line numbers. Broader inferred product goals remain uninitialized.

## Proof classification

- `e2e`: exercises production implementations and every service boundary required by the tested outcome in a production environment, including a suitable local or isolated staging environment.
- `unit`: supporting regression coverage that may use fixtures or mocked dependencies. The Storybook references below use this classification; browser execution alone does not make mocked flows qualifying E2E proof.
- Every leaf requires multiple independent automated tests, including qualifying `e2e` coverage. A test reference is not a claim that its latest execution passed.

## Mobile reader mode (G1)

### Automated references

All referenced stories are defined in [Reader Mode](../../../../src/ReaderMode.stories.tsx).

| Goal | Stable automated test ID | Outcome asserted | Type |
| ---- | ------------------------ | ---------------- | ---- |
| G1.1 | `reader-mode--ordinary-reading-keeps-hidden-controls-hidden` | After hiding both controls, downward and upward chapter scrolling and ordinary text interaction leave them hidden; the actual reader scroll position changes. | `unit` |
| G1.1 | `reader-mode--reveal-gestures-require-designated-origins` | Gestures beginning in ordinary content leave controls hidden, while gestures beginning in the designated header or navigator region reveal the intended control. | `unit` |
| G1.1 | `reader-mode--released-gestures-leave-reading-usable` | Completed synthetic reveal gestures are followed by usable reader scrolling and ordinary content touches without unwanted control reveal. | `unit` |
| G1.1 | `reader-mode--released-or-canceled-gestures-leave-reading-usable` | Canceling a header-edge gesture does not let a subsequent ordinary content gesture reveal hidden controls; reader scrolling remains usable. | `unit` |
| G1.1 | `reader-mode--navigator-cancellation-leaves-reading-usable` | Canceling a navigator-edge gesture does not let a subsequent ordinary content gesture reveal hidden controls; reader scrolling remains usable. | `unit` |
| G1.2 | `reader-mode--next-chapter-lands-at-top-even-for-a-visited-chapter` | A reachable Next Chapter button advances chapter identity, lands at the top, and keeps controls hidden, including when the destination was previously visited. | `unit` |
| G1.2 | `reader-mode--next-chapter-traverses-the-complete-story-with-controls-hidden` | Next Chapter traverses every ordered fixture chapter to the story-end route; each destination starts at the top with both controls hidden. | `unit` |

### Runner and environment

The dedicated tag selects these tests:

```powershell
.\scripts\run-storybook-tests.ps1 -ExtraArgs '--includeTags','mobile-reader-g1'
```

The broader interaction regression command is `npm run test-storybook`. Runner guidance is maintained in [Development and verification](../../../../docs/development-and-release.md#behavior-checks-in-storybook).

- **Environment:** local Storybook Chromium runner, mobile portrait viewport, simulated touch capability, synthetic touch events, and programmatic reader scrolling.
- **Dependencies:** `FullAppHarness`, mocked Patreon/comments dependencies, projected WtDR chapter metadata, and generated scrollable chapter HTML. Test responses preserve chapter identity and order while disabling secured access only in the fixture. They do not exercise production supporter access or real chapter bodies.
- **Prerequisite owner:** each story's reader-mode setup installs its fixture, resets its book-level bookmark, clears the metadata cache, and deliberately hides the controls.
- **Cleanup owner:** each story's teardown leaves the reader route before restoring the prior bookmark and fetch implementation, disconnects restoration observers, and clears the metadata cache. `scripts/run-storybook-tests.ps1` owns its temporary test-server lifecycle.

### Required automated coverage without qualifying references

- **G1 / G1.1:** natural entry into the implicit reading state by scrolling down in a content view, without a mode toggle or manually hiding each control. Existing fixture setup explicitly closes the navigator before scrolling and does not prove this entry behavior.
- **G1.1:** production-environment E2E coverage of ordinary reading and designated reveal gestures; native iOS Safari touch scrolling and scroll recovery with browser/OS gestures. Synthetic event dispatch and programmatic movement do not prove native scrolling.
- **G1.2:** production-environment E2E coverage of complete-story progression with real chapter content and the required supporter-access boundaries, including hidden controls and top-of-chapter arrival.

The referenced fixture-based tests support these goals but do not close the qualifying E2E or native-device proof gaps.
