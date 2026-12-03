# Tasks: 10002 — Security and correctness fixes

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10002 |
| Last updated | 2026-12-03 |

- [x] T1 Spec folder 10002. Check: `npm run lint:docs` passes.
- [x] T2 Dedup keeps the jobs its engine rejects (SEC-1). Check: `jobs.aggregator.unclustered.spec.ts` passes.
- [x] T3 API key auth fails closed (SEC-2, SEC-13). Check: `api-key.guard.fail-closed.spec.ts` passes.
- [x] T4 MCP HTTP mode gets a token, a bind host and Host and Origin checks (SEC-3). Check: `http-guard.spec.ts` passes.
- [x] T5 `EVER_JOBS_CRAWL_CALLER_OVERRIDES` defaults to `stricter` (SEC-10). Check: `crawl-env.spec.ts` and `crawl-options.spec.ts` pass.
- [x] T6 Outbound responses have a size cap (SEC-8). Check: `http-client-response-cap.spec.ts` passes.
- [x] T7 A process-wide limit on concurrent searches (SEC-9). Check: `jobs.service.search-gate.spec.ts` passes.
- [ ] T8 `caCert` loads a certificate and keeps verification on (SEC-4). Check: `http-client-ca-cert.spec.ts` passes.
- [ ] T9 Error responses stop carrying internal messages (SEC-5). Check: `http-exception.filter.leak.spec.ts` passes.
- [ ] T10 `offset` and `resultsWanted` are checked before a plugin sees them (SEC-6). Check: `scraper-input.bounds.spec.ts` passes.
- [ ] T11 One GraphQL operation runs at most five searches (SEC-7). Check: `graphql-security.spec.ts` passes.
- [ ] T12 The egress guard refuses names with no public suffix (SEC-14). Check: `crawl-egress-guard.spec.ts` passes.
- [ ] T13 API lows (SEC-11, SEC-12, SEC-17). Check: `docs-gate.spec.ts` passes.
- [ ] T14 Package and plugin lows (SEC-15, SEC-16, SEC-18, SEC-19). Check: each touched package's tests and `npm run test:scripts` pass.
