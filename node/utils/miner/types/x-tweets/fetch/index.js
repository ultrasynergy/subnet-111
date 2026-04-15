import logger from '#modules/logger/index.js';
import config from '#config';
import retryable from '#modules/retryable/index.js';
import retryFetch from '#modules/retry-fetch/index.js';
import dataApiClient from '#services/data-api-service/client.js';
import dataApiRequestMapper from '#services/data-api-service/request-mapper.js';
import dataApiResponseMapper from '#services/data-api-service/response-mapper.js';

/**
 * Parse Gravity API response to extract required tweet fields
 * Filters out tweets that don't have all required fields
 * @param {Array} data - The data array from Gravity API response
 * @returns {Array} Array of parsed and validated tweet objects
 */
function parseGravityResponse(data) {
  const parsedTweets = [];

  for (const item of data) {
    // Check if all required fields are present and valid
    if (!item.tweet?.id ||
        !item.user?.username ||
        !item.text ||
        !item.datetime ||
        !item.uri ||
        !item.user?.id ||
        !item.user?.display_name ||
        typeof item.user?.followers_count !== 'number' ||
        typeof item.user?.following_count !== 'number' ||
        typeof item.user?.verified !== 'boolean'
      ) {
      // Skip this tweet if any required field is missing or invalid
      continue;
    }

    const tweet = {
      // Required fields for validation
      tweetId: item.tweet.id,
      username: item.user.username,
      text: item.text,
      createdAt: item.datetime,
      tweetUrl: item.uri,
      hashtags: item.tweet.hashtags || [],

      // Additional required fields
      userId: item.user.id,
      displayName: item.user.display_name,
      followersCount: item.user.followers_count,
      followingCount: item.user.following_count,
      verified: item.user.verified
    };

    // Only include userDescription if it's not null
    if (item.user.user_description !== null && item.user.user_description !== undefined) {
      tweet.userDescription = item.user.user_description;
    }

    parsedTweets.push(tweet);
  }

  return parsedTweets;
}

/**
 * Fetches X/Twitter tweets via data-api-service POST /v1/data/query.
 *
 * Uses DataApiRequestMapper to build the upstream request, DataApiServiceClient
 * to send it, and DataApiResponseMapper to convert the response into the
 * subnet-111 validator-facing tweet shape.
 *
 * Required env vars (when USE_DATA_API_SERVICE is enabled):
 *   DATA_API_SERVICE_BASE_URL         - e.g. http://127.0.0.1:8080
 *   GRAVITY_TWEET_LIMIT               - tweet count (shared with Gravity path)
 *
 * Optional:
 *   DATA_API_SERVICE_TIMEOUT_SECONDS  - HTTP timeout (default 120)
 *
 * @param {Object} params
 * @param {string} params.keyword - Search keyword
 * @returns {Promise<Array>} Subnet-111 validator-compatible tweet objects
 */
const fetchTweetsViaDataApiService = async ({ keyword }) => {
  const useDataApiService =
    process.env.USE_DATA_API_SERVICE === '1' ||
    process.env.USE_DATA_API_SERVICE === 'true';

  if (!useDataApiService) {
    throw new Error('USE_DATA_API_SERVICE is not enabled');
  }

  if (!process.env.DATA_API_SERVICE_BASE_URL) {
    throw new Error('DATA_API_SERVICE_BASE_URL not configured');
  }

  // TODO: Determine the tweet limit according to the validator's stake
  const rawLimit = process.env.DATA_API_SERVICE_TWEET_LIMIT;

  if (!rawLimit) {
    throw new Error(
      'Tweet count not configured. Set DATA_API_SERVICE_TWEET_LIMIT in node/.env'
    );
  }

  const count = Number.parseInt(rawLimit, 10);
  const timeoutSeconds = Number.parseInt(
    process.env.DATA_API_SERVICE_TIMEOUT_SECONDS || '120',
    10
  );

  logger.info(
    `[Miner] Fetching tweets via data-api-service - Keyword: ${keyword}, Count: ${count}`
  );

  const requestPayload = dataApiRequestMapper.mapXTweetsRequest({
    keyword,
    count: 10000,
    // count,
    timeout: timeoutSeconds,
  });

  console.log("requestPayload", requestPayload);

  const dataQueryResponse = await dataApiClient.query(requestPayload);
  console.log("dataQueryResponse", dataQueryResponse);
  console.log("dataQueryResponse", dataQueryResponse.data[0], dataQueryResponse.data[0].engagement, dataQueryResponse.data[0].extra);
  const tweets = dataApiResponseMapper.mapXTweetsResponse(dataQueryResponse);

  logger.info(
    `[Miner] Successfully fetched ${tweets.length} tweets from data-api-service`
  );

  return tweets;
};

/**
 * Fetches X/Twitter tweets for a given keyword.
 *
 * Backend selection (feature flag):
 *   USE_DATA_API_SERVICE=1 (or "true") → data-api-service POST /v1/data/query
 *   (default)                          → Macrocosmos Gravity API
 *
 * The validator-facing tweet shape is identical regardless of backend.
 * All shape conversion for the data-api-service path is handled by
 * DataApiRequestMapper and DataApiResponseMapper.
 *
 * @example
 * const tweets = await fetchTweets({ keyword: 'bitcoin' });
 *
 * @param {Object} parameters - The parameters for fetching tweets
 * @param {string} parameters.keyword - The keyword to search for tweets
 * @returns {Promise<Array>} A promise that resolves to an array of tweet objects
 * @throws {Error} Throws an error if the upstream API fails or network issues occur
 */
const fetchTweets = async ({ keyword }) => {
  try {
    // Check for required environment variables
    if (!process.env.GRAVITY_API_TOKEN) {
      throw new Error('GRAVITY_API_TOKEN not configured');
    }

    if (!process.env.GRAVITY_TWEET_LIMIT) {
      throw new Error('GRAVITY_TWEET_LIMIT not configured');
    }

    const tweetLimit = Number.parseInt(process.env.GRAVITY_TWEET_LIMIT, 10);

    // Strip quotes from keyword (validator sends it as "keyword")
    const cleanKeyword = keyword.replaceAll(/^"|"$/g, '');

    logger.info(`[Miner] Fetching tweets - Keyword: ${keyword}, Limit: ${tweetLimit}`);

    // Run the Gravity API and get the results
    logger.info(`[Miner] Starting Gravity API for tweets fetch...`);
    const items = await retryable(async () => {
      const response = await retryFetch(config.MINER.X_TWEETS.GRAVITY_API_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${process.env.GRAVITY_API_TOKEN}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          source: 'X',
          keywords: [cleanKeyword],
          limit: tweetLimit,
          keyword_mode: config.MINER.X_TWEETS.GRAVITY_KEYWORD_MODE
        })
      });

      if (!response.ok) {
        throw new Error(`Gravity API error: ${response.status} ${response.statusText}`);
      }

      const result = await response.json();

      // Check if the response is successful
      if (result.status !== 'success') {
        throw new Error(`Gravity API returned non-success status: ${result.status}`);
      }

      // Parse and return the data
      const parsedTweets = parseGravityResponse(result.data || []);
      logger.info(`[Miner] Successfully fetched ${parsedTweets.length} tweets from Gravity API`);

      return parsedTweets;
    }, 10);

    // Return structured response with tweets
    return items;
  } catch (error) {
    logger.error(`[Miner] Error fetching tweets:`, error);
    throw error;
  }
}

export default fetchTweetsViaDataApiService
