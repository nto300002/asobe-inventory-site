'use client';

import { useCallback, useEffect, useState } from 'react';
import TutorialSpotlight from '../tutorial-spotlight';
import StaffPermissionIntro from '../staff-permission-intro';

type Staff = { userId: string; email: string; displayName: string; role: 'viewer' | 'editor' | 'admin'; active: number };
type Audit = { id: number; actorUserId: string; occurredAt: string; action: string; target: string };

export default function StaffManager({ currentUserId }: { currentUserId: string }) {
  const [staff, setStaff] = useState<Staff[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [userId, setUserId] = useState('');
  const [role, setRole] = useState<Staff['role']>('viewer');
  const [message, setMessage] = useState('');
  const [tutorial, setTutorial] = useState(false);
  const [intro, setIntro] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [checksum, setChecksum] = useState<{ filename: string; text: string } | null>(null);
  const closeTutorial = useCallback(() => { sessionStorage.removeItem('staff-permission-tutorial'); setTutorial(false); }, []);
  const load = useCallback(async () => {
    const [staffResponse, auditResponse] = await Promise.all([fetch('/api/staff', { cache: 'no-store' }), fetch('/api/audit', { cache: 'no-store' })]);
    if (!staffResponse.ok || !auditResponse.ok) throw new Error('台帳を読み込めませんでした');
    setStaff(((await staffResponse.json()) as { staff: Staff[] }).staff);
    setAudit(((await auditResponse.json()) as { entries: Audit[] }).entries);
    setLoaded(true);
  }, []);
  useEffect(() => { void load().catch(error => setMessage(String(error))); }, [load]);
  useEffect(() => { if (sessionStorage.getItem('staff-permission-tutorial') === '1') setTutorial(true); }, []);
  const update = async (row: Pick<Staff, 'userId' | 'role'> & { active: boolean }) => {
    setMessage('');
    try {
      const response = await fetch('/api/staff', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(row) });
      const result = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(result.error || '保存に失敗しました');
      await load();
      setMessage('職員台帳を更新しました');
    } catch (error) { setMessage(error instanceof Error ? error.message : '保存に失敗しました'); }
  };
  const editable = staff.find(row => row.userId !== currentUserId);
  const download = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };
  const exportAll = async () => {
    setMessage(''); setChecksum(null); setExporting(true);
    try {
      const response = await fetch('/api/export', { cache: 'no-store' });
      if (!response.ok) {
        const detail = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(detail?.error || `全件データを取得できませんでした（${response.status}）`);
      }
      const filename = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1] || 'asobe-inventory.zip';
      const bytes = await response.arrayBuffer();
      const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), byte => byte.toString(16).padStart(2, '0')).join('');
      if (hash !== response.headers.get('X-Export-SHA256')) throw new Error('ZIP の照合値が一致しません');
      download(new Blob([bytes], { type: 'application/zip' }), filename);
      setChecksum({ filename: filename.replace(/\.zip$/, '.sha256'), text: `${hash}  ${filename}\n` });
      setMessage('全件データとテーブル構造をダウンロードしました。続けて照合用ファイルも保存してください。');
    } catch (error) { setMessage(error instanceof Error ? error.message : '取得に失敗しました'); }
    finally { setExporting(false); }
  };
  return <main className="access-page staff-page"><div className="staff-page-nav"><a className="staff-back-link" href="/" aria-label="在庫一覧へ戻る"><span aria-hidden="true">←</span> 在庫一覧へ戻る</a></div><div className="access-card staff-admin"><div className="staff-page-header"><button type="button" className="tutorial-start" onClick={() => setIntro(true)}>利用者の登録と権限変更について</button></div><h1>職員台帳</h1><p>職員は一度サインインして表示されたサイト利用者IDを管理者に伝えてください。権限変更は次のAPI要求から有効です。</p>
    {message && <p role="status">{message}</p>}
    <section aria-labelledby="export-heading"><h2 id="export-heading">全件データのダウンロード</h2><p>在庫品目・日別在庫・不足申請の全レコードと、認証・監査テーブルを含む全テーブルの構造・件数を ZIP に保存します。認証・監査テーブルの値は含みません。</p><button type="button" disabled={exporting} onClick={() => void exportAll()}>{exporting ? '作成中…' : '全レコードとテーブル構造をダウンロード'}</button>{checksum && <button type="button" onClick={() => download(new Blob([checksum.text], { type: 'text/plain' }), checksum.filename)}>照合用 SHA-256 を保存</button>}</section>
    <form onSubmit={event => { event.preventDefault(); if (userId.trim()) void update({ userId: userId.trim(), role, active: true }).then(() => setUserId('')); }}>
      <label>サイト利用者ID <input data-tutorial="staff-registration" value={userId} onFocus={() => { if (tutorial && !editable) closeTutorial(); }} onChange={event => setUserId(event.target.value)} required maxLength={200} /></label>
      <label>権限 <select value={role} onChange={event => setRole(event.target.value as Staff['role'])}><option value="viewer">閲覧</option><option value="editor">編集</option><option value="admin">管理</option></select></label>
      <button type="submit">職員を登録</button>
    </form>
    <h2>登録済み職員</h2><div className="staff-list">{staff.map(row => <div className="staff-row" key={row.userId}><div><strong>{row.displayName || row.email || row.userId}</strong><small>{row.userId}</small></div><select data-tutorial={row.userId === editable?.userId ? 'staff-role' : undefined} aria-label={`${row.userId}の権限`} value={row.role} disabled={row.userId === currentUserId} onChange={event => { if (tutorial) closeTutorial(); void update({ userId: row.userId, role: event.target.value as Staff['role'], active: !!row.active }); }}><option value="viewer">閲覧</option><option value="editor">編集</option><option value="admin">管理</option></select><button disabled={row.userId === currentUserId} onClick={() => void update({ userId: row.userId, role: row.role, active: !row.active })}>{row.active ? '停止' : '再開'}</button></div>)}</div>
    <h2>操作記録</h2><div className="staff-audit">{audit.map(entry => <div key={entry.id}><time>{entry.occurredAt}</time>　{entry.actorUserId}　{entry.action}　{entry.target}</div>)}</div>
  </div>{tutorial && loaded && <TutorialSpotlight target={editable ? "[data-tutorial='staff-role']" : "[data-tutorial='staff-registration']"} instruction={editable ? `${editable.displayName || editable.email || editable.userId}さんの権限欄です。ここを押して新しい権限を選ぶと、変更がすぐに保存されます。別の職員を変更する場合は×で終了してください。` : '職員のサイト利用者IDをここに入力し、権限を選んで登録してください。'} onClose={closeTutorial} />}{intro && <StaffPermissionIntro onClose={() => setIntro(false)} onNext={() => { setIntro(false); sessionStorage.setItem('staff-permission-tutorial', '1'); setTutorial(true); }} />}</main>;
}
