/** One `<item>` of the NoDesk feed, as read (entities still encoded). */
export interface NoDeskFeedItem {
  title: string;
  link: string;
  pubDate: string | null;
  description: string | null;
}
