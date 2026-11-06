# OpenCode V2 Native Configuration and Migration

This project configuration uses OpenCode's native V2 shapes. This guide records the structural
mapping and permission behavior; it does not install/upgrade a runtime, test prompt adherence,
authenticate, or prove model inference. Never load these V2-only active fields into a V1 runtime;
runtime migration is a separately approved decision.

## Native configuration

| Configuration behavior | Native V2 form in this project |
| --- | --- |
| Default coordinator | `default_agent: "design"` |
| Agent map | `agents` |
| Disabled built-ins | `agents.<id>.disabled: true` for `build`, `plan`, `general`, and `explore` |
| Root permissions | Ordered `permissions` rules described below |
| Source maintainer-only instruction | Omitted; do not copy source-only rule or config entry |
| Legacy `subagent_depth` | Omitted; do not restore it during native V2 reconciliation |

Native agent definitions use V2 agent fields and explicit modes/models in their Markdown
frontmatter. Model pins are maintained with the agent definitions. A catalog listing or configured
pin does not prove authentication, role selection, runtime registration, or a live model call.

## Permission behavior

The root `permissions` sequence is:

1. `{ "action": "*", "resource": "*", "effect": "allow" }`
2. `{ "action": "skill", "resource": "*", "effect": "deny" }`
3. `{ "action": "skill", "resource": "goal-oriented-design", "effect": "deny" }`

The broad allow permits all actions/resources, including paths outside the project; it is not an OS
sandbox or a recommended policy for untrusted agents/inputs. The skill denies retain project
deny-by-default behavior. The separately approved role policy grants `logic-instruction` exactly
to the seven retained roles; `goal-oriented-design` remains restricted to Design and Heavy, with
per-role denies for the other specialists. Agent-definition ownership applies those exact rules;
they do not justify a root-level skill grant. Do not restore a backend-tester registration or claim
prompt role boundaries are enforced by permissions. Preserve unrelated global/destination controls
and review ordered effects before editing.

## Compatibility and acceptance boundaries

The target runtime evidence supplied for this reconciliation is OpenCode `2.0.21`; exact-release
schema review confirms native `agents`, ordered permissions, and disabled built-ins are supported.
This is structural compatibility evidence only. A complete resolved-config check and fresh-session
confirmation after changes remain pending. A restart is required before relying on reloaded
configuration/agent/command/skill state.

If the active runtime is V1, stop before merging native V2 config/agent shapes and keep the working
configuration unchanged until a separately approved compatible upgrade. If the runtime is absent,
report readiness pending; do not bootstrap/install a host runtime as incidental setup. Do not
change packages, plugins, credentials, authentication, sessions, providers, inference settings, or
global configuration as part of this file-level migration.

For separately authorized acceptance, inspect the exact runtime's resolved config and effective
permissions, default agent, role modes and model pins, and built-in disablement. Distinguish that
from checking role adherence, authentication, model availability, or live inference. Any live
model/auth work requires separate authority and appropriate isolation; independent execution, if
required, belongs to a fresh non-author verification-only worker. A static review does not prove
those behaviors.
