import { getApp, saveApp } from '../../../../../lib/app-instance';
import { handleSupabaseOnboarding } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  return handleSupabaseOnboarding(request, await getApp(), saveApp);
}
