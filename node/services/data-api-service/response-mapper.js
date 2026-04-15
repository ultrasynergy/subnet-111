/**
 * DataApiResponseMapper — maps a DataQueryResponse from data-api-service
 * into the exact tweet object shape expected by subnet-111 validators.
 *
 * This is the SINGLE SOURCE OF TRUTH for the compatibility translation layer.
 * All field translations, safe defaults, error mapping, timeout mapping, and
 * partial-result handling live here. No raw upstream field names ever escape
 * into validator-facing response code.
 *
 * DATA-API-SERVICE RESPONSE SHAPES
 * data-api-service returns `author` in two shapes depending on the path:
 *
 *   Object shape (expected by original mapper):
 *     item.author = { id, username, display_name, followers_count,
 *                     following_count, verified, description }
 *
 *   String shape (live_scrape / indexed_search paths currently observed):
 *     item.author = "username_string"
 *     item.extra  = {
 *       author_username,
 *       author_display_name,
 *       hashtags,
 *       raw_ref: "<JSON string with full Twitter API user payload>"
 *     }
 *
 * Both shapes are handled. The string shape extracts author details from
 * extra.raw_ref (JSON-parsed) which contains followers_count, friends_count
 * (following_count), verified, description, and the numeric user ID.
 *
 * Validator-required tweet fields (from prepare-responses.js validation):
 * ─────────────────────────────────────────────────────────────────────────
 *  subnet-111 field    type      data-api-service source       Notes
 * ─────────────────────────────────────────────────────────────────────────
 *  tweetId            string   ← item.id
 *  username           string   ← item.author.username          or extra.author_username
 *  text               string   ← item.text
 *  createdAt          string   ← item.created_at
 *  tweetUrl           string   ← item.url
 *  hashtags           array    ← item.hashtags                 or extra.hashtags, default []
 *  userId             string   ← item.author.id                or raw_ref legacy.user_id_str
 *  displayName        string   ← item.author.display_name      or extra.author_display_name
 *  followersCount     number   ← item.author.followers_count   or raw_ref legacy.followers_count
 *  followingCount     number   ← item.author.following_count   or raw_ref legacy.friends_count
 *  verified           boolean  ← item.author.verified          or raw_ref is_blue_verified / verification.verified
 *  userDescription    string?  ← item.author.description       or raw_ref legacy.description (optional)
 * ─────────────────────────────────────────────────────────────────────────
 */

/**
 * Parse the raw_ref JSON string from item.extra and extract a normalised
 * author object. Returns an empty object if raw_ref is absent or malformed.
 *
 * raw_ref structure (Twitter API v2 GraphQL shape):
 *   {
 *     core: { user_results: { result: {
 *       is_blue_verified: boolean,
 *       verification: { verified: boolean },
 *       legacy: {
 *         screen_name, followers_count, friends_count,
 *         description, user_id_str, ...
 *       }
 *     }}},
 *     legacy: { user_id_str: "NUMERIC_ID", ... }
 *   }
 *
 * @param {Object} extra - item.extra from data-api-service
 * @returns {Object} Normalised author fields (may be partially populated)
 */
const parseAuthorFromExtra = (extra) => {
  if (!extra) return {};

  let rawRef = null;
  try {
    rawRef = typeof extra.raw_ref === 'string'
      ? JSON.parse(extra.raw_ref)
      : extra.raw_ref;
  } catch {
    // raw_ref absent or malformed — fall back to extra top-level fields only
  }

  const userResult = rawRef?.core?.user_results?.result;
  const userLegacy = userResult?.legacy;

  // Numeric user ID is available from the tweet-level legacy.user_id_str
  const tweetLegacy = rawRef?.legacy;
  const userId = tweetLegacy?.user_id_str ?? userLegacy?.id_str ?? null;

  const followersCount = typeof userLegacy?.followers_count === 'number'
    ? userLegacy.followers_count
    : null;

  const followingCount = typeof userLegacy?.friends_count === 'number'
    ? userLegacy.friends_count
    : null;

  // Verified: blue-check or legacy verified flag
  const verified =
    userResult?.is_blue_verified === true ||
    userResult?.verification?.verified === true
      ? true
      : false;

  const description = userLegacy?.description ?? null;

  return {
    username:       extra.author_username   ?? null,
    display_name:   extra.author_display_name ?? extra.author_username ?? null,
    id:             userId,
    followers_count: followersCount,
    following_count: followingCount,
    verified,
    description,
  };
};

/**
 * Resolve the author object regardless of whether item.author is a string
 * (username) or a full object.
 *
 * @param {string|Object} author - item.author from data-api-service
 * @param {Object}        extra  - item.extra from data-api-service
 * @returns {Object} Normalised author with the same field names as the
 *                   object-shape variant.
 */
const resolveAuthor = (author, extra) => {
  if (author && typeof author === 'object') {
    return author;
  }

  // String shape — extract details from extra / raw_ref
  const fromExtra = parseAuthorFromExtra(extra);

  return {
    username:        fromExtra.username       ?? (typeof author === 'string' ? author : null),
    display_name:    fromExtra.display_name   ?? (typeof author === 'string' ? author : null),
    id:              fromExtra.id,
    followers_count: fromExtra.followers_count,
    following_count: fromExtra.following_count,
    verified:        fromExtra.verified ?? false,
    description:     fromExtra.description,
  };
};

/**
 * Maps a single data-api-service x_posts data item to the subnet-111 tweet shape.
 * Returns undefined when any required field is absent or has the wrong type
 * (same filter semantics as parseGravityResponse on the Gravity path).
 *
 * @param {Object} item - A single element from DataQueryResponse.data
 * @returns {Object|undefined} Subnet-111 tweet object, or undefined if item is invalid
 */
const mapItem = (item) => {
  if (
    !item?.id ||
    !item?.text ||
    !item?.created_at ||
    !item?.url
  ) {
    return;
  }

  const author = resolveAuthor(item.author, item.extra);

  if (
    !author.username ||
    !author.id ||
    !author.display_name ||
    typeof author.followers_count !== 'number' ||
    typeof author.following_count !== 'number' ||
    typeof author.verified !== 'boolean'
  ) {
    return;
  }

  const hashtags =
    (Array.isArray(item.extra?.hashtags) ? item.extra.hashtags : null) ??
    item.hashtags ??
    [];

  const tweet = {
    tweetId:        item.id,
    username:       author.username,
    text:           item.text,
    createdAt:      item.created_at,
    tweetUrl:       item.url,
    hashtags,
    userId:         author.id,
    displayName:    author.display_name,
    followersCount: author.followers_count,
    followingCount: author.following_count,
    verified:       author.verified,
  };

  if (author.description !== null && author.description !== undefined) {
    tweet.userDescription = author.description;
  }

  return tweet;
};

/**
 * Maps a full DataQueryResponse from data-api-service to an array of
 * subnet-111 validator-compatible tweet objects.
 *
 * Error / edge-case handling:
 *   timed_out: true     → throws (caller surfaces timeout to miner error path)
 *   success: false      → throws with upstream error message
 *   partial: true       → maps available items (same as a normal success)
 *   empty data / null   → returns []
 *   invalid item fields → item filtered out (undefined from mapItem)
 *
 * @param {Object} dataQueryResponse - Full DataQueryResponse from data-api-service
 * @returns {Array<Object>} Subnet-111 tweet objects
 * @throws {Error} If response signals failure or timeout
 */
const mapXTweetsResponse = (dataQueryResponse) => {
  if (dataQueryResponse.timed_out) {
    throw new Error('data-api-service request timed out');
  }

  if (!dataQueryResponse.success) {
    throw new Error(
      `data-api-service returned non-success: ${dataQueryResponse.error ?? 'unknown error'}`
    );
  }

  const items = dataQueryResponse.data ?? [];
  const tweets = [];

  for (const item of items) {
    const tweet = mapItem(item);
    if (tweet !== undefined) {
      tweets.push(tweet);
    }
  }

  return tweets;
};

export default { mapXTweetsResponse, mapItem, resolveAuthor, parseAuthorFromExtra };
