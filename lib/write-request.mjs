export function validateWriteRequest(request) {
  const origin = request.headers.get('Origin');
  if (origin !== new URL(request.url).origin) {
    return Response.json({ error: 'この送信元からの変更は許可されていません' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  }
  const contentType = request.headers.get('Content-Type') ?? '';
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?\s*$/i.test(contentType)) {
    return Response.json({ error: 'JSON形式で送信してください' }, { status: 415, headers: { 'Cache-Control': 'no-store' } });
  }
  return null;
}
