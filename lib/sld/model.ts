/**
 * แบบจำลองสถานี Breaker-and-a-half (1 Bay / 2 Bus) สำหรับหน้าสาธิต /sld
 * ทำงานฝั่งเบราว์เซอร์ทั้งหมด ไม่บันทึกลง Supabase จึงไม่ทำให้ Make / AI / Gmail / LINE ทำงาน
 *
 *   BUS 1 ──DS──[GIS01CB]──DS──●(NA)──DS──[GIS02CB]──DS──●(NB)──DS──[GIS03CB]──DS── BUS 2
 *                               │                         │
 *                          LINE NO.1                  TR1 115/22 kV
 */
import type { PointType, Severity } from "@/lib/types";

export const SUB = "DC1";

/* ---------- topology ---------- */

export const SWITCHES = [
  "DS11", "CB1", "DS12",
  "DS21", "CB2", "DS22",
  "DS31", "CB3", "DS32",
  "DSL1", "DST1", "CBLV", "CBR",
] as const;
export type SwId = (typeof SWITCHES)[number];

export type NodeId =
  | "BUS1" | "n11" | "n12" | "NA"
  | "n21" | "n22" | "NB"
  | "n31" | "n32" | "BUS2"
  | "LINE1" | "REMOTE" | "TR1HV" | "TR1LV" | "LV22";

export type BusId = "BUS1" | "BUS2";
export type FaultLoc = "LINE1" | "TR1HV" | "BUS1" | "BUS2";
/** ตำแหน่งที่แสดงป้ายรีเลย์/สถานะอุปกรณ์บนแผนภาพ */
export type TagSlot = "CB1" | "CB2" | "CB3" | "LINE1" | "TR1" | "BUS1" | "BUS2";

export const isCb = (sw: SwId) => sw.startsWith("CB");

/** ชื่อ point ตามระบบ SCADA (ใช้รูปแบบเดียวกับ preset ในหน้า /test) */
export const SW_POINT: Record<SwId, string> = {
  DS11: "GIS01 DS-1", CB1: "GIS01CB", DS12: "GIS01 DS-2",
  DS21: "GIS02 DS-1", CB2: "GIS02CB", DS22: "GIS02 DS-2",
  DS31: "GIS03 DS-1", CB3: "GIS03CB", DS32: "GIS03 DS-2",
  DSL1: "LINE NO.1 DS", DST1: "TR1 HV DS", CBLV: "TR1 22KV CB", CBR: "LINE NO.1 REMOTE CB",
};

/** [ปลาย A, ปลาย B, สวิตช์ที่อยู่ระหว่างกลาง (null = ต่อถึงกันตลอด)] */
const EDGES: readonly [NodeId, NodeId, SwId | null][] = [
  ["BUS1", "n11", "DS11"], ["n11", "n12", "CB1"], ["n12", "NA", "DS12"],
  ["NA", "n21", "DS21"], ["n21", "n22", "CB2"], ["n22", "NB", "DS22"],
  ["NB", "n31", "DS31"], ["n31", "n32", "CB3"], ["n32", "BUS2", "DS32"],
  ["NA", "LINE1", "DSL1"], ["LINE1", "REMOTE", "CBR"],
  ["NB", "TR1HV", "DST1"], ["TR1HV", "TR1LV", null], ["TR1LV", "LV22", "CBLV"],
];

/** DS ปลด/สับได้เมื่อ CB ที่เกี่ยวข้องเปิดอยู่เท่านั้น (interlock กันปลด DS ขณะมีโหลด) */
const DS_INTERLOCK: Partial<Record<SwId, SwId[]>> = {
  DS11: ["CB1"], DS12: ["CB1"],
  DS21: ["CB2"], DS22: ["CB2"],
  DS31: ["CB3"], DS32: ["CB3"],
  DSL1: ["CB1", "CB2"],
  DST1: ["CB2", "CB3", "CBLV"],
};

/* ---------- state ---------- */

export interface AlarmSpec {
  point: string;
  point_type: PointType;
  value: number;
  low_th?: number | null;
  high_th?: number | null;
  /** ALARM / OPEN / CLOSE / NORMAL / ABNORMAL / BLOCKED */
  caption: string;
  severity: Severity;
  /** คำแนะนำสำหรับผู้ควบคุม (หลายข้อคั่นด้วย \n) */
  action: string;
}

/** สถานะการส่งไป Dashboard: pending = รอส่ง, off = ปิดการส่งไว้ */
export type PushStatus = "pending" | "sending" | "sent" | "failed" | "off";

export interface SimAlarm extends AlarmSpec {
  id: number;
  /** epoch ms ของเหตุการณ์ (SOE) */
  ts: number;
  push: PushStatus;
  /** id ใน Dashboard (scada_events.id) เมื่อส่งสำเร็จ */
  dbId?: string;
}

export interface SimState {
  sw: Record<SwId, boolean>;
  supply: Record<BusId, boolean>;
  fault: FaultLoc | null;
  /** CB ที่สั่งงานไม่ได้ (เช่น SF6 lockout, กลไกค้าง) → เหตุผล */
  locked: Partial<Record<SwId, string>>;
  tags: Partial<Record<TagSlot, string>>;
  alarms: SimAlarm[];
  seq: number;
}

export function initialState(): SimState {
  return {
    sw: Object.fromEntries(SWITCHES.map((s) => [s, true])) as Record<SwId, boolean>,
    supply: { BUS1: true, BUS2: true },
    fault: null,
    locked: {},
    tags: {},
    alarms: [],
    seq: 0,
  };
}

/** ชุด node ที่มีไฟ: ไล่จากแหล่งจ่าย (BUS1/BUS2 จากเบย์อื่น และสถานีปลายสาย) ผ่านสวิตช์ที่ปิดอยู่ */
export function energized(s: Pick<SimState, "sw" | "supply">): Set<NodeId> {
  const live = new Set<NodeId>(["REMOTE"]);
  if (s.supply.BUS1) live.add("BUS1");
  if (s.supply.BUS2) live.add("BUS2");
  const queue = [...live];
  while (queue.length > 0) {
    const n = queue.pop()!;
    for (const [a, b, sw] of EDGES) {
      if (sw !== null && !s.sw[sw]) continue;
      const next = a === n ? b : b === n ? a : null;
      if (next && !live.has(next)) {
        live.add(next);
        queue.push(next);
      }
    }
  }
  return live;
}

/* ---------- scenario ---------- */

export type Op =
  | { kind: "sw"; sw: SwId; closed: boolean }
  | { kind: "fault"; loc: FaultLoc | null }
  | { kind: "supply"; bus: BusId; live: boolean }
  | { kind: "lock"; sw: SwId; reason: string | null }
  | { kind: "tag"; slot: TagSlot; label: string | null };

export interface Step {
  /** เวลาของเหตุการณ์นับจากเริ่ม scenario (ms) ใช้เป็นเวลา SOE */
  at: number;
  /** คำบรรยายสำหรับผู้ชม */
  note: string;
  ops?: Op[];
  alarms?: AlarmSpec[];
}

export function applyStep(s: SimState, step: Step, baseTs: number): SimState {
  const next: SimState = {
    ...s,
    sw: { ...s.sw },
    supply: { ...s.supply },
    locked: { ...s.locked },
    tags: { ...s.tags },
  };
  for (const op of step.ops ?? []) {
    switch (op.kind) {
      case "sw":
        next.sw[op.sw] = op.closed;
        break;
      case "fault":
        next.fault = op.loc;
        break;
      case "supply":
        next.supply[op.bus] = op.live;
        break;
      case "lock":
        if (op.reason) next.locked[op.sw] = op.reason;
        else delete next.locked[op.sw];
        break;
      case "tag":
        if (op.label) next.tags[op.slot] = op.label;
        else delete next.tags[op.slot];
        break;
    }
  }
  return addAlarms(next, step.alarms ?? [], baseTs + step.at);
}

export function addAlarms(s: SimState, specs: readonly AlarmSpec[], ts: number): SimState {
  if (specs.length === 0) return s;
  let seq = s.seq;
  const added = specs.map((a, i): SimAlarm => ({ ...a, id: ++seq, ts: ts + i, push: "pending" }));
  return { ...s, seq, alarms: [...s.alarms, ...added] };
}

/* ---------- สั่งงานด้วยมือ (คลิกบนแผนภาพ) ---------- */

export function manualToggle(s: SimState, sw: SwId, ts: number): SimState {
  const reason = s.locked[sw];
  if (reason) return addAlarms(s, [blockedAlarm(sw, reason)], ts);

  // DS: CB ที่เกี่ยวข้องต้องเปิด หรือช่วงนั้นต้องไม่มีไฟทั้งสองฝั่ง (เช่นแยก CB ที่ค้างหลังทริปรอบข้างแล้ว)
  const needOpen = DS_INTERLOCK[sw]?.some((cb) => s.sw[cb]) ?? false;
  if (needOpen && !isDead(s, sw)) return addAlarms(s, [interlockAlarm(sw)], ts);

  const closing = !s.sw[sw];
  let next: SimState = { ...s, sw: { ...s.sw, [sw]: closing } };
  next = addAlarms(next, [switchAlarm(sw, closing, "INFO", MANUAL_WHY)], ts);

  // สับ CB เข้าหาจุดที่ยังมี fault → รีเลย์ทริปทันที (Switch-On-To-Fault)
  if (closing && isCb(sw) && next.fault && energized(next).has(next.fault)) {
    next = { ...next, sw: { ...next.sw, [sw]: false } };
    next = addAlarms(next, sotfAlarms(sw), ts + 30);
  }
  return next;
}

/* ---------- alarm ของการสั่งงานด้วยมือ (ใช้สร้างรายการที่ server ยอมรับด้วย) ---------- */

export const MANUAL_WHY = "สั่งงานโดยผู้ควบคุม";

/** CB/DS ที่ผู้ใช้คลิกสั่งงานได้ (CB สถานีปลายทางสั่งจากที่นี่ไม่ได้) */
export const OPERABLE: readonly SwId[] = SWITCHES.filter((s) => s !== "CBR");

export function blockedAlarm(sw: SwId, reason: string): AlarmSpec {
  const name = SW_POINT[sw];
  return {
    point: `${name} OPERATION BLOCKED`, point_type: "DI", value: 1, caption: "BLOCKED", severity: "WARNING",
    action: `${name} ถูกบล็อกการสั่งงาน: ${reason}\nแก้ไขสาเหตุและรีเซ็ตก่อนสั่งงานอีกครั้ง`,
  };
}

export function interlockAlarm(sw: SwId): AlarmSpec {
  const cbs = (DS_INTERLOCK[sw] ?? []).map((c) => SW_POINT[c]).join(", ");
  return {
    point: `${SW_POINT[sw]} INTERLOCK`, point_type: "DI", value: 1, caption: "BLOCKED", severity: "INFO",
    action: `ปลด/สับ DS ขณะมีกระแสไม่ได้\nต้องเปิด ${cbs} ก่อน (หรือช่วงนั้นต้องไม่มีไฟทั้งสองฝั่ง)`,
  };
}

export function sotfAlarms(sw: SwId): AlarmSpec[] {
  return [
    {
      point: `${SW_POINT[sw]} SWITCH ONTO FAULT TRIP`, point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
      action: "สับเข้าหาจุดที่ยังมี fault รีเลย์สั่งทริปทันที\nห้ามสับซ้ำจนกว่าจะตรวจสอบและแยกจุด fault ออก",
    },
    switchAlarm(sw, false, "CRITICAL", "ทริปโดยรีเลย์ป้องกัน"),
  ];
}

/** ทั้งสองฝั่งของสวิตช์ไม่มีไฟ */
function isDead(s: SimState, sw: SwId): boolean {
  const edge = EDGES.find((e) => e[2] === sw);
  if (!edge) return false;
  const live = energized(s);
  return !live.has(edge[0]) && !live.has(edge[1]);
}

export function switchAlarm(sw: SwId, closed: boolean, severity: Severity, why: string): AlarmSpec {
  const name = SW_POINT[sw];
  return {
    point: `${name} ${closed ? "CLOSE" : "OPEN"}`,
    point_type: "ST",
    value: closed ? 0 : 1,
    caption: closed ? "CLOSE" : "OPEN",
    severity,
    action: `${name} ${closed ? "ปิด (CLOSE)" : "เปิด (OPEN)"} — ${why}`,
  };
}
