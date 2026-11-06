# Reusable Devcontainer Guide

This guide is the operational companion for an explicitly invoked `/devcontainer` workflow. It is
not generated configuration or evidence that this project's environment is ready. Agent-setup
reconciliation does not invoke the command, create or repair a container, install or migrate a
runtime, authenticate, or copy credentials/sessions. The destination project owns its container
configuration and documentation. Inspect and preserve its valid choices; never copy this template's
container as a destination setup.

For onboarding, inspect the existing `.devcontainer` and Compose/lifecycle assets first. The default
is an explicit `/devcontainer` continuation after compatible assets are available. Skipping needs a
concrete user-supplied operational reason assessed against platform, security, toolchain, and
reproducible-check needs; document a viable alternative and tradeoffs and obtain confirmation.
Preference alone needs clarification. An unresolved decision leaves readiness pending. Runtime
upgrades, credential/session copying, destructive replacement, persistent-data operations, and
billable operations retain their distinct approval gates. Do not repeat a settled auth/init choice
on rebuild, but do not infer an unmade choice or silently substitute another mode.

## Inspect and design

- Inventory existing `.devcontainer`, Compose, lifecycle scripts, manifests/lockfiles, CI, native
  libraries, services, toolchain constraints, and evidenced project build/lint/test/debug commands.
  Preserve valid files, version pins, workspace paths, volume/service identities, auth choices, and
  local improvements. Generate only missing files/services justified by evidence; never regenerate
  an existing setup blindly or refresh a pin merely because a newer release exists.
- Resolve the selected OpenCode release and actual runtime; inspect the exact release's compatibility
  docs/schema and every shared file it loads. V2 discovers shared `.opencode` files. Preserve files
  that exact-release evidence says are supported. If an actual incompatible field/plugin/API exists,
  disclose the precise gap and proposed narrow migration; do not silently edit shared configuration,
  weaken policy, invent an isolation switch, or upgrade a runtime. Runtime migration requires its
  separate approval.
- Use a non-root development user, stable workspace path, appropriate ownership, and an idempotent
  lockfile-aware bootstrap where supported. Add a service only for an evidenced project dependency.
  Runtime/build dependencies belong in the selected development environment and must be justified by
  project evidence; do not install global host tools as an incidental step.
- If OpenCode state is persisted, use a uniquely named per-project persistent data volume and protect
  its DB plus SQLite WAL/SHM sidecars. Keep the database at the documented XDG/`OPENCODE_DB` path.
  Initialization/ownership must serialize access and hold exclusive container ownership for the
  container's lifetime. A second container sharing that state must be rejected before any database
  access. Rebuild must retain the existing data and must never reseed it. Never mount the whole host
  home or OpenCode config, use anonymous persistence, or suggest volume deletion / `down -v` as
  routine cleanup. Document backup/restore and data-loss consequences.
- Host and container lifecycle hooks are distinct. Do not assume an in-container hook can access
  host data, that a bind source exists/is reachable by a remote Docker daemon, or that a CLI flow is
  supported by every editor. Prove the selected create/rebuild path or report that integration
  blocked; do not hand the user mechanical setup steps as if acceptance succeeded.

## Evidence-led setup repair loop

The explicitly invoked setup agent owns narrowly scoped environment diagnosis and ordinary repairs
within the user's authorized setup task. Design coordinates owners and does not execute tests.
Unlike verification-only acceptance, setup may continue through a bounded, evidence-led repair
loop toward a usable result; this is not permission for unlimited retries, unrelated changes, global
installs, login, or destructive operations. Do not ask the user to say “keep going,” repeat supplied
paths, locate accessible logs, or approve an already approved choice. Ask only for a genuine
decision, access, or approval that evidence cannot establish safely.

1. Begin with read-only, narrow inspection of the relevant config/scripts and accessible
   Dev Container/container/build logs. Identify the first causal error, not downstream noise.
   Sanitize evidence; never dump logs, credential-bearing environment values, database contents, or
   broad command output. Host CA/proxy inspection is limited to relevant names/paths and public
   certificate metadata; do not print or search credential values.
2. Make each bounded repair/rebuild attempt depend on new evidence. Use existing config as evidence
   for a narrow adaptation, not permission to copy whole images/services/auth mounts or unrelated
   files. Preserve host data and user changes. Operate only on invocation/validation-owned
   containers; stopping pre-existing user work needs its own approval. Stop and report when safe
   repair requires unavailable authority or would risk protected state.
3. If network/TLS evidence points to a trust issue, inspect only relevant local examples/base-image
   sources and the selected toolchain's actual trust behavior. Verify certificate identity,
   fingerprint, provenance, and source against available evidence. Any prior certificate approval is
   limited to the exact material, project, and use it covers; it does not transfer to this
   destination. Obtain destination-specific approval for a new use/authority or unclear provenance.
   If authorized and necessary, make public-root trust installation reproducible in relevant system
   and tool-specific stores before network-dependent steps. Never copy private keys, proxy
   credentials, netrc or other auth material into source/image/log/build args/workspace; use a
   narrowly scoped external secret only if essential and supported. Never bypass TLS verification
   (`NODE_TLS_REJECT_UNAUTHORIZED=0`, `strict-ssl=false`, equivalent flags), trust an intercepted
   peer as a workaround, or import an unverified broad host bundle. Stop the trust change if safe
   provenance cannot be established.
4. Tighten a credential file's mode only if its owner/identity are unambiguous, it is a regular
   non-symlink file, and the least-privilege change is non-destructive and within approved scope.
   Reject ambiguous ownership, symlinks, or any risk of data loss; approval for one file/person is
   not blanket authority for another.
5. A verification-only worker is not the environment troubleshooter: report concise sanitized
   first-cause evidence and stop. Design may coordinate read-only Scout discovery and an assigned
   implementation owner's supported repair, with exclusive ownership between repair and fresh
   verification-only revalidation. Never ask the verifier to inspect the host, discover corporate
   setup, or repair configuration.

## Authentication and host-snapshot compatibility gate

Authentication/session staging is optional and separate from making normal project development
usable. Before either auth-file staging or a V2 database snapshot, disclose exactly what data would
be copied and obtain explicit confirmation. A V2 DB snapshot can contain credentials and sessions;
it is not an official auth-import interface. Preserve the host source and never expose its content.
Inspect only installed CLI version/help, documented non-secret path metadata, and supported
non-secret account/provider metadata. `opencode debug paths db|data|state|config|cache` is path
metadata, not permission to open a database. Use disposable private XDG roots for version/help and
ensure pre-initialization checks do not create persistent directories or contaminate a fresh
volume. Account presence is not proof that a provider can import/authenticate, that a token is
valid, or that inference works.

Resolve the actual host data location including `XDG_DATA_HOME` and `OPENCODE_DB`, release channel,
host platform, Docker daemon locality, source accessibility, and exact target V2 release. Do not
bake developer-home paths into shared files. Optional staging must tolerate a missing/inaccessible
source without breaking ordinary project development; report OpenCode blocked and environment
partial rather than masking failure. Never login silently.

### Host V1 auth-file import

- Locate the existing `auth.json` through supported path metadata without displaying it. Import only
  when the exact container V2 release documents the legacy migration and selected provider as
  supported. Stage the approved source privately with mode `0600` (or a verified equivalent
  least-privilege ACL on a non-POSIX host) into the container-owned V2 data area **before its first
  database open**; do not rely on a bind mount to a possibly absent host path. A host preflight
  should arrange the approved source on the supported create/rebuild path.
- Every normal `opencode` entry point (CLI, terminal, editor, lifecycle task) must pass through the
  appropriate guard before DB open. Serialize initial import, use same-filesystem atomic
  publication, and mark completion only after import and supported non-secret account/provider
  checks succeed. Keep the underlying executable private if a guarded launcher is required.
  Document private staging cleanup ownership; never stage data into the repository, image, logs, or
  build arguments.
- A DB, sidecar, marker, or partial/unknown state means **do not import, overwrite, delete, or
  reseed**. Preserve and diagnose it; report blocked unless a supported recovery is verified.
  Legacy migration does not prove all providers are supported, and later DB changes are not written
  back to `auth.json`.

### Host V2 SQLite snapshot

- Never bind a live host database into a second server or raw-copy a running SQLite DB/WAL. Do not
  open a snapshot with an older release or one whose schema compatibility is unknown. Use a
  supported SQLite **online-backup API/tool** to create a consistent snapshot while following its
  documented source-access constraints.
- Prefer the exact same V2 release. A different target release requires documented and tested
  forward compatibility against a **disposable private copy** before any import; never test
  compatibility against the user's live DB. If exact compatibility or safe backup is unverified,
  stop and leave host data untouched.
- After explicit approval to clone credentials/sessions, place the backup in a private mode-`0700`
  staging directory outside workspace/build context (or a verified equivalent private ACL on a
  non-POSIX host) and protect the snapshot as mode `0600` or equivalent. Mount it read-only and seed
  exactly once into the dedicated persistent volume via the same serialized, atomic, success-marked
  initialization. Never invent credential export/edit or call the snapshot official auth import.
- A snapshot is one-time, not live/two-way sync. Do not reseed/overwrite sessions on startup or
  rebuild. A refresh needs a separately reviewed supported procedure. Repeated starts/rebuilds must
  preserve the volume identity and data.

### State and failure matrix

| Condition | Required behavior |
| --- | --- |
| Selected auth source missing, unsafe, inaccessible to daemon, or provider support uncertain | Keep ordinary project/container development usable; block OpenCode before unsupported DB open; leave host data unchanged; report the exact access/compatibility gap. |
| Fresh, approved V1 import or V2 snapshot succeeds | Mark initialized only after actual supported import and non-secret readiness checks; report source, provider and readiness evidence without secret values. |
| Existing DB, sidecar, marker, unknown or partial state | Preserve; never overwrite/reseed/delete; report blocked unless a specific supported recovery has been verified. |
| Explicitly selected no-auth mode | Perform actual fresh DB initialization/readiness; do not require credentials, but state clearly that no authenticated account/model readiness is proven. |
| Import/snapshot fails or setup tool returns a status that could hide failure | Do not convert it to success or fall back silently. Keep the project usable, report OpenCode blocked/environment partial, and state the causal evidence. |
| Host V1 source is restored after an approved missing-source block | Re-enter the guarded, serialized setup path; import only before first DB open and only if the volume is still verified fresh. Never assume a previous incomplete attempt can be rerun over data. |

## Persistence and generated README contract

Generated documentation must distinguish observed facts, generated behavior, user decisions, and
checks actually run. Record exact start/reopen/rebuild steps, canonical project build/lint/test
commands and evidence, selected versions/constraints, workspace/services/mounts/ownership, which
OpenCode setup is automated on supported create/rebuild paths, auth/init choice and provider/source
verification, blockers, and backup/restore/data-loss behavior. State whether snapshot host data
includes sessions/credentials, the private staging cleanup owner, and one-time refresh limits. List
only genuine decisions/access/login needs as manual actions—not mechanical initialization. Clearly
separate no-auth DB readiness from authenticated-model readiness and blocked OpenCode from a ready
environment. Artifact version strings are selected resolutions, not perpetual defaults. Explain
that container rebuild retains its named volume and deleting that volume loses sessions/credentials;
never recommend volume deletion as routine cleanup. Preserve the same workspace path and persisted
DB identity; concurrent servers must not access the same DB.

## Exact acceptance checks

Independent backend acceptance is assigned to a **fresh non-author `luna-worker` in
verification-only scope**, separate from the generator. Author checks/self-review are not
independent. The verifier may correct tests only against explicit intent; it cannot repair product
or environment. If any check reports an environment/infrastructure failure, it returns sanitized
first-cause evidence and stops. Design coordinates diagnosis; Scout is read-only; only the assigned
implementation owner may make a supported repair, followed by a fresh verifier with exclusive
stage ownership. UI/browser/accessibility/frontend-static/E2E remain exclusively with
`frontend-tester`.

When separately assigned and authorized, the acceptance set is:

1. Validate against the selected release's matching schema and supported Dev Container
   CLI/config path. Exercise the actual editor/CLI create **and** rebuild lifecycle, not only an
   image build; use explicit timeouts of at least ten minutes for container build/start checks.
2. Verify exact installed OpenCode V2 version; run only project-evidenced backend build, lint, and
   tests. Check supported version/help/path metadata and prove these read-only checks leave the
   persistent volume unchanged.
3. Exercise the explicitly selected auth mode's real automated initialization. Require plain
   `opencode` plus supported non-secret readiness checks for success. Test no-auth readiness
   separately from authenticated account/model readiness; inspect provider metadata without login,
   credential output, or inference.
4. Exercise missing/unsafe/inaccessible optional auth source without breaking ordinary project
   development. Verify OpenCode remains blocked before an unsupported DB open, failure cannot be
   masked as success, and a restored V1 source proceeds only on a verified fresh volume.
5. Cover fresh approved import, an already opened DB, sidecar/marker/partial state, unsupported
   provider/compatibility, and failed/blocked initialization separately. Prove existing state is
   preserved and no reseed/delete occurs. For no-auth, prove successful actual initialization
   without host auth and make no authenticated-model claim.
6. Verify a second container sharing the same persistent volume is rejected **before database
   access**, while ordinary CLI clients in the owning container can use its managed shared service.
   Confirm persistent identity/data survive rebuild and that metadata checks do not mutate it.
7. Verify rebuild-ready handoff: inspect exact workspace/config labels and mounts before
   replacement; gracefully stop only the invocation/validation-owned prior container that would
   obstruct the next editor rebuild, including any canonical acceptance container, and confirm its
   stopped state. Do not leave an owner running just because acceptance passed. A running handoff
   needs an explicit user request and evidence the supported replacement flow stops the old owner.
   Do not stop pre-existing user work without approval, delete volumes, weaken ownership locks, or
   stop unrelated containers. Report final running/stopped state and how the user reopens/rebuilds
   without an owner conflict; verify replacement handoff, not repeated startup in an already-running
   container.

These are conditional acceptance requirements, not checks run by authoring this guide. No
devcontainer build/start/rebuild, auth operation, or environment-readiness check is part of the
current agent-setup reconciliation. The target's existing Node 22/Python `.devcontainer` is retained;
its readiness remains unknown. A separate continuation may consider `/devcontainer` only after
explicit authorization and confirmation that its command and agent are available.

## References

- [OpenCode V2 docs](https://opencode.ai/v2/docs/)
- [OpenCode V2 installation](https://opencode.ai/v2/install)
- [OpenCode V2 CLI](https://opencode.ai/v2/docs/cli/)
- [OpenCode V2 provider CLI](https://opencode.ai/v2/docs/cli/providers/)
- [OpenCode V2 providers](https://opencode.ai/v2/docs/providers/)
- [Docker Dev Container specification](https://containers.dev/implementors/json_reference/)
