/**
 * TypeScript interfaces for Dice REST API responses and HTML fallback.
 */

/** A single job result from the Dice search API */
export interface DiceApiJob {
  id: string;
  title: string;
  companyName?: string;
  summary?: string;
  detailsPageUrl?: string;
  /** The job page's id (`/job-detail/<guid>`); `id` is a different, 32-hex id. */
  guid?: string;
  postedDate?: string;
  modifiedDate?: string;
  jobLocation?: {
    displayName?: string;
    latitude?: number;
    longitude?: number;
  };
  salary?: string;
  employmentType?: string;
  isRemote?: boolean;
  /** Any of `Remote`, `Hybrid`, `On-Site` (Spec 10018 §3.2). */
  workplaceTypes?: string[];
  jobId?: string;
  /** The posting account (Spec 10043): part of `postingFingerprint`. */
  clientBrandId?: string;
}

/** The Dice search API response envelope */
export interface DiceApiResponse {
  data: DiceApiJob[];
  meta?: {
    totalHits?: number;
    page?: number;
    pageSize?: number;
  };
  queryId?: string;
}

/** Legacy HTML card interface (kept for fallback) */
export interface DiceJobCard {
  title: string;
  url: string;
  company: string | null;
  location: string | null;
  salary: string | null;
  postedDate: string | null;
  employmentType: string | null;
}
