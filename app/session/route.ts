import { googleSignInPath, safeRelativeReturnPath } from "@/app/chatgpt-auth";
import { readOidcConfig } from "@/lib/google-oidc";
import {
  clearSessionCookie,
  getActiveSession,
  isSecureRequest,
  SESSION_COOKIE,
} from "@/lib/idle-session";
import { cookies } from "next/headers";

export const dynamic = "force-dynamic";

function destination(request: Request): string {
  return safeRelativeReturnPath(new URL(request.url).searchParams.get("return_to") ?? "/");
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

const ERROR_MESSAGES: Record<string, string> = {
  oidc_not_configured: "Google ログインの設定が未完了です。管理者に連絡してください。",
  google_denied: "Google ログインがキャンセルされました。もう一度お試しください。",
  invalid_state: "ログイン状態の検証に失敗しました。もう一度ログインしてください。",
  expired_state: "ログインの有効期限が切れました。もう一度ログインしてください。",
  auth_failed: "Google アカウントの認証に失敗しました。もう一度お試しください。",
};

export async function GET(request: Request) {
  const returnTo = destination(request);
  const active = await getActiveSession();
  if (active) {
    return Response.redirect(new URL(returnTo, request.url), 303);
  }

  const url = new URL(request.url);
  const expired = (await cookies()).has(SESSION_COOKIE) || url.searchParams.has("expired");
  const errorCode = url.searchParams.get("error") ?? "";
  const errorMessage = ERROR_MESSAGES[errorCode] ?? "";
  const oidcReady = readOidcConfig() !== null;

  const heading = expired ? "利用を再開" : "ログイン";
  const explanation = expired
    ? "無操作で60分が経過しました。Google アカウントで再ログインして作業を再開してください。"
    : "Google アカウントでログインして利用を開始してください。";
  const siteTitle = "シルクスクリーン 在庫・備品管理";
  const loginHref = escapeHtml(googleSignInPath(returnTo));

  const html = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${siteTitle}｜${heading}</title><style>
    body{--accent:#574710;font-family:system-ui,sans-serif;background:#f6f4ef;color:#273024;min-height:100vh;display:grid;place-items:center;margin:0;padding:20px;box-sizing:border-box}
    main{background:white;border:1px solid #deded4;border-radius:18px;padding:32px;width:100%;max-width:460px;box-sizing:border-box;box-shadow:0 10px 32px #0001}
    .site-brand{display:flex;align-items:center;gap:14px;padding-bottom:22px;margin-bottom:24px;border-bottom:1px solid #e7e8df}
    .site-logo{width:54px;height:54px;flex:none;border-radius:13px}
    .site-label{display:block;color:var(--accent);font-size:.72rem;font-weight:700;letter-spacing:.12em}
    .site-title{display:block;margin-top:4px;color:var(--accent);font-size:1.1rem;font-weight:800;line-height:1.4}
    h1{font-size:1.5rem;margin:0 0 16px}p{line-height:1.7}
    .error{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:10px;padding:12px 14px;font-size:.9rem;margin:0 0 16px}
    .btn{display:inline-flex;align-items:center;justify-content:center;background:var(--accent);color:white;border:0;border-radius:8px;padding:12px 22px;font:inherit;text-decoration:none;cursor:pointer;min-height:44px;box-sizing:border-box}
    .btn:focus-visible{outline:3px solid #a8c7ae;outline-offset:3px}
    .btn-disabled{opacity:.55;pointer-events:none}
    @media(max-width:480px){main{padding:24px}.site-title{font-size:1rem}}
  </style></head><body><main><div class="site-brand"><img class="site-logo" src="/icon.svg" alt=""><div><span class="site-label">asoBe</span><span class="site-title">${siteTitle}</span></div></div><h1>${heading}</h1><p>${explanation}</p>${errorMessage ? `<p class="error">${escapeHtml(errorMessage)}</p>` : ""}${oidcReady ? `<a class="btn" href="${loginHref}" target="_top">Google アカウントでログイン</a>` : `<p class="error">Google OIDC 環境変数（GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET）が未設定です。</p>`}</main></body></html>`;

  const response = new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
  response.headers.set("Set-Cookie", clearSessionCookie(isSecureRequest(request)));
  return response;
}

export async function POST() {
  return new Response("Use /auth/google for sign-in", {
    status: 405,
    headers: { Allow: "GET", "Cache-Control": "no-store" },
  });
}
