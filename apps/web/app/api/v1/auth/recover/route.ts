import { handleSupabaseRecovery } from '../../../../../lib/supabase-auth-handlers';

export async function POST(request: Request) {
  return handleSupabaseRecovery(request);
}
