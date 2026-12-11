import { NextResponse, type NextRequest } from 'next/server';
import { sanitizeRedirectPath } from '@/lib/actions/household-rules';
import { refreshSession } from '@/lib/supabase/middleware';

const PUBLIC_PATHS = ['/login', '/auth/callback'];

function isPublicPath(pathname: string): boolean {
  if (PUBLIC_PATHS.includes(pathname)) {
    return true;
  }
  return pathname === '/invite' || pathname.startsWith('/invite/');
}

function copyCookies(from: NextResponse, to: NextResponse): NextResponse {
  from.cookies.getAll().forEach((cookie) => {
    to.cookies.set(cookie);
  });
  return to;
}

export async function proxy(request: NextRequest) {
  const { response, user } = await refreshSession(request);
  const { pathname, search } = request.nextUrl;

  if (!user && !isPublicPath(pathname)) {
    const loginUrl = new URL('/login', request.url);
    const requestedPath = `${pathname}${search}`;
    if (pathname !== '/') {
      loginUrl.searchParams.set('next', sanitizeRedirectPath(requestedPath));
    }
    return copyCookies(response, NextResponse.redirect(loginUrl));
  }

  if (user && pathname === '/login') {
    const targetPath = sanitizeRedirectPath(request.nextUrl.searchParams.get('next'));
    return copyCookies(response, NextResponse.redirect(new URL(targetPath, request.url)));
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest.json|icons/|sitemap.xml|robots.txt|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)',
  ],
};
