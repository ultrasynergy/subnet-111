import fetch from 'node-fetch';
import logger from '#modules/logger/index.js';

/**
 * DataApiServiceClient — sends POST /v1/data/query to data-api-service.
 *
 * Uses an AbortController for HTTP-level timeout so the miner never
 * exceeds its synapse budget waiting for an upstream response.
 * No automatic retries: a single, time-bounded call is made because
 * the service's own internal timeout already controls scrape duration.
 *
 * Required env:
 *   DATA_API_SERVICE_BASE_URL          - e.g. http://127.0.0.1:8080
 *   DATA_API_SERVICE_TIMEOUT_SECONDS   - HTTP abort timeout (default 120)
 *
 * Optional env:
 *   DATA_API_SERVICE_API_KEY           - Bearer token for Authorization header
 */

/**
 * POST /v1/data/query
 *
 * @param {Object} payload - DataQuery request body (source, keyword, count, timeout, …)
 * @param {Object} [opts]
 * @param {string} [opts.baseUrl]         - Override DATA_API_SERVICE_BASE_URL
 * @param {number} [opts.timeoutSeconds]  - Override DATA_API_SERVICE_TIMEOUT_SECONDS
 * @returns {Promise<Object>} Parsed DataQueryResponse JSON
 * @throws {Error} On missing config, HTTP error, timeout, or invalid JSON
 */
const query = async (payload, { baseUrl, timeoutSeconds } = {}) => {
  const resolvedBaseUrl = baseUrl ?? process.env.DATA_API_SERVICE_BASE_URL;
  const resolvedTimeout =
    timeoutSeconds ??
    Number.parseInt(process.env.DATA_API_SERVICE_TIMEOUT_SECONDS || '120', 10);

  if (!resolvedBaseUrl) {
    throw new Error('DATA_API_SERVICE_BASE_URL is not configured');
  }

  const url = `${resolvedBaseUrl}/v1/data/query`;

  logger.info(
    `[DataApiServiceClient] POST ${url} - source: ${payload.source}, keyword: ${payload.keyword}`
  );

  const headers = { 'Content-Type': 'application/json' };
  if (process.env.DATA_API_SERVICE_API_KEY) {
    headers['Authorization'] = `Bearer ${process.env.DATA_API_SERVICE_API_KEY}`;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), resolvedTimeout * 1000);

  let response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timeoutId);
    if (error.name === 'AbortError') {
      throw new Error(
        `data-api-service request timed out after ${resolvedTimeout}s`
      );
    }
    throw error;
  }

  clearTimeout(timeoutId);

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`data-api-service HTTP error ${response.status}: ${errorText}`);
  }

  const result = await response.json();

  logger.info(
    `[DataApiServiceClient] Response - success: ${result.success}, count: ${(result.data ?? []).length}`
  );

  return result;
};

export default { query };
