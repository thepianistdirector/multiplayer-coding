import { supabaseGitHubAuthorizeResponse } from '../../../../../lib/supabase-auth-handlers';

export async function GET() {
  return supabaseGitHubAuthorizeResponse();
}
