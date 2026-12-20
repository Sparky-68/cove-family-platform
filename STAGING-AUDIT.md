# COVE staging audit — 2026-12-20

## Architecture decision

**Approved:** Matrix/Synapse is the messaging and encryption foundation. V3 is the baseline. V1 and V2 remain reference implementations only; do not transplant their custom cryptographic protocols into Matrix.

## Current GitHub state

- Private repository: `Sparky-68/cove-family-platform`.
- Working branch: `cove-unified-candidate-2026-12-20`.
- The unified candidate ZIP is uploaded and visible in the branch.
- Integration review and handover are tracked.
- The ZIP has not yet been expanded into tracked application source folders.

## Static deployment review

### Confirmed blocker: missing npm lockfile

The source archive contains `package.json` but no `package-lock.json`. The Dockerfile runs `npm ci`, which fails because npm requires a lockfile. This was reproduced in the review environment. A lockfile must be generated, reviewed and committed before building.

### Image build responsibility

The Compose `web` service uses `image: cove-web:local` and does not define `build:`. The README expects the image to be built separately on the target Docker host:

```sh
docker build -t cove-web:local .
```

That approach can work with Portainer if the local image exists on the same Docker endpoint. It must be verified on Umbrel before deployment.

### Network / deployment assumptions

- PostgreSQL and Synapse are on an internal Docker network; their ports are not published.
- Nginx exposes loopback-only host ports 8760 and 8761.
- The tunnel must route the web hostname to 8760 and Matrix hostname to 8761, preserving Host and HTTPS origin.
- The Compose file expects `COVE_DIR` and runtime files created by `deploy/setup.sh`.
- The optional Sygnal push service is disabled unless the `push` profile is enabled.
- The deployment guide itself says Docker and the actual tunnel were not available during its original test.

## Validation performed here

- Inspected ZIP contents and key deployment files.
- Confirmed `npm ci` fails because there is no lockfile.
- Attempted lockfile generation; it timed out and did not produce a lockfile.
- Docker is not installed in this review environment, so no image build, Compose validation, container startup or Umbrel deployment was performed.

## Release status

**Not ready to deploy.** Do not use real family accounts or data yet.

## Next steps

1. Expand the archive into repository source folders on this branch.
2. Generate and commit `package-lock.json`; rerun clean `npm ci`.
3. Run typecheck, lint, production build and the supplied browser/delivery tests.
4. Review and correct any failing tests and security findings.
5. Validate `docker compose config`, build the web image and start the stack on an isolated Docker staging host.
6. Test login, device trust, encrypted direct/group messages, device revocation, backups and restore.
7. Only then prepare a controlled Umbrel/Portainer staging deployment and tunnel routing.
