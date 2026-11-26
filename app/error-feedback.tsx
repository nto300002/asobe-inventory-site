"use client";

import { AlertTriangle, RefreshCw, X } from "lucide-react";
import { useEffect, useRef } from "react";

type ApiError = { error?: string };

/** Keep network, timeout, malformed-response, and API failures distinct for every write flow. */
export async function requestJson<T>(url: string, options: RequestInit, operation: string): Promise<T> {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    let result: unknown;
    try { result = await response.json(); }
    catch { throw new Error(`${operation}中にサーバーから正しい応答を受け取れませんでした。画面を更新し、状態を確認してから再試行してください。`); }
    if (!response.ok) {
      const message = (result as ApiError | null)?.error;
      if (typeof message === "string" && message.trim()) throw new Error(message);
      if (response.status === 404) throw new Error(`${operation}の対象が見つかりません。別の画面で変更された可能性があります。画面を更新してください。`);
      if (response.status === 429) throw new Error("操作が短時間に集中しています。少し待ってから再試行してください。");
      if (response.status >= 500) throw new Error(`${operation}中にサーバーで問題が発生しました。時間をおいて再試行してください。`);
      throw new Error(`${operation}を完了できませんでした（HTTP ${response.status}）。入力内容を確認し、再試行してください。`);
    }
    return result as T;
  } catch (cause) {
    if (controller.signal.aborted) throw new Error(`${operation}の通信が20秒以内に完了しませんでした。操作が完了している可能性があるため、画面を更新して結果を確認してから再試行してください。`);
    if (cause instanceof TypeError) throw new Error("サーバーに接続できません。インターネット接続を確認し、少し待ってから再試行してください。保存・削除の結果が不明な場合は、先に画面を更新して確認してください。");
    throw cause;
  } finally { window.clearTimeout(timeout); }
}

export function messageFrom(cause: unknown, fallback: string) {
  return cause instanceof Error && cause.message ? cause.message : fallback;
}

export function ErrorFeedback({ title, message, onRetry, onDismiss }: {
  title: string; message: string; onRetry?: () => void; onDismiss?: () => void;
}) {
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => { alertRef.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [message]);
  return <div ref={alertRef} className="error-feedback" role="alert" aria-live="assertive">
    <span className="error-feedback-icon"><AlertTriangle size={22} /></span>
    <div className="error-feedback-body"><strong>{title}</strong><p>{message}</p></div>
    <div className="error-feedback-actions">
      {onRetry && <button type="button" onClick={onRetry}><RefreshCw size={15} /> 再読み込み</button>}
      {onDismiss && <button type="button" className="error-feedback-close" onClick={onDismiss} aria-label="エラーを閉じる"><X size={18} /></button>}
    </div>
  </div>;
}
