import responseMapper from './response-mapper.js';

// ── Fixtures ─────────────────────────────────────────────────────────────────

/**
 * raw_ref JSON string as returned by data-api-service live_scrape path.
 * Mirrors the actual Twitter API v2 GraphQL user payload shape.
 */
const makeRawRef = ({
  userId = '1280161691959877636',
  screenName = 'testuser',
  displayName = 'Test User',
  followersCount = 1000,
  friendsCount = 500,
  isBlueVerified = false,
  verified = false,
  description = 'Crypto enthusiast',
} = {}) =>
  JSON.stringify({
    core: {
      user_results: {
        result: {
          is_blue_verified: isBlueVerified,
          verification: { verified },
          legacy: {
            screen_name: screenName,
            followers_count: followersCount,
            friends_count: friendsCount,
            description,
          },
        },
      },
    },
    legacy: {
      user_id_str: userId,
    },
  });

/**
 * Item shape returned by data-api-service live_scrape / indexed_search paths
 * where `author` is a plain username string and details are in `extra`.
 */
const validStringAuthorItem = {
  id: '1234567890',
  text: 'Bitcoin hits all-time high! #bitcoin',
  created_at: '2024-01-01T12:00:00Z',
  url: 'https://x.com/testuser/status/1234567890',
  author: 'testuser',
  extra: {
    author_username: 'testuser',
    author_display_name: 'Test User',
    hashtags: ['#bitcoin'],
    raw_ref: makeRawRef(),
  },
};

// Expected subnet-111 shape from string-author item
const expectedStringAuthorTweet = {
  tweetId: '1234567890',
  username: 'testuser',
  text: 'Bitcoin hits all-time high! #bitcoin',
  createdAt: '2024-01-01T12:00:00Z',
  tweetUrl: 'https://x.com/testuser/status/1234567890',
  hashtags: ['#bitcoin'],
  userId: '1280161691959877636',
  displayName: 'Test User',
  followersCount: 1000,
  followingCount: 500,
  verified: false,
  userDescription: 'Crypto enthusiast',
};

// A valid data-api-service x_posts item (object-author shape — original)
const validItem = {
  id: '1234567890',
  text: 'Bitcoin hits all-time high! #bitcoin',
  created_at: '2024-01-01T12:00:00Z',
  url: 'https://x.com/testuser/status/1234567890',
  hashtags: ['#bitcoin'],
  author: {
    id: 'user_001',
    username: 'testuser',
    display_name: 'Test User',
    followers_count: 1000,
    following_count: 500,
    verified: false,
    description: 'Crypto enthusiast',
  },
};

// The expected subnet-111 tweet shape produced from validItem
const expectedTweet = {
  tweetId: '1234567890',
  username: 'testuser',
  text: 'Bitcoin hits all-time high! #bitcoin',
  createdAt: '2024-01-01T12:00:00Z',
  tweetUrl: 'https://x.com/testuser/status/1234567890',
  hashtags: ['#bitcoin'],
  userId: 'user_001',
  displayName: 'Test User',
  followersCount: 1000,
  followingCount: 500,
  verified: false,
  userDescription: 'Crypto enthusiast',
};

describe('DataApiResponseMapper', () => {
  describe('mapItem', () => {
    test('maps a valid item to subnet-111 tweet shape', () => {
      expect(responseMapper.mapItem(validItem)).toEqual(expectedTweet);
    });

    test('includes userDescription when author.description is a non-null string', () => {
      const result = responseMapper.mapItem(validItem);
      expect(result).toHaveProperty('userDescription', 'Crypto enthusiast');
    });

    test('omits userDescription when author.description is null', () => {
      // eslint-disable-next-line unicorn/no-null
      const item = { ...validItem, author: { ...validItem.author, description: null } };
      const result = responseMapper.mapItem(item);
      expect(result).not.toHaveProperty('userDescription');
    });

    test('omits userDescription when author.description is undefined', () => {
      const item = { ...validItem, author: { ...validItem.author, description: undefined } };
      const result = responseMapper.mapItem(item);
      expect(result).not.toHaveProperty('userDescription');
    });

    test('defaults hashtags to [] when item.hashtags is undefined', () => {
      const item = { ...validItem, hashtags: undefined };
      const result = responseMapper.mapItem(item);
      expect(result.hashtags).toEqual([]);
    });

    test('defaults hashtags to [] when item.hashtags is null', () => {
      // eslint-disable-next-line unicorn/no-null
      const item = { ...validItem, hashtags: null };
      const result = responseMapper.mapItem(item);
      expect(result.hashtags).toEqual([]);
    });

    describe('required field validation — returns undefined when missing', () => {
      test('returns undefined when id is missing', () => {
        const item = { ...validItem, id: undefined };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when id is empty string', () => {
        const item = { ...validItem, id: '' };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.username is missing', () => {
        const item = { ...validItem, author: { ...validItem.author, username: undefined } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when text is missing', () => {
        const item = { ...validItem, text: undefined };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when created_at is missing', () => {
        const item = { ...validItem, created_at: undefined };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when url is missing', () => {
        const item = { ...validItem, url: undefined };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.id is missing', () => {
        const item = { ...validItem, author: { ...validItem.author, id: undefined } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.display_name is missing', () => {
        const item = { ...validItem, author: { ...validItem.author, display_name: undefined } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.followers_count is not a number', () => {
        const item = { ...validItem, author: { ...validItem.author, followers_count: '1000' } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.following_count is not a number', () => {
        const item = { ...validItem, author: { ...validItem.author, following_count: undefined } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when author.verified is not a boolean', () => {
        const item = { ...validItem, author: { ...validItem.author, verified: 'true' } };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('returns undefined when item itself is null', () => {
        // eslint-disable-next-line unicorn/no-null
        expect(responseMapper.mapItem(null)).toBeUndefined();
      });

      test('returns undefined when item is undefined', () => {
        expect(responseMapper.mapItem()).toBeUndefined();
      });

      test('returns undefined when author is missing', () => {
        const item = { ...validItem, author: undefined };
        expect(responseMapper.mapItem(item)).toBeUndefined();
      });

      test('accepts 0 as a valid followers_count', () => {
        const item = { ...validItem, author: { ...validItem.author, followers_count: 0 } };
        expect(responseMapper.mapItem(item)).not.toBeUndefined();
        expect(responseMapper.mapItem(item).followersCount).toBe(0);
      });

      test('accepts false as a valid verified value', () => {
        const item = { ...validItem, author: { ...validItem.author, verified: false } };
        expect(responseMapper.mapItem(item)).not.toBeUndefined();
        expect(responseMapper.mapItem(item).verified).toBe(false);
      });
    });
  });

  describe('mapXTweetsResponse', () => {
    const successResponse = {
      success: true,
      timed_out: false,
      data: [validItem],
    };

    test('maps a successful DataQueryResponse to subnet-111 tweets', () => {
      const result = responseMapper.mapXTweetsResponse(successResponse);
      expect(result).toEqual([expectedTweet]);
    });

    test('returns empty array when data is empty', () => {
      const result = responseMapper.mapXTweetsResponse({ success: true, data: [] });
      expect(result).toEqual([]);
    });

    test('returns empty array when data is undefined', () => {
      const result = responseMapper.mapXTweetsResponse({ success: true, data: undefined });
      expect(result).toEqual([]);
    });

    test('returns empty array when data property is absent', () => {
      const result = responseMapper.mapXTweetsResponse({ success: true });
      expect(result).toEqual([]);
    });

    test('filters out items with missing required fields', () => {
      const invalidItem = { ...validItem, id: undefined };
      const response = { success: true, data: [invalidItem, validItem] };
      const result = responseMapper.mapXTweetsResponse(response);
      expect(result).toHaveLength(1);
      expect(result[0].tweetId).toBe(validItem.id);
    });

    test('maps multiple valid items', () => {
      const secondItem = {
        ...validItem,
        id: '9999',
        author: { ...validItem.author, username: 'anotheruser' },
      };
      const response = { success: true, data: [validItem, secondItem] };
      const result = responseMapper.mapXTweetsResponse(response);
      expect(result).toHaveLength(2);
      expect(result[0].tweetId).toBe('1234567890');
      expect(result[1].tweetId).toBe('9999');
    });

    describe('partial results', () => {
      test('maps available items when partial: true (treats as success)', () => {
        const response = { success: true, timed_out: false, partial: true, data: [validItem] };
        const result = responseMapper.mapXTweetsResponse(response);
        expect(result).toHaveLength(1);
      });
    });

    describe('error handling', () => {
      test('throws when timed_out is true', () => {
        const response = { success: true, timed_out: true, data: [] };
        expect(() => responseMapper.mapXTweetsResponse(response)).toThrow(
          'data-api-service request timed out'
        );
      });

      test('throws when success is false with error message', () => {
        const response = { success: false, error: 'Rate limit exceeded', data: [] };
        expect(() => responseMapper.mapXTweetsResponse(response)).toThrow(
          'data-api-service returned non-success: Rate limit exceeded'
        );
      });

      test('throws when success is false without error field', () => {
        const response = { success: false, data: [] };
        expect(() => responseMapper.mapXTweetsResponse(response)).toThrow(
          'data-api-service returned non-success: unknown error'
        );
      });

      test('timed_out check takes priority over success:false', () => {
        const response = { success: false, timed_out: true, error: 'something', data: [] };
        expect(() => responseMapper.mapXTweetsResponse(response)).toThrow(
          'data-api-service request timed out'
        );
      });
    });

    describe('validator-facing field preservation', () => {
      test('always includes all required validator fields in output', () => {
        const result = responseMapper.mapXTweetsResponse(successResponse);
        const tweet = result[0];

        expect(tweet).toHaveProperty('tweetId');
        expect(tweet).toHaveProperty('username');
        expect(tweet).toHaveProperty('text');
        expect(tweet).toHaveProperty('createdAt');
        expect(tweet).toHaveProperty('tweetUrl');
        expect(tweet).toHaveProperty('hashtags');
        expect(tweet).toHaveProperty('userId');
        expect(tweet).toHaveProperty('displayName');
        expect(tweet).toHaveProperty('followersCount');
        expect(tweet).toHaveProperty('followingCount');
        expect(tweet).toHaveProperty('verified');
      });

      test('output does NOT contain raw data-api-service field names', () => {
        const result = responseMapper.mapXTweetsResponse(successResponse);
        const tweet = result[0];

        expect(tweet).not.toHaveProperty('id');
        expect(tweet).not.toHaveProperty('created_at');
        expect(tweet).not.toHaveProperty('url');
        expect(tweet).not.toHaveProperty('author');
      });
    });
  });

  // ── String-author shape (live_scrape / indexed_search paths) ───────────────

  describe('mapItem — string author shape (live_scrape path)', () => {
    test('maps a valid string-author item to subnet-111 tweet shape', () => {
      expect(responseMapper.mapItem(validStringAuthorItem)).toEqual(expectedStringAuthorTweet);
    });

    test('extracts hashtags from extra.hashtags when author is string', () => {
      const result = responseMapper.mapItem(validStringAuthorItem);
      expect(result.hashtags).toEqual(['#bitcoin']);
    });

    test('defaults hashtags to [] when extra.hashtags is absent', () => {
      const item = {
        ...validStringAuthorItem,
        extra: { ...validStringAuthorItem.extra, hashtags: undefined },
      };
      const result = responseMapper.mapItem(item);
      expect(result.hashtags).toEqual([]);
    });

    test('uses author string as username fallback when extra.author_username is absent', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          author_username: undefined,
          author_display_name: undefined,
        },
      };
      const result = responseMapper.mapItem(item);
      expect(result.username).toBe('testuser');
      expect(result.displayName).toBe('testuser');
    });

    test('returns undefined when raw_ref is missing and required numeric fields cannot be resolved', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          author_username: 'testuser',
          author_display_name: 'Test User',
          // no raw_ref → no userId, followersCount, followingCount
        },
      };
      expect(responseMapper.mapItem(item)).toBeUndefined();
    });

    test('returns undefined when raw_ref JSON is malformed', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          raw_ref: '{not valid json',
        },
      };
      expect(responseMapper.mapItem(item)).toBeUndefined();
    });

    test('verified is true when is_blue_verified is true in raw_ref', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          raw_ref: makeRawRef({ isBlueVerified: true }),
        },
      };
      const result = responseMapper.mapItem(item);
      expect(result.verified).toBe(true);
    });

    test('verified is true when verification.verified is true in raw_ref', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          raw_ref: makeRawRef({ verified: true }),
        },
      };
      const result = responseMapper.mapItem(item);
      expect(result.verified).toBe(true);
    });

    test('verified is false when both is_blue_verified and verification.verified are false', () => {
      const result = responseMapper.mapItem(validStringAuthorItem);
      expect(result.verified).toBe(false);
    });

    test('omits userDescription when raw_ref description is null', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          raw_ref: makeRawRef({ description: null }),
        },
      };
      const result = responseMapper.mapItem(item);
      expect(result).not.toHaveProperty('userDescription');
    });

    test('followersCount of 0 is valid', () => {
      const item = {
        ...validStringAuthorItem,
        extra: {
          ...validStringAuthorItem.extra,
          raw_ref: makeRawRef({ followersCount: 0 }),
        },
      };
      expect(responseMapper.mapItem(item)).not.toBeUndefined();
      expect(responseMapper.mapItem(item).followersCount).toBe(0);
    });
  });

  describe('mapXTweetsResponse — string author shape', () => {
    test('maps a live_scrape response with string-author items', () => {
      const response = {
        success: true,
        timed_out: false,
        data: [validStringAuthorItem],
      };
      const result = responseMapper.mapXTweetsResponse(response);
      expect(result).toHaveLength(1);
      expect(result[0]).toEqual(expectedStringAuthorTweet);
    });

    test('filters out string-author items where raw_ref is missing', () => {
      const badItem = {
        ...validStringAuthorItem,
        extra: { author_username: 'testuser' }, // no raw_ref
      };
      const response = {
        success: true,
        data: [badItem, validStringAuthorItem],
      };
      const result = responseMapper.mapXTweetsResponse(response);
      expect(result).toHaveLength(1);
      expect(result[0].tweetId).toBe('1234567890');
    });

    test('handles mixed object-author and string-author items in same response', () => {
      const response = {
        success: true,
        data: [validItem, validStringAuthorItem],
      };
      const result = responseMapper.mapXTweetsResponse(response);
      expect(result).toHaveLength(2);
      expect(result[0].username).toBe('testuser'); // object author
      expect(result[1].username).toBe('testuser'); // string author
    });
  });

  // ── parseAuthorFromExtra ────────────────────────────────────────────────────

  describe('parseAuthorFromExtra', () => {
    test('returns empty object when extra is null/undefined', () => {
      expect(responseMapper.parseAuthorFromExtra(null)).toEqual({});
      expect(responseMapper.parseAuthorFromExtra(undefined)).toEqual({});
    });

    test('extracts all fields from a well-formed raw_ref', () => {
      const extra = {
        author_username: 'testuser',
        author_display_name: 'Test User',
        raw_ref: makeRawRef({
          userId: '999',
          followersCount: 42,
          friendsCount: 7,
          isBlueVerified: true,
          description: 'Bio here',
        }),
      };
      const result = responseMapper.parseAuthorFromExtra(extra);
      expect(result.id).toBe('999');
      expect(result.followers_count).toBe(42);
      expect(result.following_count).toBe(7);
      expect(result.verified).toBe(true);
      expect(result.description).toBe('Bio here');
    });

    test('returns null numeric fields when raw_ref is absent', () => {
      const extra = { author_username: 'testuser' };
      const result = responseMapper.parseAuthorFromExtra(extra);
      expect(result.id).toBeNull();
      expect(result.followers_count).toBeNull();
      expect(result.following_count).toBeNull();
    });
  });
});
