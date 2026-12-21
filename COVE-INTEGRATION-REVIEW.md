# COVE unified candidate — integration review

Date: 2026-12-20

## Decision

This package uses **Version 3 (Matrix/Synapse)** as the architectural starting point. It does not merge the three cryptographic protocols. The original three ZIPs are preserved unchanged in the candidate archive.

This is an integration candidate for review and staging, **not a production-ready release**.

## Why Version 3 is the security foundation

V3 uses `matrix-js-sdk` with the Rust-backed Matrix encryption implementation and a self-hosted Synapse homeserver. This avoids extending either bespoke COVE protocol in V1 or V2. Matrix is an established ecosystem, but this particular deployment still has meaningful limitations: no independent protocol audit, incomplete verified-device enforcement, no demonstrated native iOS build, no tested APNs delivery, and limitations around Megolm history/session retention.

## What to carry forward from Version 1

V1 has the strongest stated family-product scope and a more complete-looking native SwiftUI feature set:

- Family groups, direct conversations, reactions, receipts and message management.
- Encrypted attachments and voice/photo/video workflows.
- Calendar, reminders, household tasks, noticeboard, games and family albums.
- Device approval/revocation, audit trail and operational dashboard concepts.
- Portainer-friendly Compose deployment, PostgreSQL and self-hosted storage.
- Native iOS concepts: Keychain, biometric lock, push registration and background handling.

**Do not copy V1's custom crypto/session code into the Matrix baseline.** Port user-facing features through Matrix events, encrypted attachments and carefully designed application services. Some structured family features may require a separate data API; classify their sensitivity and encrypt client-side where server-side validation is not essential.

V1's own security document says it does not yet provide post-compromise security and schedules a full X3DH/Double Ratchet replacement. Its feature claims and self-tests are not an independent security audit.

## What to carry forward from Version 2

V2 has a broad family-platform presentation and feature ambition, plus:

- A distinct native iOS project structure.
- A documented Portainer deployment and backup/restore workflow.
- APNs configuration surfaced as an explicit credential-dependent capability.
- Shared family features and a web reference client.

V2's custom libsodium protocol is not adopted. Its claimed hash-ratchet properties must not be treated as equivalent to a maintained, independently reviewed messaging protocol. Reuse UI/product requirements only after inspecting each feature and implementing it against the selected Matrix-based architecture.

## Selected V3 components

Keep as the initial base:

- Matrix Synapse for identity, membership, room authorization and encrypted event storage.
- `matrix-js-sdk` and its Rust crypto implementation in the web client.
- Separate web gateway and Matrix ingress, with private Docker networking.
- PostgreSQL/Synapse storage and the restricted web health-check database role.
- Nginx edge separation and optional Sygnal push bridge.
- Device-bound web sessions, local in-memory browser crypto state and explicit staging mode.
- The existing threat model and test harness as starting points, not proof of production security.

## Integration architecture

```text
                 Family iPhone / Web clients
                            |
                     HTTPS via owner's tunnel
                            |
                    Nginx edge / gateway
                       /          \
                COVE web UI     Matrix client API
                    |                 |
             Family feature UI     Synapse
                    |                 |
           Separate feature API   Encrypted rooms
                    |                 |
               PostgreSQL       Synapse PostgreSQL

             Optional Sygnal -> Apple APNs
```

The diagram is conceptual. Do not assume the current V3 Compose file already implements the family feature API, attachment service, native iOS client or all shown integrations.

## Feature migration order

### Stage 0 — Stabilise the selected base

1. Confirm V3 is the approved baseline.
2. Pin container images by digest and review dependency advisories.
3. Reproduce all documented tests from a clean environment.
4. Review authentication, session lifetime/revocation, proxy trust, authorization and room encryption enforcement.
5. Keep it isolated from real family data.

### Stage 1 — Messaging essentials

1. Complete device verification and a clear trusted-device approval flow.
2. Implement robust key backup/recovery with explicit threat trade-offs.
3. Validate direct and group messaging, membership changes, key rotation, history sharing and multi-device sync.
4. Add reliable encrypted attachments only after end-to-end tests.
5. Complete native iOS build, Keychain integration and real-device testing.

### Stage 2 — Family features from V1/V2

1. Family profiles and invitation/admin flows.
2. Calendar and reminders.
3. Noticeboard, shopping lists and household tasks.
4. Family albums and encrypted media.
5. Games and leaderboards.
6. Receipts, reactions, message editing/deletion and search/history.

For each feature, decide whether the server must read the data. Prefer client-side encryption for private family content. If a feature requires server-side validation, document exactly what the server can see.

### Stage 3 — Deployment and operations

1. Portainer/Umbrel deployment rehearsal.
2. Owner-controlled tunnel; no VPN requirement for family members.
3. PostgreSQL and attachment backup/restore with tested off-host copies.
4. APNs configuration and physical iPhone notification tests.
5. Monitoring, upgrade/rollback procedure and documented recovery.

## Non-negotiable security gates

- No bespoke cryptographic protocol.
- Do not claim Matrix/Megolm provides universal forward secrecy or post-compromise security; document its actual session/history semantics.
- Enforce encrypted-only room and device policies server-side where possible; do not rely on UI checks.
- Verify devices out-of-band; a fingerprint display alone is not verification.
- Ensure revoked devices cannot receive future room keys or content.
- Review server metadata exposure and tunnel termination trust.
- Never commit runtime secrets, signing keys, APNs `.p8` files, user databases, private keys or real family data.
- Test backup restoration and client key recovery.
- Do not enable production use until an independent security review and physical iOS tests are complete.

## Important scope boundary

The three applications are not plug-compatible. V1/V2 custom API schemas, database tables, key envelopes and encrypted payload formats cannot simply be copied into V3. Doing so would create multiple trust models and likely break interoperability. The unified candidate archive therefore preserves all three original ZIPs and provides a controlled integration plan; it does not falsely present a mechanical code merge as a working unified application.

## Architecture decision — approved 2026-12-20

The user has approved Matrix/Synapse as COVE's underlying messaging and encryption foundation. Use V3 as the starting baseline. Keep V1/V2 as reference implementations for product features only; do not transplant their bespoke cryptography, key formats or message payloads into Matrix. Work remains staging-only until the security and operational gates above are demonstrated.
