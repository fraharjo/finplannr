import { NextResponse, type NextRequest } from 'next/server';
import { sanitizeRedirectPath } from '@/lib/actions/household-rules';
import { createClient } from '@/lib/supabase/server';

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const oauthError = searchParams.get('error');
  const safeNext = sanitizeRedirectPath(searchParams.get('next'));

  if (oauthError || !code) {
    return NextResponse.redirect(new URL('/login?error=oauth_failed', request.url));
  }

  const supabase = await createClient();
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError) {
    return NextResponse.redirect(new URL('/login?error=auth_callback_failed', request.url));
  }

  if (safeNext.startsWith('/invite/')) {
    return NextResponse.redirect(new URL(safeNext, request.url));
  }

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.redirect(new URL('/login?error=auth_callback_failed', request.url));
  }

  const { data: membership } = await supabase
    .from('household_members')
    .select('household_id')
    .eq('user_id', user.id)
    .maybeSingle();

  if (!membership) {
    return NextResponse.redirect(new URL('/onboarding/create-household', request.url));
  }

  return NextResponse.redirect(new URL(safeNext, request.url));
}
