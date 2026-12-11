import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATEGORIES } from '@/lib/finance/seed-categories';

const { createBrowserClientMock, createServerClientMock, cookiesMock } = vi.hoisted(() => ({
  createBrowserClientMock: vi.fn(() => ({ kind: 'browser' })),
  createServerClientMock: vi.fn<
    (
      url: string,
      key: string,
      options: {
        cookies: {
          getAll: () => Array<{ name: string; value: string }>;
          setAll: (
            cookies: Array<{ name: string; value: string; options: Record<string, unknown> }>,
            headers: Record<string, string>,
          ) => void;
        };
      },
    ) => {
      auth: {
        getUser: () => Promise<{ data: { user: { id: string } | null }; error: null }>;
      };
    }
  >(() => ({
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: 'user-1' } }, error: null })),
    },
  })),
  cookiesMock: vi.fn(),
}));

vi.mock('@supabase/ssr', () => ({
  createBrowserClient: createBrowserClientMock,
  createServerClient: createServerClientMock,
}));

vi.mock('next/headers', () => ({
  cookies: cookiesMock,
}));

import { NextRequest } from 'next/server';
import { createClient as createBrowserSupabaseClient } from '../client';
import { createClient as createServerSupabaseClient } from '../server';
import { refreshSession, updateSession } from '../middleware';

describe('Supabase client helpers', () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://example.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-test-key';
  });

  afterEach(() => {
    if (originalUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    }
  });

  it('throws descriptive error when env vars are missing', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(() => createBrowserSupabaseClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('creates browser client with public Supabase env vars', () => {
    const client = createBrowserSupabaseClient();
    expect(client).toEqual({ kind: 'browser' });
    expect(createBrowserClientMock).toHaveBeenCalledWith(
      'https://example.supabase.co',
      'anon-test-key',
    );
  });

  it('creates server client using async cookies() store', async () => {
    const setMock = vi.fn();
    cookiesMock.mockResolvedValue({
      getAll: () => [{ name: 'sb-access', value: 'token' }],
      set: setMock,
    });

    await createServerSupabaseClient();

    expect(createServerClientMock).toHaveBeenCalledTimes(1);
    const [, , options] = createServerClientMock.mock.calls[0] as unknown as [
      string,
      string,
      {
        cookies: {
          getAll: () => Array<{ name: string; value: string }>;
          setAll: (cookies: Array<{ name: string; value: string; options: object }>) => void;
        };
      },
    ];
    expect(options.cookies.getAll()).toEqual([{ name: 'sb-access', value: 'token' }]);

    options.cookies.setAll([{ name: 'sb-refresh', value: 'new-token', options: { path: '/' } }]);
    expect(setMock).toHaveBeenCalledWith('sb-refresh', 'new-token', { path: '/' });
  });

  it('refreshes session in middleware helper and propagates cookies and cache headers', async () => {
    createServerClientMock.mockImplementationOnce(
      (_url: string, _key: string, options: {
        cookies: {
          setAll: (
            cookies: Array<{ name: string; value: string; options: Record<string, unknown> }>,
            headers: Record<string, string>,
          ) => void;
        };
      }) => ({
        auth: {
          getUser: vi.fn(async () => {
            options.cookies.setAll(
              [{ name: 'sb-token', value: 'refreshed', options: { path: '/' } }],
              { 'Cache-Control': 'private, no-store' },
            );
            return { data: { user: { id: 'user-1' } }, error: null };
          }),
        },
      }),
    );

    const request = new NextRequest('https://app.example.com/beranda');
    const result = await refreshSession(request);

    expect(result.user).toEqual({ id: 'user-1' });
    expect(result.response.cookies.get('sb-token')?.value).toBe('refreshed');
    expect(result.response.headers.get('Cache-Control')).toBe('private, no-store');

    const response = await updateSession(new NextRequest('https://app.example.com/'));
    expect(response.status).toBe(200);
  });
});

describe('SQL migration parity with seed-categories.ts', () => {
  it('mirrors every category group and default item in 0001_init_finplannr.sql', () => {
    const sqlPath = path.resolve(
      import.meta.dirname,
      '../../../../supabase/migrations/0001_init_finplannr.sql',
    );
    const sql = readFileSync(sqlPath, 'utf8');

    for (const group of DEFAULT_CATEGORIES) {
      const groupTuple = `(p_household_id, '${group.section}', '${group.groupKey}', '${group.groupLabel}', '${group.resumeBucket}', true, false, ${group.sortOrder})`;
      expect(sql).toContain(groupTuple);

      for (const item of group.defaultItems) {
        if (item.isWalletSync) {
          continue;
        }
        if (group.section === 'cashflow_annual') {
          const annualTuple = `('${group.section}', '${group.groupKey}', '${item.name}')`;
          expect(sql).toContain(annualTuple);
        } else {
          const itemTuple = `('${group.section}', '${group.groupKey}', '${item.name}', ${Boolean(item.isMortgage)})`;
          expect(sql).toContain(itemTuple);
        }
      }
    }
  });
});
