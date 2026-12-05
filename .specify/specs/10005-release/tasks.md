# Tasks: 10005 — Release

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10005 |
| Status       | done |
| Last updated | 2026-12-05 |

Acceptance for each task is its row in the test plan of [the spec](spec.md), §5.

- [x] Task 1: Spec folder 10005
- [x] Task 2: One key resolver, `Authorization: Bearer` accepted, both headers refused with 400 (§4.2)
- [x] Task 3: Both ways to send the key in the OpenAPI document and the README
- [x] Task 4: MCP timeout to the API, `EVER_JOBS_MCP_API_TIMEOUT_MS` (§4.3)
- [x] Task 5: MCP `GET /ready` reflects the API (§4.3)
- [x] Task 6: MCP source search over every source id, with a drift test against the `Site` enum (§4.3)
- [x] Task 7: `ci.yml` without `configure-registry`, every action pinned to a SHA
- [x] Task 8: `release-image.yml` and `check-release.sh` (§4.1)
- [x] Task 9: Remove `docker-build-publish.yml` and `deploy-do-prod.yml`
- [x] Task 10: Measure the Redis URL form, a read-only root on each image, header logging and cache key size
- [x] Task 11: Fill in the deployment contract (§4.4) and `docs/DEPLOYMENT.md`
- [x] Task 12: Owner steps: repository settings, first push, tag `v0.1.0`, packages public, published images measured (§6). The measurement of the published images (Step 5) is carried forward to the cluster rollout (register row)
- [x] Task 13: Spec 10005 done, plan moved to `docs/plans/completed/`
