import { createServerClient } from '@supabase/ssr';
import type { User } from '@supabase/supabase-js';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabaseEnv } from './env';

export interface SessionRefreshResult {
  response: NextResponse;
  user: User | null;
}

/**
 * Refreshes the Supabase auth session for incoming proxy/middleware requests and
 * returns both the cookie-updated `NextResponse` and the verified `User`.
 */
export async function refreshSession(
  request: NextRequest,
): Promise<SessionRefreshResult> {
  const { supabaseUrl, supabaseAnonKey } = getSupabaseEnv();

  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({
          request,
        });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
        Object.entries(headers).forEach(([key, value]) => {
          supabaseResponse.headers.set(key, value);
        });
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  return {
    response: supabaseResponse,
    user,
  };
}

/**
 * Refreshes the Supabase auth session and returns the updated `NextResponse`.
 */
export async function updateSession(request: NextRequest): Promise<NextResponse> {
  const { response } = await refreshSession(request);
  return response;
}
