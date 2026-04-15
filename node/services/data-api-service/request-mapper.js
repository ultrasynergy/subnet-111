/**
 * DataApiRequestMapper — maps subnet-111 x-tweets miner inputs to the
 * data-api-service POST /v1/data/query request format.
 *
 * This is the single source of truth for outbound request construction.
 * All defaults and field mappings are centralised here so that miner
 * fetch code does not depend on raw HTTP payload shapes.
 *
 * Field mapping table (subnet-111 → data-api-service):
 * ─────────────────────────────────────────────────────────────────
 *  subnet-111 input             data-api-service field   Notes
 * ─────────────────────────────────────────────────────────────────
 *  keyword (may have quotes)  → keyword                  quotes stripped
 *  count                      → count
 *  timeout                    → timeout                  seconds
 *  filters.lang               → filters.lang             optional
 *  filters.since              → filters.since            optional ISO date
 *  filters.until              → filters.until            optional ISO date
 *  (constant "x_posts")       → source
 *  (constant "created_at")    → sort_by
 *  (constant "desc")          → sort_order
 *  (constant true)            → live_scrape              always fresh data
 *  (constant false)           → indexed_search
 *  (constant true)            → options.cache_bypass
 *  options (caller-supplied)  → options                  merged after defaults
 * ─────────────────────────────────────────────────────────────────
 */

/**
 * Map subnet-111 x-tweets fetch parameters to a DataQuery request payload.
 *
 * @param {Object}  params
 * @param {string}  params.keyword  - Search keyword (may be wrapped in quotes by validator)
 * @param {number}  params.count    - Maximum number of tweets to retrieve
 * @param {number}  params.timeout  - Request timeout in seconds
 * @param {Object}  [params.filters]  - Optional lang / since / until filters
 * @param {string}  [params.filters.lang]
 * @param {string}  [params.filters.since]
 * @param {string}  [params.filters.until]
 * @param {Object}  [params.options]  - Additional options merged with defaults
 * @returns {Object} DataQuery request payload for POST /v1/data/query
 */
const mapXTweetsRequest = ({ keyword, count, timeout, filters = {}, options = {} }) => {
  // Validator wraps keyword in quotes e.g. "bitcoin"; strip them.
  const cleanKeyword = keyword.replaceAll(/^"|"$/g, '');

  const mappedFilters = {};
  if (filters.lang) mappedFilters.lang = filters.lang;
  if (filters.since) mappedFilters.since = filters.since;
  if (filters.until) mappedFilters.until = filters.until;

  return {
    source: 'x_posts',
    keyword: cleanKeyword,
    count,
    timeout,
    sort_by: 'created_at',
    sort_order: 'desc',
    live_scrape: true,
    indexed_search: false,
    filters: mappedFilters,
    options: {
      cache_bypass: true,
      ...options,
    },
  };
};

export default { mapXTweetsRequest };
