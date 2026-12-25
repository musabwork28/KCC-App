import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  throw new Error('.env mein VITE_SUPABASE_URL aur VITE_SUPABASE_ANON_KEY set karein.');
}

export const supabase = createClient(url, key);
