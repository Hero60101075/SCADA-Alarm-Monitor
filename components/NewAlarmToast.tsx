"use client";

import { useEffect, useState, type ReactNode } from "react";
import { BellRing, ChevronRight, X } from "lucide-react";
import { SEVERITY_LABEL_TH, SeverityDot } from "@/components/SeverityBadge";
import type { Severity } from "@/lib/types";

export interface ToastAlarm {
  id: string;
  point: string;
  sub: string;
  severity: Severity | null;
}

const SHOW_MAX = 4;
const HIDE_MS = 8000;
/** มี CRITICAL → แสดงนานขึ้น */
const HIDE_CRITICAL_MS = 15000;

const RANK: Record<Severity | "PENDING", number> = { CRITICAL: 0, WARNING: 1, INFO: 2, PENDING: 3 };
const ACCENT: Record<Severity | "PENDING", string> = {
  CRITICAL: "border-l-red-600",
  WARNING: "border-l-amber-500",
  INFO: "border-l-info-500",
  PENDING: "border-l-slate-400",
};

interface ToastState {
  prev: ToastAlarm[];
  items: ToastAlarm[];
  open: boolean;
  /** เพิ่มทุกครั้งที่มี alarm ใหม่ — ใช้เริ่มนับเวลาปิดใหม่ */
  version: number;
}

/**
 * popup มุมบนขวา แจ้งว่ามี alarm ใหม่กี่รายการ และเป็น point อะไร
 * - ส่ง alarms (array ใหม่) ทุกครั้งที่มี alarm เข้ามาใหม่ ถ้า popup ยังเปิดอยู่จะรวมกับรายการเดิม
 * - ปิดเองหลัง 8 วินาที (15 วินาทีถ้ามี CRITICAL) หยุดนับเมื่อเอาเมาส์ชี้ หรือกดปิด
 * - คลิกหัวข้อ = ไปที่ alarm ที่รุนแรงที่สุด, คลิกแต่ละรายการ = ไปที่ alarm นั้น (onSelect)
 */
export function NewAlarmToast({
  alarms,
  onSelect,
  selectHint = "คลิกเพื่อดูรายละเอียด",
  showSeverity = true,
}: {
  alarms: ToastAlarm[];
  /** false = แสดงเฉพาะจำนวนและชื่อ point (alarm ที่ยังไม่ผ่านการวิเคราะห์ เช่น จากหน้าจำลอง /sld) */
  showSeverity?: boolean;
  /** ไปที่ alarm ที่คลิก (popup ปิดเองหลังคลิก) */
  onSelect?: (a: ToastAlarm) => void;
  selectHint?: string;
}) {
  const [t, setT] = useState<ToastState>({ prev: alarms, items: [], open: false, version: 0 });
  const [hover, setHover] = useState(false);

  // รับ alarm ชุดใหม่ (ปรับ state ระหว่าง render ตามแนวทางของ React)
  if (t.prev !== alarms) {
    if (alarms.length === 0) {
      setT({ ...t, prev: alarms });
    } else {
      const base = t.open ? t.items : [];
      const ids = new Set(alarms.map((a) => a.id));
      setT({ prev: alarms, items: [...alarms, ...base.filter((a) => !ids.has(a.id))], open: true, version: t.version + 1 });
    }
  }

  const hasCritical = showSeverity && t.items.some((a) => a.severity === "CRITICAL");

  useEffect(() => {
    if (!t.open || hover) return;
    const timer = window.setTimeout(() => setT((s) => ({ ...s, open: false })), hasCritical ? HIDE_CRITICAL_MS : HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [t.open, t.version, hover, hasCritical]);

  const sorted = showSeverity
    ? [...t.items].sort((a, b) => RANK[a.severity ?? "PENDING"] - RANK[b.severity ?? "PENDING"])
    : t.items;
  const top = sorted[0]?.severity ?? "PENDING";
  const counts = (["CRITICAL", "WARNING", "INFO", "PENDING"] as const)
    .map((k) => ({ k, n: t.items.filter((a) => (a.severity ?? "PENDING") === k).length }))
    .filter((c) => c.n > 0);
  const subs = Array.from(new Set(t.items.map((a) => a.sub)));
  const summary = `Alarm ใหม่ ${t.items.length} รายการ`;

  const select = (a: ToastAlarm | undefined) => {
    if (!a || !onSelect) return;
    setT((s) => ({ ...s, open: false }));
    setHover(false);
    onSelect(a);
  };
  const clickable = onSelect !== undefined;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-end px-3 sm:right-4 sm:left-auto sm:px-0 lg:right-6">
      {/* live region อยู่ตลอด เพื่อให้ screen reader อ่านเมื่อเนื้อหาเปลี่ยน */}
      <div role={hasCritical ? "alert" : "status"} aria-live={hasCritical ? "assertive" : "polite"} className="w-full max-w-md">
        {t.open && t.items.length > 0 && (
          <div
            key={t.version}
            onMouseEnter={() => setHover(true)}
            onMouseLeave={() => setHover(false)}
            className={`toast-in pointer-events-auto rounded-xl border-l-4 bg-white/95 px-4 py-3 shadow-[0_0_0_1px_rgb(15_23_42/0.08),0_18px_40px_-16px_rgb(15_23_42/0.4)] backdrop-blur-md ${showSeverity ? ACCENT[top] : "border-l-steel-600"}`}
          >
            <div className="flex items-start gap-2.5">
              <BellRing
                aria-hidden
                className={`mt-0.5 h-5 w-5 shrink-0 ${hasCritical ? "text-red-600 motion-safe:animate-pulse" : "text-steel-600"}`}
                strokeWidth={1.75}
              />
              <div className="min-w-0 flex-1">
                <SummaryWrap onClick={clickable ? () => select(sorted[0]) : undefined} title={selectHint}>
                  <span className="block text-sm font-semibold text-slate-900">
                    {summary}
                    {subs.length > 0 && <span className="ml-1.5 font-normal text-slate-600">· สถานี {subs.join(", ")}</span>}
                  </span>
                  {showSeverity && (
                  <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-700">
                    {counts.map(({ k, n }) => (
                      <span key={k} className="inline-flex items-center gap-1.5">
                        <SeverityDot severity={k === "PENDING" ? null : k} className="h-2! w-2!" />
                        {SEVERITY_LABEL_TH[k]} {n}
                      </span>
                    ))}
                  </span>
                  )}
                </SummaryWrap>
                <ul className="mt-1.5 -mx-1.5 space-y-0.5">
                  {sorted.slice(0, SHOW_MAX).map((a) => (
                    <li key={a.id}>
                      {clickable ? (
                        <button
                          type="button"
                          onClick={() => select(a)}
                          title={`${a.point} — ${selectHint}`}
                          className="group flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left text-[13px] transition-colors duration-150 hover:bg-steel-50"
                        >
                          {showSeverity ? <SeverityDot severity={a.severity} className="h-2! w-2!" /> : <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-steel-500" />}
                          <span className="min-w-0 flex-1 truncate font-mono text-slate-900">{a.point}</span>
                          <ChevronRight aria-hidden className="h-3.5 w-3.5 shrink-0 text-slate-400 group-hover:text-steel-700" />
                        </button>
                      ) : (
                        <span className="flex items-center gap-2 px-1.5 py-1 text-[13px]">
                          {showSeverity ? <SeverityDot severity={a.severity} className="h-2! w-2!" /> : <span aria-hidden className="h-1.5 w-1.5 shrink-0 rounded-full bg-steel-500" />}
                          <span className="truncate font-mono text-slate-900" title={a.point}>
                            {a.point}
                          </span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
                {sorted.length > SHOW_MAX && (
                  <p className="mt-1 text-xs text-slate-600">และอีก {sorted.length - SHOW_MAX} รายการ</p>
                )}
                {clickable && <p className="mt-1.5 text-[11px] text-slate-500">{selectHint}</p>}
              </div>
              <button
                type="button"
                onClick={() => setT((s) => ({ ...s, open: false }))}
                aria-label="ปิดการแจ้งเตือน"
                className="-mt-1 -mr-2 rounded-md p-1.5 text-slate-500 transition-colors duration-150 hover:bg-slate-100 hover:text-slate-900"
              >
                <X aria-hidden className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/** หัวข้อ popup: เป็นปุ่มเมื่อคลิกได้ (ไปที่ alarm ที่รุนแรงที่สุด) */
function SummaryWrap({ onClick, title, children }: { onClick?: () => void; title: string; children: ReactNode }) {
  if (!onClick) return <div>{children}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      className="-mx-1.5 -my-1 block w-[calc(100%+0.75rem)] rounded-md px-1.5 py-1 text-left transition-colors duration-150 hover:bg-steel-50"
    >
      {children}
    </button>
  );
}
