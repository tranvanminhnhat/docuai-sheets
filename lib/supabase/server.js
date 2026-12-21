import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { isSupabaseConfigured } from "./config";

export async function createClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Server Components cannot set cookies; the root proxy refreshes sessions.
          }
        },
      },
    }
  );
}

export async function getAuthenticatedUser() {
  if (!isSupabaseConfigured()) {
    return { configured: false, user: null };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();

  return {
    configured: true,
    user: error ? null : data.user,
    supabase,
  };
}