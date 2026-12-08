/** A `{ name, slug }` tag in `skills`, `stack` or `tools`. */
export interface FourDayWeekTag {
  name?: string | null;
  slug?: string | null;
}

export interface FourDayWeekLocation {
  city?: string | null;
  state?: string | null;
  country?: string | null;
  continent?: string | null;
  work_arrangement?: string | null;
  is_primary?: boolean | null;
}

export interface FourDayWeekCompany {
  name?: string | null;
  logo_url?: string | null;
  website?: string | null;
}

/** One job of `GET /api/v2/jobs` (captured 2026-12-08). */
export interface FourDayWeekJob {
  id: string;
  title?: string | null;
  url?: string | null;
  /** Markdown, the posting's full text. */
  description?: string | null;
  work_arrangement?: string | null;
  locations?: FourDayWeekLocation[] | null;
  skills?: FourDayWeekTag[] | null;
  stack?: FourDayWeekTag[] | null;
  tools?: FourDayWeekTag[] | null;
  posted_at?: string | null;
  company?: FourDayWeekCompany | null;
  /** Hundredths of the currency unit. */
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  /** `year`, `month` or `hour`. */
  salary_period?: string | null;
}

export interface FourDayWeekPage {
  data?: FourDayWeekJob[];
  page?: number;
  limit?: number;
  total?: number;
  has_more?: boolean;
}
