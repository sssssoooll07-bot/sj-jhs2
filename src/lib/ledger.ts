// 사업비 지출부(정부양식) — 과제별로 적요(세목)를 해당 열에 채워 템플릿을 완성한다.
// 템플릿은 budget/ 스토리지에 "지출부 + 과제코드" 이름으로 올려둔다.
import type { Data, Project } from "./excel";

// 적요 키워드 → 지출부 열 매핑. amt=공급가 열, vat=부가세 열(없으면 생략)
type Seg = { kw: string[]; amt: string; vat?: string };
export type LedgerCfg = {
  sheet: string;        // 채울 시트명
  start: number;        // 집행내역 시작 행
  endRow: number;       // 데이터 영역 끝(비우기/합계 범위)
  dateCol: string;      // 날짜 열
  descCol: string;      // 내역(적요_거래처) 열
  sumRow: number;       // 집행액(합계) 행
  amtCols: string[];    // 합계식을 start행부터로 고칠 금액 열들
  segs: Seg[];
};

export const LEDGER_CFG: Record<string, LedgerCfg> = {
  // 2026년도 뿌리산업 선도기업 육성사업
  "P2026-06": {
    sheet: "지출부", start: 16, endRow: 76, dateCol: "B", descCol: "E", sumRow: 12,
    amtCols: ["F", "G", "H", "I", "J", "K", "L", "M", "N", "O", "P", "Q", "R", "S", "T", "U"],
    segs: [
      { kw: ["재료비"], amt: "I", vat: "J" },
      { kw: ["회의비"], amt: "Q", vat: "R" },
      { kw: ["급량"], amt: "S" },
      { kw: ["여비"], amt: "P" },
      { kw: ["소모품"], amt: "T" },
      { kw: ["시험분석", "검사"], amt: "O" },
      { kw: ["전문가"], amt: "M" },
      { kw: ["연구실운영", "운영비"], amt: "L" },
      { kw: ["소프트웨어", "s/w", "라이선스"], amt: "N" },
      { kw: ["정산수수료", "수수료"], amt: "K" },
      { kw: ["연구수당", "수당"], amt: "U" },
      { kw: ["인건비"], amt: "F" },
    ],
  },
};

/** 템플릿(ArrayBuffer)에 과제 사용내역을 채워 완성된 xlsx ArrayBuffer를 돌려준다. */
export async function fillLedger(buf: ArrayBuffer, data: Data, p: Project, cfg: LedgerCfg): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const ws = wb.getWorksheet(cfg.sheet) ?? wb.worksheets[0];

  // 1) 기존 집행내역 비우기(날짜·내역·금액 열)
  const clearCols = [cfg.dateCol, cfg.descCol, ...cfg.amtCols];
  for (let r = cfg.start; r <= cfg.endRow; r++) for (const col of clearCols) ws.getCell(`${col}${r}`).value = null;

  // 2) 사용내역(부가세복원 제외) 집행일 순으로 기입
  const usages = data.budgetUsages
    .filter((u) => u.code === p.code && u.category !== "부가세복원")
    .sort((a, b) => +(a.usedAt ?? 0) - +(b.usedAt ?? 0));
  usages.forEach((u, i) => {
    const row = cfg.start + i;
    if (row > cfg.endRow) return;
    ws.getCell(`${cfg.dateCol}${row}`).value = u.usedAt ?? null;
    ws.getCell(`${cfg.descCol}${row}`).value = u.payee ? `${u.desc ?? ""}_${u.payee}` : (u.desc ?? "");
    const d = (u.desc ?? "").toLowerCase();
    const seg = cfg.segs.find((s) => s.kw.some((k) => d.includes(k.toLowerCase())));
    if (seg) {
      if (u.amountKWon != null) ws.getCell(`${seg.amt}${row}`).value = u.amountKWon;
      if (seg.vat && u.vatKWon) ws.getCell(`${seg.vat}${row}`).value = u.vatKWon;
    }
  });

  // 3) 집행액(합계) 식을 start행부터로 통일(세목별 행 위치와 무관하게 합산되도록)
  for (const col of cfg.amtCols) ws.getCell(`${col}${cfg.sumRow}`).value = { formula: `SUM(${col}${cfg.start}:${col}${cfg.endRow})` };

  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

/** 지출부 미리보기용 데이터 모델(화면 표 렌더링) — 비목 단위. */
export function ledgerView(data: Data, p: Project) {
  const items = data.budgetItems.filter((b) => b.code === p.code && b.category);
  const cats = items.map((b) => b.category as string);
  const usages = data.budgetUsages
    .filter((u) => u.code === p.code && u.category !== "부가세복원")
    .sort((a, b) => +(a.usedAt ?? 0) - +(b.usedAt ?? 0));
  const exec = cats.map((cat) => usages.filter((u) => u.category === cat).reduce((s, u) => s + (u.amountKWon ?? 0), 0));
  const budget = {
    plan: items.map((b) => b.planKWon ?? 0),
    final: items.map((b) => b.finalKWon ?? 0),
    exec,
    bal: items.map((b, i) => (b.finalKWon ?? 0) - exec[i]),
  };
  const rows = usages.map((u) => ({
    date: u.usedAt, desc: u.desc ?? "", payee: u.payee ?? "", cat: u.category,
    amt: u.amountKWon ?? 0, vat: u.vatKWon ?? 0, tot: u.grossKWon ?? ((u.amountKWon ?? 0) + (u.vatKWon ?? 0)),
  }));
  return { cats, budget, rows };
}

/** 템플릿이 없는 과제용 — 과제의 비목을 열로 한 범용 지출부를 생성한다(같은 양식, 비목만 교체). */
export async function buildGenericLedger(data: Data, p: Project): Promise<ArrayBuffer> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("지출부");
  const items = data.budgetItems.filter((b) => b.code === p.code && b.category);
  const cats = items.map((b) => b.category as string);
  const usages = data.budgetUsages
    .filter((u) => u.code === p.code && u.category !== "부가세복원")
    .sort((a, b) => +(a.usedAt ?? 0) - +(b.usedAt ?? 0));
  const nCat = Math.max(cats.length, 1);
  const FIRST = 5;                 // E = 첫 비목 열
  const vatCol = FIRST + nCat;     // 부가세
  const totCol = vatCol + 1;       // 총액
  const L = (i: number) => ws.getColumn(i).letter;
  const num = "#,##0";
  const thin = { style: "thin" as const, color: { argb: "FF9AA5B1" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };

  ws.mergeCells(1, 1, 1, totCol);
  const t = ws.getCell(1, 1);
  t.value = `${p.title} — 사업비 비목별 지출부`;
  t.font = { bold: true, size: 14 }; t.alignment = { horizontal: "center" };
  ws.getCell(2, 1).value = `과제책임자 소속: ㈜신정개발`;

  const H = 4;
  const headers = ["순번", "집행일", "적요(사용내역)", "거래처", ...cats, "부가세", "총액"];
  headers.forEach((h, i) => {
    const c = ws.getCell(H, i + 1);
    c.value = h; c.font = { bold: true }; c.alignment = { horizontal: "center", wrapText: true };
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEEF2F8" } }; c.border = border;
  });

  // 예산/집행/잔액 행
  const labels: [number, string][] = [[5, "최초계획"], [6, "최종변경"], [7, "집행"], [8, "집행잔액"]];
  for (const [r, lab] of labels) {
    ws.mergeCells(r, 1, r, 4); const lc = ws.getCell(r, 1);
    lc.value = lab; lc.font = { bold: true }; lc.alignment = { horizontal: "center" }; lc.border = border;
  }
  const rStart = 10;

  cats.forEach((cat, i) => {
    const col = FIRST + i, cl = L(col), b = items[i];
    ws.getCell(5, col).value = b.planKWon ?? 0;
    ws.getCell(6, col).value = b.finalKWon ?? 0;
    ws.getCell(7, col).value = usages.length ? { formula: `SUM(${cl}${rStart}:${cl}${rStart + usages.length - 1})` } : 0;
    ws.getCell(8, col).value = { formula: `${cl}6-${cl}7` };
    for (const r of [5, 6, 7, 8]) { const c = ws.getCell(r, col); c.numFmt = num; c.border = border; }
  });

  ws.mergeCells(9, 1, 9, totCol);
  ws.getCell(9, 1).value = "■ 집행내역";
  ws.getCell(9, 1).font = { bold: true };

  usages.forEach((u, i) => {
    const r = rStart + i;
    ws.getCell(r, 1).value = i + 1;
    ws.getCell(r, 2).value = u.usedAt ?? null;
    ws.getCell(r, 2).numFmt = "yyyy-mm-dd";
    ws.getCell(r, 3).value = u.desc ?? "";
    ws.getCell(r, 4).value = u.payee ?? "";
    const ci = cats.indexOf(u.category);
    if (ci >= 0) ws.getCell(r, FIRST + ci).value = u.amountKWon ?? 0;
    ws.getCell(r, vatCol).value = u.vatKWon ?? 0;
    ws.getCell(r, totCol).value = u.grossKWon ?? ((u.amountKWon ?? 0) + (u.vatKWon ?? 0));
    for (let c = 1; c <= totCol; c++) {
      const cell = ws.getCell(r, c); cell.border = border;
      if (c >= FIRST) cell.numFmt = num;
      if (c === 1 || c === 2) cell.alignment = { horizontal: "center" };
    }
  });

  ws.getColumn(1).width = 5; ws.getColumn(2).width = 12; ws.getColumn(3).width = 22; ws.getColumn(4).width = 18;
  for (let c = FIRST; c <= totCol; c++) ws.getColumn(c).width = 13;
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}
