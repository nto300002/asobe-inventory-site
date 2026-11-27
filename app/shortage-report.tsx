"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarDays, Check, Download, Package, Save } from "lucide-react";
import { businessTypeLabel, businessTypes, categories, type BusinessType, type Category } from "./inventory-catalog";
import { ErrorFeedback, messageFrom, requestJson } from "./error-feedback";

type Item = { id: number; name: string; businessType: BusinessType; category: Category | ""; supplier: string; required: number; current: number; purchaseOverride: number | null; unit: string };
type Entry = { itemId: number; supplier: string; applicationDate: string };
type Draft = { supplier: string; applicationDate: string };
const collator = new Intl.Collator("ja-JP", { numeric: true });
const purchaseFor = (item: Item) => item.purchaseOverride ?? Math.max(item.required - item.current, 0);

function today() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export default function ShortageReport({ canEdit, date, items, businessFilter, onBusinessChange, inventoryLoading, inventoryError, onInventoryRetry, onDateChange }: {
  canEdit: boolean; date: string; items: Item[]; businessFilter: BusinessType; onBusinessChange: (type: BusinessType) => void; inventoryLoading: boolean; inventoryError: string; onInventoryRetry: () => void; onDateChange: (date: string) => void;
}) {
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [dirtyBusinesses, setDirtyBusinesses] = useState<Set<BusinessType>>(() => new Set());
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [bulkDate, setBulkDate] = useState(today);
  const [bulkSupplier, setBulkSupplier] = useState("");
  const [bulkSupplierUnset, setBulkSupplierUnset] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<Category | "all" | "uncategorized">("all");
  const [reportType, setReportType] = useState<"shortage" | "inventory">("shortage");
  const requestId = useRef(0);
  const businessItems = items.filter(item => item.businessType === businessFilter);
  const visibleCategories = categories.filter(category => businessItems.some(item => item.category === category));
  const hasUncategorized = businessItems.some(item => !item.category);
  const activeCategoryFilter = categoryFilter === "uncategorized"
    ? hasUncategorized ? categoryFilter : "all"
    : categoryFilter === "all" || visibleCategories.includes(categoryFilter) ? categoryFilter : "all";
  const shortages = useMemo(() => items.filter(item => item.businessType === businessFilter && purchaseFor(item) > 0).sort((a, b) => collator.compare(a.name, b.name)), [items, businessFilter]);
  const filteredShortages = useMemo(() => activeCategoryFilter === "all" ? shortages : shortages.filter(item => activeCategoryFilter === "uncategorized" ? !item.category : item.category === activeCategoryFilter), [shortages, activeCategoryFilter]);
  const inventoryRows = useMemo(() => items.filter(item => item.businessType === businessFilter).sort((a, b) => collator.compare(a.name, b.name)), [items, businessFilter]);
  const filteredInventory = useMemo(() => activeCategoryFilter === "all" ? inventoryRows : inventoryRows.filter(item => activeCategoryFilter === "uncategorized" ? !item.category : item.category === activeCategoryFilter), [inventoryRows, activeCategoryFilter]);
  const categoryLabel = activeCategoryFilter === "all" ? "すべて" : activeCategoryFilter === "uncategorized" ? "未分類" : activeCategoryFilter;
  const suppliers = useMemo(() => [...new Set(items.filter(item => item.businessType === businessFilter).map(item => item.supplier).filter(Boolean))].sort(), [items, businessFilter]);

  const load = useCallback(async (inventoryDate: string) => {
    const id = ++requestId.current;
    setLoading(true); setError(""); setNotice(""); setDirtyBusinesses(new Set());
    try {
      const result = await requestJson<{ entries: Entry[] }>(`/api/shortage-requests?date=${encodeURIComponent(inventoryDate)}`, { cache: "no-store" }, "発注情報の読み込み");
      if (!Array.isArray(result?.entries)) throw new Error("発注情報の形式が正しくありません。画面を更新して再試行してください。");
      if (id === requestId.current) { setDrafts(Object.fromEntries(result.entries.map(row => [row.itemId, { supplier: row.supplier, applicationDate: row.applicationDate }]))); setLoadFailed(false); }
    } catch (cause) { if (id === requestId.current) { setDrafts({}); setLoadFailed(true); setError(messageFrom(cause, "発注情報を読み込めませんでした。再読み込みしてください。")); } }
    finally { if (id === requestId.current) setLoading(false); }
  }, []);
  useEffect(() => { void load(date); }, [date, load]);

  const draftFor = (item: Item) => drafts[item.id] ?? { supplier: item.supplier, applicationDate: "" };
  const setField = (item: Item, key: keyof Draft, value: string) => {
    setDrafts(previous => ({ ...previous, [item.id]: { ...(previous[item.id] ?? { supplier: item.supplier, applicationDate: "" }), [key]: value } }));
    setDirtyBusinesses(previous => new Set(previous).add(businessFilter)); setNotice("");
  };
  const applyDate = () => {
    if (!bulkDate) { setError("申請日をまとめて設定するには、日付を選択してください。"); return; }
    setDrafts(previous => ({ ...previous, ...Object.fromEntries(filteredShortages.map(item => [item.id, { ...(previous[item.id] ?? { supplier: item.supplier, applicationDate: "" }), applicationDate: bulkDate }])) }));
    setDirtyBusinesses(previous => new Set(previous).add(businessFilter)); setNotice("");
  };
  const applySupplier = () => {
    const supplier = bulkSupplierUnset ? "未設定" : bulkSupplier.trim();
    if (!supplier) { setError("発注先をまとめて設定するには、発注先を入力するか「発注先未設定」を選択してください。"); return; }
    setDrafts(previous => ({ ...previous, ...Object.fromEntries(filteredShortages.map(item => [item.id, { ...(previous[item.id] ?? { supplier: item.supplier, applicationDate: "" }), supplier }])) }));
    setDirtyBusinesses(previous => new Set(previous).add(businessFilter)); setError(""); setNotice("");
  };
  const persist = async () => {
    const entries = shortages.map(item => ({ itemId: item.id, supplier: draftFor(item).supplier.trim(), applicationDate: draftFor(item).applicationDate }));
    await requestJson<{ ok: boolean }>("/api/shortage-requests", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date, entries }) }, "発注情報の保存");
    setDirtyBusinesses(previous => { const next = new Set(previous); next.delete(businessFilter); return next; });
    return entries;
  };
  const save = async () => {
    setSaving(true); setError(""); setNotice("");
    try { await persist(); setNotice("発注先と申請日を保存しました。"); }
    catch (cause) { setError(messageFrom(cause, "発注情報を保存できませんでした。入力を確認して再試行してください。")); }
    finally { setSaving(false); }
  };
  const exportPdf = async () => {
    if (!filteredShortages.length) return;
    const incomplete = filteredShortages.filter(item => !draftFor(item).supplier.trim() || !draftFor(item).applicationDate);
    if (incomplete.length) { const examples = incomplete.slice(0, 3).map(item => `「${item.name}」の${[!draftFor(item).supplier.trim() ? "発注先" : "", !draftFor(item).applicationDate ? "申請日" : ""].filter(Boolean).join("・")}`).join("、"); setError(`${incomplete.length}品目に未入力があります。${examples}${incomplete.length > 3 ? " ほか" : ""}を入力してからPDF化してください。`); return; }
    setExporting(true); setError(""); setNotice("");
    try {
      if (canEdit) await persist();
      const { downloadShortagePdf } = await import("./shortage-pdf");
      await downloadShortagePdf(date, filteredShortages.map(item => ({ name: item.name, category: item.category, supplier: draftFor(item).supplier.trim(), required: item.required, current: item.current, purchase: purchaseFor(item), unit: item.unit, applicationDate: draftFor(item).applicationDate })), businessTypeLabel(businessFilter), categoryLabel);
      setNotice("PDFをダウンロードしました。");
    } catch (cause) { setError(messageFrom(cause, "PDFを出力できませんでした。入力内容を保存したうえで、ブラウザを更新して再試行してください。")); }
    finally { setExporting(false); }
  };

  const exportInventoryPdf = async () => {
    if (!filteredInventory.length) return;
    setExporting(true); setError(""); setNotice("");
    try {
      const { downloadInventoryPdf } = await import("./inventory-pdf");
      await downloadInventoryPdf(date, filteredInventory.map(item => ({ name: item.name, category: item.category, supplier: item.supplier, required: item.required, current: item.current, purchase: purchaseFor(item), unit: item.unit })), businessTypeLabel(businessFilter), categoryLabel);
      setNotice("現在の在庫のPDFをダウンロードしました。");
    } catch (cause) { setError(messageFrom(cause, "現在の在庫のPDFを出力できませんでした。ブラウザを更新して再試行してください。")); }
    finally { setExporting(false); }
  };

  const busy = inventoryLoading || !!inventoryError || saving || exporting || (reportType === "shortage" && (loading || loadFailed));
  return <>
    <div className="page-heading report-heading"><div><span className="eyebrow">INVENTORY REPORT</span><h1>PDF化</h1><p>在庫不足品と現在の在庫を切り替えて確認・PDF化できます。</p></div><span className="report-count">{reportType === "shortage" ? <AlertTriangle size={18} /> : <Package size={18} />}{reportType === "shortage" ? `${filteredShortages.length}品目が不足` : `${filteredInventory.length}品目を表示`}</span></div>
    <div className="date-bar report-date-bar"><div className="date-heading"><CalendarDays size={19} /><span>在庫基準日</span></div><div className="report-date-control"><input type="date" aria-label="在庫基準日" value={date} onChange={event => { if (event.target.value) onDateChange(event.target.value); }} /><button className="secondary-button" onClick={() => onDateChange(today())}>今日</button></div></div>
    <div className="report-type-tabs" role="group" aria-label="PDF化する内容"><button type="button" aria-pressed={reportType === "shortage"} className={reportType === "shortage" ? "active" : ""} onClick={() => { setReportType("shortage"); setError(""); setNotice(""); }}>在庫不足品</button><button type="button" aria-pressed={reportType === "inventory"} className={reportType === "inventory" ? "active" : ""} onClick={() => { setReportType("inventory"); setError(""); setNotice(""); }}>現在の在庫</button></div>
    {inventoryError && <ErrorFeedback title="在庫データを読み込めません" message={inventoryError} onRetry={onInventoryRetry} />}
    {error && <ErrorFeedback title={reportType === "shortage" && loadFailed ? "発注情報を読み込めません" : "PDFの処理に失敗しました"} message={error} onRetry={reportType === "shortage" && loadFailed ? () => void load(date) : undefined} onDismiss={reportType === "shortage" && loadFailed ? undefined : () => setError("")} />}
    {notice && <div className="message success" role="status"><Check size={18} /> {notice}</div>}
    <section className="inventory-panel report-panel">
      <div className="panel-heading"><div><h2>{reportType === "shortage" ? "在庫不足の品目" : "現在の在庫"}</h2><p>{reportType === "shortage" ? "選択した日付の在庫と、編集した要購入数を表示します。" : "選択した日付時点の登録品目と在庫数を表示します。"}</p></div><label className="business-select">業務種別<select aria-label="PDF対象の業務種別" value={businessFilter} onChange={event => { onBusinessChange(event.target.value as BusinessType); setError(""); }}>{businessTypes.map(type => <option key={type} value={type}>{businessTypeLabel(type)}</option>)}</select></label></div>
      <div className="category-tabs" role="group" aria-label="PDFにするカテゴリで絞り込む"><button className={activeCategoryFilter === "all" ? "active" : ""} onClick={() => setCategoryFilter("all")}>すべて</button>{visibleCategories.map(category => <button key={category} className={activeCategoryFilter === category ? "active" : ""} onClick={() => setCategoryFilter(category)}>{category}</button>)}{hasUncategorized && <button className={activeCategoryFilter === "uncategorized" ? "active" : ""} onClick={() => setCategoryFilter("uncategorized")}>未分類</button>}</div>
      {reportType === "inventory" ? inventoryLoading ? <div className="empty-state">在庫を読み込んでいます…</div> : inventoryError ? <div className="empty-state"><h3>現在の在庫を表示できません</h3><p>上のエラー内容を確認して再読み込みしてください。</p></div> : filteredInventory.length === 0 ? <div className="empty-state"><span className="empty-icon"><Package size={30} /></span><h3>該当する在庫品目はありません</h3><p>在庫基準日や絞り込み条件を変更してください。</p></div> : <><div className="report-table-wrap"><table className="report-table inventory-report-table"><thead><tr><th>品名・カテゴリ</th><th className="number-cell">必要在庫</th><th className="number-cell">現在庫</th><th className="number-cell">要購入</th><th>発注先</th></tr></thead><tbody>{filteredInventory.map(item => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.category || "未分類"}</small></td><td className="number-cell">{item.required.toLocaleString()} {item.unit}</td><td className="number-cell">{item.current.toLocaleString()} {item.unit}</td><td className="number-cell">{purchaseFor(item).toLocaleString()} {item.unit}</td><td>{item.supplier || "—"}</td></tr>)}</tbody></table></div><div className="report-actions"><span>{filteredInventory.length}品目をPDFに出力します</span><div><button className="primary-button" onClick={() => void exportInventoryPdf()} disabled={busy}><Download size={17} /> {exporting ? "PDF作成中…" : "現在の在庫をPDF化"}</button></div></div></> : loading || inventoryLoading ? <div className="empty-state">発注情報を読み込んでいます…</div> : loadFailed || inventoryError ? <div className="empty-state"><h3>不足品目を表示できません</h3><p>発注情報または在庫データを再読み込みしてください。</p>{loadFailed && <button className="secondary-button" onClick={() => void load(date)}>発注情報を再読み込み</button>}</div> : filteredShortages.length === 0 ? <div className="empty-state"><span className="empty-icon"><Check size={30} /></span><h3>{shortages.length === 0 ? "在庫不足の品目はありません" : "このカテゴリに在庫不足の品目はありません"}</h3><p>{shortages.length === 0 ? "在庫基準日を変更すると、その日の不足品目を確認できます。" : "別のカテゴリを選ぶと、不足品目を確認できます。"}</p></div> : <>
        {canEdit && <div className="report-toolbar">
          <div className="report-bulk-group"><label htmlFor="report-bulk-date">申請日をまとめて設定</label><input id="report-bulk-date" type="date" value={bulkDate} onChange={event => setBulkDate(event.target.value)} /><button className="secondary-button" onClick={applyDate} disabled={busy}>表示中に適用</button></div>
          <div className="report-bulk-group report-bulk-supplier"><label htmlFor="report-bulk-supplier">発注先をまとめて設定</label><input id="report-bulk-supplier" type="text" list="report-suppliers" value={bulkSupplier} onChange={event => setBulkSupplier(event.target.value)} maxLength={100} placeholder="発注先を入力" disabled={bulkSupplierUnset} /><label className="report-unset-check"><input type="checkbox" checked={bulkSupplierUnset} onChange={event => setBulkSupplierUnset(event.target.checked)} /> 発注先未設定</label><button className="secondary-button" onClick={applySupplier} disabled={busy || (!bulkSupplierUnset && !bulkSupplier.trim())}>表示中に適用</button></div>
        </div>}
        <div className="report-table-wrap"><table className="report-table"><thead><tr><th>品名・カテゴリ</th><th className="number-cell">必要在庫</th><th className="number-cell">現在庫</th><th className="number-cell">要購入</th><th>発注先</th><th>申請日</th></tr></thead><tbody>{filteredShortages.map(item => <tr key={item.id}><td><strong>{item.name}</strong><small>{item.category || "未分類"}</small></td><td className="number-cell">{item.required.toLocaleString()} {item.unit}</td><td className="number-cell low-number">{item.current.toLocaleString()} {item.unit}</td><td className="number-cell purchase-number"><strong>{purchaseFor(item).toLocaleString()} {item.unit}</strong></td><td>{canEdit ? <input type="text" list="report-suppliers" aria-label={`${item.name}の発注先`} value={draftFor(item).supplier} onChange={event => setField(item, "supplier", event.target.value)} maxLength={100} placeholder="発注先を入力" /> : draftFor(item).supplier || '—'}</td><td>{canEdit ? <input type="date" aria-label={`${item.name}の申請日`} value={draftFor(item).applicationDate} onChange={event => setField(item, "applicationDate", event.target.value)} /> : draftFor(item).applicationDate || '—'}</td></tr>)}</tbody></table></div>
        <datalist id="report-suppliers">{suppliers.map(supplier => <option key={supplier} value={supplier} />)}</datalist>
        <div className="report-actions"><span>{canEdit ? dirtyBusinesses.has(businessFilter) ? "未保存の変更があります" : "入力内容はDBに保存できます" : '閲覧専用'}</span><div>{canEdit && <button className="secondary-button" onClick={() => void save()} disabled={busy}><Save size={17} /> {saving ? "保存中…" : "入力内容を保存"}</button>}<button className="primary-button" onClick={() => void exportPdf()} disabled={busy}><Download size={17} /> {exporting ? "PDF作成中…" : "結果をPDF化する"}</button></div></div>
      </>}
    </section>
  </>;
}
