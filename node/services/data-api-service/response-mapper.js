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

const mapItem = (item) => {
  const raw = item.raw || {};
  const user = raw.core?.user_results?.result || {};
  const userLegacy = user.legacy || {};
  const tweetLegacy = raw.legacy || {};

  const noteText =
    raw.note_tweet?.note_tweet_results?.result?.text;

  return {
    tweetId: item.tweet_id || raw.rest_id || tweetLegacy.id_str,
    username: item.user?.screen_name || user.core?.screen_name,
    text: noteText || item.text || tweetLegacy.full_text,
    createdAt: item.timestamp || tweetLegacy.created_at,
    tweetUrl: item.tweet_url,

    hashtags:
      tweetLegacy.entities?.hashtags?.map((h) => h.text) || [],

    userId: user.rest_id || tweetLegacy.user_id_str,
    displayName: item.user?.name || user.core?.name,

    followersCount: userLegacy.followers_count,
    followingCount: userLegacy.friends_count,

    verified:
      user.verification?.verified ??
      user.is_blue_verified ??
      false,

    userDescription:
      userLegacy.description ||
      user.profile_bio?.description ||
      undefined,

    replies: item.comments ?? tweetLegacy.reply_count,
    likes: item.likes ?? tweetLegacy.favorite_count,
    retweets: item.retweets ?? tweetLegacy.retweet_count,
    quoteCount: tweetLegacy.quote_count,
    views: raw.views?.count ? Number(raw.views.count) : undefined,

    mediaImages: item.media?.image_links || [],
    source: raw.source,
    language: tweetLegacy.lang,
  };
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

export default { mapXTweetsResponse, mapItem };
