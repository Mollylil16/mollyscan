import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

/**
 * Proxy (ex-middleware, Next 16) :
 *  - rafraîchit la session Supabase de l'organisateur (cookies) ;
 *  - redirige vers /connexion les pages organisateur si personne n'est connecté.
 * N'intervient pas sur /api (chaque route contrôle ses droits elle-même), ni sur les fichiers statiques.
 * Les pages publiques (/, /scan, /t, /print, /inscription, /connexion) ne sont jamais bloquées.
 */

const PROTECTED = [/^\/tableau-de-bord(\/|$)/, /^\/evenements(\/|$)/];

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
        Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // getClaims() vérifie le JWT (et rafraîchit la session si besoin). Ne rien intercaler avant.
  const { data } = await supabase.auth.getClaims();
  const signedIn = !!data?.claims?.sub;

  const { pathname, search } = request.nextUrl;
  if (!signedIn && PROTECTED.some((re) => re.test(pathname))) {
    const url = request.nextUrl.clone();
    url.pathname = "/connexion";
    url.search = "";
    url.searchParams.set("next", `${pathname}${search}`);
    const redirect = NextResponse.redirect(url);
    // conserver d'éventuels cookies de session mis à jour (ex. purge d'un jeton expiré)
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  }

  return response;
}

export const config = {
  matcher: [
    // tout sauf /api, les ressources Next et les fichiers statiques
    "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|txt|xml|webmanifest)$).*)",
  ],
};
