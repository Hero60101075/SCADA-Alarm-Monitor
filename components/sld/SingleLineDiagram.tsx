"use client";

import type { KeyboardEvent } from "react";
import { SW_POINT, isCb, type FaultLoc, type NodeId, type SimState, type SwId, type TagSlot } from "@/lib/sld/model";

/* สีตามแนว SCADA: CB ปิด = แดง, เปิด = เขียว / สายมีไฟ = น้ำเงิน, ไม่มีไฟ = เทา, มีกระแส fault = ส้ม */
export const SLD_COLOR = {
  live: "#2f6fb0",
  dead: "#b8c1cc",
  hot: "#ea580c",
  closed: "#dc2626",
  open: "#16a34a",
} as const;

const X = 380; // แกนของเบย์
const Y = {
  BUS1: 60, DS11: 103, CB1: 147, DS12: 190, NA: 233,
  DS21: 277, CB2: 320, DS22: 363, NB: 407,
  DS31: 450, CB3: 493, DS32: 537, BUS2: 580,
} as const;
const H = 13; // ครึ่งความยาวของสัญลักษณ์ DS / CB

interface Props {
  state: SimState;
  live: Set<NodeId>;
  /** null = สั่งงานไม่ได้ (ระหว่างเล่น scenario) */
  onToggle: ((sw: SwId) => void) | null;
}

export function SingleLineDiagram({ state, live, onToggle }: Props) {
  const hotNode: FaultLoc | null = state.fault && live.has(state.fault) ? state.fault : null;
  const color = (n: NodeId) => (n === hotNode ? SLD_COLOR.hot : live.has(n) ? SLD_COLOR.live : SLD_COLOR.dead);

  const wire = (n: NodeId, d: string, width = 3) => (
    <path
      d={d}
      stroke={color(n)}
      strokeWidth={width}
      fill="none"
      strokeLinecap="square"
      className={n === hotNode ? "sld-hot" : undefined}
    />
  );

  const sw = (id: SwId, x: number, y: number, horizontal = false) =>
    isCb(id) ? (
      <Breaker key={id} id={id} x={x} y={y} state={state} onToggle={onToggle} />
    ) : (
      <Disconnector key={id} id={id} x={x} y={y} horizontal={horizontal} state={state} onToggle={onToggle} />
    );

  return (
    <svg
      viewBox="0 0 760 640"
      role="img"
      aria-labelledby="sld-title"
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full select-none font-mono"
    >
      <title id="sld-title">แผนภาพเส้นเดี่ยว Breaker-and-a-half 1 Bay 2 Bus</title>
      <style>{`
        .sld-hot { animation: sld-pulse 0.7s ease-in-out infinite; }
        .sld-blink { animation: sld-pulse 1s steps(2, jump-none) infinite; }
        @keyframes sld-pulse { 50% { opacity: 0.35; } }
        .sld-sw { cursor: pointer; }
        .sld-sw:focus-visible { outline: none; }
        .sld-sw:focus-visible .sld-focus { stroke: #314a63; stroke-width: 2; }
        .sld-sw:hover .sld-focus { stroke: #94a3b8; }
      `}</style>

      {/* ---------- บัส ---------- */}
      {wire("BUS1", `M 140 ${Y.BUS1} H 640`, 7)}
      {wire("BUS2", `M 140 ${Y.BUS2} H 640`, 7)}
      <text x={140} y={Y.BUS1 - 14} className="fill-slate-900 text-[13px] font-semibold">BUS 1 · 115 kV</text>
      <text x={140} y={Y.BUS2 + 26} className="fill-slate-900 text-[13px] font-semibold">BUS 2 · 115 kV</text>
      <SupplyHint y={Y.BUS1} live={state.supply.BUS1} />
      <SupplyHint y={Y.BUS2} live={state.supply.BUS2} />

      {/* ---------- เบย์ (diameter) ---------- */}
      {wire("BUS1", `M ${X} ${Y.BUS1} V ${Y.DS11 - H}`)}
      {wire("n11", `M ${X} ${Y.DS11 + H} V ${Y.CB1 - H}`)}
      {wire("n12", `M ${X} ${Y.CB1 + H} V ${Y.DS12 - H}`)}
      {wire("NA", `M ${X} ${Y.DS12 + H} V ${Y.DS21 - H} M ${X} ${Y.NA} H ${300 + H}`)}
      {wire("n21", `M ${X} ${Y.DS21 + H} V ${Y.CB2 - H}`)}
      {wire("n22", `M ${X} ${Y.CB2 + H} V ${Y.DS22 - H}`)}
      {wire("NB", `M ${X} ${Y.DS22 + H} V ${Y.DS31 - H} M ${X} ${Y.NB} H ${460 - H}`)}
      {wire("n31", `M ${X} ${Y.DS31 + H} V ${Y.CB3 - H}`)}
      {wire("n32", `M ${X} ${Y.CB3 + H} V ${Y.DS32 - H}`)}
      {wire("BUS2", `M ${X} ${Y.DS32 + H} V ${Y.BUS2}`)}
      <circle cx={X} cy={Y.NA} r={4} fill={color("NA")} />
      <circle cx={X} cy={Y.NB} r={4} fill={color("NB")} />

      {/* ---------- LINE NO.1 (ซ้าย) ---------- */}
      {wire("LINE1", `M ${300 - H} ${Y.NA} H ${120 + H}`)}
      {wire("REMOTE", `M ${120 - H} ${Y.NA} H 40`)}
      <path d={`M 52 ${Y.NA - 7} L 40 ${Y.NA} L 52 ${Y.NA + 7}`} stroke={color("REMOTE")} strokeWidth={2} fill="none" />
      <text x={200} y={Y.NA - 12} textAnchor="middle" className="fill-slate-900 text-[12px] font-semibold">LINE NO.1</text>
      <text x={120} y={Y.NA + 30} textAnchor="middle" className="fill-slate-500 text-[10px]">CB สถานีปลายทาง</text>

      {/* ---------- TR1 (ขวา) ---------- */}
      {wire("TR1HV", `M ${460 + H} ${Y.NB} H 528`)}
      <circle cx={545} cy={Y.NB} r={17} fill="white" stroke={color("TR1HV")} strokeWidth={3} className={hotNode === "TR1HV" ? "sld-hot" : undefined} />
      <circle cx={567} cy={Y.NB} r={17} fill="none" stroke={color("TR1LV")} strokeWidth={3} />
      <text x={556} y={Y.NB - 26} textAnchor="middle" className="fill-slate-900 text-[12px] font-semibold">TR1 115/22 kV</text>
      {wire("TR1LV", `M 584 ${Y.NB} H ${640 - H}`)}
      {wire("LV22", `M ${640 + H} ${Y.NB} H 712`)}
      {wire("LV22", `M 712 ${Y.NB - 36} V ${Y.NB + 36}`, 6)}
      <text x={712} y={Y.NB + 54} textAnchor="middle" className="fill-slate-900 text-[11px] font-semibold">22 kV</text>

      {/* ---------- สวิตช์ ---------- */}
      {sw("DS11", X, Y.DS11)}
      {sw("CB1", X, Y.CB1)}
      {sw("DS12", X, Y.DS12)}
      {sw("DS21", X, Y.DS21)}
      {sw("CB2", X, Y.CB2)}
      {sw("DS22", X, Y.DS22)}
      {sw("DS31", X, Y.DS31)}
      {sw("CB3", X, Y.CB3)}
      {sw("DS32", X, Y.DS32)}
      {sw("DSL1", 300, Y.NA, true)}
      {sw("CBR", 120, Y.NA)}
      {sw("DST1", 460, Y.NB, true)}
      {sw("CBLV", 640, Y.NB)}

      {/* ---------- จุด fault ---------- */}
      {state.fault && <FaultMark loc={state.fault} hot={hotNode !== null} />}

      {/* ---------- ป้ายรีเลย์ / สถานะอุปกรณ์ ---------- */}
      {(Object.keys(state.tags) as TagSlot[]).map((slot) => (
        <Tag key={slot} slot={slot} label={state.tags[slot]!} />
      ))}
    </svg>
  );
}

/* ---------- ส่วนประกอบ ---------- */

function SupplyHint({ y, live }: { y: number; live: boolean }) {
  return (
    <g>
      <path d={`M 640 ${y} H 690`} stroke={live ? SLD_COLOR.live : SLD_COLOR.dead} strokeWidth={3} strokeDasharray="4 4" />
      <text x={694} y={y + 4} className="fill-slate-500 text-[10px]">เบย์อื่น</text>
    </g>
  );
}

interface SwitchHandlers {
  role?: "button";
  tabIndex?: number;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** CB สถานีปลายทางสั่งงานจากที่นี่ไม่ได้ */
function switchHandlers(id: SwId, onToggle: Props["onToggle"]): SwitchHandlers {
  if (!onToggle || id === "CBR") return {};
  return {
    role: "button",
    tabIndex: 0,
    className: "sld-sw",
    onClick: () => onToggle(id),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onToggle(id);
      }
    },
  };
}

function Breaker({ id, x, y, state, onToggle }: { id: SwId; x: number; y: number; state: SimState; onToggle: Props["onToggle"] }) {
  const closed = state.sw[id];
  const locked = state.locked[id];
  const fill = closed ? SLD_COLOR.closed : SLD_COLOR.open;
  const label = SW_POINT[id];
  const handlers = switchHandlers(id, onToggle);
  const remote = id === "CBR";
  return (
    <g
      {...handlers}
      aria-label={`${label} ${closed ? "ปิดอยู่" : "เปิดอยู่"}${locked ? ` (ล็อก: ${locked})` : ""}${handlers.role ? " — กดเพื่อสั่งงาน" : ""}`}
    >
      <rect className="sld-focus" x={x - 19} y={y - 19} width={38} height={38} rx={6} fill="transparent" stroke="transparent" />
      <rect x={x - H} y={y - H} width={H * 2} height={H * 2} rx={3} fill={fill} stroke={locked ? "#7c3aed" : "#0f172a"} strokeWidth={locked ? 3 : 1} />
      <text x={x} y={y + 4} textAnchor="middle" className="pointer-events-none fill-white text-[11px] font-semibold">
        {closed ? "C" : "O"}
      </text>
      {!remote && (
        <text x={x + 24} y={y + 4} className="pointer-events-none fill-slate-900 text-[12px] font-semibold">{label}</text>
      )}
    </g>
  );
}

function Disconnector({
  id, x, y, horizontal, state, onToggle,
}: { id: SwId; x: number; y: number; horizontal: boolean; state: SimState; onToggle: Props["onToggle"] }) {
  const closed = state.sw[id];
  const label = SW_POINT[id];
  const handlers = switchHandlers(id, onToggle);
  const stroke = closed ? "#0f172a" : SLD_COLOR.open;
  const short = label.replace(/^GIS0(\d) /, "$1 ");
  return (
    <g {...handlers} aria-label={`${label} ${closed ? "ปิดอยู่" : "เปิดอยู่"}${handlers.role ? " — กดเพื่อสั่งงาน" : ""}`}>
      <g transform={horizontal ? `rotate(-90 ${x} ${y})` : undefined}>
        <rect className="sld-focus" x={x - 15} y={y - H - 4} width={30} height={H * 2 + 8} rx={6} fill="transparent" stroke="transparent" />
        <circle cx={x} cy={y - H} r={2.5} fill={stroke} />
        <circle cx={x} cy={y + H} r={2.5} fill={stroke} />
        <line
          x1={x}
          y1={y + H}
          x2={closed ? x : x + 12}
          y2={closed ? y - H : y - H + 5}
          stroke={stroke}
          strokeWidth={2.5}
          strokeLinecap="round"
        />
      </g>
      {horizontal ? (
        <text x={x} y={y + 28} textAnchor="middle" className="pointer-events-none fill-slate-500 text-[10px]">{short}</text>
      ) : (
        <text x={x + 24} y={y + 4} className="pointer-events-none fill-slate-500 text-[10px]">{short}</text>
      )}
    </g>
  );
}

const FAULT_POS: Record<FaultLoc, [number, number]> = {
  LINE1: [200, Y.NA],
  TR1HV: [545, Y.NB],
  BUS1: [520, Y.BUS1],
  BUS2: [520, Y.BUS2],
};

function FaultMark({ loc, hot }: { loc: FaultLoc; hot: boolean }) {
  const [x, y] = FAULT_POS[loc];
  return (
    <g aria-label="จุดเกิด fault" className={hot ? "sld-blink" : undefined}>
      <path
        d={`M ${x + 3} ${y - 22} L ${x - 8} ${y + 1} L ${x} ${y + 1} L ${x - 4} ${y + 20} L ${x + 9} ${y - 4} L ${x + 1} ${y - 4} Z`}
        fill={hot ? "#facc15" : "#fde68a"}
        stroke="#b45309"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </g>
  );
}

const TAG_POS: Record<TagSlot, [number, number]> = {
  CB1: [X + 24, Y.CB1 + 10],
  CB2: [X + 24, Y.CB2 + 10],
  CB3: [X + 24, Y.CB3 + 10],
  LINE1: [150, Y.NA - 46],
  TR1: [512, Y.NB + 26],
  BUS1: [440, Y.BUS1 + 10],
  BUS2: [440, Y.BUS2 - 28],
};

function Tag({ slot, label }: { slot: TagSlot; label: string }) {
  const [x, y] = TAG_POS[slot];
  const w = label.length * 7 + 12;
  return (
    <g className="pointer-events-none">
      <rect x={x} y={y} width={w} height={17} rx={3} fill="#fef3c7" stroke="#d97706" />
      <text x={x + 6} y={y + 12.5} className="fill-amber-900 text-[11px] font-semibold">{label}</text>
    </g>
  );
}
