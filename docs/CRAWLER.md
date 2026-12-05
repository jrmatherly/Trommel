# The Trommel crawler

This page is for people who run a website and found this User-Agent in their logs:

```text
Mozilla/5.0 (compatible; Trommel/1.0; +https://github.com/jrmatherly/Trommel/blob/develop/docs/CRAWLER.md)
```

Some installations add a contact after the URL, for example `…/CRAWLER.md; ops@example.org)`. When one is there, it is the fastest way to reach whoever runs that copy.

## What it is

Trommel is an open-source job search API. It fetches job postings from job boards and from companies' applicant-tracking systems and returns them to the person or program that asked. It is a fork of the Ever Jobs project, and it is run by its own operators: the Ever Jobs maintainers do not run it and cannot change how it behaves on your site. Requests that name `EverJobs/1.0` and link to `github.com/ever-jobs/ever-jobs` come from Ever Jobs or another copy of it; a Trommel installation on its default settings does not send that string.

The code is published under the MIT licence, and anyone can run their own copy. Every copy sends this same User-Agent unless its operator changes it, so traffic that carries it is not necessarily from one operator.

## What it fetches

Public job lists, job offer pages, sitemaps and job-board APIs. It fetches a page when someone searches; it does not crawl a whole site. It does not submit forms or create accounts. Where a job board or applicant-tracking system issues its own API key, the person running the search may supply it, and the crawler then uses that service's API with it. With its default settings it never connects to private or internal addresses.

## How it paces itself

With its default settings, for each host it keeps at most 4 requests in flight and leaves at least 100 ms between the starts of two requests. A source that needs to be gentler is configured to be slower. A few bulk job-board APIs allow more in flight.

A `429 Too Many Requests` or `503 Service Unavailable` makes it back off. It honours `Retry-After`: it does not ask your host again before the time you give. A `Retry-After` longer than 60 seconds makes it give up for that search and hold back every request to your host for that long, up to an hour at a time. Without `Retry-After` it waits at least 5 seconds, then 10.

## robots.txt

With the default settings this crawler does not read robots.txt, apart from one source that always checks its own feed host's robots.txt before fetching, and matches it for the old name `EverJobs` only. An operator turns it on with `EVER_JOBS_CRAWL_ROBOTS_TXT=respect` (obey `Allow` and `Disallow`) or `crawl-delay` (obey `Crawl-delay` only), or with the `strict` preset. Where it is on, the crawler obeys a group for `Trommel`, or, when the file has none, a group written for the old name `EverJobs`, and otherwise the `*` group. It keeps a copy of your robots.txt for up to 24 hours. If your robots.txt cannot be fetched (a server error, a 429 or a network failure), it keeps using the last copy it read, for up to 30 days while it keeps running, and with no copy, where `respect` is on, it treats your whole site as disallowed and tries again 5 minutes later, as RFC 9309 asks.

If robots.txt matters to you, the dependable way to slow or stop this crawler today is the `Retry-After` answer above, or a request to its operators.

## How to ask it to slow down or stop

- **Right away:** answer its requests with `429` and a `Retry-After`.
- **The contact in the User-Agent**, when an installation added one, reaches the people who run that copy.
- **The project:** open an issue at <https://github.com/jrmatherly/Trommel/issues>. Name your host, the time window and the exact User-Agent you saw, and say what pace you need or that you want it to stop. A rule for your hosts can be shipped in the code, so that every copy that upgrades follows it.

[`CRAWL_POLICY.md`](CRAWL_POLICY.md) documents every setting the crawler has, for the people who run it.
