"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowDownUp, ArrowLeft, ArrowRight, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, FileText, History, Package, Plus, Save, Search, Shirt, Trash2, X } from "lucide-react";
import { businessTypeLabel, businessTypes, categories, presets, retiredPresetNames, type BusinessType, type Category, type CatalogItem } from "./inventory-catalog";
import ShortageReport from "./shortage-report";
import { ErrorFeedback, messageFrom, requestJson } from "./error-feedback";
import TutorialSpotlight from './tutorial-spotlight';
import StaffPermissionIntro from './staff-permission-intro';

type Item = { id: number; name: string; businessType: BusinessType; category: Category | ""; supplier: string; required: number; current: number; purchaseOverride: number | null; amount: number | null; unit: string; notes: string; updatedOn: string };
type Payload = { items: Item[]; names: CatalogItem[]; recordedDates: string[] };
type Form = { name: string; businessType: BusinessType | ""; category: Category | ""; supplier: string; required: string; current: string; amount: string; unit: string; notes: string };
type EditDraft = { name: string; businessType: BusinessType; category: Category | ""; supplier: string; required: string; current: string; purchase: string; purchaseTouched: boolean; amount: string; notes: string };
type SortKey = "name" | "registered" | "stock";
const blank: Form = { name: "", businessType: "", category: "", supplier: "", required: "0", current: "0", amount: "", unit: "個", notes: "" };
const purchaseFor = (item: Item) => item.purchaseOverride ?? Math.max(item.required - item.current, 0);
const toEditDraft = (item: Item): EditDraft => ({ name: item.name, businessType: item.businessType, category: item.category, supplier: item.supplier, required: String(item.required), current: String(item.current), purchase: String(purchaseFor(item)), purchaseTouched: false, amount: item.amount === null ? "" : String(item.amount), notes: item.notes });
const collator = new Intl.Collator("ja-JP", { numeric: true, sensitivity: "base" });
const readingFor = (name: string) => presets.find(item => item.name === name)?.reading ?? name;
const byReading = (a: { name: string }, b: { name: string }) => collator.compare(readingFor(a.name), readingFor(b.name)) || collator.compare(a.name, b.name);
const sortItems = (items: Item[], key: SortKey, reversed: boolean) => [...items].sort((a, b) => {
  const difference = key === "registered" ? b.id - a.id : key === "stock" ? a.current - b.current : byReading(a, b);
  return (reversed ? -difference : difference) || byReading(a, b) || a.id - b.id;
});

function today() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const value = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
function validDate(date: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
}
function shift(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function dateLabel(date: string, options: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("ja-JP", { ...options, timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
}
function calendarDates(month: string) {
  const first = `${month}-01`;
  const start = shift(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  return Array.from({ length: 42 }, (_, index) => shift(start, index));
}
function monthShift(month: string, change: number) {
  const date = new Date(`${month}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + change);
  return date.toISOString().slice(0, 7);
}
function toForm(item?: Item): Form {
  return item ? { name: item.name, businessType: item.businessType, category: item.category, supplier: item.supplier, required: String(item.required), current: String(item.current), amount: item.amount === null ? "" : String(item.amount), unit: item.unit, notes: item.notes } : { ...blank };
}

function QuantityInput({ label, value, onChange, disabled = false }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean }) {
  const step = (change: number) => onChange(String(Math.min(100000000, Math.max(0, (Number(value) || 0) + change))));
  return <div className="inventory-stepper"><input aria-label={label} type="number" min="0" max="100000000" step="1" value={value} onChange={event => onChange(event.target.value)} disabled={disabled} /><div className="inventory-step-buttons"><button type="button" aria-label={`${label}を1増やす`} onClick={() => step(1)} disabled={disabled}>▲</button><button type="button" aria-label={`${label}を1減らす`} onClick={() => step(-1)} disabled={disabled}>▼</button></div></div>;
}

export default function Home({ role }: { role: 'viewer' | 'editor' | 'admin' }) {
  const [selectedDate, setSelectedDate] = useState(today);
  const [view, setView] = useState<"inventory" | "calendar" | "shortagePdf">("inventory");
  const [month, setMonth] = useState(() => today().slice(0, 7));
  const [data, setData] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortReversed, setSortReversed] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<Category | "all">("all");
  const [businessFilter, setBusinessFilter] = useState<BusinessType>("シルク");
  const [dialog, setDialog] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<Form>({ ...blank });
  const [saving, setSaving] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [editDrafts, setEditDrafts] = useState<Record<number, EditDraft>>({});
  const [editDirty, setEditDirty] = useState(false);
  const [editSaving, setEditSaving] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<number>>(() => new Set());
  const [deleteTarget, setDeleteTarget] = useState<Item[] | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [staffTutorial, setStaffTutorial] = useState(false);
  const [staffIntro, setStaffIntro] = useState(false);
  const closeStaffTutorial = useCallback(() => { sessionStorage.removeItem('staff-permission-tutorial'); setStaffTutorial(false); }, []);
  const requestId = useRef(0);
  const currentDate = today();

  const load = useCallback(async (date: string) => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const result = await requestJson<Payload>(`/api/inventory?date=${encodeURIComponent(date)}`, { cache: "no-store" }, "在庫データの読み込み");
      if (!Array.isArray(result?.items) || !Array.isArray(result?.names) || !Array.isArray(result?.recordedDates)) throw new Error("在庫データの形式が正しくありません。画面を更新し、再度読み込んでください。");
      if (id === requestId.current) { setData(result); setError(""); setLoadFailed(false); }
      return true;
    } catch (cause) {
      if (id === requestId.current) { setData(null); setLoadFailed(true); setError(messageFrom(cause, "在庫データを読み込めませんでした。画面を更新して再試行してください。")); }
      return false;
    } finally { if (id === requestId.current) setLoading(false); }
  }, []);

  useEffect(() => { queueMicrotask(() => { void load(selectedDate); }); }, [load, selectedDate]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const date = params.get("date");
    if (params.get("business") === "asobe") queueMicrotask(() => setBusinessFilter("asobe"));
    if (params.get("view") === "shortage-pdf") queueMicrotask(() => setView("shortagePdf"));
    if (date && validDate(date)) queueMicrotask(() => { setLoading(true); setSelectedDate(date); setMonth(date.slice(0, 7)); });
    const onBack = () => {
      const candidate = new URLSearchParams(window.location.search).get("date") || today();
      const next = validDate(candidate) ? candidate : today();
      setLoading(true);
      setSelectedDate(next);
      setMonth(next.slice(0, 7));
      setView(new URLSearchParams(window.location.search).get("view") === "shortage-pdf" ? "shortagePdf" : "inventory");
      setBusinessFilter(new URLSearchParams(window.location.search).get("business") === "asobe" ? "asobe" : "シルク");
      setSelectedIds(new Set());
      setEditMode(false); setEditDirty(false);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);

  const leaveEditing = () => {
    if (!editMode) return true;
    if (editSaving) return false;
    if (editDirty && !window.confirm("未保存の編集があります。保存せずに移動しますか？")) return false;
    setEditMode(false); setEditDirty(false);
    return true;
  };

  const goToDay = (date: string) => {
    if (!leaveEditing()) return;
    setLoading(true);
    setSelectedDate(date);
    setMonth(date.slice(0, 7));
    setView("inventory");
    setNotice("");
    setSelectedIds(new Set());
    const params = new URLSearchParams();
    if (date !== currentDate) params.set("date", date);
    if (businessFilter === "asobe") params.set("business", "asobe");
    window.history.pushState({}, "", `/${params.size ? `?${params}` : ""}`);
  };
  const goToShortageReport = (date = selectedDate) => {
    if (!leaveEditing()) return;
    if (date !== selectedDate) { setLoading(true); setSelectedDate(date); setMonth(date.slice(0, 7)); }
    setView("shortagePdf");
    setNotice("");
    window.history.pushState({}, "", `/?view=shortage-pdf&date=${date}&business=${encodeURIComponent(businessFilter)}`);
  };
  const changeBusiness = (type: BusinessType) => {
    setBusinessFilter(type); setCategoryFilter("all"); setSelectedIds(new Set());
    const url = new URL(window.location.href);
    if (type === "asobe") url.searchParams.set("business", type);
    else url.searchParams.delete("business");
    window.history.replaceState({}, "", `${url.pathname}${url.search}`);
  };
  const items = loading ? [] : data?.items ?? [];
  const businessItems = items.filter(item => item.businessType === businessFilter);
  const visibleCategories = categories.filter(category => businessItems.some(item => item.category === category));
  const activeCategoryFilter = categoryFilter === "all" || visibleCategories.includes(categoryFilter) ? categoryFilter : "all";
  // Keep the summary cards and shortage alert scoped to the selected category; text search only narrows the list below.
  const categoryItems = activeCategoryFilter === "all" ? businessItems : businessItems.filter(item => item.category === activeCategoryFilter);
  const lowItems = categoryItems.filter(item => purchaseFor(item) > 0);
  const shownItems = sortItems(categoryItems.filter(item => [item.name, item.supplier, item.notes].some(value => value.toLocaleLowerCase("ja-JP").includes(query.toLocaleLowerCase("ja-JP")))), sortKey, sortReversed);
  const sortDescription = sortKey === "name" ? (sortReversed ? "名前順（ん→あ）" : "名前順（あ→ん）") : sortKey === "registered" ? (sortReversed ? "登録順（古い順）" : "登録順（新しい順）") : (sortReversed ? "在庫順（多い順）" : "在庫順（少ない順）");
  const selectedItems = businessItems.filter(item => selectedIds.has(item.id));
  const allShownSelected = shownItems.length > 0 && shownItems.every(item => selectedIds.has(item.id));
  const availableNames = form.category && form.businessType ? [...new Map([...presets.map(item => ({ ...item, businessType: form.businessType as BusinessType })), ...(data?.names ?? [])].filter(item => item.businessType === form.businessType && item.category === form.category && !retiredPresetNames.has(item.name)).map(item => [item.name, item])).values()].sort(byReading) : [];
  const recorded = useMemo(() => new Set(data?.recordedDates ?? []), [data]);
  const days = useMemo(() => calendarDates(month), [month]);

  const openNew = () => { setEditingId(null); setForm({ ...blank, businessType: businessFilter }); setDialog(true); setError(""); };
  const openEdit = () => {
    setEditDrafts(Object.fromEntries(items.map(item => [item.id, toEditDraft(item)])));
    setEditDirty(false);
    setEditMode(true);
    setSelectedIds(new Set());
    setError(""); setNotice("");
  };
  const setEditField = (item: Item, key: keyof Omit<EditDraft, "purchaseTouched">, value: string) => {
    setEditDrafts(previous => {
      const draft = previous[item.id];
      if (!draft) return previous;
      const next = { ...draft, [key]: value };
      if (key === "purchase") next.purchaseTouched = true;
      if ((key === "required" || key === "current") && !draft.purchaseTouched && item.purchaseOverride === null) {
        const required = Number(next.required);
        const current = Number(next.current);
        next.purchase = Number.isFinite(required) && Number.isFinite(current) ? String(Math.max(required - current, 0)) : "";
      }
      return { ...previous, [item.id]: next };
    });
    setEditDirty(true); setNotice("");
  };
  const finishEdit = async () => {
    if (editSaving) return;
    const names = new Set<string>();
    const entries = [];
    for (const item of items) {
      const draft = editDrafts[item.id];
      if (!draft) continue;
      const name = draft.name.trim();
      const supplier = draft.supplier.trim();
      const notes = draft.notes.trim();
      const required = Number(draft.required);
      const current = Number(draft.current);
      const purchaseOverride = draft.purchaseTouched ? (draft.purchase.trim() === "" ? null : Number(draft.purchase)) : item.purchaseOverride;
      const amount = draft.amount.trim() === "" ? null : Number(draft.amount);
      const validNumber = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 100000000;
      const scopedName = `${draft.businessType}\0${name}`;
      if (!name || name.length > 100 || names.has(scopedName) || supplier.length > 100 || notes.length > 500 ||
        !draft.required.trim() || !draft.current.trim() || !validNumber(required) || !validNumber(current) || (purchaseOverride !== null && !validNumber(purchaseOverride)) ||
        (amount !== null && !validNumber(amount))) {
        setError(`「${item.name}」の入力を確認してください。品名は必須・100文字以内で重複不可、発注先は100文字以内、備考は500文字以内です。数量と金額は0〜100,000,000の整数で入力してください。`);
        return;
      }
      names.add(scopedName);
      if (name !== item.name || draft.businessType !== item.businessType || draft.category !== item.category || supplier !== item.supplier || required !== item.required || current !== item.current || purchaseOverride !== item.purchaseOverride || amount !== item.amount || notes !== item.notes) {
        entries.push({ id: item.id, name, businessType: draft.businessType, category: draft.category, supplier, required, current, purchaseOverride, amount, unit: item.unit, notes });
      }
    }
    if (!entries.length) { setEditMode(false); setEditDirty(false); setNotice("変更はありませんでした。"); return; }
    setEditSaving(true); setError("");
    try {
      await requestJson<{ ok: boolean }>("/api/inventory", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: selectedDate, entries }) }, "在庫の一括保存");
      if (!await load(selectedDate)) throw new Error("保存要求は完了しましたが、最新の在庫を確認できませんでした。再読み込みして保存結果を確認してください。");
      setEditMode(false); setEditDirty(false);
      setNotice(`${entries.length}品目の編集を保存しました。`);
    } catch (cause) { setError(messageFrom(cause, "在庫を保存できませんでした。入力内容を残したまま再試行してください。")); }
    finally { setEditSaving(false); }
  };
  const setField = (key: keyof Form, value: string) => setForm(previous => ({ ...previous, [key]: value }));
  const selectHistory = (name: string) => {
    const existing = items.find(item => item.name === name && item.businessType === form.businessType);
    setForm(previous => existing ? { ...toForm(existing), businessType: previous.businessType, category: previous.category } : { ...previous, name });
  };
  const toggleSelected = (id: number) => setSelectedIds(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  const toggleAllShown = () => setSelectedIds(previous => {
    const next = new Set(previous);
    if (shownItems.every(item => next.has(item.id))) shownItems.forEach(item => next.delete(item.id));
    else shownItems.forEach(item => next.add(item.id));
    return next;
  });
  const openDelete = (targets: Item[]) => { setError(""); setDeleteTarget(targets); };
  const confirmDelete = async () => {
    if (!deleteTarget?.length) return;
    setDeleting(true); setError("");
    try {
      await requestJson<{ ok: boolean }>("/api/inventory", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: deleteTarget.map(item => item.id) }) }, "品目の削除");
      setSelectedIds(new Set());
      setDeleteTarget(null);
      if (!await load(selectedDate)) throw new Error("削除要求は完了しましたが、最新の在庫を確認できませんでした。再読み込みして削除結果を確認してください。");
      setNotice(`${deleteTarget.length}品目を削除しました。`);
    } catch (cause) { setError(messageFrom(cause, "品目を削除できませんでした。画面を更新し、品目が残っているか確認してください。")); }
    finally { setDeleting(false); }
  };
  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    const required = Number(form.required);
    const current = Number(form.current);
    const amount = form.amount.trim() === "" ? null : Number(form.amount);
    if (!form.businessType || !form.category || !form.name.trim() || !form.required.trim() || !form.current.trim() || !Number.isSafeInteger(required) || required < 0 || required > 100000000 || !Number.isSafeInteger(current) || current < 0 || current > 100000000) {
      setError("業務種別・カテゴリ・品名を入力し、必要在庫・現在庫を0〜100,000,000の整数で指定してください。未入力や小数は保存できません。");
      return;
    }
    if (!form.unit.trim() || form.unit.trim().length > 12 || form.supplier.trim().length > 100 || form.notes.trim().length > 500) {
      setError("単位は必須・12文字以内、発注先は100文字以内、備考は500文字以内で入力してください。");
      return;
    }
    if (amount !== null && (!Number.isSafeInteger(amount) || amount < 0 || amount > 100000000)) {
      setError("金額は空欄、または0〜100,000,000の整数で入力してください。小数やマイナス値は保存できません。");
      return;
    }
    setSaving(true); setError("");
    try {
      await requestJson<{ ok: boolean }>("/api/inventory", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ date: selectedDate, businessType: form.businessType, category: form.category, name: form.name.trim(), supplier: form.supplier, required, current, amount, unit: form.unit, notes: form.notes }) }, "品目の保存");
      if (!await load(selectedDate)) throw new Error("保存要求は完了しましたが、最新の在庫を確認できませんでした。再読み込みして保存結果を確認してください。");
      setDialog(false);
      setNotice(`${form.name.trim()}を${dateLabel(selectedDate, { month: "numeric", day: "numeric" })}の在庫に保存しました。`);
    } catch (cause) { setError(messageFrom(cause, "品目を保存できませんでした。入力内容を確認して再試行してください。")); }
    finally { setSaving(false); }
  };

  const renderDesktopRow = (item: Item) => {
    const draft = editDrafts[item.id] ?? toEditDraft(item);
    const purchase = editMode ? (draft.purchase.trim() === "" ? Math.max((Number(draft.required) || 0) - (Number(draft.current) || 0), 0) : Number(draft.purchase) || 0) : purchaseFor(item);
    return <tr key={item.id} className={editMode ? "inventory-edit-row" : ""}>
      <td className={editMode ? "selection-cell edit-actions-anchor" : "selection-cell"}>{editMode ? <div className="row-actions edit-complete-bubble"><button className="edit-button" onClick={() => void finishEdit()} disabled={editSaving}>{editSaving ? "保存中…" : "編集完了"}</button></div> : <input type="checkbox" checked={selectedIds.has(item.id)} onChange={() => toggleSelected(item.id)} aria-label={`${item.name}を選択`} />}</td>
      <td>{editMode ? <input className="inventory-edit-input name-input" aria-label={`${item.name}の品名`} value={draft.name} onChange={event => setEditField(item, "name", event.target.value)} maxLength={100} disabled={editSaving} /> : <div className="item-name"><span className="item-square"><Package size={17} /></span><strong>{item.name}</strong></div>}</td>
      <td>{editMode ? <select className="inventory-edit-input" aria-label={`${item.name}の業務種別`} value={draft.businessType} onChange={event => setEditField(item, "businessType", event.target.value)} disabled={editSaving}>{businessTypes.map(type => <option key={type} value={type}>{businessTypeLabel(type)}</option>)}</select> : <span className="business-badge">{businessTypeLabel(item.businessType)}</span>}</td>
      <td>{editMode ? <select className="inventory-edit-input" aria-label={`${item.name}のカテゴリ`} value={draft.category} onChange={event => setEditField(item, "category", event.target.value)} disabled={editSaving}><option value="">未分類</option>{categories.map(category => <option key={category} value={category}>{category}</option>)}</select> : <span className="category-badge">{item.category || "未分類"}</span>}</td>
      <td className={editMode ? "" : "muted-cell"}>{editMode ? <input className="inventory-edit-input supplier-input" aria-label={`${item.name}の発注先`} value={draft.supplier} onChange={event => setEditField(item, "supplier", event.target.value)} maxLength={100} disabled={editSaving} /> : item.supplier || "—"}</td>
      <td className="number-cell">{editMode ? <div className="editable-quantity"><QuantityInput label={`${item.name}の必要在庫`} value={draft.required} onChange={value => setEditField(item, "required", value)} disabled={editSaving} /><small>{item.unit}</small></div> : <>{item.required.toLocaleString()} <small>{item.unit}</small></>}</td>
      <td className={`number-cell ${!editMode && purchase ? "low-number" : ""}`}>{editMode ? <div className="editable-quantity"><QuantityInput label={`${item.name}の現在庫`} value={draft.current} onChange={value => setEditField(item, "current", value)} disabled={editSaving} /><small>{item.unit}</small></div> : <>{item.current.toLocaleString()} <small>{item.unit}</small></>}</td>
      <td className="number-cell">{editMode ? <div className="editable-quantity"><QuantityInput label={`${item.name}の要購入`} value={draft.purchase} onChange={value => setEditField(item, "purchase", value)} disabled={editSaving} /><small>{item.unit}</small></div> : purchase ? <strong className="purchase-number">{purchase.toLocaleString()} <small>{item.unit}</small></strong> : "—"}</td>
      <td className="number-cell">{editMode ? <input className="inventory-edit-input amount-input" aria-label={`${item.name}の金額`} type="number" min="0" max="100000000" step="1" value={draft.amount} onChange={event => setEditField(item, "amount", event.target.value)} placeholder="-" disabled={editSaving} /> : item.amount === null ? "-" : `¥${item.amount.toLocaleString()}`}</td>
      <td className={editMode ? "" : "notes-cell"}>{editMode ? <input className="inventory-edit-input notes-input" aria-label={`${item.name}の備考`} value={draft.notes} onChange={event => setEditField(item, "notes", event.target.value)} maxLength={500} disabled={editSaving} /> : item.notes || "—"}</td>
      <td>{purchase ? <span className="status low"><AlertTriangle size={13} /> 不足</span> : <span className="status okay"><Check size={13} /> 十分</span>}</td>
      {!editMode && <td className="desktop-actions-cell"><div className="row-actions desktop-action-bubble" aria-label={`${item.name}の操作`}><button className="edit-button" onClick={openEdit} aria-label="一覧を編集">編集</button><button className="delete-button" onClick={() => openDelete([item])} aria-label={`${item.name}を削除`}><Trash2 size={14} /> 削除</button></div></td>}
    </tr>;
  };

  const renderMobileItem = (item: Item) => {
    const draft = editDrafts[item.id] ?? toEditDraft(item);
    const purchase = purchaseFor(item);
    if (editMode) return <article className="mobile-item mobile-edit-item" key={item.id}>
      <div className="mobile-edit-grid">
        <label className="full">品名<input aria-label={`${item.name}の品名`} value={draft.name} onChange={event => setEditField(item, "name", event.target.value)} maxLength={100} disabled={editSaving} /></label>
        <label>業務種別<select aria-label={`${item.name}の業務種別`} value={draft.businessType} onChange={event => setEditField(item, "businessType", event.target.value)} disabled={editSaving}>{businessTypes.map(type => <option key={type} value={type}>{businessTypeLabel(type)}</option>)}</select></label>
        <label>カテゴリ<select aria-label={`${item.name}のカテゴリ`} value={draft.category} onChange={event => setEditField(item, "category", event.target.value)} disabled={editSaving}><option value="">未分類</option>{categories.map(category => <option key={category} value={category}>{category}</option>)}</select></label>
        <label>発注先<input aria-label={`${item.name}の発注先`} value={draft.supplier} onChange={event => setEditField(item, "supplier", event.target.value)} maxLength={100} disabled={editSaving} /></label>
        <label>必要在庫<QuantityInput label={`${item.name}の必要在庫`} value={draft.required} onChange={value => setEditField(item, "required", value)} disabled={editSaving} /></label>
        <label>現在庫<QuantityInput label={`${item.name}の現在庫`} value={draft.current} onChange={value => setEditField(item, "current", value)} disabled={editSaving} /></label>
        <label>要購入<QuantityInput label={`${item.name}の要購入`} value={draft.purchase} onChange={value => setEditField(item, "purchase", value)} disabled={editSaving} /></label>
        <label>金額（円）<input aria-label={`${item.name}の金額`} type="number" min="0" max="100000000" step="1" value={draft.amount} onChange={event => setEditField(item, "amount", event.target.value)} placeholder="-" disabled={editSaving} /></label>
        <label className="full">備考<input aria-label={`${item.name}の備考`} value={draft.notes} onChange={event => setEditField(item, "notes", event.target.value)} maxLength={500} disabled={editSaving} /></label>
      </div><button className="edit-button mobile-edit-complete" onClick={() => void finishEdit()} disabled={editSaving}>{editSaving ? "保存中…" : "編集完了"}</button>
    </article>;
    return <article className="mobile-item" key={item.id}><div className="mobile-item-heading"><div className="item-name"><span className="item-square"><Package size={17} /></span><strong>{item.name}</strong></div>{purchase ? <span className="status low"><AlertTriangle size={13} /> 不足</span> : <span className="status okay"><Check size={13} /> 十分</span>}</div><label className="mobile-select"><input type="checkbox" checked={selectedIds.has(item.id)} onChange={() => toggleSelected(item.id)} /> この品目を選択</label><span className="business-badge">{businessTypeLabel(item.businessType)}</span> <span className="category-badge">{item.category || "未分類"}</span><div className="mobile-quantity-grid"><div><span>必要在庫</span><strong>{item.required.toLocaleString()} <small>{item.unit}</small></strong></div><div><span>現在庫</span><strong className={purchase ? "low-number" : ""}>{item.current.toLocaleString()} <small>{item.unit}</small></strong></div><div><span>要購入</span><strong className={purchase ? "purchase-number" : ""}>{purchase.toLocaleString()} <small>{item.unit}</small></strong></div><div><span>金額</span><strong>{item.amount === null ? "-" : `¥${item.amount.toLocaleString()}`}</strong></div></div><div className="mobile-item-details"><span>発注先：{item.supplier || "—"}</span>{item.notes && <span>備考：{item.notes}</span>}</div><div className="row-actions"><button className="edit-button" onClick={openEdit}>この品目を編集</button><button className="delete-button" onClick={() => openDelete([item])}><Trash2 size={14} /> 削除</button></div></article>;
  };

  return <div className={`app-shell role-${role} ${editMode ? "edit-mode" : ""}`}>
    <aside className="sidebar">
      <div className="brand"><span className="brand-mark"><Shirt size={25} strokeWidth={2.1} /></span><strong>asobe在庫管理</strong></div>
      <div className="side-section-label">ワークスペース</div>
      <nav className="side-nav" aria-label="メインメニュー">
        <button className={view === "inventory" ? "nav active" : "nav"} onClick={() => goToDay(currentDate)}><ClipboardList size={19} /> 在庫一覧</button>
        <button className={view === "calendar" ? "nav active" : "nav"} onClick={() => { if (!leaveEditing()) return; setView("calendar"); setMonth(selectedDate.slice(0, 7)); }}><CalendarDays size={19} /> カレンダー</button>
        <button className={view === "shortagePdf" ? "nav active" : "nav"} onClick={() => goToShortageReport()}><FileText size={19} /> PDF化</button>
      </nav>
      <div className="sidebar-spacer" />
      <div className="sidebar-info"><span className="sidebar-info-icon"><Package size={20} /></span><strong>在庫をいつでも確認</strong><p>日付ごとの記録を保存し、必要な材料の不足をひと目で確認できます。</p></div>
      <div className="sidebar-footer"><span className="online-dot" /> データはDBに保存されます</div>
    </aside>

    <main className="main">
      <header className="topbar"><div className="breadcrumb">asobe在庫管理 <ChevronRight size={15} /> <strong>{view === "inventory" ? "在庫一覧" : view === "calendar" ? "カレンダー" : "PDF化"}</strong></div><div className="mobile-brand"><Shirt size={20} /><strong>asobe在庫管理</strong></div><div className="topbar-actions">{role === 'admin' && <button type="button" className="tutorial-start" onClick={() => setStaffIntro(true)}>利用者の登録と権限変更について</button>}<div className="top-date"><CalendarDays size={16} /> {dateLabel(currentDate, { year: "numeric", month: "long", day: "numeric", weekday: "short" })}</div></div></header>
      <div className="mobile-nav"><button className={view === "inventory" ? "active" : ""} onClick={() => goToDay(currentDate)}><ClipboardList size={17} /> 在庫一覧</button><button className={view === "calendar" ? "active" : ""} onClick={() => { if (leaveEditing()) setView("calendar"); }}><CalendarDays size={17} /> カレンダー</button><button className={view === "shortagePdf" ? "active" : ""} onClick={() => goToShortageReport()}><FileText size={17} /> PDF化</button></div>
      <div className="content">
        {view === "inventory" ? <>
          <div className="page-heading"><div><span className="eyebrow">INVENTORY OVERVIEW</span><h1>在庫一覧</h1><p>asobe(野溝)とシルク(上土)の用品を日付ごとに管理します。</p></div><button className="primary-button" onClick={openNew} disabled={editMode || loading || loadFailed}><Plus size={18} /> 品目を追加</button></div>
          <div className="date-bar"><div className="date-heading"><CalendarDays size={19} /><span>{dateLabel(selectedDate, { year: "numeric", month: "long", day: "numeric", weekday: "long" })}</span>{selectedDate === currentDate && <span className="today-tag">今日</span>}</div><div className="date-actions"><button aria-label="前の日" onClick={() => goToDay(shift(selectedDate, -1))}><ChevronLeft size={19} /></button><button className="date-today" onClick={() => goToDay(currentDate)}>今日</button><button aria-label="次の日" onClick={() => goToDay(shift(selectedDate, 1))}><ChevronRight size={19} /></button><button className="date-calendar" onClick={() => { if (leaveEditing()) setView("calendar"); }}><CalendarDays size={16} /> 日付を選択</button></div></div>
          {error && !dialog && !deleteTarget && <ErrorFeedback title={loadFailed ? "在庫を表示できません" : "操作を完了できませんでした"} message={error} onRetry={loadFailed ? () => void load(selectedDate) : undefined} onDismiss={loadFailed ? undefined : () => setError("")} />}
          {notice && <div className="message success" role="status"><Check size={18} /> {notice}<button onClick={() => setNotice("")} aria-label="閉じる"><X size={17} /></button></div>}
          {editMode && <div className="inventory-edit-banner" role="status"><span><strong>一覧を編集中</strong>　変更後に「編集完了」を押すと保存します。{editDirty ? "未保存の変更があります。" : ""}</span><div><button className="secondary-button" onClick={() => { setEditMode(false); setEditDirty(false); setError(""); }} disabled={editSaving}>キャンセル</button><button className="primary-button" onClick={() => void finishEdit()} disabled={editSaving}><Save size={16} /> {editSaving ? "保存中…" : "編集完了"}</button></div></div>}
          {!loadFailed && <div className="stat-grid"><div className="stat-card"><span className="stat-icon mint"><Package size={21} /></span><div><span>登録品目</span><strong>{categoryItems.length}<small> 品目</small></strong></div></div><div className="stat-card"><span className="stat-icon cream"><AlertTriangle size={21} /></span><div><span>在庫不足</span><strong className={lowItems.length ? "danger-text" : ""}>{lowItems.length}<small> 品目</small></strong></div></div><div className="stat-card"><span className="stat-icon blue"><ClipboardList size={21} /></span><div><span>在庫十分</span><strong>{categoryItems.length - lowItems.length}<small> 品目</small></strong></div></div></div>}
          {lowItems.length > 0 && <div className="shortage-banner" role="alert"><div className="shortage-symbol"><AlertTriangle size={20} /></div><div><strong>{lowItems.length}品目で購入が必要です</strong><p>{lowItems.slice(0, 3).map(item => item.name).join("、")}{lowItems.length > 3 ? " ほか" : ""}の要購入数が1以上です。</p></div><ArrowRight size={20} className="shortage-arrow" /></div>}
          <section className="inventory-panel"><div className="panel-heading"><div><h2>品目リスト</h2><p>この日付時点の在庫状況・{sortDescription}</p></div><div className="panel-controls">
            <label className="business-select">業務種別<select aria-label="品目リストの業務種別" value={businessFilter} onChange={event => { if (!leaveEditing()) return; changeBusiness(event.target.value as BusinessType); }}>{businessTypes.map(type => <option key={type} value={type}>{businessTypeLabel(type)}</option>)}</select></label>
            <label className="business-select">並び替え<select aria-label="品目の並び替え" value={sortKey} onChange={event => { setSortKey(event.target.value as SortKey); setSortReversed(false); }}><option value="name">名前順</option><option value="registered">登録順</option><option value="stock">在庫順</option></select></label>
            <button type="button" className="sort-reverse" onClick={() => setSortReversed(value => !value)} aria-label={`並び順を反転（現在：${sortDescription}）`} title="並び順を反転"><ArrowDownUp size={17} /><span>逆順</span></button>
            <label className="search"><Search size={17} /><input value={query} onChange={event => { setQuery(event.target.value); setSelectedIds(new Set()); }} placeholder="品名・発注先で検索" aria-label="品目を検索" /></label>
          </div></div>
            <div className="category-tabs" role="group" aria-label="メインカテゴリで絞り込む"><button className={activeCategoryFilter === "all" ? "active" : ""} onClick={() => { setCategoryFilter("all"); setSelectedIds(new Set()); }}>すべて</button>{visibleCategories.map(category => <button key={category} className={activeCategoryFilter === category ? "active" : ""} onClick={() => { setCategoryFilter(category); setSelectedIds(new Set()); }}>{category}</button>)}</div>
            {shownItems.length > 0 && !loading && !editMode && <div className="selection-bar"><label className="selection-label"><input type="checkbox" checked={allShownSelected} onChange={toggleAllShown} aria-label="表示中の品目をすべて選択" /> 表示中をすべて選択</label>{selectedItems.length > 0 && <div className="selection-actions"><span>{selectedItems.length}品目を選択中</span><button className="delete-button" onClick={() => openDelete(selectedItems)}><Trash2 size={15} /> 選択した品目を削除</button></div>}</div>}
            {loading ? <div className="empty-state">在庫データを読み込んでいます…</div> : loadFailed ? <div className="empty-state"><h3>在庫を表示できません</h3><p>上のエラー内容を確認し、「再読み込み」を押してください。</p></div> :
              businessItems.length === 0 ? <div className="empty-state"><span className="empty-icon"><Package size={31} /></span><h3>{businessTypeLabel(businessFilter)}の品目はまだありません</h3><p>「品目を追加」からこの業務の在庫を登録してください。</p><button className="primary-button" onClick={openNew}><Plus size={17} /> 品目を追加</button></div> :
              shownItems.length === 0 ? <div className="empty-state">{query ? "検索条件に合う品目がありません。" : "このカテゴリに品目がありません。"}</div> : <>
                <div className="table-wrap"><table><thead><tr><th className="selection-cell"><span className="sr-only">{editMode ? "編集完了" : "選択"}</span></th><th>品名</th><th>業務種別</th><th>カテゴリ</th><th>発注先</th><th className="number-cell">必要在庫</th><th className="number-cell">現在庫</th><th className="number-cell">要購入</th><th className="number-cell">金額</th><th>備考</th><th>状態</th>{!editMode && <th><span className="sr-only">操作</span></th>}</tr></thead><tbody>
                  {shownItems.map(renderDesktopRow)}
                </tbody></table></div>
                <div className="mobile-item-list">{shownItems.map(renderMobileItem)}</div>
              </>}
            {businessItems.length > 0 && <div className="panel-footer"><span>{shownItems.length} / {categoryItems.length} 品目を表示</span><span><History size={15} /> 記録がない日は直近の在庫を表示</span></div>}
          </section>
        </> : view === "shortagePdf" ? <ShortageReport canEdit={role !== 'viewer'} date={selectedDate} items={items} businessFilter={businessFilter} onBusinessChange={changeBusiness} inventoryLoading={loading} inventoryError={loadFailed ? error : ""} onInventoryRetry={() => void load(selectedDate)} onDateChange={goToShortageReport} /> : <>
          <div className="page-heading"><div><span className="eyebrow">INVENTORY CALENDAR</span><h1>カレンダー</h1><p>日付を選んで、その日の在庫状況を確認できます。</p></div><button className="secondary-button" onClick={() => goToDay(currentDate)}><ArrowLeft size={17} /> 今日の在庫へ</button></div>
          {loadFailed && <ErrorFeedback title="記録日の情報を読み込めません" message={error} onRetry={() => void load(selectedDate)} />}
          <section className="calendar-panel"><div className="calendar-title"><div><span className="eyebrow">SELECT A DATE</span><h2>{dateLabel(`${month}-01`, { year: "numeric", month: "long" })}</h2></div><div className="calendar-controls"><button onClick={() => setMonth(monthShift(month, -1))} aria-label="前の月"><ChevronLeft size={20} /></button><button className="calendar-today" onClick={() => setMonth(currentDate.slice(0, 7))}>今月</button><button onClick={() => setMonth(monthShift(month, 1))} aria-label="次の月"><ChevronRight size={20} /></button></div></div><div className="calendar-grid weekday-row">{["日", "月", "火", "水", "木", "金", "土"].map(day => <span key={day}>{day}</span>)}</div><div className="calendar-grid calendar-days">{days.map(date => <button key={date} className={`calendar-day ${date.slice(0, 7) !== month ? "outside" : ""} ${date === currentDate ? "today" : ""} ${date === selectedDate ? "selected" : ""}`} onClick={() => goToDay(date)} aria-label={`${dateLabel(date, { year: "numeric", month: "long", day: "numeric" })}の在庫を表示`}><span className="day-number">{Number(date.slice(8))}</span>{recorded.has(date) && <span className="recorded-dot" title="記録あり" />}</button>)}</div><div className="calendar-legend"><span><i className="legend-dot" /> 記録がある日</span><p>記録がない日には、直近の在庫状況を表示します。</p></div></section>
        </>}
      </div>
    </main>
    {staffTutorial && <TutorialSpotlight target="[data-tutorial='staff-link']" instruction="ここを押して職員台帳を開きます。次の画面で、変更したい職員の権限欄を選びます。" onClose={closeStaffTutorial} />}
    {staffIntro && <StaffPermissionIntro onClose={() => setStaffIntro(false)} onNext={() => { setStaffIntro(false); sessionStorage.setItem('staff-permission-tutorial', '1'); setStaffTutorial(true); }} />}

    {deleteTarget && <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !deleting) setDeleteTarget(null); }}>
      <div className="dialog delete-dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-dialog-title" aria-describedby="delete-dialog-description">
        <div className="dialog-header"><div><span className="eyebrow">DELETE INVENTORY ITEMS</span><h2 id="delete-dialog-title">{deleteTarget.length === 1 ? "品目を削除しますか？" : `${deleteTarget.length}品目をまとめて削除しますか？`}</h2></div><button className="icon-button" onClick={() => setDeleteTarget(null)} disabled={deleting} aria-label="閉じる"><X size={20} /></button></div>
        <p id="delete-dialog-description" className="dialog-description">選択した品目と、すべての日付の在庫記録・品名履歴を削除します。この操作は元に戻せません。</p>
        <ul className="delete-item-list">{deleteTarget.map(item => <li key={item.id}>{item.name}</li>)}</ul>
        {error && <ErrorFeedback title="削除を完了できませんでした" message={error} />}
        <div className="dialog-footer"><button className="secondary-button" onClick={() => setDeleteTarget(null)} disabled={deleting} autoFocus>キャンセル</button><button className="confirm-delete-button" onClick={() => void confirmDelete()} disabled={deleting}><Trash2 size={17} /> {deleting ? "削除中…" : `${deleteTarget.length}品目を削除`}</button></div>
      </div>
    </div>}
    {dialog && <div className="dialog-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setDialog(false); }}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
        <div className="dialog-header"><div><span className="eyebrow">INVENTORY ITEM</span><h2 id="dialog-title">{editingId ? "在庫を編集" : "品目を追加"}</h2></div><button className="icon-button" onClick={() => setDialog(false)} aria-label="閉じる"><X size={20} /></button></div>
        <p className="dialog-description">{dateLabel(selectedDate, { year: "numeric", month: "long", day: "numeric" })}の在庫として保存します。</p>
        {error && <ErrorFeedback title="品目を保存できませんでした" message={error} />}
        <form onSubmit={save} noValidate><div className="form-grid">
          <label className="full">業務種別 <span className="required">必須</span>
            <select autoFocus value={form.businessType} onChange={event => setForm(previous => ({ ...previous, businessType: event.target.value as BusinessType, category: "", name: "" }))} required>
              <option value="">業務種別を選択</option>{businessTypes.map(type => <option key={type} value={type}>{businessTypeLabel(type)}</option>)}
            </select>
          </label>
          <label className="full">メインカテゴリ <span className="required">必須</span>
            <select value={form.category} onChange={event => setForm(previous => ({ ...previous, category: event.target.value as Category, name: editingId ? previous.name : "" }))} disabled={!form.businessType} required>
              <option value="">カテゴリを選択</option>{categories.map(category => <option key={category} value={category}>{category}</option>)}
            </select>
          </label>
          <label className="full">リストから品名を選択
            <select value={availableNames.some(item => item.name === form.name) ? form.name : ""} onChange={event => selectHistory(event.target.value)} disabled={!form.category || editingId !== null}>
              <option value="">品名を選択（五十音順）</option>{availableNames.map(item => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          <label className="full">品名 <span className="required">必須</span>
            <input value={form.name} onChange={event => setField("name", event.target.value)} onBlur={() => { if (!editingId && availableNames.some(item => item.name === form.name.trim())) selectHistory(form.name.trim()); }} maxLength={100} placeholder="リストから選択、または自由入力" disabled={editingId !== null || !form.category} required />
            <small>リストにない品名も自由入力できます。保存後は履歴から選べます。</small>
          </label>
          <label className="full">発注先<input value={form.supplier} onChange={event => setField("supplier", event.target.value)} maxLength={100} placeholder="例：CAINZ" /></label>
          <label>必要在庫<input type="number" min="0" max="100000000" step="1" value={form.required} onChange={event => setField("required", event.target.value)} required /></label>
          <label>現在庫<input type="number" min="0" max="100000000" step="1" value={form.current} onChange={event => setField("current", event.target.value)} required /></label>
          <label className="full">金額（円）<input type="number" min="0" max="100000000" step="1" value={form.amount} onChange={event => setField("amount", event.target.value)} placeholder="未入力の場合は - と表示" /></label>
          <label className="full">単位<input value={form.unit} onChange={event => setField("unit", event.target.value)} maxLength={12} placeholder="個・セット・箱など" required /></label>
          <label className="full">備考<textarea value={form.notes} onChange={event => setField("notes", event.target.value)} maxLength={500} rows={3} placeholder="補足事項があれば入力" /></label>
        </div><div className="dialog-footer"><button type="button" className="secondary-button" onClick={() => setDialog(false)}>キャンセル</button><button type="submit" className="primary-button" disabled={saving}><Save size={17} /> {saving ? "保存中…" : "保存する"}</button></div></form>
      </div>
    </div>}
  </div>;
}
