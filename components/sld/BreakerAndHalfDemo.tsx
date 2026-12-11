"use client";

import Link from "next/link";
import { useEffect, useMemo, useReducer, useState, useTransition, type ReactNode } from "react";
import { ArrowUpRight, BellRing, ChevronRight, Pause, Play, RotateCcw, Sparkles, StepForward, Trash2, Wrench, Zap } from "lucide-react";
import { clearSldAlarmsAction } from "@/app/sld/actions";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NewAlarmToast, type ToastAlarm } from "@/components/NewAlarmToast";
import { writeHandoff } from "@/lib/sld/handoff";
import { measure } from "@/lib/sld/measure";
import {
  SUB,
  SWITCHES,
  applyStep,
  energized,
  initialState,
  type SimAlarm,
  type SimState,
  type SourceId,
  type Step,
  type SwId,
} from "@/lib/sld/model";
import { SOURCE_LABEL, operate, setRemoteSync, setSource, setVoltage } from "@/lib/sld/sync";
import { SCENARIOS, type Scenario } from "@/lib/sld/scenarios";
import { Faceplate, SourceFaceplate } from "./Faceplate";
import { HMI_COLOR, SingleLineDiagram } from "./SingleLineDiagram";

/* ---------- state ---------- */

interface DemoState {
  sim: SimState;
  /** เพิ่มทุกครั้งที่รีเซ็ต (id ของ alarm เริ่มนับใหม่) — ใช้ทำ id ของ popup ไม่ให้ซ้ำ */
  gen: number;
  /** อุปกรณ์ที่เปลี่ยนสถานะแล้วยังไม่ ACK (กะพริบบน HMI) */
  flash: SwId[];
  /** alarm ที่ id <= ค่านี้ ACK แล้ว */
  ackedUpTo: number;
}

type Action =
  | { type: "reset" }
  | { type: "step"; step: Step; baseTs: number; origin: string }
  | { type: "toggle"; sw: SwId; ts: number }
  | { type: "source"; src: SourceId; live: boolean; ts: number }
  | { type: "remote"; angle: number; slip: number; ts: number }
  | { type: "kv"; src: SourceId; kv: number; ts: number }
  | { type: "ack" };

const initialDemo = (gen: number): DemoState => ({ sim: initialState(), gen, flash: [], ackedUpTo: 0 });

/** ใส่ที่มาให้ alarm ที่เพิ่งเพิ่มเข้ามา และจด CB/DS ที่เปลี่ยนสถานะไว้กะพริบ */
function advance(s: DemoState, next: SimState, origin: string): DemoState {
  const prev = s.sim;
  const changed = SWITCHES.filter((k) => prev.sw[k] !== next.sw[k] && !s.flash.includes(k));
  return {
    ...s,
    flash: changed.length > 0 ? [...s.flash, ...changed] : s.flash,
    sim: { ...next, alarms: next.alarms.map((a) => (a.id > prev.seq ? { ...a, origin } : a)) },
  };
}

function reducer(s: DemoState, a: Action): DemoState {
  switch (a.type) {
    case "reset":
      return initialDemo(s.gen + 1);
    case "step":
      return advance(s, applyStep(s.sim, a.step, a.baseTs), a.origin);
    case "toggle":
      return advance(s, operate(s.sim, a.sw, a.ts), "สั่งงานด้วยมือ");
    case "source":
      return advance(s, setSource(s.sim, a.src, a.live, a.ts), `ตั้งค่าแหล่งจ่าย ${SOURCE_LABEL[a.src]}`);
    case "kv":
      return advance(s, setVoltage(s.sim, a.src, a.kv, a.ts), `ตั้งแรงดัน ${SOURCE_LABEL[a.src]}`);
    case "remote":
      return { ...s, sim: setRemoteSync(s.sim, a.angle, a.slip, a.ts) };
    case "ack":
      return { ...s, flash: [], ackedUpTo: s.sim.seq };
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

/** แท็บหน้าทดสอบ (/test) สำหรับส่ง alarm ที่เลือกให้ Make + AI วิเคราะห์ */
const TEST_TAB = "scada-test";

const HHMM_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/**
 * นำ alarm ไปเติมฟอร์มในหน้า /test (แท็บแยก ใช้แท็บเดิมซ้ำ) — ยังไม่ส่ง
 * ผู้ใช้ต้องตรวจข้อมูลและกดยืนยันในหน้า /test เอง (ผ่านรหัสผ่าน, dialog ยืนยัน, ล็อก 10 วินาที ตามเดิม)
 */
function sendToAiForm(a: SimAlarm) {
  const ok = writeHandoff({
    createdAt: Date.now(),
    origin: a.origin ?? "หน้าจำลอง SLD",
    form: {
      event_time: HHMM_FMT.format(a.ts),
      sub: SUB,
      point: a.point,
      point_type: a.point_type,
      value: String(a.value),
      low_th: a.low_th == null ? "" : String(a.low_th),
      high_th: a.high_th == null ? "" : String(a.high_th),
    },
  });
  if (!ok) {
    window.alert("เบราว์เซอร์ไม่อนุญาตให้บันทึกข้อมูลชั่วคราว (localStorage) จึงส่งข้อมูลไปหน้าทดสอบไม่ได้");
    return;
  }
  window.open("/test", TEST_TAB);
}

/* ---------- component ---------- */

export function BreakerAndHalfDemo() {
  const [{ sim, gen, flash, ackedUpTo }, dispatch] = useReducer(reducer, 0, initialDemo);
  const [runner, setRunner] = useState<Runner | null>(null);
  const [speed, setSpeed] = useState<SpeedId>("normal");
  const [showAll, setShowAll] = useState(false);
  const live = useMemo(() => energized(sim), [sim]);
  /** faceplate ที่เปิดอยู่: CB/DS หรือ แหล่งจ่าย (เปิดได้ทีละอัน) */
  const [selected, setSelected] = useState<{ kind: "sw"; id: SwId } | { kind: "src"; id: SourceId } | null>(null);

  // นาฬิกาของ HMI + จังหวะอัปเดตค่าวัด (ทุก 1 วินาที เหมือนรับค่าจาก RTU)
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, []);
  const tick = now === null ? 0 : Math.floor(now / 1000);
  const meas = useMemo(() => measure(sim, live, tick), [sim, live, tick]);
  const flashSet = useMemo(() => new Set(flash), [flash]);
  const unacked = sim.alarms.filter((a) => a.id > ackedUpTo).length + flash.length;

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
          ? added.map((a) => ({ id: `${gen}-${a.id}`, point: a.point, sub: SUB, severity: null }))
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
  }, [runner, gap]);

  function playNext(r: Runner) {
    const step = r.scenario.steps[r.next];
    if (!step) return;
    const origin = `${r.scenario.title} · ขั้นที่ ${r.next + 1}/${r.scenario.steps.length}`;
    dispatch({ type: "step", step, baseTs: r.baseTs, origin });
    setRunner({ ...r, next: r.next + 1 });
  }

  function start(scenario: Scenario) {
    dispatch({ type: "reset" });
    // ให้ขั้นสุดท้ายตรงกับ "ตอนนี้" — เวลาเหตุการณ์ที่นำไปกรอกฟอร์มจะไม่อยู่ในอนาคต
    const last = scenario.steps.at(-1)?.at ?? 0;
    setRunner({ scenario, next: 0, baseTs: Date.now() - last, playing: true });
  }

  function reset() {
    dispatch({ type: "reset" });
    setRunner(null);
  }

  /** คลิก popup: เลื่อนไปที่ alarm นั้นในรายการทางขวา (กด "ส่งให้ AI" ต่อได้) */
  function showInList(t: ToastAlarm) {
    const a = sim.alarms.find((x) => `${gen}-${x.id}` === t.id);
    if (!a) return;
    const older = sim.alarms.length - sim.alarms.indexOf(a) > LIST_RECENT;
    if (older) setShowAll(true);
    // รอให้รายการแสดงครบก่อน (กรณีเพิ่งเปิด "แสดงทั้งหมด")
    window.setTimeout(() => {
      const el = document.getElementById(`sld-feed-${a.id}`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.classList.add("feed-flash");
      window.setTimeout(() => el?.classList.remove("feed-flash"), 1600);
    }, older ? 50 : 0);
  }

  const execute = (sw: SwId) => dispatch({ type: "toggle", sw, ts: Date.now() });
  const lastStep = runner && runner.next > 0 ? runner.scenario.steps[runner.next - 1] : null;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_23rem] 2xl:grid-cols-[minmax(0,1fr)_26rem]">
      <NewAlarmToast
        alarms={toast.fresh}
        showSeverity={false}
        onSelect={showInList}
        selectHint="คลิกเพื่อดูในรายการ alarm ทางขวา แล้วกด “ส่งให้ AI” เพื่อให้ Make + AI วิเคราะห์"
      />

      {/* ---------- ซ้าย: หน้าจอ HMI (ตรึงไว้ ไม่เลื่อนตามหน้า) ---------- */}
      <section
        aria-labelledby="sld-h"
        className="sticky top-16 z-10 flex h-[56dvh] flex-col overflow-hidden rounded-xl font-mono text-slate-200 shadow-[0_0_0_1px_rgb(0_0_0/0.5),0_18px_40px_-20px_rgb(15_23_42/0.6)] lg:h-[calc(100dvh-5rem)]"
        style={{ background: HMI_COLOR.bg }}
      >
        {/* แถบหัวจอ */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-700/80 bg-[#121a24] px-3 py-1.5 text-[11px]">
          <h2 id="sld-h" className="mr-auto text-[12px] font-semibold tracking-wide text-white">
            {SUB} SUBSTATION · 115 kV DIAMETER 1
          </h2>
          <span className="inline-flex items-center gap-1.5 text-slate-300">
            <span aria-hidden className="h-2 w-2 rounded-full bg-emerald-500" />
            RTU ONLINE
          </span>
          <span className="hidden text-slate-400 sm:inline">REMOTE</span>
          <time className="text-slate-200 tnum" suppressHydrationWarning>
            {now === null ? "--:--:--" : CLOCK_FMT.format(now)}
          </time>
          <button
            type="button"
            onClick={() => dispatch({ type: "ack" })}
            disabled={unacked === 0}
            aria-label={`Acknowledge ทั้งหมด (${unacked} รายการ)`}
            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-semibold tracking-wide transition-colors duration-150 disabled:cursor-default ${
              unacked > 0 ? "bg-red-600 text-white motion-safe:animate-pulse hover:bg-red-500" : "bg-slate-700/60 text-slate-400"
            }`}
          >
            <BellRing aria-hidden className="h-3 w-3" />
            ACK{unacked > 0 && ` (${unacked})`}
          </button>
        </div>

        {/* คำบรรยายเหตุการณ์ (สำหรับผู้ชมการสาธิต) */}
        <div aria-live="polite" className="min-h-9 border-b border-slate-800 px-3 py-1.5 font-sans text-[12.5px] leading-snug text-slate-300">
          {lastStep ? (
            <p className="flex gap-1.5">
              <ChevronRight aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <span>
                <span className="mr-2 font-mono text-[11px] text-amber-300 tnum">t = {formatOffset(lastStep.at)}</span>
                {lastStep.note}
              </span>
            </p>
          ) : (
            <p className="text-slate-400">
              {runner
                ? "กำลังเริ่ม…"
                : "สภาพปกติ: ทุก CB และ DS ปิด — เลือกเหตุการณ์ทางขวา, คลิก CB / DS เพื่อสั่งงาน (CLOSE CB จะแสดง Check Sync) หรือคลิกบัส / สาย LINE เพื่อตั้งค่ามีไฟ-ไม่มีไฟและแรงดัน"}
            </p>
          )}
        </div>

        <div className="relative min-h-0 flex-1 px-1">
          <SingleLineDiagram
            state={sim}
            live={live}
            meas={meas}
            flash={flashSet}
            selected={selected?.kind === "sw" ? selected.id : null}
            onSelect={(id) => setSelected((cur) => (cur?.kind === "sw" && cur.id === id ? null : { kind: "sw", id }))}
            selectedSource={selected?.kind === "src" ? selected.id : null}
            onSelectSource={(id) => setSelected((cur) => (cur?.kind === "src" && cur.id === id ? null : { kind: "src", id }))}
          />
          {selected && (
            <div className="absolute bottom-2 left-2 max-h-full overflow-y-auto">
              {selected.kind === "sw" ? (
                <Faceplate
                  key={selected.id}
                  sw={selected.id}
                  sim={sim}
                  now={now}
                  disabled={running}
                  onExecute={() => execute(selected.id)}
                  onClose={() => setSelected(null)}
                />
              ) : (
                <SourceFaceplate
                  key={selected.id}
                  src={selected.id}
                  sim={sim}
                  now={now}
                  disabled={running}
                  onSet={(v) => dispatch({ type: "source", src: selected.id, live: v, ts: Date.now() })}
                  onRemote={(angle, slip) => dispatch({ type: "remote", angle, slip, ts: Date.now() })}
                  onVoltage={(kv) => dispatch({ type: "kv", src: selected.id, kv, ts: Date.now() })}
                  onClose={() => setSelected(null)}
                />
              )}
            </div>
          )}
        </div>

        {/* alarm line: แสดงเฉพาะรายการล่าสุด 1 บรรทัด */}
        <ol aria-label="alarm ล่าสุดบนหน้าจอ HMI" className="hidden border-t border-slate-700/80 bg-[#070a0e] text-[11px] sm:block">
          {sim.alarms.length === 0 ? (
            <li className="px-3 py-1 text-slate-500">NO ALARMS</li>
          ) : (
            sim.alarms
              .slice(-1)
              .map((a) => {
                const isNew = a.id > ackedUpTo;
                return (
                  <li key={a.id}>
                    <button
                      type="button"
                      onClick={() => showInList({ id: `${gen}-${a.id}`, point: a.point, sub: SUB, severity: null })}
                      className="flex w-full items-center gap-3 px-3 py-0.5 text-left hover:bg-slate-800/70"
                    >
                      <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${isNew ? "bg-amber-400 hmi-dot-blink" : "bg-slate-600"}`} />
                      <span className="text-slate-400 tnum">{formatSoe(a.ts)}</span>
                      <span className="text-slate-500">{SUB}</span>
                      <span className={`min-w-0 flex-1 truncate ${isNew ? "text-white" : "text-slate-400"}`}>{a.point}</span>
                      <span className="text-slate-500">{a.point_type}</span>
                      <span className="w-14 text-right text-slate-300 tnum">{a.value}</span>
                      {isNew && <span className="sr-only">ยังไม่ ACK</span>}
                    </button>
                  </li>
                );
              })
          )}
        </ol>
        <Legend />
      </section>

      {/* ---------- ขวา: เลือกเหตุการณ์ / ควบคุม / รายการ alarm ---------- */}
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

        <AlarmPanel alarms={sim.alarms} showAll={showAll} onShowAllChange={setShowAll} />
      </div>
    </div>
  );
}

/* ---------- รายการ alarm (ข้อมูลดิบ ยังไม่วิเคราะห์) ---------- */

const LIST_RECENT = 8;

function AlarmPanel({
  alarms,
  showAll,
  onShowAllChange,
}: {
  alarms: SimAlarm[];
  showAll: boolean;
  onShowAllChange: (v: boolean) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [clearMsg, setClearMsg] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const rows = (showAll ? alarms : alarms.slice(-LIST_RECENT)).slice().reverse();

  function clear() {
    startTransition(async () => {
      const res = await clearSldAlarmsAction();
      setConfirm(false);
      setClearMsg(res.ok ? `ลบแล้ว ${res.count} รายการ` : res.error);
    });
  }

  return (
    <section aria-labelledby="alarm-h" className="glass rounded-xl p-4">
      <div className="flex items-center gap-2">
        <h2 id="alarm-h" className="mr-auto text-sm font-semibold text-slate-900">
          รายการ Alarm
          <span className="ml-2 font-normal text-slate-600 tnum">{alarms.length} รายการ</span>
        </h2>
        <Link
          href="/"
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-steel-700 hover:bg-white"
        >
          Dashboard
          <ArrowUpRight aria-hidden className="h-3.5 w-3.5" />
        </Link>
      </div>
      <p className="mt-1 text-xs leading-snug text-slate-600">
        ข้อมูลดิบจากอุปกรณ์ ยังไม่ผ่านการวิเคราะห์ — เลือก alarm ที่สนใจแล้วกด <span className="font-medium">“ส่งให้ AI”</span>{" "}
        ระบบจะเติมข้อมูลในฟอร์มหน้าทดสอบ (แท็บแยก) ให้ตรวจและกดยืนยันส่งเข้า Make เอง ระดับความรุนแรงและคำแนะนำมาจาก AI
      </p>

      {rows.length === 0 ? (
        <p className="mt-3 rounded-lg bg-white/70 px-3 py-6 text-center text-sm text-slate-600 ring-1 ring-slate-200/80 ring-inset">
          ยังไม่มี alarm — เลือกเหตุการณ์ด้านบน หรือคลิก CB / DS บนแผนภาพ
        </p>
      ) : (
        <ol
          aria-label="alarm ล่าสุด (ใหม่สุดอยู่บน)"
          className="mt-3 max-h-[28rem] divide-y divide-slate-200/70 overflow-y-auto rounded-lg bg-white/70 ring-1 ring-slate-200/80 ring-inset"
        >
          {rows.map((a) => (
            <li key={a.id} id={`sld-feed-${a.id}`} className="flex items-start gap-2 px-2.5 py-2 transition-colors duration-300">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  <span className="font-mono tnum">{formatSoe(a.ts)}</span>
                  <span className="rounded bg-slate-900/[0.06] px-1 font-mono font-medium text-slate-700">{a.point_type}</span>
                </div>
                <p className="mt-0.5 truncate font-mono text-xs font-medium text-slate-900" title={a.point}>
                  {a.point}
                </p>
                <p className="mt-0.5 font-mono text-[11px] text-slate-600 tnum">{formatValue(a)}</p>
                {a.origin && <p className="mt-0.5 truncate text-[11px] text-slate-500" title={a.origin}>{a.origin}</p>}
              </div>
              <button
                type="button"
                onClick={() => sendToAiForm(a)}
                title="เติมข้อมูล alarm นี้ในฟอร์มหน้าทดสอบ เพื่อส่งให้ Make + AI วิเคราะห์ (ยังไม่ส่งจนกว่าจะกดยืนยัน)"
                aria-label={`ส่ง ${a.point} ให้ AI วิเคราะห์ (เปิดฟอร์มหน้าทดสอบ)`}
                className="touch-target inline-flex shrink-0 items-center gap-1 self-center rounded-md px-1.5 py-1 text-[11px] font-medium text-steel-700 transition-colors duration-150 hover:bg-steel-50"
              >
                <Sparkles aria-hidden className="h-3.5 w-3.5" />
                ส่งให้ AI
              </button>
            </li>
          ))}
        </ol>
      )}
      {alarms.length > LIST_RECENT && (
        <button
          type="button"
          onClick={() => onShowAllChange(!showAll)}
          className="mt-1.5 text-xs font-medium text-steel-700 hover:underline"
        >
          {showAll ? `แสดงเฉพาะ ${LIST_RECENT} รายการล่าสุด` : `แสดงทั้งหมด (${alarms.length})`}
        </button>
      )}
      {alarms.length > 0 && (
        <p className="mt-2 text-[11px] leading-snug text-slate-500">
          การส่งแต่ละครั้งเสีย credit ของ Make / token ของ AI และถ้าผลเป็น CRITICAL จะส่ง Gmail / LINE จริง
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-slate-200/80 pt-3">
        <button
          type="button"
          onClick={() => {
            setClearMsg(null);
            setConfirm(true);
          }}
          className="touch-target inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-red-700 transition-colors duration-150 hover:bg-red-50"
        >
          <Trash2 aria-hidden className="h-3.5 w-3.5" />
          ลบ alarm จำลองเวอร์ชันก่อนออกจาก Dashboard
        </button>
        {clearMsg && <p role="status" className="text-xs text-slate-700">{clearMsg}</p>}
      </div>

      <ConfirmDialog
        open={confirm}
        title="ลบ alarm จำลองเวอร์ชันก่อน?"
        confirmLabel="ลบทั้งหมด"
        tone="danger"
        pending={pending}
        onConfirm={clear}
        onCancel={() => setConfirm(false)}
      >
        <p>
          ลบ alarm ที่หน้าจำลองเวอร์ชันก่อนบันทึกเข้า Dashboard พร้อมผลที่กำหนดไว้เอง (ai_model = simulated-sld) ของผู้ใช้ทุกคน
          — alarm ที่ส่งผ่านหน้าทดสอบและ alarm จริงไม่ถูกลบ
        </p>
      </ConfirmDialog>
    </section>
  );
}

function formatValue(a: SimAlarm) {
  const v = `value ${a.value}`;
  if (a.point_type !== "AI") return v;
  const th = [a.low_th != null && `L ${a.low_th}`, a.high_th != null && `H ${a.high_th}`].filter(Boolean).join(" / ");
  return th ? `${v} · ${th}` : v;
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

function Legend() {
  const item = (swatch: ReactNode, text: string) => (
    <li className="inline-flex items-center gap-1.5">
      {swatch}
      {text}
    </li>
  );
  const line = (c: string) => <span aria-hidden className="h-[3px] w-5" style={{ background: c }} />;
  const box = (c: string) => <span aria-hidden className="h-3 w-3" style={{ background: c }} />;
  return (
    <ul className="hidden flex-wrap gap-x-3.5 gap-y-0.5 border-t border-slate-800 px-3 py-1.5 font-sans text-[10.5px] text-slate-400 sm:flex">
      {item(line(HMI_COLOR.kv115), "มีไฟ")}
      {item(line(HMI_COLOR.dead), "ไม่มีไฟ")}
      {item(<span aria-hidden className="h-[3px] w-5 bg-white hmi-dot-blink" />, "fault")}
      {item(<span aria-hidden className="h-3 w-3 ring-1 ring-slate-100" style={{ background: HMI_COLOR.closed }} />, "CB ปิด")}
      {item(box(HMI_COLOR.open), "CB/DS เปิด")}
      {item(<span aria-hidden className="grid h-3 w-3 place-items-center rounded-sm bg-amber-500 text-[8px] font-bold text-black">L</span>, "ล็อก")}
      {item(<span aria-hidden className="h-3 w-3 bg-slate-300 hmi-dot-blink" />, "เปลี่ยนสถานะ ยังไม่ ACK")}
    </ul>
  );
}

const CLOCK_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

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
