import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { auth, menu } from './api';

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

function jsonResponse(body: unknown, ok = true): Response {
  return {
    ok,
    status: ok ? 200 : 400,
    json: async () => body,
  } as unknown as Response;
}

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('api client', () => {
  it('unwraps the { data } response envelope', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { id: 'u1', name: 'Ada' } }));

    const profile = await auth.getProfile();

    expect(profile).toEqual({ id: 'u1', name: 'Ada' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain('/auth/profile');
  });

  it('returns the body as-is when there is no envelope', async () => {
    fetchMock.mockResolvedValue(jsonResponse([{ id: 'm1' }]));

    const items = await menu.getAll();

    expect(items).toEqual([{ id: 'm1' }]);
  });

  it('throws the server-provided error message on a failed request', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ error: 'Invalid credentials' }, false));

    await expect(auth.login('a@b.com', 'wrong')).rejects.toThrow('Invalid credentials');
  });

  it('falls back to the message field when error is absent', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ message: 'Too many attempts' }, false));

    await expect(auth.login('a@b.com', 'pw')).rejects.toThrow('Too many attempts');
  });

  it('falls back to a generic message when the body has neither field', async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, false));

    await expect(auth.getProfile()).rejects.toThrow('Request failed');
  });

  it('sends a JSON POST body for login', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ token: 't', user: {} }));

    await auth.login('student@matrusri.edu.in', 'secret123');

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe(
      JSON.stringify({ email: 'student@matrusri.edu.in', password: 'secret123' })
    );
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('attaches the bearer token when one is stored', async () => {
    localStorage.setItem('token', 'jwt-abc');
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }));

    await auth.getProfile();

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer jwt-abc' });
  });

  it('omits the Authorization header when no token is stored', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: {} }));

    await auth.getProfile();

    const [, init] = fetchMock.mock.calls[0];
    expect(init?.headers).not.toHaveProperty('Authorization');
  });

  it('url-encodes token lookups', async () => {
    fetchMock.mockResolvedValue(jsonResponse({ data: { id: 'o1' } }));

    const { orders } = await import('./api');
    await orders.getByToken('CAN 42');

    expect(fetchMock.mock.calls[0][0]).toContain('/orders/token/CAN%2042');
  });
});
