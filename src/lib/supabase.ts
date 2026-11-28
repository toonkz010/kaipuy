import { createClient } from '@supabase/supabase-js';

// ใช้เฉพาะ Publishable Key ฝั่ง Frontend เท่านั้น (ห้ามใส่ Secret Key หรือ Service Role Key เด็ดขาด)
const supabaseUrl =
  import.meta.env.VITE_SUPABASE_URL || 'https://dgqugxsrnujidmbwywvh.supabase.co';

const supabasePublishableKey =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  'sb_publishable_DQVycJQdwWSpLO2N3IVIZQ_Ob5tVzyq';

export const supabase = createClient(supabaseUrl, supabasePublishableKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'fertilizer-credit-auth',
  },
});
