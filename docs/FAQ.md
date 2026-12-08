# FAQ

## How do I enable Swagger UI?

Set `ENABLE_SWAGGER=true` (default) in your `.env` file. Swagger UI is at `http://localhost:3001/swg` and the Scalar API docs are at `http://localhost:3001/docs`. You can change the paths with `SWAGGER_PATH` and `SCALAR_PATH`. With API key auth on (the default in `.env.example`, the image and the compose files) the docs need the key header; `EVER_JOBS_PUBLIC_DOCS=true` opens them.

## Where are logs stored?

Logs are written to stdout/stderr by default. In Docker, a `./logs` volume is mounted at `/app/logs`. Set `LOG_LEVEL` to `error`, `warn`, `info`, `debug` or `verbose`; each prints that level and every more severe one. Unset or blank prints every level, and any other value stops the boot (Spec 10030).

## How do I customize default search parameters?

Send them in each request: `siteType` or `siteCategories`, `resultsWanted` (default 15), `distance` (50), `descriptionFormat` (`markdown`) and `country` (`USA`). There is no server-wide setting for them. `DEFAULT_SITE_NAMES`, `DEFAULT_RESULTS_WANTED`, `DEFAULT_DISTANCE`, `DEFAULT_DESCRIPTION_FORMAT` and `DEFAULT_COUNTRY` were read by nothing and were removed in 0.9.0 (Spec 10030); the server logs a warning for each one still set.

## How do I debug environment variables?

Check the `/health` endpoint — it returns the current environment name. The startup log (`Bootstrap` lines) shows the auth, rate limit, cache, GraphQL, CORS and docs settings in effect.

## How do I enable API key authentication?

```bash
ENABLE_API_KEY_AUTH=true
# each key at least 8 characters; make one with: openssl rand -hex 32
API_KEYS=<key1>,<key2>
```

Then include `x-api-key: key1` in request headers.

## How does Ever Jobs identify itself, and how fast does it crawl?

By default every request carries `Mozilla/5.0 (compatible; Trommel/1.0; +https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md)`
and is paced per host (4 in flight, 100 ms apart), backs off on 429/`Retry-After`, and uses one
stable proxy per site. Add your contact with `EVER_JOBS_CRAWL_CONTACT`, change anything per site,
host or request, or restore the pre-1690 behaviour with `EVER_JOBS_CRAWL_PRESET=legacy`. See
[CRAWL_POLICY.md](./CRAWL_POLICY.md).

## How do I set up rate limiting?

_This section is about limiting **incoming** API requests. Outgoing requests to job sites are
paced by the crawl policy (above)._

```bash
RATE_LIMIT_ENABLED=true
RATE_LIMIT_REQUESTS=100    # max requests
RATE_LIMIT_TIMEFRAME=3600  # per this many seconds
```

## Can I export results as CSV?

Yes — add `?format=csv` to the search endpoint:

```bash
curl -X POST http://localhost:3001/api/jobs/search?format=csv \
  -H 'Content-Type: application/json' \
  -d '{"searchTerm": "developer"}'
```

## How does caching work?

When `ENABLE_CACHE=true`, search results are cached in memory using an MD5 hash of the query parameters. Cache expires after `CACHE_EXPIRY` seconds (default 3600). Cached responses include `"cached": true`.

## How many job sources are supported?

Currently **more than 1,900 sources**: search-based job boards, ATS integrations and company-specific scrapers. See the [README](../README.md) for the full list.

## How do I search remote job boards?

The remote-focused job boards (RemoteOK, Remotive, Jobicy, Himalayas, Arbeitnow, We Work Remotely) are included in default searches automatically. You can also target them specifically:

```bash
npm run cli -- search --search-term "typescript" --site remoteok --site remotive --site jobicy
```

## How do I use ATS sources?

All 38 ATS scrapers require a `companySlug` parameter to target a specific company's career board:

```bash
# Search a specific company's Greenhouse board
npm run cli -- search --company-slug "stripe" --site greenhouse

# Search a specific company's Lever board
npm run cli -- search --company-slug "figma" --site lever
```

When `companySlug` is provided without explicit `siteType`, all ATS scrapers run automatically.

## What remote job boards have salary data?

RemoteOK and Jobicy provide salary information in their APIs. Remotive includes salary as a text field. Himalayas includes min/max salary when available. For other sources, the salary enrichment pipeline attempts to extract salary from job descriptions.
