# Ever Jobs MCP Server

A [Model Context Protocol (MCP)](https://modelcontextprotocol.io/) server that lets AI assistants like **ChatGPT**, **Claude**, **GitHub Copilot**, and others search for jobs across every source plugin of the Ever Jobs API — including LinkedIn, Indeed, Glassdoor, company career pages, and ATS platforms.

## Quick Start

### Install & Run

```bash
# From the ever-jobs monorepo root
cd apps/mcp
npm install
npm run build
npm start          # starts the MCP server in stdio mode
```

### Connect to Claude Desktop

Add to your Claude Desktop config (`~/.claude/claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "ever-jobs": {
      "command": "node",
      "args": ["<path-to>/ever-jobs/apps/mcp/dist/index.js"],
      "env": {
        "EVER_JOBS_API_URL": "http://localhost:3001"
      }
    }
  }
}
```

### Connect to ChatGPT / Other Clients

Use any MCP-compatible client. The server communicates via **stdio** (standard input/output) by default, and over HTTP with `MCP_TRANSPORT=http`.

## Tools

### `search_jobs`

Search for jobs across all sources.

| Parameter     | Type    | Required | Description                                        |
| ------------- | ------- | -------- | -------------------------------------------------- |
| `query`       | string  | ✅       | Job search query (e.g. "software engineer"). May be blank only when `source` or `company` is set, to list that board's jobs; otherwise a blank query is a tool error |
| `location`    | string  | ❌       | Location filter (e.g. "San Francisco", "Remote")   |
| `source`      | string  | ❌       | Source id. Name one whenever you know it (find it with `list_sources` and a `query`); omitting it searches every source and takes much longer |
| `company`     | string  | ❌       | Company slug for ATS sources (e.g. "stripe")       |
| `limit`       | number  | ❌       | Most jobs returned in total (default: 20, max: 100; a value that is not a number counts as 20). The API applies it to each source and location, and the server then returns at most this many, after `remote_only` |
| `remote_only` | boolean | ❌       | Remote positions only: sends `isRemote` to the API, and the server also drops jobs not marked remote |
| `locations`   | string[] | ❌      | Several locations in one call (schema limit 10 items; the server searches the first `EVER_JOBS_SEARCH_MAX_LOCATIONS`, default 10). Each source runs once per location; same-source duplicates are removed; `location`, when also set, is searched first |
| `exclude_title_terms` | string[] | ❌ | Drop jobs whose title contains any of these words or phrases (up to 50; literal, whole-word, trailing `*` = prefix, never a regex) |
| `exclude_keywords` | string[] | ❌ | Drop jobs whose title or description contains any of these words or phrases (up to 50; same rules) |
| `exclude_presets` | string[] | ❌ | Curated exclusion lists; `security_clearance` drops roles that require a security clearance or vetting |
| `crawl`       | object  | ❌       | Per-request crawl policy (Spec 1690), camelCase    |

The response's `total` is the number of jobs in `jobs`. When the list was cut to `limit`,
`total_found` gives how many jobs were found (after `remote_only`). The cut takes each
source's newest jobs in turn, so a search over several sources keeps jobs from each of
them (the API sorts by site name, so a plain cut would keep only the first site's jobs).

`sources` says why sources gave nothing: `by_reason` counts every source by reason
(`ok`, `empty`, `timeout`, `blocked`, `not_registered`, …), and `problems` lists up to 20
sources that failed or did not run, each `{ source, reason, detail? }`. A row's `source`
can be a request row such as `location:<name>` when a location was dropped. `sources` is
absent on a cached answer, which carries no per-source detail: absent means not known, not
"no problems".

`crawl` is forwarded to the API unchanged as the `crawl` field (same key in every
`EVER_JOBS_MCP_REQUEST_KEYS` style); see [`docs/CRAWL_POLICY.md`](../../docs/CRAWL_POLICY.md).

### `get_job_details`

Get the full details of a job that a recent search returned: the untruncated description
(`full_description`; search results cut `description` at 500 characters), salary and application link.

| Parameter | Type   | Required | Description                          |
| --------- | ------ | -------- | ------------------------------------ |
| `job_url` | string | ❌       | The job's `url` from a search result |
| `job_id`  | string | ❌       | The job's `id` from a search result  |

Give one of the two, or both from the same result: a few sources reuse an id across searches, and
with both the job that has both is returned. The API has no endpoint that returns a single job, so
`get_job_details` makes no API request: it answers from the last 1000 jobs that `search_jobs`,
`search_remote_jobs` and `get_salary_insights` received in this server process (the oldest are
dropped first; when the API answers a search with more than 1000 jobs, every job the tool returned
is kept, with the first of the others up to 1000 in all). Any other job gets
the error `job not found in recent search results; call search_jobs first`.

Details therefore work for jobs found by the same server process. The memory is lost when the
process restarts, and it is shared by every client of that process. In HTTP mode
(`MCP_TRANSPORT=http`) each replica keeps its own, so behind a load balancer a details call can
reach a replica that did not run the search and get that error.

### `list_sources`

Without `query`, lists a curated subset of the sources, with names, types and whether a company
slug is needed; `note` says it is a subset. With `query`, finds any source the code has by part of
its id, or of a curated row's name, without regard to case. A query returns at most 50 rows, curated
rows first; `total` is how many matched and `truncated` says whether the list was cut. A source
outside the curated subset returns its `id` and `category` only.

| Parameter | Type   | Required | Description                                                          |
| --------- | ------ | -------- | -------------------------------------------------------------------- |
| `type`    | string | ❌       | Filter: `all`, `job_board`, `ats`, `company`, `remote`, `aggregator`. Outside the curated subset, `job_board` covers niche, regional, government and freelance boards, and no source is an `aggregator` |
| `query`   | string | ❌       | Part of a source id or name (e.g. `stripe`)                          |

The full id list is `src/source-ids.generated.ts`, written by `npm run generate:mcp-sources` from
the `Site` enum and each plugin's declared category. `scripts/__tests__/mcp-sources.spec.ts` fails
when it drifts from the enum. `compare_sources` and the `everjobs://sources` resource cover the
curated subset only.

### `search_remote_jobs`

Search for remote-only positions across every remote-first job board (the sources that `list_sources` reports with type `remote`).

Without `source`, or with a `source` that is not a remote board, every board that `list_sources` reports with type `remote` is searched, and `sources_searched` lists them. A remote `source` searches that board alone.

| Parameter | Type   | Required | Description                      |
| --------- | ------ | -------- | -------------------------------- |
| `query`   | string | ✅       | Job search query                 |
| `source`  | string | ❌       | Remote board id; omitting it searches every remote board and takes longer |
| `limit`   | number | ❌       | Most jobs returned (default: 25, max: 100) |

### `get_salary_insights`

Aggregate salary data from job search results. Returns min, max, median, P25, and P75 salary statistics.

The statistics are yearly amounts (hourly pay × 2080, daily × 260, weekly × 52, monthly × 12) in `stats.currency`, the currency most of the jobs are paid in. Jobs paid in another currency, or whose pay period is unknown, are left out of the statistics but still count in `jobsWithSalary` and can appear in `sampleJobs`. Each job's `salary` names its pay period, e.g. `USD 45 - 60 per hour`.

| Parameter  | Type   | Required | Description                            |
| ---------- | ------ | -------- | -------------------------------------- |
| `query`    | string | ✅       | Job title/role to research             |
| `location` | string | ❌       | Location to focus on                   |
| `limit`    | number | ❌       | Number of jobs to sample (default: 50, max: 100) |

### `compare_sources`

Compare the curated job sources by type. Returns a breakdown of those sources grouped by category (job board, ATS, company, remote, aggregator) with counts.

_No parameters required._

## Resources

| URI                  | Description                        |
| -------------------- | ---------------------------------- |
| `everjobs://sources` | Complete list of available sources |
| `everjobs://guide`   | Search tips and usage guide        |

## Environment Variables

| Variable                        | Default                 | Description                                                                                                                                                                  |
| ------------------------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `EVER_JOBS_API_URL`             | `http://localhost:3001` | Ever Jobs API endpoint                                                                                                                                                       |
| `EVER_JOBS_MCP_LOCATION_FORMAT` | `full`                  | How a job's `location` string is rendered: `full` = `city, state, country` (falling back to the site name, then its label text); `city` = the legacy city-only string        |
| `EVER_JOBS_MCP_REQUEST_KEYS`    | `camel`                 | Search request key style sent to the API: `camel` (what `ScraperInputDto` accepts), `snake` (the legacy wire shape), `both`                                                  |
| `EVER_JOBS_API_KEY`             | _(unset)_               | API key sent with every request when the API has `ENABLE_API_KEY_AUTH` on (one of its `API_KEYS`). No key header is sent when unset                                          |
| `EVER_JOBS_API_KEY_HEADER`      | `x-api-key`             | Header name used for `EVER_JOBS_API_KEY`; set it to match the API's `API_KEY_HEADER_NAME`                                                                                    |
| `EVER_JOBS_MCP_API_TIMEOUT_MS`  | `150000`                | How long a tool waits for the API, in ms. Keep it larger than the API's `EVER_JOBS_FANOUT_DEADLINE_MS` (120000 by default), so the API answers before the tool gives up. A value that is not a whole number from 1 to 2147483647 stops the start. An MCP client has a request timeout of its own (60 s by default in the MCP SDK), so raise that too for a wide search |

If the API cannot be reached (connection refused), `search_jobs`, `search_remote_jobs` and
`get_salary_insights` return an error naming `EVER_JOBS_API_URL` (without any `user:password@`
part) rather than an empty result. `get_job_details` makes no API request (see above).

Remote-only jobs: whether their `location` reads `Remote` depends on the API's
`EVER_JOBS_LOCATION_REMOTE_CITY` (default `false` — a bare `Remote` label gives
`null` and `Remote - US` gives `United States`, with `is_remote` carrying the
signal; `true` restores `Remote` / `Remote, United States`). See `.env.example`.

Posting time: every job from `search_jobs`, `search_remote_jobs` and `get_job_details` carries
`date_posted` (a `YYYY-MM-DD` date). When the source gives more (Spec 1696), three keys follow it:
`date_posted_at` (ISO-8601 UTC instant; precision `exact`, `minute` or `hour` only),
`date_posted_precision` (`exact | minute | hour | day | week | month | year`) and
`date_posted_basis` (`timestamp | date | relative`, where `relative` means estimated from an age
label such as "3 hours ago" at fetch time). A job without that detail has none of the three keys.

Expiry and description (Specs 10025, 10015): after the posting-time keys, `expires_at` (ISO-8601
UTC instant at which the posting stops taking applications; a date-only closing date ends at
`23:59:59.999Z`) and `description_complete` (`true` when the description is the posting's full
text, `false` for a snippet), each present only when the API sent it.

## HTTP mode

`MCP_TRANSPORT=http` serves the MCP at `POST /mcp` on `PORT` (default `3002`). `GET /health` runs
no check: it is the liveness route. `GET /ready` is the readiness route: 200 when the API's
`GET /health` answers 200 within 5 s, otherwise 503 with a `reason` of `unreachable`, `timeout` or
`status <code>`. Both are outside the token guard.

| Variable              | Default                     | Description                                                                                                                       |
| --------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `MCP_HTTP_TOKEN`      | _(unset)_                   | Bearer token every `/mcp` request must send as `Authorization: Bearer <token>`. Required unless `MCP_HTTP_HOST` is loopback. Pass it as a secret |
| `MCP_HTTP_HOST`       | `127.0.0.1`                 | Address to bind. Any non-loopback address (such as `0.0.0.0`) with no token makes the server exit with code 1                    |
| `MCP_ALLOWED_HOSTS`   | `localhost,127.0.0.1,[::1]` | Host names (port ignored) a request's `Host` header may carry                                                                     |
| `MCP_ALLOWED_ORIGINS` | _(empty)_                   | Exact origins a browser client may send. A request with no `Origin` header passes                                                |

A request to `/mcp` is checked in this order: a `Host` not in `MCP_ALLOWED_HOSTS` answers 403, an
`Origin` not in `MCP_ALLOWED_ORIGINS` answers 403, and a missing or wrong token answers 401 with
`WWW-Authenticate: Bearer`. With no token on a loopback host the server logs one warning and checks
no token. Loopback means `localhost`, an IPv4 address in `127.0.0.0/8`, or `::1` (with or
without brackets). The scheme `Bearer` is matched in any case.

Each `MCP_ALLOWED_HOSTS` entry is a host name without a port (`my-svc`, not `my-svc:3002`), with
an IPv6 address in brackets (`[::1]`, not `::1`).

An in-cluster client that calls `http://<service-name>:3002/mcp` gets 403 until
`MCP_ALLOWED_HOSTS` names the service, for example
`MCP_ALLOWED_HOSTS=localhost,127.0.0.1,[::1],ever-jobs-mcp`. A container must also set
`MCP_HTTP_HOST=0.0.0.0` and a token to be reachable from outside it.

## Source Coverage

- Job Boards (LinkedIn, Indeed, Glassdoor, Dice, ZipRecruiter, Upwork, Exa, BuiltIn, Snagajob, Dribbble, ...)
- Remote Job Boards (RemoteOK, Remotive, We Work Remotely, Jobicy, Himalayas, Arbeitnow, 4 Day Week, ...)
- Aggregator APIs (Adzuna, Reed, Jooble, CareerJet)
- ATS Platforms (Greenhouse, Lever, Ashby, Workable, SmartRecruiters, Rippling, Workday, ...)
- Company Career Pages (Google, Meta, Netflix, Stripe, OpenAI, Amazon, Apple, Microsoft, NVIDIA, TikTok, Uber, Cursor)

`list_sources` with a `query` finds any of them, and every other source the API has, by id.
