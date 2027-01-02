import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll(); },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        },
      },
    }
  );
  const { data: { user } } = await supabase.auth.getUser();
  const path = request.nextUrl.pathname;
  const publicPath = path === "/" || path.startsWith("/login") || path.startsWith("/auth") || path.startsWith("/api/telemetry") || path.startsWith("/api/app/access") || path.startsWith("/api/app/checkout") || path.startsWith("/api/app/ai-assistant") || path.startsWith("/api/app-releases/upload") || path.startsWith("/api/webhooks/release-sync") || path.startsWith("/api/mp/webhook") || path.startsWith("/terms") || path.startsWith("/privacy") || path.startsWith("/disclaimer") || path.startsWith("/arrepentimiento") || path.startsWith("/download") || path.startsWith("/api/download/apk") || path.startsWith("/pago-retorno") || path.startsWith("/mp-retorno") || path.startsWith("/api/mp/oauth/callback") || path.startsWith("/reservar") || path.startsWith("/api/booking") || path.startsWith("/api/mp/checkout") || path.startsWith("/api/mp/cancel-subscription");
  if (!user && !publicPath) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }
  if (user && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    return NextResponse.redirect(url);
  }

  // AppCommand Center es privado: solo developer/propietario.
  const ownerArea = path.startsWith("/dashboard") || path.startsWith("/command-center");
  if (user && ownerArea) {
    try {
      const { data: prof } = await supabase.from("panel_profiles").select("role").eq("id", user.id).maybeSingle();
      if (prof?.role !== "developer") {
        const url = request.nextUrl.clone();
        url.pathname = "/login?error=owner_only";
        return NextResponse.redirect(url);
      }
    } catch {
      const url = request.nextUrl.clone();
      url.pathname = "/login?error=owner_only";
      return NextResponse.redirect(url);
    }
  }

  response.headers.set("x-pathname", path);
  return response;
}

