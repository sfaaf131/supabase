import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://ljlvjatwcdsngkdhxdhv.supabase.co'
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_A3VWNhbAAtkNFzFpTwGaqA_k1VLlAVB'

export const supabase = createClient(url, key)
