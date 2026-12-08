/**
 * TypeScript interfaces for BuiltIn's former JSON payloads. Built In's pages
 * carry none today (Spec 10016); the plugin reads the HTML job cards.
 */

/**
 * A single job from the BuiltIn jobs API.
 * @deprecated Read only by the deprecated `processJob`; removal target 0.8.0.
 */
export interface BuiltInJob {
  id: number;
  title: string;
  alias?: string;
  body?: string;
  body_teaser?: string;
  company_name?: string;
  company_alias?: string;
  company_logo?: string;
  city_name?: string;
  state_name?: string;
  country_name?: string;
  remote_type?: string;
  job_type?: string;
  experience_level?: string;
  department?: string;
  salary_min?: number;
  salary_max?: number;
  salary_type?: string;
  created?: string;
  changed?: string;
  url?: string;
  application_url?: string;
}

/**
 * BuiltIn HTML embedded JSON data.
 * @deprecated Read only by the deprecated `extractFromNextData`; removal target 0.8.0.
 */
export interface BuiltInPageData {
  props?: {
    pageProps?: {
      jobs?: BuiltInJob[];
      totalJobs?: number;
    };
  };
}
