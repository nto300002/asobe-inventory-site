import { env } from 'cloudflare:workers';
import { redirect } from 'next/navigation';
import { getChatGPTUser, appSessionPath, chatGPTSignOutPath } from './chatgpt-auth';
import { authorizeStaff } from '@/lib/staff-access.mjs';
import { bootstrapOwner } from '@/lib/staff-auth';
import InventoryClient from './inventory-client';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const user = await getChatGPTUser();
  if (!user) redirect(appSessionPath('/'));
  await bootstrapOwner(user);
  const result = await authorizeStaff(user, env.DB, 'viewer');
  if (result.status !== 200) return <main className="access-page"><div className="access-card"><h1>利用許可が必要です</h1><p>管理者に次のサイト利用者IDを伝え、職員台帳への登録を依頼してください。停止中の場合も管理者にご連絡ください。</p><code>{user.userId}</code><p>{user.displayName}</p><a href={chatGPTSignOutPath('/')} target="_top">ログアウト</a></div></main>;
  return <><div className="staff-session"><span>{user.displayName}（{result.account.role === 'admin' ? '管理者' : result.account.role === 'editor' ? '編集' : '閲覧'}）</span>{result.account.role === 'admin' && <a href="/staff" data-tutorial="staff-link">職員台帳・操作記録</a>}<a href={chatGPTSignOutPath('/')} target="_top">ログアウト</a></div><InventoryClient role={result.account.role} /></>;
}
