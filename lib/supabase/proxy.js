import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

const PUBLIC_PATHS = new Set(["/welcome", "/login", "/auth/callback", "/privacy", "/terms"]);

export async function updateSession(request) {
  let response = NextResponse.next({ request });
  const { pathname } = request.nextUrl;
  const isApiRequest = pathname.startsWith("/api/");
  const isPublicPath = PUBLIC_PATHS.has(pathname);
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    if (isPublicPath) return response;
    if (isApiRequest) {
      return NextResponse.json(
        { error: "Authentication is not configured on this server." },
        { status: 503 }
      );
    }

    return NextResponse.redirect(new URL("/login?setup=required", request.url));
  }

  const supabase = createServerClient(supabaseUrl, supabaseKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value)
        );
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options)
        );
      },
    },
  });

  const { data, error } = await supabase.auth.getClaims();
  const isAuthenticated = !error && Boolean(data?.claims?.sub);

  if (!isAuthenticated && !isPublicPath) {
    if (isApiRequest) {
      return NextResponse.json(
        { error: "Please sign in to continue." },
        { status: 401 }
      );
    }

    if (pathname === "/") {
      return NextResponse.rewrite(new URL("/welcome", request.url));
    }

    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  if (isAuthenticated && pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}