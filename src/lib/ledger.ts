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
