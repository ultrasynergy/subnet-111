import requestMapper from './request-mapper.js';

describe('DataApiRequestMapper', () => {
  describe('mapXTweetsRequest', () => {
    const baseParameters = {
      keyword: 'bitcoin',
      count: 100,
      timeout: 120,
    };

    describe('required fields and defaults', () => {
      test('sets source to x_posts', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.source).toBe('x_posts');
      });

      test('sets sort_by to created_at', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.sort_by).toBe('created_at');
      });

      test('sets sort_order to desc', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.sort_order).toBe('desc');
      });

      test('sets live_scrape to true', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.live_scrape).toBe(true);
      });

      test('sets indexed_search to false', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.indexed_search).toBe(false);
      });

      test('sets cache_bypass to true in options by default', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.options.cache_bypass).toBe(true);
      });

      test('sets empty filters when none provided', () => {
        const result = requestMapper.mapXTweetsRequest(baseParameters);
        expect(result.filters).toEqual({});
      });
    });

    describe('keyword mapping', () => {
      test('passes through plain keyword unchanged', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, keyword: 'bitcoin' });
        expect(result.keyword).toBe('bitcoin');
      });

      test('strips leading and trailing double quotes from keyword', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, keyword: '"bitcoin"' });
        expect(result.keyword).toBe('bitcoin');
      });

      test('strips quotes from multi-word keyword', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, keyword: '"artificial intelligence"' });
        expect(result.keyword).toBe('artificial intelligence');
      });

      test('does not strip quotes that are in the middle', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, keyword: 'bit"coin' });
        expect(result.keyword).toBe('bit"coin');
      });
    });

    describe('count and timeout mapping', () => {
      test('maps count correctly', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, count: 50 });
        expect(result.count).toBe(50);
      });

      test('maps timeout correctly', () => {
        const result = requestMapper.mapXTweetsRequest({ ...baseParameters, timeout: 60 });
        expect(result.timeout).toBe(60);
      });
    });

    describe('filters mapping', () => {
      test('includes lang filter when provided', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          filters: { lang: 'en' },
        });
        expect(result.filters.lang).toBe('en');
      });

      test('includes since filter when provided', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          filters: { since: '2024-01-01' },
        });
        expect(result.filters.since).toBe('2024-01-01');
      });

      test('includes until filter when provided', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          filters: { until: '2024-12-31' },
        });
        expect(result.filters.until).toBe('2024-12-31');
      });

      test('includes all filters when all are provided', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          filters: { lang: 'fr', since: '2024-01-01', until: '2024-12-31' },
        });
        expect(result.filters).toEqual({
          lang: 'fr',
          since: '2024-01-01',
          until: '2024-12-31',
        });
      });

      test('omits filter keys with falsy values', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          filters: { lang: '', since: undefined, until: undefined },
        });
        expect(result.filters).toEqual({});
      });
    });

    describe('options mapping', () => {
      test('merges caller options with cache_bypass default', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          options: { custom_flag: true },
        });
        expect(result.options).toEqual({
          cache_bypass: true,
          custom_flag: true,
        });
      });

      test('caller options can override cache_bypass', () => {
        const result = requestMapper.mapXTweetsRequest({
          ...baseParameters,
          options: { cache_bypass: false },
        });
        expect(result.options.cache_bypass).toBe(false);
      });
    });

    describe('complete payload shape', () => {
      test('produces a fully-shaped DataQuery payload', () => {
        const result = requestMapper.mapXTweetsRequest({
          keyword: '"ethereum"',
          count: 75,
          timeout: 90,
          filters: { lang: 'en' },
          options: { extra: 'value' },
        });

        expect(result).toEqual({
          source: 'x_posts',
          keyword: 'ethereum',
          count: 75,
          timeout: 90,
          sort_by: 'created_at',
          sort_order: 'desc',
          live_scrape: true,
          indexed_search: false,
          filters: { lang: 'en' },
          options: { cache_bypass: true, extra: 'value' },
        });
      });
    });
  });
});
