import client from './client.js';
import logger from '#modules/logger/index.js';

// Mock dependencies
jest.mock('#modules/logger/index.js', () => ({
  info: jest.fn(),
  error: jest.fn(),
}));

jest.mock('node-fetch');
import fetch from 'node-fetch';

describe('DataApiServiceClient', () => {
  const validPayload = {
    source: 'x_posts',
    keyword: 'bitcoin',
    count: 100,
    timeout: 120,
  };

  const successResponse = {
    success: true,
    data: [{ id: '1', text: 'tweet' }],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

    process.env.DATA_API_SERVICE_BASE_URL = 'http://127.0.0.1:8080';
    process.env.DATA_API_SERVICE_TIMEOUT_SECONDS = '120';
    delete process.env.DATA_API_SERVICE_API_KEY;
  });

  afterEach(() => {
    jest.useRealTimers();
    delete process.env.DATA_API_SERVICE_BASE_URL;
    delete process.env.DATA_API_SERVICE_TIMEOUT_SECONDS;
    delete process.env.DATA_API_SERVICE_API_KEY;
  });

  describe('configuration validation', () => {
    test('throws when DATA_API_SERVICE_BASE_URL is not set and no override', async () => {
      delete process.env.DATA_API_SERVICE_BASE_URL;

      await expect(client.query(validPayload)).rejects.toThrow(
        'DATA_API_SERVICE_BASE_URL is not configured'
      );
    });

    test('uses baseUrl override instead of env var', async () => {
      delete process.env.DATA_API_SERVICE_BASE_URL;

      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload, { baseUrl: 'http://override:9000' });

      expect(fetch).toHaveBeenCalledWith(
        'http://override:9000/v1/data/query',
        expect.any(Object)
      );
    });

    test('uses timeoutSeconds override instead of env var', async () => {
      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload, { timeoutSeconds: 30 });

      // Should not throw — just verify it was called
      expect(fetch).toHaveBeenCalled();
    });

    test('falls back to 120s timeout when DATA_API_SERVICE_TIMEOUT_SECONDS is not set', async () => {
      delete process.env.DATA_API_SERVICE_TIMEOUT_SECONDS;

      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      expect(fetch).toHaveBeenCalled();
    });
  });

  describe('successful requests', () => {
    test('sends POST to /v1/data/query with JSON body', async () => {
      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      expect(fetch).toHaveBeenCalledWith(
        'http://127.0.0.1:8080/v1/data/query',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({ 'Content-Type': 'application/json' }),
          body: JSON.stringify(validPayload),
        })
      );
    });

    test('returns parsed JSON response', async () => {
      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      const result = await client.query(validPayload);

      expect(result).toEqual(successResponse);
    });

    test('logs request and response info', async () => {
      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('[DataApiServiceClient] POST')
      );
      expect(logger.info).toHaveBeenCalledWith(
        expect.stringContaining('[DataApiServiceClient] Response')
      );
    });

    test('handles response with undefined data gracefully in log', async () => {
      const responseWithUndefinedData = { success: true };

      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(responseWithUndefinedData),
        text: jest.fn().mockResolvedValue(''),
      });

      const result = await client.query(validPayload);

      expect(result).toEqual(responseWithUndefinedData);
      expect(logger.info).toHaveBeenCalledWith(
        '[DataApiServiceClient] Response - success: true, count: 0'
      );
    });
  });

  describe('Authorization header', () => {
    test('includes Authorization header when DATA_API_SERVICE_API_KEY is set', async () => {
      process.env.DATA_API_SERVICE_API_KEY = 'my-secret-key';

      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      expect(fetch).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          headers: expect.objectContaining({
            Authorization: 'Bearer my-secret-key',
          }),
        })
      );
    });

    test('omits Authorization header when DATA_API_SERVICE_API_KEY is not set', async () => {
      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      const callOptions = fetch.mock.calls[0][1];
      expect(callOptions.headers).not.toHaveProperty('Authorization');
    });
  });

  describe('HTTP error handling', () => {
    test('throws on non-ok response with status and body', async () => {
      fetch.mockResolvedValue({
        ok: false,
        status: 500,
        json: jest.fn(),
        text: jest.fn().mockResolvedValue('Internal Server Error'),
      });

      await expect(client.query(validPayload)).rejects.toThrow(
        'data-api-service HTTP error 500: Internal Server Error'
      );
    });

    test('throws on 400 bad request', async () => {
      fetch.mockResolvedValue({
        ok: false,
        status: 400,
        json: jest.fn(),
        text: jest.fn().mockResolvedValue('Bad Request'),
      });

      await expect(client.query(validPayload)).rejects.toThrow(
        'data-api-service HTTP error 400: Bad Request'
      );
    });
  });

  describe('network and timeout errors', () => {
    test('throws timeout error when AbortController fires', async () => {
      fetch.mockImplementation(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => {
              const error = new Error('The operation was aborted');
              error.name = 'AbortError';
              reject(error);
            });
          })
      );

      const queryPromise = client.query(validPayload, { timeoutSeconds: 1 });
      jest.runAllTimers();

      await expect(queryPromise).rejects.toThrow(
        'data-api-service request timed out after 1s'
      );
    });

    test('re-throws non-AbortError network errors', async () => {
      fetch.mockRejectedValue(new Error('ECONNREFUSED'));

      await expect(client.query(validPayload)).rejects.toThrow('ECONNREFUSED');
    });

    test('clears timeout on successful response', async () => {
      const clearTimeoutSpy = jest.spyOn(globalThis, 'clearTimeout');

      fetch.mockResolvedValue({
        ok: true,
        json: jest.fn().mockResolvedValue(successResponse),
        text: jest.fn().mockResolvedValue(''),
      });

      await client.query(validPayload);

      expect(clearTimeoutSpy).toHaveBeenCalled();
    });

    test('clears timeout on HTTP error', async () => {
      const clearTimeoutSpy = jest.spyOn(globalThis, 'clearTimeout');

      fetch.mockResolvedValue({
        ok: false,
        status: 503,
        json: jest.fn(),
        text: jest.fn().mockResolvedValue('Service Unavailable'),
      });

      await expect(client.query(validPayload)).rejects.toThrow();

      expect(clearTimeoutSpy).toHaveBeenCalled();
    });
  });
});
