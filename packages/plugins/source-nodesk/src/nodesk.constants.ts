/** The remote-jobs RSS feed (Spec 10039); `/api/jobs/` answers 404. It holds the newest 10 jobs. */
export const NODESK_FEED_URL = 'https://nodesk.co/remote-jobs/index.xml';
export const NODESK_HEADERS: Record<string, string> = {
  Accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.8',
};
