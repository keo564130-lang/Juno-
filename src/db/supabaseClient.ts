import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || '';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

// Detect if we have valid Supabase keys configured
export const isMockMode = !supabaseUrl || !supabaseAnonKey || supabaseUrl.includes('your-project-id');

if (isMockMode) {
  console.warn(
    '[Supabase] Running in local Mock Mode because Supabase URL or Anon Key is not configured. ' +
    'Local IndexedDB (Dexie) will be used for all operations.'
  );
}

// Initialize Supabase client if not in mock mode
export const supabase = !isMockMode
  ? createClient(supabaseUrl, supabaseAnonKey)
  : null;

// Auth Types
export interface UserSession {
  id: string;
  username: string;
  email?: string;
  isOnline: boolean;
}

// Get current active session from localStorage (works offline & online)
export function getLocalSession(): UserSession | null {
  const sessionData = localStorage.getItem('antigravity_session');
  if (sessionData) {
    try {
      return JSON.parse(sessionData);
    } catch (e) {
      return null;
    }
  }
  return null;
}

// Save active session locally
export function saveLocalSession(session: UserSession): void {
  localStorage.setItem('antigravity_session', JSON.stringify(session));
}

// Clear session (Logout)
export function clearLocalSession(): void {
  localStorage.removeItem('antigravity_session');
}
