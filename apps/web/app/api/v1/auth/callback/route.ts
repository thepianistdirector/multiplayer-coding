import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSupabaseCallback } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  return handleSupabaseCallback(request, await getApp(), saveApp);
}
