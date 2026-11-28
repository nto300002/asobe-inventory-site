import { appSessionPath, safeRelativeReturnPath } from "@/app/chatgpt-auth";
import { clearSessionCookie, endSession, isSecureRequest } from "@/lib/idle-session";

export const dynamic = "force-dynamic";

async function handleLogout(request: Request, returnTo: string) {
  await endSession();
  const secure = isSecureRequest(request);
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(appSessionPath(returnTo), request.url).toString(),
      "Set-Cookie": clearSessionCookie(secure),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function GET(request: Request) {
  const returnTo = safeRelativeReturnPath(new URL(request.url).searchParams.get("return_to") ?? "/");
  return handleLogout(request, returnTo);
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) {
    return new Response("Invalid origin", { status: 403 });
  }
  const returnTo = safeRelativeReturnPath(new URL(request.url).searchParams.get("return_to") ?? "/");
  return handleLogout(request, returnTo);
}
