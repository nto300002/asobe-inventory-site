export async function staffAccessResponse(operation) {
  try { return await operation(); }
  catch (error) {
    console.error('Staff authorization failed', error);
    return Response.json({ error: '認証情報を確認できませんでした。時間をおいて再試行してください' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
  }
}
