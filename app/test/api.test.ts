import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api, setOpenRoot } from '../src/lib/api';

const answer = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

afterEach(() => {
  vi.unstubAllGlobals();
  setOpenRoot('');
});

describe('api', () => {
  it('sends writes with the X-Forge header and the open project', async () => {
    const fetch = answer(200, { default: null, workflows: [] });
    vi.stubGlobal('fetch', fetch);
    setOpenRoot('/home/me/back end');
    await api.setDefault('dev');
    const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/default');
    expect(init.headers).toMatchObject({ 'X-Forge': '1', 'X-Forge-Root': encodeURIComponent('/home/me/back end') });
    expect(JSON.parse(String(init.body))).toEqual({ name: 'dev' });
  });

  it('sends reads without headers and encodes their query', async () => {
    const fetch = answer(200, { name: 'a b' });
    vi.stubGlobal('fetch', fetch);
    await api.skill('a b');
    const [path, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe('/api/skill?name=a%20b');
    expect(init.headers).toEqual({});
  });

  it('turns an error answer into an ApiError with its list of errors', async () => {
    vi.stubGlobal('fetch', answer(400, { errors: ['steps must be a non-empty array'] }));
    const failure = await api.validate({ version: 2, steps: [] }, 'x').catch((e) => e);
    expect(failure).toBeInstanceOf(ApiError);
    expect(failure.errors).toEqual(['steps must be a non-empty array']);
    expect(failure.message).toBe('steps must be a non-empty array');
  });
});
