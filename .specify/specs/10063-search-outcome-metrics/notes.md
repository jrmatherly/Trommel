# Notes: 10063 — Search outcome and duration metrics

| Field        | Value |
| ------------ | ----- |
| Spec ID      | 10063 |
| Last updated | 2026-12-11 |

## Red (T1), at `1098ebad5` with the new cases

`npx jest apps/api/src/metrics/__tests__/metrics.service.spec.ts apps/api/src/jobs/__tests__/jobs.controller.ndjson.spec.ts apps/api/src/jobs/__tests__/jobs.controller.spec.ts -t "Spec 10063"`, the metrics case failing with `TypeError: service.recordSearch is not a function`:

```text
● MetricsService — search outcome metrics (Spec 10063) › records a search outcome and its duration
    TypeError: service.recordSearch is not a function
  ● POST /search — search metrics (Spec 10063) › records complete once for a search that returns
    Expected number of calls: 1
    Received number of calls: 0
  ● POST /search — search metrics (Spec 10063) › records incomplete when the crawl stopped early
    Expected number of calls: 1
    Received number of calls: 0
  ● POST /search — search metrics (Spec 10063) › records refused and still answers 503 when the gate is full
    Expected number of calls: 1
    Received number of calls: 0
  ● POST /search — search metrics (Spec 10063) › records cancelled and answers 499 when the client leaves
    Expected number of calls: 1
    Received number of calls: 0
  ● POST /search — search metrics (Spec 10063) › records error for any other failure
    Expected: "json", "error", Any<Number>
  ● JobsController — NDJSON search metrics (Spec 10063) › records complete when the stream ends with complete: true
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records incomplete when the crawl stopped early
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records cancelled when the client left before streaming
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records cancelled when the client left between job lines
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records cancelled when the fan-out reports the disconnect
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records refused when the search gate is full
    Expected number of calls: 1
    Received number of calls: 0
  ● JobsController — NDJSON search metrics (Spec 10063) › records error when the search throws anything else
    Expected number of calls: 1
    Received number of calls: 0
Tests:       13 failed, 147 skipped, 160 total
```

## Documentation

Plan 16 P3 Step 4 names a README metrics list; the README has none. No doc lists the `/metrics` series; `docs/API_CHANGELOG.md` records them as they change, so the new series go there and in the upgrade guide.

## Not covered

A JSON client that leaves after the fan-out returned but before the response is written counts as the search's own outcome: the JSON path times and classifies the search, not the response.
