'use client';

import { useEffect } from 'react';
import { createPortal } from 'react-dom';

export default function StaffPermissionIntro({ onClose, onNext }: { onClose: () => void; onNext: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return createPortal(<div className="permission-intro-backdrop" onClick={onClose}>
    <section className="permission-intro" role="dialog" aria-modal="true" aria-labelledby="permission-intro-title" onClick={event => event.stopPropagation()}>
      <button type="button" className="permission-intro-close" aria-label="説明を閉じる" onClick={onClose}>×</button>
      <span className="eyebrow">USER ACCESS</span>
      <h2 id="permission-intro-title">利用者の登録と権限変更について</h2>
      <p>利用者は最初に ChatGPT でサインインし、画面に表示される<strong>サイト利用者ID</strong>を管理者に伝えます。サインインしただけでは在庫は見られません。管理者が職員台帳にIDを登録すると利用できるようになります。</p>
      <ul>
        <li><strong>閲覧：</strong>在庫と発注情報を見ることができます。</li>
        <li><strong>編集：</strong>閲覧に加えて、品目や発注情報を登録・編集できます。</li>
        <li><strong>管理：</strong>編集に加えて、品目の削除、職員の登録・権限変更・停止、操作記録の確認ができます。</li>
      </ul>
      <p>管理権限を引き継ぐときは、引き継ぐ相手を<strong>「管理」</strong>で登録するか、登録済み職員の権限を「管理」に変更します。新しい管理者が利用できることを確認してから、その人に元の管理者の権限を変更してもらいます。自分自身の管理権限は外せません。</p>
      <p className="permission-intro-note">登録済み職員の権限欄で別の権限を選ぶと、その場で保存され、次のAPI操作から反映されます。</p>
      <div className="permission-intro-actions"><button type="button" className="secondary-button" onClick={onClose}>閉じる</button><button type="button" className="primary-button" onClick={onNext}>次へ</button></div>
    </section>
  </div>, document.body);
}
