import { currentStaff } from '@/lib/staff-auth';
import { appSessionPath } from '@/app/chatgpt-auth';
import { redirect } from 'next/navigation';
import StaffManager from './staff-manager';

export const dynamic = 'force-dynamic';

export default async function StaffPage() {
  const access = await currentStaff('staff', 'GET');
  if (access.response?.status === 401) redirect(appSessionPath('/staff'));
  if (access.response) return <main className="access-page"><div className="access-card"><h1>職員台帳</h1><p>管理権限が必要です。</p><a href="/">在庫一覧へ戻る</a></div></main>;
  return <StaffManager currentUserId={access.staff!.userId} />;
}
