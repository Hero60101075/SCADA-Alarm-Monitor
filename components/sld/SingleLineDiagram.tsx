"use client";

import type { KeyboardEvent } from "react";
import { formatReading, type Measurements, type Reading } from "@/lib/sld/measure";
import {
  LV_NODES,
  SW_POINT,
  isCb,
  type FaultLoc,
  type NodeId,
  type SimState,
  type SourceId,
  type SwId,
  type TagSlot,
} from "@/lib/sld/model";

/**
 * สีแบบหน้าจอ HMI ของ SCADA สถานีไฟฟ้า (พื้นมืด)
 * - สาย / บัส: มีไฟ = แดง, ไม่มีไฟ = ส้ม, มีกระแส fault = ขาวกะพริบ (ทุกระดับแรงดันใช้สีเดียวกัน)
 * - CB ปิด = แดง (ขอบขาว ให้แยกจากสายที่มีไฟ), เปิด = เขียว / DS เปิด = เขียว
 * - อุปกรณ์ที่เปลี่ยนสถานะแล้วยังไม่ ACK จะกะพริบ
 */
export const HMI_COLOR = {
  bg: "#0b1016",
  /** มีไฟ */
  kv115: "#e53935",
  kv22: "#e53935",
  /** ไม่มีไฟ */
  dead: "#f08c00",
  /** มีกระแส fault */
  hot: "#ffffff",
  closed: "#ef2b2b",
  open: "#18b04a",
  text: "#d6dde6",
  dim: "#7d8a99",
} as const;

const X = 380; // แกนของเบย์
const Y = {
  BUS1: 60, DS11: 103, CB1: 147, DS12: 190, NA: 233,
  DS21: 277, CB2: 320, DS22: 363, NB: 407,
  DS31: 450, CB3: 493, DS32: 537, BUS2: 580,
} as const;
const H = 12; // ครึ่งความยาวของสัญลักษณ์ DS / CB

interface Props {
  state: SimState;
  live: Set<NodeId>;
  meas: Measurements;
  /** อุปกรณ์ที่เปลี่ยนสถานะและยังไม่ ACK → กะพริบ */
  flash: ReadonlySet<SwId>;
  /** อุปกรณ์ที่เปิด faceplate อยู่ */
  selected: SwId | null;
  onSelect: (sw: SwId) => void;
  /** แหล่งจ่าย (BUS / LINE) ที่เปิด faceplate อยู่ */
  selectedSource: SourceId | null;
  onSelectSource: (src: SourceId) => void;
}

export function SingleLineDiagram({ state, live, meas, flash, selected, onSelect, selectedSource, onSelectSource }: Props) {
  const hotNode: FaultLoc | null = state.fault && live.has(state.fault) ? state.fault : null;
  const color = (n: NodeId) =>
    n === hotNode ? HMI_COLOR.hot : live.has(n) ? (LV_NODES.has(n) ? HMI_COLOR.kv22 : HMI_COLOR.kv115) : HMI_COLOR.dead;

  const wire = (n: NodeId, d: string, width = 3) => (
    <path d={d} stroke={color(n)} strokeWidth={width} fill="none" strokeLinecap="square" className={n === hotNode ? "hmi-hot" : undefined} />
  );

  const sw = (id: SwId, x: number, y: number, horizontal = false) => {
    const common = { id, x, y, state, flashing: flash.has(id), selected: selected === id, onSelect };
    return isCb(id) ? <Breaker key={id} {...common} /> : <Disconnector key={id} {...common} horizontal={horizontal} />;
  };

  return (
    <svg
      viewBox="0 0 760 640"
      role="img"
      aria-labelledby="sld-title"
      preserveAspectRatio="xMidYMid meet"
      className="h-full w-full select-none font-mono"
    >
      <title id="sld-title">หน้าจอ HMI แผนภาพเส้นเดี่ยว Breaker-and-a-half 1 Bay 2 Bus</title>
      <style>{`
        .hmi-hot { animation: hmi-pulse 0.7s ease-in-out infinite; }
        .hmi-blink { animation: hmi-pulse 0.9s steps(2, jump-none) infinite; }
        @keyframes hmi-pulse { 50% { opacity: 0.25; } }
        .hmi-sw { cursor: pointer; }
        .hmi-sw:focus-visible { outline: none; }
        .hmi-sw:focus-visible .hmi-focus, .hmi-sw:hover .hmi-focus { stroke: #94a3b8; }
        .hmi-label { fill: ${HMI_COLOR.text}; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; }
        .hmi-dim { fill: ${HMI_COLOR.dim}; font-size: 9.5px; letter-spacing: 0.02em; }
      `}</style>

      {/* ---------- บัส ---------- */}
      {wire("BUS1", `M 140 ${Y.BUS1} H 640`, 7)}
      {wire("BUS2", `M 140 ${Y.BUS2} H 640`, 7)}
      <text x={140} y={Y.BUS1 - 14} className="hmi-label">115 kV BUS 1</text>
      <text x={140} y={Y.BUS2 + 24} className="hmi-label">115 kV BUS 2</text>
      <SupplyHint y={Y.BUS1} live={state.supply.BUS1} />
      <SupplyHint y={Y.BUS2} live={state.supply.BUS2} />
      <MeasBox x={556} y={Y.BUS1 + 12} rows={meas.BUS1} />
      <MeasBox x={556} y={Y.BUS2 - 44} rows={meas.BUS2} />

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
      <text x={204} y={Y.NA - 12} textAnchor="middle" className="hmi-label">LINE NO.1</text>
      <text x={40} y={Y.NA - 14} className="hmi-dim">TO REMOTE S/S</text>
      <MeasBox x={140} y={Y.NA + 24} rows={meas.LINE1} />

      {/* ---------- TR1 (ขวา) ---------- */}
      {wire("TR1HV", `M ${460 + H} ${Y.NB} H 528`)}
      <circle
        cx={545}
        cy={Y.NB}
        r={17}
        fill={HMI_COLOR.bg}
        stroke={color("TR1HV")}
        strokeWidth={3}
        className={hotNode === "TR1HV" ? "hmi-hot" : undefined}
      />
      <circle cx={567} cy={Y.NB} r={17} fill="none" stroke={color("TR1LV")} strokeWidth={3} />
      <text x={556} y={Y.NB - 26} textAnchor="middle" className="hmi-label">TR1 115/22 kV</text>
      <MeasBox x={515} y={Y.NB + 28} rows={meas.TR1} />
      {wire("TR1LV", `M 584 ${Y.NB} H ${640 - H}`)}
      {wire("LV22", `M ${640 + H} ${Y.NB} H 712`)}
      {wire("LV22", `M 712 ${Y.NB - 36} V ${Y.NB + 36}`, 6)}
      <text x={712} y={Y.NB - 44} textAnchor="middle" className="hmi-label">22 kV</text>
      <MeasBox x={676} y={Y.NB + 44} rows={meas.LV22} width={72} />

      {/* ---------- จุดคลิกเลือก BUS / LINE มีไฟ-ไม่มีไฟ ---------- */}
      <SourceHit src="BUS1" x={140} y={Y.BUS1} w={610} state={state} selected={selectedSource === "BUS1"} onSelect={onSelectSource} />
      <SourceHit src="BUS2" x={140} y={Y.BUS2} w={610} state={state} selected={selectedSource === "BUS2"} onSelect={onSelectSource} />
      <SourceHit src="REMOTE" x={34} y={Y.NA} w={250} state={state} selected={selectedSource === "REMOTE"} onSelect={onSelectSource} />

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

const SOURCE_NAME: Record<SourceId, string> = { BUS1: "115 kV BUS 1", BUS2: "115 kV BUS 2", REMOTE: "LINE NO.1" };

/** แถบโปร่งใสทับบัส / สาย — คลิกเพื่อเปิด faceplate ตั้งค่ามีไฟ / ไม่มีไฟ */
function SourceHit({
  src,
  x,
  y,
  w,
  state,
  selected,
  onSelect,
}: {
  src: SourceId;
  x: number;
  y: number;
  w: number;
  state: SimState;
  selected: boolean;
  onSelect: (src: SourceId) => void;
}) {
  const on = state.supply[src] && (src !== "REMOTE" || state.sw.CBR);
  return (
    <g
      role="button"
      tabIndex={0}
      className="hmi-sw"
      aria-label={`${SOURCE_NAME[src]} แหล่งจ่าย ${on ? "LIVE" : "DEAD"} — กดเพื่อตั้งค่ามีไฟ / ไม่มีไฟ`}
      onClick={() => onSelect(src)}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(src);
        }
      }}
    >
      <rect
        className="hmi-focus"
        x={x}
        y={y - 9}
        width={w}
        height={18}
        rx={3}
        fill="transparent"
        stroke={selected ? "#f8fafc" : "transparent"}
        strokeDasharray={selected ? "3 2" : undefined}
      />
    </g>
  );
}

function SupplyHint({ y, live }: { y: number; live: boolean }) {
  return (
    <g>
      <path d={`M 640 ${y} H 690`} stroke={live ? HMI_COLOR.kv115 : HMI_COLOR.dead} strokeWidth={3} strokeDasharray="4 4" />
      <text x={694} y={y + 3.5} className="hmi-dim">OTHER BAYS</text>
    </g>
  );
}

const ROW_H = 14;

/** กล่องค่าวัดแบบหน้าจอ SCADA (ตัวเลขชิดขวา หน่วยต่อท้าย) */
function MeasBox({ x, y, rows, width = 84 }: { x: number; y: number; rows: Reading[]; width?: number }) {
  return (
    <g aria-label={rows.map((m) => `${formatReading(m)} ${m.unit}`).join(", ")}>
      <rect x={x} y={y} width={width} height={rows.length * ROW_H + 6} rx={2} fill="#05080c" stroke="#2a3542" />
      {rows.map((m, i) => (
        <g key={m.unit} className={m.abnormal ? "hmi-blink" : undefined}>
          <text
            x={x + width - 38}
            y={y + 14 + i * ROW_H}
            textAnchor="end"
            style={{ fill: m.abnormal ? HMI_COLOR.hot : m.value === null ? HMI_COLOR.dim : "#7ef29a", fontSize: 11 }}
            className="tnum"
          >
            {formatReading(m)}
          </text>
          <text x={x + width - 34} y={y + 14 + i * ROW_H} className="hmi-dim">
            {m.unit}
          </text>
        </g>
      ))}
    </g>
  );
}

interface SwitchProps {
  id: SwId;
  x: number;
  y: number;
  state: SimState;
  flashing: boolean;
  selected: boolean;
  onSelect: (sw: SwId) => void;
}

interface SwitchHandlers {
  role?: "button";
  tabIndex?: number;
  className?: string;
  onClick?: () => void;
  onKeyDown?: (e: KeyboardEvent) => void;
}

/** CB สถานีปลายทางสั่งงานจากที่นี่ไม่ได้ */
function switchHandlers(id: SwId, onSelect: (sw: SwId) => void): SwitchHandlers {
  if (id === "CBR") return {};
  return {
    role: "button",
    tabIndex: 0,
    className: "hmi-sw",
    onClick: () => onSelect(id),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect(id);
      }
    },
  };
}

function Breaker({ id, x, y, state, flashing, selected, onSelect }: SwitchProps) {
  const closed = state.sw[id];
  const locked = state.locked[id];
  const label = SW_POINT[id];
  const handlers = switchHandlers(id, onSelect);
  return (
    <g
      {...handlers}
      aria-label={`${label} ${closed ? "CLOSED" : "OPEN"}${locked ? ` (ล็อก: ${locked})` : ""}${handlers.role ? " — กดเพื่อเปิด faceplate" : ""}`}
    >
      <rect
        className="hmi-focus"
        x={x - 18}
        y={y - 18}
        width={36}
        height={36}
        rx={3}
        fill="transparent"
        stroke={selected ? "#f8fafc" : "transparent"}
        strokeDasharray={selected ? "3 2" : undefined}
      />
      <rect
        x={x - H}
        y={y - H}
        width={H * 2}
        height={H * 2}
        fill={closed ? HMI_COLOR.closed : HMI_COLOR.open}
        stroke={closed ? "#f1f5f9" : "#0b1016"}
        strokeWidth={closed ? 1.5 : 1}
        className={flashing ? "hmi-blink" : undefined}
      />
      {locked && (
        <g className="pointer-events-none">
          <rect x={x + 7} y={y - 21} width={13} height={11} rx={1.5} fill="#f59e0b" />
          <text x={x + 13.5} y={y - 12.5} textAnchor="middle" style={{ fill: "#1c1302", fontSize: 9, fontWeight: 700 }}>
            L
          </text>
        </g>
      )}
      {id !== "CBR" && (
        <text x={x + 22} y={y + 4} className="hmi-label pointer-events-none">
          {label}
        </text>
      )}
    </g>
  );
}

function Disconnector({ id, x, y, horizontal, state, flashing, selected, onSelect }: SwitchProps & { horizontal: boolean }) {
  const closed = state.sw[id];
  const label = SW_POINT[id];
  const handlers = switchHandlers(id, onSelect);
  const stroke = closed ? "#c9d2dc" : HMI_COLOR.open;
  const short = label.replace(/^GIS0(\d) /, "$1 ");
  return (
    <g {...handlers} aria-label={`${label} ${closed ? "CLOSED" : "OPEN"}${handlers.role ? " — กดเพื่อเปิด faceplate" : ""}`}>
      <g transform={horizontal ? `rotate(-90 ${x} ${y})` : undefined}>
        <rect
          className="hmi-focus"
          x={x - 14}
          y={y - H - 4}
          width={28}
          height={H * 2 + 8}
          rx={3}
          fill="transparent"
          stroke={selected ? "#f8fafc" : "transparent"}
          strokeDasharray={selected ? "3 2" : undefined}
        />
        <g className={flashing ? "hmi-blink" : undefined}>
          <circle cx={x} cy={y - H} r={2.5} fill={stroke} />
          <circle cx={x} cy={y + H} r={2.5} fill={stroke} />
          <line
            x1={x}
            y1={y + H}
            x2={closed ? x : x + 11}
            y2={closed ? y - H : y - H + 5}
            stroke={stroke}
            strokeWidth={2.5}
            strokeLinecap="round"
          />
        </g>
      </g>
      {horizontal ? (
        <text x={x} y={y + 26} textAnchor="middle" className="hmi-dim pointer-events-none">
          {short}
        </text>
      ) : (
        <text x={x + 22} y={y + 4} className="hmi-dim pointer-events-none">
          {short}
        </text>
      )}
    </g>
  );
}

const FAULT_POS: Record<FaultLoc, [number, number]> = {
  LINE1: [190, Y.NA],
  TR1HV: [545, Y.NB],
  BUS1: [480, Y.BUS1],
  BUS2: [480, Y.BUS2],
};

function FaultMark({ loc, hot }: { loc: FaultLoc; hot: boolean }) {
  const [x, y] = FAULT_POS[loc];
  return (
    <g aria-label="จุดเกิด fault" className={hot ? "hmi-blink" : undefined}>
      <path
        d={`M ${x + 3} ${y - 22} L ${x - 8} ${y + 1} L ${x} ${y + 1} L ${x - 4} ${y + 20} L ${x + 9} ${y - 4} L ${x + 1} ${y - 4} Z`}
        fill={hot ? "#facc15" : "#a16207"}
        stroke="#fde047"
        strokeWidth={1.2}
        strokeLinejoin="round"
      />
    </g>
  );
}

const TAG_POS: Record<TagSlot, [number, number]> = {
  CB1: [X + 22, Y.CB1 + 9],
  CB2: [X + 22, Y.CB2 + 9],
  CB3: [X + 22, Y.CB3 + 9],
  LINE1: [140, Y.NA - 48],
  TR1: [500, Y.NB - 62],
  BUS1: [400, Y.BUS1 + 12],
  BUS2: [400, Y.BUS2 - 30],
};

/** ป้ายสถานะรีเลย์ / อุปกรณ์ (เช่น 21 Z1 TRIP, SF6 LOCKOUT) */
function Tag({ slot, label }: { slot: TagSlot; label: string }) {
  const [x, y] = TAG_POS[slot];
  const w = label.length * 6.6 + 12;
  return (
    <g className="pointer-events-none">
      <rect x={x} y={y} width={w} height={16} rx={2} fill="#2a1d03" stroke="#f59e0b" />
      <text x={x + 6} y={y + 11.5} style={{ fill: "#fbbf24", fontSize: 10.5, fontWeight: 600 }}>
        {label}
      </text>
    </g>
  );
}
