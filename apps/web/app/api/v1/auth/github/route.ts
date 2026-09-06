import { supabaseGitHubAuthorizeResponse } from '../../../../../lib/supabase-auth-handlers';

export async function GET(request: Request) {
  return supabaseGitHubAuthorizeResponse({}, new URL(request.url).searchParams.get('next'));
}
