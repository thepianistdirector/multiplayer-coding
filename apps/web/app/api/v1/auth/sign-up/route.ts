import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSupabaseSignUp } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  return handleSupabaseSignUp(request, await getApp(), saveApp);
}
