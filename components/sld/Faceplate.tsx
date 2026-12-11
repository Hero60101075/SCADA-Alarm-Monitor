"use client";

import { useEffect, useState, type ReactNode } from "react";
import { CircleCheck, CircleX, TriangleAlert, X } from "lucide-react";
import { SW_POINT, commandBlock, energized, isCb, type SimState, type SourceId, type SwId } from "@/lib/sld/model";
import {
  KV_RANGE,
  REMOTE_PRESETS,
  VOLT_LIMITS,
  SOURCE_DESC,
  SOURCE_LABEL,
  SYNC_LIMITS,
  remoteAngle,
  syncCheck,
  type SyncResult,
} from "@/lib/sld/sync";
import { HMI_COLOR } from "./SingleLineDiagram";

type Command = "OPEN" | "CLOSE";

/** ทุก 250 ms ขณะเปิดอยู่ — ให้มุมเฟส / synchroscope ขยับลื่นกว่านาฬิกาหลัก (1 วินาที) */
function useFastClock(active: boolean, initial: number | null): number | null {
  const [t, setT] = useState(initial);
  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => setT(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [active]);
  // ใช้ค่าที่ใหม่กว่าระหว่างนาฬิกาเร็วกับนาฬิกาหลัก (กันค่าค้างจากรอบก่อน)
  return active && t !== null && (initial === null || t > initial) ? t : initial;
}

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

function Shell({ title, subtitle, onClose, children }: { title: string; subtitle: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      role="dialog"
      aria-label={`Faceplate ${title}`}
      className="w-64 rounded-md border border-slate-600 bg-[#111821]/95 font-mono text-slate-200 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.8)] backdrop-blur"
    >
      <div className="flex items-center gap-2 border-b border-slate-700 px-3 py-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-semibold text-white">{title}</p>
          <p className="text-[10px] tracking-wider text-slate-400">{subtitle}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="ปิด faceplate"
          className="rounded p-1 text-slate-400 hover:bg-slate-700 hover:text-white"
        >
          <X aria-hidden className="h-4 w-4" />
        </button>
      </div>
      <div className="space-y-2 px-3 py-2.5 text-xs">{children}</div>
    </div>
  );
}

const btn =
  "flex-1 rounded border border-slate-600 bg-slate-800 px-2 py-1.5 text-xs font-semibold tracking-wide text-slate-100 transition-colors duration-150 hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-35";

/* ---------- CB / DS: Select-Before-Operate + Check Sync ---------- */

/**
 * faceplate สั่งงานอุปกรณ์แบบ SCADA: Select-Before-Operate
 * 1) เลือกคำสั่ง OPEN / CLOSE  2) ตรวจเงื่อนไข (CLOSE เบรกเกอร์ = Check Sync)  3) EXECUTE หรือ CANCEL
 * อุปกรณ์ที่ติด interlock / ถูกล็อก / Sync ไม่ผ่าน ยังกดสั่งได้ แต่ระบบจะปฏิเสธและเกิด alarm (เหมือนระบบจริง)
 */
export function Faceplate({
  sw,
  sim,
  now,
  disabled,
  onExecute,
  onClose,
}: {
  sw: SwId;
  sim: SimState;
  now: number | null;
  /** ระหว่างเล่นเหตุการณ์ สั่งงานไม่ได้ */
  disabled: boolean;
  onExecute: () => void;
  onClose: () => void;
}) {
  const [armed, setArmed] = useState<Command | null>(null);
  const closed = sim.sw[sw];
  const block = commandBlock(sim, sw);
  useEscape(onClose);

  // สถานะเปลี่ยน (เช่น ทริปจาก scenario) ระหว่างเลือกคำสั่งไว้ → ยกเลิกการเลือก
  const [seen, setSeen] = useState(closed);
  if (seen !== closed) {
    setSeen(closed);
    setArmed(null);
  }

  const wantsSync = armed === "CLOSE" && isCb(sw);
  const t = useFastClock(wantsSync, now);
  const sync = wantsSync && t !== null ? syncCheck(sim, sw, t) : null;

  const cmdBtn = (cmd: Command) => (
    <button type="button" disabled={disabled || (cmd === "CLOSE") === closed} onClick={() => setArmed(cmd)} className={btn}>
      {cmd}
    </button>
  );

  return (
    <Shell title={SW_POINT[sw]} subtitle={`${isCb(sw) ? "CIRCUIT BREAKER" : "DISCONNECTOR"} · DC1`} onClose={onClose}>
      <p className="flex items-center justify-between">
        <span className="text-slate-400">STATUS</span>
        <span className="font-semibold" style={{ color: closed ? HMI_COLOR.closed : HMI_COLOR.open }}>
          {closed ? "CLOSED" : "OPEN"}
        </span>
      </p>
      {block && <Warn>{block}</Warn>}

      {disabled ? (
        <p className="font-sans text-[11px] text-slate-400">กำลังเล่นเหตุการณ์ — สั่งงานได้หลังจบหรือกดรีเซ็ต</p>
      ) : armed === null ? (
        <div className="flex gap-2">
          {cmdBtn("OPEN")}
          {cmdBtn("CLOSE")}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-center text-[11px] text-amber-300">
            SELECTED: <span className="font-semibold">{armed}</span>
          </p>
          {sync && <SyncPanel sync={sync} />}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                setArmed(null);
                onExecute();
              }}
              className="flex-1 rounded bg-amber-500 px-2 py-1.5 text-xs font-bold tracking-wide text-black hover:bg-amber-400"
            >
              EXECUTE
            </button>
            <button type="button" onClick={() => setArmed(null)} className={`${btn} bg-transparent`}>
              CANCEL
            </button>
          </div>
        </div>
      )}
    </Shell>
  );
}

function Warn({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-1.5 rounded border border-amber-500/50 bg-amber-500/10 px-2 py-1.5 font-sans text-[11px] leading-snug text-amber-300">
      <TriangleAlert aria-hidden className="mt-px h-3.5 w-3.5 shrink-0" />
      {children}
    </p>
  );
}

/** เงื่อนไข Check Sync (25) ก่อนสั่ง CLOSE */
function SyncPanel({ sync }: { sync: SyncResult }) {
  const side = (v: SyncResult["a"]) =>
    v.live
      ? [`${v.kv.toFixed(1)} kV`, `${v.hz.toFixed(2)} Hz`, `${v.angle.toFixed(0)}°`]
      : ["DEAD", "—", "—"];
  const a = side(sync.a);
  const b = side(sync.b);
  const dth = sync.a.live && sync.b.live ? sync.b.angle - sync.a.angle : null;

  return (
    <div className="rounded border border-slate-700 bg-black/30 p-2">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-semibold tracking-wider text-slate-300">CHECK SYNC (25)</span>
        <span className="text-[10px] text-slate-400">{sync.mode}</span>
      </div>

      <div className="flex gap-2">
        <table className="min-w-0 flex-1 text-[10.5px] tnum">
          <thead>
            <tr className="text-slate-400">
              <th className="pb-0.5 text-left font-normal" />
              <th className="pb-0.5 text-right font-normal">{sync.a.label}</th>
              <th className="pb-0.5 text-right font-normal">{sync.b.label}</th>
            </tr>
          </thead>
          <tbody>
            {["V", "f", "θ"].map((k, i) => (
              <tr key={k}>
                <td className="text-slate-500">{k}</td>
                <td className={`text-right ${sync.a.live ? "text-slate-100" : "text-orange-400"}`}>{a[i]}</td>
                <td className={`text-right ${sync.b.live ? "text-slate-100" : "text-orange-400"}`}>{b[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {dth !== null && <Synchroscope angle={dth} window={SYNC_LIMITS.dth} />}
      </div>

      {sync.checks.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 border-t border-slate-700 pt-1.5 text-[10.5px] tnum">
          {sync.checks.map((c) => (
            <li key={c.label} className="flex items-center gap-1.5">
              {c.ok ? (
                <CircleCheck aria-label="ผ่าน" className="h-3 w-3 shrink-0 text-emerald-400" />
              ) : (
                <CircleX aria-label="ไม่ผ่าน" className="h-3 w-3 shrink-0 text-red-400" />
              )}
              <span className="w-5 text-slate-300">{c.label}</span>
              <span className={`flex-1 text-right ${c.ok ? "text-slate-100" : "text-red-300"}`}>
                {c.value.toFixed(c.digits)} {c.unit}
              </span>
              <span className="text-slate-500">
                ≤ {c.limit.toFixed(c.digits)} {c.unit}
              </span>
            </li>
          ))}
        </ul>
      )}

      <p
        className={`mt-1.5 rounded px-1.5 py-1 text-center text-[10.5px] font-semibold tracking-wide ${
          sync.ok ? "bg-emerald-500/15 text-emerald-300" : "bg-red-500/15 text-red-300"
        }`}
      >
        {sync.ok ? "SYNC OK — CLOSE PERMITTED" : "SYNC CHECK FAIL — CLOSE BLOCKED"}
      </p>
      <p className="mt-1 font-sans text-[10.5px] leading-snug text-slate-400">{sync.note}</p>
    </div>
  );
}

/** หน้าปัด synchroscope: เข็มชี้มุมต่าง (ฝั่ง B เทียบฝั่ง A) แถบเขียว = หน้าต่าง Sync */
function Synchroscope({ angle, window: win }: { angle: number; window: number }) {
  const r = 22;
  const rad = ((angle - 90) * Math.PI) / 180;
  const arc = (deg: number) => {
    const t = ((deg - 90) * Math.PI) / 180;
    return `${28 + r * Math.cos(t)} ${28 + r * Math.sin(t)}`;
  };
  const inWin = Math.abs(angle) <= win;
  return (
    <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0" role="img" aria-label={`Synchroscope มุมต่าง ${angle.toFixed(0)} องศา`}>
      <circle cx={28} cy={28} r={r} fill="#05080c" stroke="#334155" />
      <path d={`M ${arc(-win)} A ${r} ${r} 0 0 1 ${arc(win)}`} stroke="#10b981" strokeWidth={4} fill="none" />
      <line
        x1={28}
        y1={28}
        x2={28 + (r - 3) * Math.cos(rad)}
        y2={28 + (r - 3) * Math.sin(rad)}
        stroke={inWin ? "#34d399" : "#f8fafc"}
        strokeWidth={2}
        strokeLinecap="round"
      />
      <circle cx={28} cy={28} r={2} fill="#f8fafc" />
    </svg>
  );
}

/* ---------- แหล่งจ่าย: BUS / LINE มีไฟ-ไม่มีไฟ ---------- */

export function SourceFaceplate({
  src,
  sim,
  now,
  disabled,
  onSet,
  onRemote,
  onVoltage,
  onClose,
}: {
  src: SourceId;
  sim: SimState;
  now: number | null;
  disabled: boolean;
  onSet: (live: boolean) => void;
  onRemote: (angle: number, slip: number) => void;
  onVoltage: (kv: number) => void;
  onClose: () => void;
}) {
  useEscape(onClose);
  const kv = sim.kv[src];
  const on = sim.supply[src] && (src !== "REMOTE" || sim.sw.CBR);
  const node = src === "REMOTE" ? "LINE1" : src;
  const nodeLive = energized(sim).has(node);
  const t = useFastClock(src === "REMOTE" && sim.remote.slip !== 0, now);

  return (
    <Shell title={SOURCE_LABEL[src]} subtitle="SOURCE · SIMULATION" onClose={onClose}>
      <p className="font-sans text-[11px] leading-snug text-slate-400">{SOURCE_DESC[src]}</p>
      <p className="flex items-center justify-between">
        <span className="text-slate-400">SOURCE</span>
        <span className="font-semibold" style={{ color: on ? HMI_COLOR.kv115 : HMI_COLOR.dead }}>
          {on ? "LIVE" : "DEAD"}
        </span>
      </p>
      <p className="flex items-center justify-between">
        <span className="text-slate-400">{src === "REMOTE" ? "LINE" : "BUS"} VOLTAGE</span>
        <span className="font-semibold" style={{ color: nodeLive ? HMI_COLOR.kv115 : HMI_COLOR.dead }}>
          {nodeLive ? "มีไฟ" : "ไม่มีไฟ"}
        </span>
      </p>
      {!on && nodeLive && (
        <p className="font-sans text-[10.5px] leading-snug text-slate-400">ยังมีไฟเพราะรับไฟย้อนผ่าน CB ในเบย์นี้</p>
      )}

      {disabled ? (
        <p className="font-sans text-[11px] text-slate-400">กำลังเล่นเหตุการณ์ — ตั้งค่าได้หลังจบหรือกดรีเซ็ต</p>
      ) : (
        <div className="flex gap-2">
          <button type="button" disabled={on} onClick={() => onSet(true)} className={btn}>
            LIVE
          </button>
          <button type="button" disabled={!on} onClick={() => onSet(false)} className={btn}>
            DEAD
          </button>
        </div>
      )}

      <VoltageSetter kv={kv} disabled={disabled} onChange={onVoltage} />

      {src === "REMOTE" && (
        <div className="space-y-1.5 border-t border-slate-700 pt-2">
          <p className="flex items-center justify-between text-[10.5px]">
            <span className="text-slate-400">REMOTE SYSTEM</span>
            <span className="text-slate-200 tnum">
              θ {(t === null ? sim.remote.angle : remoteAngle(sim, t)).toFixed(0)}° · Δf {sim.remote.slip.toFixed(2)} Hz
            </span>
          </p>
          <div className="grid gap-1">
            {REMOTE_PRESETS.map((p) => {
              const active = sim.remote.angle === p.angle && sim.remote.slip === p.slip;
              return (
                <button
                  key={p.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => onRemote(p.angle, p.slip)}
                  className={`rounded border px-2 py-1 text-left transition-colors duration-150 disabled:opacity-40 ${
                    active ? "border-amber-400 bg-amber-500/10" : "border-slate-700 hover:bg-slate-800"
                  }`}
                >
                  <span className="block text-[11px] font-semibold text-slate-100">{p.label}</span>
                  <span className="block font-sans text-[10px] text-slate-400">{p.desc}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Shell>
  );
}

const KV_PRESETS = [
  { label: "LOW", kv: 110 },
  { label: "NORM", kv: 115 },
  { label: "HIGH", kv: 119 },
] as const;

/** ตั้งแรงดันของแหล่งจ่าย: ปุ่ม −/+ , แถบเลื่อน และค่าที่ใช้บ่อย */
function VoltageSetter({ kv, disabled, onChange }: { kv: number; disabled: boolean; onChange: (kv: number) => void }) {
  const tone = kv < VOLT_LIMITS.low ? "text-sky-300" : kv > VOLT_LIMITS.high ? "text-red-300" : "text-emerald-300";
  const state = kv < VOLT_LIMITS.low ? "LOW" : kv > VOLT_LIMITS.high ? "HIGH" : "NORMAL";
  const step = (d: number) => onChange(Math.round((kv + d) * 10) / 10);
  return (
    <div className="space-y-1.5 border-t border-slate-700 pt-2">
      <p className="flex items-center justify-between text-[10.5px]">
        <span className="text-slate-400">VOLTAGE SET</span>
        <span className="text-slate-500">
          L {VOLT_LIMITS.low} / H {VOLT_LIMITS.high} kV
        </span>
      </p>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || kv <= KV_RANGE.min}
          onClick={() => step(-KV_RANGE.step)}
          aria-label="ลดแรงดัน"
          className="h-7 w-7 rounded border border-slate-600 bg-slate-800 text-sm font-bold hover:bg-slate-700 disabled:opacity-35"
        >
          −
        </button>
        <output className={`flex-1 text-center text-sm font-semibold tnum ${tone}`} aria-live="polite">
          {kv.toFixed(1)} kV <span className="text-[10px] font-normal">{state}</span>
        </output>
        <button
          type="button"
          disabled={disabled || kv >= KV_RANGE.max}
          onClick={() => step(KV_RANGE.step)}
          aria-label="เพิ่มแรงดัน"
          className="h-7 w-7 rounded border border-slate-600 bg-slate-800 text-sm font-bold hover:bg-slate-700 disabled:opacity-35"
        >
          +
        </button>
      </div>
      <input
        type="range"
        min={KV_RANGE.min}
        max={KV_RANGE.max}
        step={KV_RANGE.step}
        value={kv}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label="แรงดันแหล่งจ่าย (kV)"
        className="w-full accent-amber-500 disabled:opacity-40"
      />
      <div className="flex gap-1">
        {KV_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            disabled={disabled}
            aria-pressed={kv === p.kv}
            onClick={() => onChange(p.kv)}
            className={`flex-1 rounded border px-1 py-0.5 text-[10.5px] transition-colors duration-150 disabled:opacity-40 ${
              kv === p.kv ? "border-amber-400 bg-amber-500/10 text-slate-100" : "border-slate-700 text-slate-300 hover:bg-slate-800"
            }`}
          >
            {p.label} {p.kv}
          </button>
        ))}
      </div>
    </div>
  );
}
