"use client";

import { useRef, useState, useEffect } from "react";
import { StatusBadge, Badge, Section } from "@/components/ui";
import { WithData } from "@/components/FileGate";
import { useAgreementFiles } from "@/lib/agreement-files";
import { useCanEditHere } from "@/lib/access-context";
import { EditableTable, dateStr, type Col } from "@/components/EditableTable";
import DocViewButton from "@/components/DocViewButton";
import { fmtDate, type Patent } from "@/lib/excel";

// 지식재산 유형 — 특허 / 프로그램(저작권) (나중에 상표·디자인 등 추가 가능)
const IP_TYPES = ["특허", "프로그램(저작권)"] as const;
const ipTone = (c: string) => (c.startsWith("프로그램") ? "violet" : c.startsWith("상표") ? "amber" : "blue") as "violet" | "amber" | "blue";

const EMPTY: Patent = {
  category: "특허",
  status: "출원완료", title: "", regNumber: null, appNumber: null, filedAt: null, registeredAt: null,
  owner: "㈜신정개발", inventors: null, claims: null, citations: null, isPCT: false,
  examStatus: null, note: null, projectCode: null,
};
// 연계과제코드는 저장에서 제외(열 삭제)
const toRow = (p: Patent) => ({
  유형: p.category, 상태: p.status, 특허명칭: p.title, 등록번호: p.regNumber, 출원번호: p.appNumber,
  출원일: dateStr(p.filedAt), 등록일: dateStr(p.registeredAt), 특허권자: p.owner, 발명자: p.inventors,
  청구항수: p.claims, 피인용: p.citations, PCT: p.isPCT ? "Y" : "N",
  "진행상태(출원건)": p.examStatus, "연계사업(비고)": p.note,
});
const norm = (s: string) => s.replace(/[\s()·∙\-_]/g, "").toLowerCase();

/** 특허 연도 — 출원일 우선, 없으면 등록일, 없으면 출원/등록번호의 4자리 연도 */
const patentYear = (p: Patent): string => {
  const d = p.filedAt ?? p.registeredAt;
  if (d) return String(d.getUTCFullYear());
  const m = (p.appNumber ?? p.regNumber ?? "").match(/(20\d{2})/);
  return m ? m[1] : "기타";
};

/** 특허 목록 화면출력(인쇄/PDF) — 현재 표시 중인 목록을 표로 인쇄한다 */
function printPatents(rows: Patent[], subtitle: string) {
  const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const dt = (d: Date | null) => { const s = fmtDate(d); return s === "—" ? "" : s; };
  const body = rows.map((p, i) => `<tr>
      <td class="c">${i + 1}</td>
      <td class="c">${esc(p.category)}</td>
      <td class="c">${esc(p.status)}${p.isPCT ? "<br>(PCT)" : ""}</td>
      <td class="l">${esc(p.title)}</td>
      <td class="c">${esc(p.regNumber ?? "")}</td>
      <td class="c">${esc(p.appNumber ?? "")}</td>
      <td class="c">${dt(p.filedAt)}</td>
      <td class="c">${dt(p.registeredAt)}</td>
      <td class="c">${esc(p.owner ?? "")}</td>
      <td class="ln">${esc(p.inventors ?? "")}</td>
      <td class="l">${esc(p.note ?? "")}</td>
    </tr>`).join("");
  const today = new Date();
  const dateK = `${today.getFullYear()}. ${today.getMonth() + 1}. ${today.getDate()}.`;
  const css = `@page{size:A4 landscape;margin:12mm}
    body{font-family:'Malgun Gothic','맑은 고딕',sans-serif;color:#222;margin:0}
    h1{font-size:20px;text-align:center;margin:0 0 4px}
    .sub{text-align:center;color:#555;font-size:12px;margin:0 0 12px}
    table{border-collapse:collapse;width:100%;font-size:11px}
    th,td{border:1px solid #999;padding:4px 6px;vertical-align:middle}
    th{background:#eef2f8;text-align:center;white-space:nowrap}
    td.c{text-align:center;white-space:nowrap} td.l{text-align:left} td.ln{text-align:left;white-space:nowrap}
    .foot{margin-top:14px;text-align:right;font-size:12px;font-weight:bold}`;
  const html = `<h1>지식재산 현황</h1><p class="sub">㈜신정개발 · ${esc(subtitle)} · 출력일 ${dateK}</p>
    <table><thead><tr>
      <th>No</th><th>유형</th><th>상태</th><th>명칭</th><th>등록번호</th><th>출원번호</th><th>출원일</th><th>등록일</th><th>권리자</th><th>발명자·저작자</th><th>비고</th>
    </tr></thead><tbody>${body}</tbody></table>
    <p class="foot">㈜ 신 정 개 발</p>`;
  const ifr = document.createElement("iframe");
  ifr.style.position = "fixed"; ifr.style.right = "0"; ifr.style.bottom = "0"; ifr.style.width = "0"; ifr.style.height = "0"; ifr.style.border = "0";
  document.body.appendChild(ifr);
  const doc = ifr.contentWindow!.document;
  doc.open();
  doc.write(`<!doctype html><html><head><meta charset="utf-8"><title>지식재산현황</title><style>${css}</style></head><body>${html}</body></html>`);
  doc.close();
  ifr.contentWindow!.focus();
  setTimeout(() => { ifr.contentWindow!.print(); setTimeout(() => document.body.removeChild(ifr), 1000); }, 300);
}

/** 특허별 파일 첨부(📎) — 그 특허에 정확히 연결되도록 파일명을 자동 지정해 업로드 */
function AttachBtn({ p }: { p: Patent }) {
  const { uploadNamed, uploading } = useAgreementFiles();
  const inputRef = useRef<HTMLInputElement>(null);
  const onFile = async (f?: File) => {
    if (!f) return;
    const dot = f.name.lastIndexOf(".");
    const ext = dot >= 0 ? f.name.slice(dot) : ".pdf";
    const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
    // 등록건: 등록번호로, PCT: (PCT) 표시로, 그 외 국내출원: 명칭으로 → findCert가 정확히 연결
    const base = p.status === "등록완료" && p.regNumber ? `${p.regNumber} ${p.title}` : p.isPCT ? `${p.title}(PCT)` : p.title;
    await uploadNamed(f, "patents", safe(base) + ext);
  };
  return (
    <>
      <button type="button" title="이 특허에 특허증/문서 첨부"
        onClick={(e) => { e.stopPropagation(); inputRef.current?.click(); }} disabled={uploading}
        className="shrink-0 rounded p-0.5 text-slate-300 transition-colors hover:text-emerald-600 disabled:opacity-50">📎</button>
      <input ref={inputRef} type="file" accept=".pdf,.png,.jpg,.jpeg" className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; void onFile(f); e.target.value = ""; }} />
    </>
  );
}

export default function PatentsPage() {
  const { count, cloud, uploading, error, loadFolder, list, refresh } = useAgreementFiles();
  const canEdit = useCanEditHere();
  const certRef = useRef<HTMLInputElement>(null);
  const [year, setYear] = useState("2025");
  const [kind, setKind] = useState<"전체" | "등록" | "출원">("전체"); // 분류: 등록 / 출원
  const [ipType, setIpType] = useState<string | null>(null); // 유형 선택 전엔 유형 탭만 표시

  // 특허 탭 진입 시 특허증 목록을 새로 읽는다(업로드 직후에도 재로그인 없이 반영)
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const findCert = (p: Patent) => {
    // PCT 특허는 PCT 파일에만, 일반(국내)은 비-PCT 파일에만 연결한다.
    // (제목이 같은 국내출원↔PCT가 서로의 파일을 가져가는 문제 방지)
    const isPctFile = (n: string) => /pct|국제/i.test(n);
    const cands = list("patents").filter((d) => (p.isPCT ? isPctFile(d.name) : !isPctFile(d.name)));
    const findIn = (pattern: string | null) => {
      if (!pattern) return null;
      const q = norm(pattern);
      if (!q) return null;
      return cands.find((d) => norm(d.name).includes(q)) ?? null;
    };
    // 1) 등록번호 → 2) 출원번호 → 3) 특허명 전체 → 4) 특허명 대부분(70%)
    const byNum = p.regNumber ? findIn(p.regNumber) : null;
    if (byNum) return byNum;
    // 출원사실증명원 등은 파일명에 출원번호가 들어가므로 출원번호로도 연결
    const byApp = p.appNumber ? findIn(p.appNumber) : null;
    if (byApp) return byApp;
    const full = norm(p.title);
    const byFull = full.length >= 4 ? findIn(full) : null;
    if (byFull) return byFull;
    // 앞부분만 조금 겹치는 느슨한 매칭은 다른 특허의 파일을 잘못 가져올 수 있어,
    // 특허명칭의 대부분(70% 이상, 최소 8자)이 일치할 때만 연결한다.
    const need = Math.max(8, Math.round(full.length * 0.7));
    const prefix = full.slice(0, need);
    return need <= full.length && prefix.length >= 8 ? findIn(prefix) : null;
  };

  const cols: Col<Patent>[] = [
    { key: "category", label: "유형", type: "select", options: [...IP_TYPES], th: "유형", nowrap: true, view: (p) => <Badge tone={ipTone(p.category)}>{p.category}</Badge> },
    { key: "status", label: "상태", type: "select", options: ["등록완료", "출원완료"], view: (p) => <StatusBadge status={p.status} /> },
    {
      key: "title", label: "특허 명칭", span: true, minWidth: "16rem",
      view: (p) => {
        const cert = findCert(p);
        const name = <>{p.title} {p.isPCT && <Badge tone="cyan">PCT</Badge>}</>;
        // 특허증(문서) 링크 클릭이 행의 수정 모달까지 열지 않도록 전파 차단 + 소유자는 📎로 파일 첨부
        return (
          <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
            {cert ? <DocViewButton doc={cert} label={name} /> : <span className="font-medium">{name}</span>}
            {canEdit && <AttachBtn p={p} />}
          </span>
        );
      },
    },
    { key: "regNumber", label: "등록번호", nowrap: true },
    { key: "appNumber", label: "출원번호", nowrap: true },
    { key: "filedAt", label: "출원일", type: "date" },
    { key: "registeredAt", label: "등록일", type: "date" },
    { key: "note", label: "연계사업(비고)", th: "연계사업", span: true, view: (p) => (p.note ? <Badge tone="blue">{p.note}</Badge> : "—") },
    { key: "owner", label: "특허권자", hide: true },
    { key: "inventors", label: "발명자", span: true, hide: true },
    { key: "claims", label: "청구항수", type: "number", align: "right", hide: true },
    { key: "citations", label: "피인용", type: "number", align: "right", hide: true },
    { key: "isPCT", label: "PCT 국제출원", type: "toggle", hide: true },
    { key: "examStatus", label: "진행상태(출원중)", hide: true },
  ];

  return (
    <WithData>
      {(data) => {
        const years = ["전체", ...Array.from(new Set(data.patents.filter((p) => !ipType || p.category === ipType).map(patentYear))).sort().reverse()];
        const inYear = (p: Patent) => year === "전체" || patentYear(p) === year;
        // 상태(등록/출원) 필터는 '특허' 유형에서만 적용
        const inKind = (p: Patent) => ipType !== "특허" || kind === "전체" || (kind === "등록" ? p.status === "등록완료" : p.status === "출원완료");
        const inType = (p: Patent) => p.category === ipType;
        const match = (p: Patent) => !!ipType && inYear(p) && inKind(p) && inType(p);
        const shown = data.patents.filter(match).length;
        const kindLabel = kind === "등록" ? "등록완료" : kind === "출원" ? "출원완료" : "전체";
        // 유형별 건수(탭 배지용)
        const typeCount = (t: string) => data.patents.filter((p) => p.category === t).length;

        return (
          <Section title={ipType ? `💡 지식재산 — ${ipType} ${shown}건${ipType === "특허" && kind !== "전체" ? ` · ${kindLabel}` : ""}${year !== "전체" ? ` · ${year}년` : ""}` : "💡 지식재산"} sub="유형을 먼저 선택하세요. 특허는 상태·연도로, 프로그램(저작권)은 연도로 조회합니다. 명칭의 '보기 ↗'로 등록증 미리보기, ✎로 수정, '지식재산 추가'로 등록.">
            {/* 유형 필터 — 선택 전엔 이것만 보인다 */}
            <div className="mb-2 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-semibold text-slate-400">유형</span>
              {(IP_TYPES as readonly string[]).map((t) => (
                <button key={t} onClick={() => { setIpType(t); setKind("전체"); setYear("전체"); }} className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${ipType === t ? "bg-violet-600 text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                  {`${t}${typeCount(t) ? ` (${typeCount(t)})` : ""}`}
                </button>
              ))}
            </div>

            {/* 상태(등록/출원) — 특허 유형에서만 */}
            {ipType === "특허" && (
              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-400">상태</span>
                {(["전체", "등록", "출원"] as const).map((k) => (
                  <button key={k} onClick={() => setKind(k)} className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${kind === k ? "bg-teal-600 text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                    {k === "전체" ? "전체" : k === "등록" ? "등록완료" : "출원완료"}
                  </button>
                ))}
              </div>
            )}

            {/* 연도 — 유형 선택 후 표시 */}
            {ipType && (
              <div className="mb-3 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-400">연도</span>
                {years.map((y) => (
                  <button key={y} onClick={() => setYear(y)} className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${year === y ? "bg-blue-600 text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
                    {y === "전체" ? "전체" : `${y}년`}
                  </button>
                ))}
                <button
                  onClick={() => printPatents(data.patents.filter(match), `${ipType}${ipType === "특허" ? ` · ${kindLabel}` : ""}${year === "전체" ? "" : ` · ${year}년`} · ${shown}건`)}
                  className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50">
                  🖨 화면출력(인쇄·PDF)
                </button>
                {ipType === "특허" && (
                  <a href="https://www.kipris.or.kr/khome/search/searchResult.do?tab=patent" target="_blank" rel="noreferrer" className="rounded-lg border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-blue-600 transition-colors hover:bg-blue-50">
                    🔍 KIPRIS 특허검색 ↗
                  </a>
                )}
              </div>
            )}

            {!ipType ? (
              <p className="py-8 text-center text-sm text-slate-400">위에서 <b className="text-slate-600">유형</b>을 선택하세요. (특허 / 프로그램(저작권))</p>
            ) : (
              <>
                {canEdit && (
                  <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2">
                    <p className="text-xs text-emerald-800">🏅 등록증(특허증·저작권 등록증 등)은 파일명에 <b>등록번호</b>(예: 10-2693397) 또는 명칭이 들어가면 자동 연결됩니다{cloud ? ` · ${count}건 로드됨` : ""}. 로그인 사용자만 열람.</p>
                    <button onClick={() => certRef.current?.click()} disabled={uploading} className="ml-auto rounded-md bg-emerald-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-emerald-700 disabled:opacity-50">
                      {uploading ? "업로드 중…" : "등록증 파일 업로드"}
                    </button>
                    <input ref={certRef} type="file" accept=".pdf,.png,.jpg,.jpeg" multiple className="hidden"
                      onChange={(e) => e.target.files && loadFolder(e.target.files, "patents")} />
                  </div>
                )}
                {error && <p className="mb-2 text-sm font-medium text-red-600">⚠ {error}</p>}

                <EditableTable rows={data.patents} rowFilter={match} editColumn sortable cols={cols} sheetName="특허" toSheetRow={toRow} blank={{ ...EMPTY, category: ipType }} requiredKey="title" addLabel="지식재산 추가" entityLabel="지식재산" />
              </>
            )}
          </Section>
        );
      }}
    </WithData>
  );
}
