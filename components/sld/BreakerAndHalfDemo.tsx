"use client";

import Link from "next/link";
import { useEffect, useMemo, useReducer, useRef, useState, useTransition, type ReactNode } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CircleSlash,
  LoaderCircle,
  Pause,
  Play,
  RotateCcw,
  StepForward,
  Trash2,
  Wrench,
  Zap,
} from "lucide-react";
import { clearSldAlarmsAction, pushSldAlarmsAction } from "@/app/sld/actions";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NewAlarmToast, type ToastAlarm } from "@/components/NewAlarmToast";
import { ALARM_PARAM } from "@/lib/alarm-focus";
import { SeverityBadge } from "@/components/SeverityBadge";
import {
  SUB,
  applyStep,
  energized,
  initialState,
  manualToggle,
  type NodeId,
  type PushStatus,
  type SimAlarm,
  type SimState,
  type Step,
  type SwId,
} from "@/lib/sld/model";
import { SCENARIOS, type Scenario } from "@/lib/sld/scenarios";
import { SLD_COLOR, SingleLineDiagram } from "./SingleLineDiagram";

/* ---------- state ---------- */

interface DemoState {
  sim: SimState;
  /** เพิ่มทุกครั้งที่รีเซ็ต — ผลการส่งที่กลับมาหลังรีเซ็ตจะถูกทิ้ง (id ของ alarm เริ่มนับใหม่) */
  gen: number;
}

type Action =
  | { type: "reset" }
  | { type: "step"; step: Step; baseTs: number; send: boolean }
  | { type: "toggle"; sw: SwId; ts: number; send: boolean }
  | { type: "push"; gen: number; ids: number[]; status: PushStatus; dbIds?: string[] };

/** alarm ที่เพิ่งเพิ่มเข้ามา: ถ้าปิดการส่งไว้ ให้เป็น "off" */
function markNew(prev: SimState, next: SimState, send: boolean): SimState {
  if (send) return next;
  return { ...next, alarms: next.alarms.map((a) => (a.id > prev.seq ? { ...a, push: "off" } : a)) };
}

function reducer(s: DemoState, a: Action): DemoState {
  switch (a.type) {
    case "reset":
      return { sim: initialState(), gen: s.gen + 1 };
    case "step":
      return { ...s, sim: markNew(s.sim, applyStep(s.sim, a.step, a.baseTs), a.send) };
    case "toggle":
      return { ...s, sim: markNew(s.sim, manualToggle(s.sim, a.sw, a.ts), a.send) };
    case "push": {
      if (a.gen !== s.gen) return s;
      // dbIds เรียงตามลำดับเดียวกับ ids
      const at = new Map(a.ids.map((id, i) => [id, i]));
      return {
        ...s,
        sim: {
          ...s.sim,
          alarms: s.sim.alarms.map((x) => {
            const i = at.get(x.id);
            if (i === undefined) return x;
            const dbId = a.dbIds?.[i];
            return dbId ? { ...x, push: a.status, dbId } : { ...x, push: a.status };
          }),
        },
      };
    }
  }
}

interface Runner {
  scenario: Scenario;
  /** index ของขั้นถัดไปที่จะเล่น (= steps.length เมื่อจบ) */
  next: number;
  baseTs: number;
  playing: boolean;
}

const SPEEDS = [
  { id: "slow", label: "ช้า", gap: 2600 },
  { id: "normal", label: "ปกติ", gap: 1500 },
  { id: "fast", label: "เร็ว", gap: 600 },
] as const;
type SpeedId = (typeof SPEEDS)[number]["id"];

/** ชื่อแท็บของ Dashboard ที่เปิดจากหน้านี้ — คลิกครั้งถัดไปใช้แท็บเดิม */
const DASHBOARD_TAB = "scada-dashboard";

/* ---------- component ---------- */

export function BreakerAndHalfDemo() {
  const [{ sim, gen }, dispatch] = useReducer(reducer, undefined, () => ({ sim: initialState(), gen: 0 }));
  const [runner, setRunner] = useState<Runner | null>(null);
  const [speed, setSpeed] = useState<SpeedId>("normal");
  const [send, setSend] = useState(true);
  const [sendError, setSendError] = useState<string | null>(null);
  const live = useMemo(() => energized(sim), [sim]);

  // alarm ที่เพิ่งเกิด → popup ด้านบน (ปรับ state ระหว่าง render เมื่อรายการเปลี่ยน)
  const [toast, setToast] = useState<{ prev: SimAlarm[]; gen: number; lastId: number; fresh: ToastAlarm[] }>(() => ({
    prev: sim.alarms,
    gen,
    lastId: 0,
    fresh: [],
  }));
  if (toast.prev !== sim.alarms) {
    const lastId = toast.gen === gen ? toast.lastId : 0;
    const added = sim.alarms.filter((a) => a.id > lastId);
    setToast({
      prev: sim.alarms,
      gen,
      lastId: added.at(-1)?.id ?? lastId,
      fresh:
        added.length > 0
          ? added.map((a) => ({ id: `${gen}-${a.id}`, point: a.point, sub: SUB, severity: a.severity }))
          : toast.fresh,
    });
  }

  const running = runner !== null && runner.next < runner.scenario.steps.length;
  const gap = SPEEDS.find((s) => s.id === speed)!.gap;

  // เล่นขั้นถัดไปอัตโนมัติ
  useEffect(() => {
    if (!runner || !runner.playing || runner.next >= runner.scenario.steps.length) return;
    const t = setTimeout(() => playNext(runner), runner.next === 0 ? 400 : gap);
    return () => clearTimeout(t);
    // playNext ใช้แค่ dispatch / setRunner (คงที่) และ send
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runner, gap, send]);

  // ส่ง alarm ใหม่ไป Dashboard (ทีละชุด ตามลำดับ)
  const inFlight = useRef(false);
  // เพิ่มค่าเมื่อส่งเสร็จแต่ละชุด เพื่อให้ตรวจ alarm ที่ค้างอยู่อีกรอบ (เช่น ชุดเก่าจบหลังรีเซ็ต)
  const [kick, setKick] = useState(0);
  useEffect(() => {
    if (inFlight.current) return;
    const pending = sim.alarms.filter((a) => a.push === "pending").slice(0, 20);
    if (pending.length === 0) return;
    inFlight.current = true;
    const ids = pending.map((a) => a.id);
    const items = pending.map(({ point, point_type, value, low_th, high_th, caption, severity, action, ts }) => ({
      ts,
      alarm: { point, point_type, value, low_th: low_th ?? null, high_th: high_th ?? null, caption, severity, action },
    }));
    Promise.resolve()
      .then(() => dispatch({ type: "push", gen, ids, status: "sending" }))
      .then(() => pushSldAlarmsAction(items))
      .then(
        (res) => {
          dispatch({ type: "push", gen, ids, status: res.ok ? "sent" : "failed", dbIds: res.ok ? res.ids : undefined });
          setSendError(res.ok ? null : res.error);
        },
        () => {
          dispatch({ type: "push", gen, ids, status: "failed" });
          setSendError("เชื่อมต่อ server ไม่สำเร็จ");
        },
      )
      .finally(() => {
        inFlight.current = false;
        setKick((k) => k + 1);
      });
  }, [sim.alarms, gen, kick]);

  function playNext(r: Runner) {
    const step = r.scenario.steps[r.next];
    if (!step) return;
    dispatch({ type: "step", step, baseTs: r.baseTs, send });
    setRunner({ ...r, next: r.next + 1 });
  }

  function start(scenario: Scenario) {
    dispatch({ type: "reset" });
    // ให้ขั้นสุดท้ายตรงกับ "ตอนนี้" — เวลาเหตุการณ์ที่ส่งไป Dashboard จะไม่อยู่ในอนาคต
    const last = scenario.steps.at(-1)?.at ?? 0;
    setRunner({ scenario, next: 0, baseTs: Date.now() - last, playing: true });
  }

  function reset() {
    dispatch({ type: "reset" });
    setRunner(null);
  }

  /** คลิก popup: เปิด alarm ใน Dashboard แท็บแยก (ใช้แท็บเดิมซ้ำ) ให้ตัวจำลองในแท็บนี้เล่นต่อได้ */
  function openInDashboard(t: ToastAlarm) {
    const a = sim.alarms.find((x) => `${gen}-${x.id}` === t.id);
    if (a?.dbId) {
      window.open(`/?${ALARM_PARAM}=${encodeURIComponent(a.dbId)}`, DASHBOARD_TAB);
    } else if (a && (a.push === "pending" || a.push === "sending")) {
      // ยังส่งไม่เสร็จ → เปิด Dashboard ไว้ก่อน alarm จะขึ้นในรอบอัปเดตถัดไป
      window.open("/", DASHBOARD_TAB);
    } else if (a) {
      // ไม่ได้ส่ง / ส่งไม่สำเร็จ → ไปที่รายการ alarm ล่าสุดในหน้านี้
      const el = document.getElementById(`sld-feed-${a.id}`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.classList.add("feed-flash");
      window.setTimeout(() => el?.classList.remove("feed-flash"), 1600);
    }
  }

  const onToggle = running ? null : (sw: SwId) => dispatch({ type: "toggle", sw, ts: Date.now(), send });
  const lastStep = runner && runner.next > 0 ? runner.scenario.steps[runner.next - 1] : null;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
      <NewAlarmToast
        alarms={toast.fresh}
        onSelect={openInDashboard}
        selectHint={send ? "คลิกเพื่อเปิด alarm ใน Dashboard (แท็บแยก)" : "คลิกเพื่อดูในรายการ alarm ล่าสุด"}
      />

      {/* ---------- ซ้าย: แผนภาพ (ตรึงไว้ ไม่เลื่อนตามหน้า) ---------- */}
      <section
        aria-labelledby="sld-h"
        className="glass sticky top-16 z-10 flex h-[52dvh] flex-col rounded-xl p-3 sm:p-4 lg:h-[calc(100dvh-5rem)]"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="sld-h" className="mr-auto text-sm font-semibold text-slate-900">
            สถานี {SUB} · Breaker-and-a-half (1 Bay, 2 Bus)
          </h2>
          <StatusChips live={live} />
        </div>

        <div aria-live="polite" className="mt-2 min-h-10 rounded-lg bg-white/70 px-3 py-2 text-[13px] leading-snug text-slate-800 ring-1 ring-slate-200/80 ring-inset">
          {lastStep ? (
            <p className="flex gap-1.5">
              <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-steel-600" />
              <span>
                <span className="mr-2 font-mono text-xs text-slate-500 tnum">t = {formatOffset(lastStep.at)}</span>
                {lastStep.note}
              </span>
            </p>
          ) : (
            <p className="text-slate-600">
              {runner
                ? "กำลังเริ่ม…"
                : "สภาพปกติ: ทุก CB และ DS ปิด LINE NO.1 และ TR1 รับไฟจากทั้ง BUS 1 และ BUS 2 — เลือกเหตุการณ์ทางขวา หรือคลิก CB / DS เพื่อสั่งงานเอง"}
            </p>
          )}
        </div>

        <div className="mt-1 min-h-0 flex-1">
          <SingleLineDiagram state={sim} live={live} onToggle={onToggle} />
        </div>
        <Legend interactive={!running} />
      </section>

      {/* ---------- ขวา: เลือกเหตุการณ์ / ควบคุม / ส่ง Dashboard ---------- */}
      <div className="min-w-0 space-y-4">
        <section aria-labelledby="sc-title" className="glass rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="sc-title" className="text-sm font-semibold text-slate-900">เลือกเหตุการณ์จำลอง</h2>
            <div className="flex items-center gap-0.5 text-xs" role="group" aria-label="ความเร็วการเล่น">
              <span className="mr-1 text-slate-600">ความเร็ว</span>
              {SPEEDS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={speed === s.id}
                  onClick={() => setSpeed(s.id)}
                  className={`touch-target rounded-md px-2 py-1 transition-colors duration-150 ${
                    speed === s.id ? "bg-steel-700 font-medium text-white" : "text-slate-700 hover:bg-white"
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>
          <ul className="mt-3 space-y-1.5">
            {SCENARIOS.map((sc) => {
              const active = runner?.scenario.id === sc.id;
              const Icon = sc.kind === "fault" ? Zap : Wrench;
              return (
                <li key={sc.id}>
                  <button
                    type="button"
                    onClick={() => start(sc)}
                    aria-current={active ? "true" : undefined}
                    className={`flex w-full items-start gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors duration-150 ${
                      active
                        ? "border-steel-500 bg-steel-50 shadow-[0_0_0_1px_var(--color-steel-500)]"
                        : "border-slate-200 bg-white/80 hover:border-slate-300 hover:bg-white"
                    }`}
                  >
                    <Icon
                      aria-hidden
                      className={`mt-0.5 h-4 w-4 shrink-0 ${sc.kind === "fault" ? "text-red-600" : "text-amber-600"}`}
                      strokeWidth={1.75}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-slate-900">{sc.title}</span>
                      <span className="mt-0.5 block text-xs leading-snug text-slate-600">{sc.short}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
            <p className="mr-auto text-xs text-slate-600 tnum">
              {runner ? `ขั้นที่ ${runner.next}/${runner.scenario.steps.length}` : "ยังไม่ได้เลือกเหตุการณ์"}
            </p>
            {running && (
              <>
                <ControlButton onClick={() => setRunner({ ...runner, playing: !runner.playing })}>
                  {runner.playing ? <Pause aria-hidden className="h-3.5 w-3.5" /> : <Play aria-hidden className="h-3.5 w-3.5" />}
                  {runner.playing ? "หยุดชั่วคราว" : "เล่นต่อ"}
                </ControlButton>
                <ControlButton onClick={() => playNext({ ...runner, playing: false })}>
                  <StepForward aria-hidden className="h-3.5 w-3.5" />
                  ขั้นถัดไป
                </ControlButton>
              </>
            )}
            <ControlButton onClick={reset}>
              <RotateCcw aria-hidden className="h-3.5 w-3.5" />
              รีเซ็ต
            </ControlButton>
          </div>
          {runner && !running && (
            <p className="mt-3 rounded-lg bg-steel-50 px-3 py-2 text-[13px] text-steel-800 ring-1 ring-steel-200 ring-inset">
              <span className="font-semibold">สรุป: </span>
              {runner.scenario.outcome}
            </p>
          )}
        </section>

        <DashboardPanel
          alarms={sim.alarms}
          send={send}
          onSendChange={setSend}
          error={sendError}
        />
      </div>
    </div>
  );
}

/* ---------- ส่ง alarm ไป Dashboard ---------- */

function DashboardPanel({
  alarms,
  send,
  onSendChange,
  error,
}: {
  alarms: SimAlarm[];
  send: boolean;
  onSendChange: (v: boolean) => void;
  error: string | null;
}) {
  const [confirm, setConfirm] = useState(false);
  const [clearMsg, setClearMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sent = alarms.filter((a) => a.push === "sent").length;
  const recent = alarms.slice(-8).reverse();

  function clear() {
    startTransition(async () => {
      const res = await clearSldAlarmsAction();
      setConfirm(false);
      setClearMsg(res.ok ? `ลบ alarm จำลองออกจาก Dashboard แล้ว ${res.count} รายการ` : res.error);
    });
  }

  return (
    <section aria-labelledby="dash-h" className="glass rounded-xl p-4">
      <div className="flex items-center gap-2">
        <h2 id="dash-h" className="mr-auto text-sm font-semibold text-slate-900">Alarm → Dashboard</h2>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-steel-700 hover:bg-white"
        >
          เปิด Dashboard
          <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
        </Link>
      </div>

      <label className="mt-2 flex cursor-pointer items-start gap-2 text-[13px] text-slate-800">
        <input
          type="checkbox"
          checked={send}
          onChange={(e) => onSendChange(e.target.checked)}
          className="mt-1 h-4 w-4 accent-steel-700"
        />
        <span>
          ส่ง alarm ที่เกิดขึ้นไปแสดงใน Dashboard
          <span className="block text-xs text-slate-600">
            บันทึกพร้อมผลวิเคราะห์ทันที (ai_model = simulated-sld) ไม่เรียก Make / AI และไม่ส่ง Gmail / LINE
          </span>
        </span>
      </label>

      <p className="mt-2 text-xs text-slate-600 tnum">
        ส่งแล้วในรอบนี้ {sent} / {alarms.length} รายการ
      </p>

      {error && (
        <p role="alert" className="mt-2 flex gap-1.5 rounded-md bg-red-50 px-2.5 py-2 text-xs text-red-900 ring-1 ring-red-200 ring-inset">
          <CircleAlert aria-hidden className="mt-px h-3.5 w-3.5 shrink-0 text-red-700" />
          {error}
        </p>
      )}

      {recent.length > 0 && (
        <ol aria-label="alarm ล่าสุด (ใหม่สุดอยู่บน)" className="mt-3 divide-y divide-slate-200/70 rounded-lg bg-white/70 ring-1 ring-slate-200/80 ring-inset">
          {recent.map((a) => (
            <li key={a.id} id={`sld-feed-${a.id}`} className="flex items-start gap-2 px-2.5 py-1.5 transition-colors duration-300">
              <PushIcon status={a.push} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <SeverityBadge severity={a.severity} />
                  <span className="font-mono text-[11px] text-slate-500 tnum">{formatSoe(a.ts)}</span>
                </div>
                {a.dbId ? (
                  <a
                    href={`/?${ALARM_PARAM}=${encodeURIComponent(a.dbId)}`}
                    target={DASHBOARD_TAB}
                    title={`${a.point} — เปิดใน Dashboard`}
                    className="mt-0.5 block truncate font-mono text-xs text-slate-900 underline decoration-slate-300 underline-offset-2 hover:text-steel-700 hover:decoration-steel-500"
                  >
                    {a.point}
                  </a>
                ) : (
                  <p className="mt-0.5 truncate font-mono text-xs text-slate-900" title={a.point}>
                    {a.point}
                  </p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
        <button
          type="button"
          onClick={() => {
            setClearMsg(null);
            setConfirm(true);
          }}
          className="touch-target inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-red-700 transition-colors duration-150 hover:bg-red-50"
        >
          <Trash2 aria-hidden className="h-3.5 w-3.5" />
          ลบ alarm จำลองออกจาก Dashboard
        </button>
        {clearMsg && <p role="status" className="text-xs text-slate-700">{clearMsg}</p>}
      </div>

      <ConfirmDialog
        open={confirm}
        title="ลบ alarm จำลองออกจาก Dashboard?"
        confirmLabel="ลบทั้งหมด"
        tone="danger"
        pending={pending}
        onConfirm={clear}
        onCancel={() => setConfirm(false)}
      >
        <p>
          ลบทุก alarm ที่ส่งจากหน้าจำลองนี้ (ai_model = simulated-sld) ของผู้ใช้ทุกคน — alarm จริงและ alarm จากหน้าทดสอบไม่ถูกลบ
        </p>
      </ConfirmDialog>
    </section>
  );
}

function PushIcon({ status }: { status: PushStatus }) {
  const cls = "mt-0.5 h-4 w-4 shrink-0";
  switch (status) {
    case "sent":
      return <CircleCheck role="img" aria-label="ส่งไป Dashboard แล้ว" className={`${cls} text-emerald-600`} strokeWidth={1.75} />;
    case "failed":
      return <CircleAlert role="img" aria-label="ส่งไม่สำเร็จ" className={`${cls} text-red-600`} strokeWidth={1.75} />;
    case "off":
      return <CircleSlash role="img" aria-label="ไม่ได้ส่ง (ปิดการส่งไว้)" className={`${cls} text-slate-400`} strokeWidth={1.75} />;
    default:
      return (
        <LoaderCircle role="img" aria-label="กำลังส่ง" className={`${cls} text-slate-500 motion-safe:animate-spin`} strokeWidth={1.75} />
      );
  }
}

/* ---------- ส่วนประกอบย่อย ---------- */

function ControlButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="touch-target inline-flex items-center gap-1.5 rounded-md bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 shadow-[0_0_0_1px_rgb(15_23_42/0.1)] transition-colors duration-150 hover:bg-slate-50"
    >
      {children}
    </button>
  );
}

const STATUS: { node: NodeId; label: string }[] = [
  { node: "BUS1", label: "BUS 1" },
  { node: "BUS2", label: "BUS 2" },
  { node: "LINE1", label: "LINE NO.1" },
  { node: "TR1HV", label: "TR1" },
  { node: "LV22", label: "22 kV" },
];

function StatusChips({ live }: { live: Set<NodeId> }) {
  return (
    <ul aria-label="สถานะการจ่ายไฟ" className="flex flex-wrap gap-1.5">
      {STATUS.map(({ node, label }) => {
        const on = live.has(node);
        return (
          <li
            key={node}
            className={`inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset ${
              on ? "bg-steel-50 text-steel-800 ring-steel-200" : "bg-slate-100 text-slate-600 ring-slate-300"
            }`}
          >
            <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: on ? SLD_COLOR.live : SLD_COLOR.dead }} />
            {label}
            <span className="sr-only">{on ? "มีไฟ" : "ไม่มีไฟ"}</span>
            <span aria-hidden className="text-[10px] font-normal opacity-80">{on ? "มีไฟ" : "ดับ"}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Legend({ interactive }: { interactive: boolean }) {
  const item = (swatch: ReactNode, text: string) => (
    <li className="inline-flex items-center gap-1.5">
      {swatch}
      {text}
    </li>
  );
  const line = (c: string) => <span aria-hidden className="h-[3px] w-5 rounded" style={{ background: c }} />;
  const box = (c: string, t: string) => (
    <span aria-hidden className="grid h-4 w-4 place-items-center rounded-[3px] text-[9px] font-semibold text-white" style={{ background: c }}>
      {t}
    </span>
  );
  return (
    <div className="mt-1 border-t border-slate-200/80 pt-2 text-[11px] text-slate-600">
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {item(line(SLD_COLOR.live), "มีไฟ")}
        {item(line(SLD_COLOR.dead), "ไม่มีไฟ")}
        {item(line(SLD_COLOR.hot), "มีกระแส fault")}
        {item(box(SLD_COLOR.closed, "C"), "CB ปิด")}
        {item(box(SLD_COLOR.open, "O"), "CB เปิด")}
        {item(<span aria-hidden className="h-4 w-4 rounded-[3px] border-[3px] border-violet-600" />, "CB ถูกล็อก")}
      </ul>
      <p className="mt-1 hidden sm:block">
        {interactive
          ? "คลิก CB / DS เพื่อสั่งเปิด-ปิด (DS มี interlock: ต้องเปิด CB ที่เกี่ยวข้องก่อน)"
          : "ระหว่างเล่นเหตุการณ์ สั่งงานอุปกรณ์บนแผนภาพไม่ได้"}
      </p>
    </div>
  );
}

const SOE_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function formatSoe(ts: number) {
  return `${SOE_FMT.format(ts)}.${String(ts % 1000).padStart(3, "0")}`;
}

function formatOffset(ms: number) {
  if (ms < 1000) return `+${ms} ms`;
  if (ms < 60000) return `+${(ms / 1000).toFixed(ms % 1000 ? 2 : 0)} s`;
  return `+${Math.round(ms / 60000)} นาที`;
}
