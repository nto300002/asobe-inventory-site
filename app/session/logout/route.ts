import { appSessionPath, safeRelativeReturnPath } from "@/app/chatgpt-auth";
import { clearSessionCookie, endSession, isSecureRequest } from "@/lib/idle-session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const returnTo = safeRelativeReturnPath(new URL(request.url).searchParams.get("return_to") ?? "/");
  await endSession();
  return new Response(null, {
    status: 303,
    headers: {
      Location: new URL(appSessionPath(returnTo), request.url).toString(),
      "Set-Cookie": clearSessionCookie(isSecureRequest(request)),
      "Cache-Control": "no-store",
    },
  });
}
