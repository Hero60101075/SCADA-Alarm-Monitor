/**
 * แบบจำลองสถานี Breaker-and-a-half (1 Bay / 2 Bus) สำหรับหน้าสาธิต /sld
 * ทำงานฝั่งเบราว์เซอร์ทั้งหมด ไม่บันทึกลง Supabase จึงไม่ทำให้ Make / AI / Gmail / LINE ทำงาน
 *
 *   BUS 1 ──DS──[GIS01CB]──DS──●(NA)──DS──[GIS02CB]──DS──●(NB)──DS──[GIS03CB]──DS── BUS 2
 *                               │                         │
 *                          LINE NO.1                  TR1 115/22 kV
 */
import type { PointType } from "@/lib/types";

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
/** แหล่งจ่าย: BUS1/BUS2 = ระบบ 115 kV ผ่านเบย์อื่น, REMOTE = สถานีปลายสาย LINE NO.1 */
export type SourceId = BusId | "REMOTE";
export const SOURCES: readonly SourceId[] = ["BUS1", "BUS2", "REMOTE"];

/** node ที่อยู่ฝั่ง 22 kV */
export const LV_NODES: ReadonlySet<NodeId> = new Set<NodeId>(["TR1LV", "LV22"]);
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

/**
 * ข้อมูลดิบของ alarm แบบเดียวกับที่ระบบ SCADA ส่งมา (ตรงกับช่องในฟอร์มหน้า /test)
 * ไม่มี severity / caption / คำแนะนำ — ส่วนนั้นให้ Make + AI (Gemini) เป็นผู้วิเคราะห์
 */
export interface AlarmSpec {
  point: string;
  point_type: PointType;
  value: number;
  low_th?: number | null;
  high_th?: number | null;
}

export interface SimAlarm extends AlarmSpec {
  id: number;
  /** epoch ms ของเหตุการณ์ (SOE) */
  ts: number;
  /** ที่มา เช่น "Line fault ถาวร · ขั้นที่ 3/6" หรือ "สั่งงานด้วยมือ" */
  origin?: string;
}

export interface SimState {
  sw: Record<SwId, boolean>;
  supply: Record<SourceId, boolean>;
  /** แรงดันที่ตั้งไว้ของแต่ละแหล่งจ่าย (kV ระดับ 115 kV) */
  kv: Record<SourceId, number>;
  /**
   * ระบบฝั่งสถานีปลายทางเทียบกับระบบของสถานีนี้ (ใช้กับ Check Sync)
   * angle = มุมเฟสต่าง (องศา) ณ เวลา t0, slip = ความถี่ต่าง (Hz) — มุมหมุนไปตามเวลาเมื่อ slip ≠ 0
   */
  remote: { angle: number; slip: number; t0: number };
  fault: FaultLoc | null;
  /** CB ที่สั่งงานไม่ได้ (เช่น SF6 lockout, กลไกค้าง) → เหตุผล */
  locked: Partial<Record<SwId, string>>;
  tags: Partial<Record<TagSlot, string>>;
  alarms: SimAlarm[];
  seq: number;
}

export const DEFAULT_KV: Record<SourceId, number> = { BUS1: 115.4, BUS2: 115.1, REMOTE: 113.9 };

/** อัตราส่วนหม้อแปลง TR1 (115/22 kV) */
export const TR_RATIO = 22 / 115;

export function initialState(): SimState {
  return {
    sw: Object.fromEntries(SWITCHES.map((s) => [s, true])) as Record<SwId, boolean>,
    supply: { BUS1: true, BUS2: true, REMOTE: true },
    kv: { ...DEFAULT_KV },
    remote: { angle: 5, slip: 0, t0: 0 },
    fault: null,
    locked: {},
    tags: {},
    alarms: [],
    seq: 0,
  };
}

/** node ที่ต่อถึงจาก start ผ่านสวิตช์ที่ปิดอยู่ (รวม start) */
function reach(s: Pick<SimState, "sw">, start: NodeId): Set<NodeId> {
  const seen = new Set<NodeId>([start]);
  const queue: NodeId[] = [start];
  while (queue.length > 0) {
    const n = queue.pop()!;
    for (const [a, b, sw] of EDGES) {
      if (sw !== null && !s.sw[sw]) continue;
      const next = a === n ? b : b === n ? a : null;
      if (next && !seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}

/** แหล่งจ่ายที่จ่ายถึงแต่ละ node (ใช้แยก "เกาะ" ของระบบสำหรับ Check Sync) */
export function sourcesByNode(s: Pick<SimState, "sw" | "supply">): Map<NodeId, Set<SourceId>> {
  const out = new Map<NodeId, Set<SourceId>>();
  for (const src of SOURCES) {
    if (!s.supply[src]) continue;
    for (const n of reach(s, src)) {
      if (!out.has(n)) out.set(n, new Set());
      out.get(n)!.add(src);
    }
  }
  return out;
}

/** ชุด node ที่มีไฟ: ไล่จากแหล่งจ่าย (BUS1/BUS2 จากเบย์อื่น และสถานีปลายสาย) ผ่านสวิตช์ที่ปิดอยู่ */
export function energized(s: Pick<SimState, "sw" | "supply">): Set<NodeId> {
  return new Set(sourcesByNode(s).keys());
}

/**
 * แรงดัน (kV) ของ node จากแหล่งจ่ายที่ตั้งไว้ — null = ไม่มีไฟ
 * node ที่เป็นแหล่งจ่ายเองใช้ค่าของตัวเอง, node อื่นใช้ค่าเฉลี่ยของแหล่งจ่ายในสถานีนี้ (ถ้าไม่มีจึงใช้ฝั่งปลายสาย)
 * ฝั่ง 22 kV คูณอัตราส่วนหม้อแปลง
 */
export function nodeKv(s: Pick<SimState, "kv" | "supply">, srcs: Map<NodeId, Set<SourceId>>, node: NodeId): number | null {
  const set = srcs.get(node);
  if (!set || set.size === 0) return null;
  let kv: number;
  if ((node === "BUS1" || node === "BUS2" || node === "REMOTE") && set.has(node)) kv = s.kv[node];
  else {
    const local = (["BUS1", "BUS2"] as const).filter((b) => set.has(b));
    kv = local.length > 0 ? local.reduce((t, b) => t + s.kv[b], 0) / local.length : s.kv.REMOTE;
  }
  return LV_NODES.has(node) ? kv * TR_RATIO : kv;
}

/** node สองฝั่งของสวิตช์ [ฝั่ง A, ฝั่ง B] */
export function switchEnds(sw: SwId): [NodeId, NodeId] {
  const e = EDGES.find((x) => x[2] === sw)!;
  return [e[0], e[1]];
}

/* ---------- scenario ---------- */

export type Op =
  | { kind: "sw"; sw: SwId; closed: boolean }
  | { kind: "fault"; loc: FaultLoc | null }
  | { kind: "supply"; bus: SourceId; live: boolean }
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
    kv: { ...s.kv },
    remote: { ...s.remote },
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
  const added = specs.map((a, i): SimAlarm => ({ ...a, id: ++seq, ts: ts + i }));
  return { ...s, seq, alarms: [...s.alarms, ...added] };
}

/* ---------- สั่งงานด้วยมือ (คลิกบนแผนภาพ) ---------- */

export function manualToggle(s: SimState, sw: SwId, ts: number): SimState {
  const reason = s.locked[sw];
  if (reason) return addAlarms(s, [blockedAlarm(sw)], ts);

  // DS: CB ที่เกี่ยวข้องต้องเปิด หรือช่วงนั้นต้องไม่มีไฟทั้งสองฝั่ง (เช่นแยก CB ที่ค้างหลังทริปรอบข้างแล้ว)
  const needOpen = DS_INTERLOCK[sw]?.some((cb) => s.sw[cb]) ?? false;
  if (needOpen && !isDead(s, sw)) return addAlarms(s, [interlockAlarm(sw)], ts);

  const closing = !s.sw[sw];
  let next: SimState = { ...s, sw: { ...s.sw, [sw]: closing } };
  next = addAlarms(next, [switchAlarm(sw, closing)], ts);

  // สับ CB เข้าหาจุดที่ยังมี fault → รีเลย์ทริปทันที (Switch-On-To-Fault)
  if (closing && isCb(sw) && next.fault && energized(next).has(next.fault)) {
    next = { ...next, sw: { ...next.sw, [sw]: false } };
    next = addAlarms(next, sotfAlarms(sw), ts + 30);
  }
  return next;
}

/**
 * เหตุที่สั่งงานไม่ได้ (แสดงใน faceplate ก่อนสั่ง) หรือ null ถ้าสั่งได้
 * ถ้าผู้ใช้ยังสั่ง ระบบจะปฏิเสธและเกิด alarm OPERATION BLOCKED / INTERLOCK ตาม manualToggle
 */
export function commandBlock(s: SimState, sw: SwId): string | null {
  const reason = s.locked[sw];
  if (reason) return `ถูกล็อก: ${reason}`;
  const need = (DS_INTERLOCK[sw] ?? []).filter((cb) => s.sw[cb]);
  if (need.length > 0 && !isDead(s, sw)) return `Interlock: ต้องเปิด ${need.map((c) => SW_POINT[c]).join(", ")} ก่อน`;
  return null;
}

/* ---------- alarm ของการสั่งงานด้วยมือ ---------- */

/** CB/DS ที่ผู้ใช้คลิกสั่งงานได้ (CB สถานีปลายทางสั่งจากที่นี่ไม่ได้) */
export const OPERABLE: readonly SwId[] = SWITCHES.filter((s) => s !== "CBR");

/** สั่งงานอุปกรณ์ที่ถูกล็อก (เหตุผลแสดงบนแผนภาพ ไม่ได้อยู่ใน alarm) */
export function blockedAlarm(sw: SwId): AlarmSpec {
  return { point: `${SW_POINT[sw]} OPERATION BLOCKED`, point_type: "DI", value: 1 };
}

export function interlockAlarm(sw: SwId): AlarmSpec {
  return { point: `${SW_POINT[sw]} INTERLOCK`, point_type: "DI", value: 1 };
}

export function sotfAlarms(sw: SwId): AlarmSpec[] {
  return [{ point: `${SW_POINT[sw]} SWITCH ONTO FAULT TRIP`, point_type: "DI", value: 1 }, switchAlarm(sw, false)];
}

/** ทั้งสองฝั่งของสวิตช์ไม่มีไฟ */
function isDead(s: SimState, sw: SwId): boolean {
  const edge = EDGES.find((e) => e[2] === sw);
  if (!edge) return false;
  const live = energized(s);
  return !live.has(edge[0]) && !live.has(edge[1]);
}

/** สถานะ CB/DS (ST): OPEN = 1, CLOSE = 0 ตามรูปแบบเดียวกับ preset */
export function switchAlarm(sw: SwId, closed: boolean): AlarmSpec {
  return { point: `${SW_POINT[sw]} ${closed ? "CLOSE" : "OPEN"}`, point_type: "ST", value: closed ? 0 : 1 };
}
