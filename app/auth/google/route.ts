import { safeRelativeReturnPath } from "@/app/chatgpt-auth";
import { beginGoogleLogin, oidcStateCookie, readOidcConfig } from "@/lib/google-oidc";
import { isSecureRequest } from "@/lib/idle-session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const config = readOidcConfig();
  if (!config) {
    return Response.json(
      { error: "Google OIDC の設定（GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET）が未完了です" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  const url = new URL(request.url);
  const returnTo = safeRelativeReturnPath(url.searchParams.get("return_to") ?? "/");
  const { state, authorizeUrl } = await beginGoogleLogin(request.url, returnTo, config);
  const secure = isSecureRequest(request);

  return new Response(null, {
    status: 302,
    headers: {
      Location: authorizeUrl,
      "Set-Cookie": oidcStateCookie(state, secure),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
