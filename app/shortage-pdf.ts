import { jsPDF } from "jspdf";

export type PdfShortageRow = {
  name: string;
  category: string;
  supplier: string;
  required: number;
  current: number;
  purchase: number;
  unit: string;
  applicationDate: string;
};

const width = 1123;
const height = 794;
const left = 48;
const tableWidth = width - left * 2;
const columns = [310, 130, 205, 93, 93, 93, 103];
const headings = ["品名", "カテゴリ", "発注先", "必要在庫", "現在庫", "要購入", "申請日"];
type RenderRow = { values: string[][]; height: number };

function wrap(ctx: CanvasRenderingContext2D, value: string, maxWidth: number) {
  const lines: string[] = [];
  let line = "";
  for (const character of value || "—") {
    if (character === "\n" || (line && ctx.measureText(line + character).width > maxWidth)) {
      lines.push(line);
      line = character === "\n" ? "" : character;
    } else line += character;
  }
  if (line || lines.length === 0) lines.push(line);
  return lines;
}

function makeCanvas() {
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("ブラウザでPDF用の描画領域を作成できませんでした。空きメモリを確保し、ブラウザを更新して再試行してください。");
  ctx.scale(2, 2);
  return { canvas, ctx };
}

export async function downloadShortagePdf(date: string, rows: PdfShortageRow[], businessType: string, category: string) {
  if (rows.length === 0) throw new Error("PDFに出力する在庫不足の品目がありません。日付とカテゴリを確認してください。");
  await document.fonts.ready;
  const measure = makeCanvas().ctx;
  measure.font = '12px "Noto Sans JP", sans-serif';
  const rendered = rows.map(row => {
    const values = [row.name, row.category || "未分類", row.supplier,
      `${row.required.toLocaleString()} ${row.unit}`, `${row.current.toLocaleString()} ${row.unit}`,
      `${row.purchase.toLocaleString()} ${row.unit}`, row.applicationDate];
    const lines = values.map((value, index) => wrap(measure, value, columns[index] - 18));
    return { values: lines, height: Math.max(43, Math.max(...lines.map(parts => parts.length)) * 17 + 18) };
  });
  const pages: RenderRow[][] = [];
  let page: RenderRow[] = [];
  let usedHeight = 0;
  for (const row of rendered) {
    if (page.length && usedHeight + row.height > 560) { pages.push(page); page = []; usedHeight = 0; }
    page.push(row);
    usedHeight += row.height;
  }
  if (page.length) pages.push(page);

  const pdf = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4", compress: true });
  pages.forEach((pageRows, pageIndex) => {
    const { canvas, ctx } = makeCanvas();
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#f8e8a8";
    ctx.fillRect(0, 0, width, 12);
    ctx.fillStyle = "#403719";
    ctx.font = 'bold 29px "Noto Sans JP", sans-serif';
    ctx.fillText("在庫不足・購入申請一覧", left, 65);
    ctx.fillStyle = "#756b56";
    ctx.font = '13px "Noto Sans JP", sans-serif';
    ctx.fillText(`在庫基準日: ${date}   |   業務: ${businessType}   |   カテゴリ: ${category}   |   不足: ${rows.length}品目`, left, 94);
    ctx.textAlign = "right";
    ctx.fillText("asobe在庫管理", width - left, 93);
    ctx.textAlign = "left";
    ctx.fillStyle = "#fff2c4";
    ctx.fillRect(left, 126, tableWidth, 37);
    ctx.fillStyle = "#6b531a";
    ctx.font = 'bold 12px "Noto Sans JP", sans-serif';
    let x = left;
    headings.forEach((heading, index) => { ctx.fillText(heading, x + 9, 150); x += columns[index]; });
    let y = 163;
    for (const row of pageRows) {
      ctx.fillStyle = pageRows.indexOf(row) % 2 === 0 ? "#ffffff" : "#fffdf7";
      ctx.fillRect(left, y, tableWidth, row.height);
      ctx.strokeStyle = "#e9e4d7";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(left, y + row.height); ctx.lineTo(left + tableWidth, y + row.height); ctx.stroke();
      let cellX = left;
      row.values.forEach((lines, index) => {
        ctx.fillStyle = index === 5 ? "#a36528" : "#403a2e";
        ctx.font = `${index === 5 ? "bold " : ""}12px "Noto Sans JP", sans-serif`;
        lines.forEach((line, lineIndex) => ctx.fillText(line, cellX + 9, y + 23 + lineIndex * 17));
        cellX += columns[index];
      });
      y += row.height;
    }
    ctx.fillStyle = "#a29b8b";
    ctx.font = '11px "Noto Sans JP", sans-serif';
    ctx.fillText(`作成日: ${new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date())}`, left, height - 35);
    ctx.textAlign = "right";
    ctx.fillText(`${pageIndex + 1} / ${pages.length}`, width - left, height - 35);
    if (pageIndex) pdf.addPage();
    pdf.addImage(canvas.toDataURL("image/jpeg", 0.95), "JPEG", 0, 0, pdf.internal.pageSize.getWidth(), pdf.internal.pageSize.getHeight());
  });
  const blob = pdf.output("blob");
  if (!blob.size) throw new Error("PDFファイルを作成できませんでした。ブラウザを更新して再試行してください。");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `在庫不足申請_${date}_${businessType}_${category}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}
