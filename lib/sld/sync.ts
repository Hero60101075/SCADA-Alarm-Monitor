/**
 * Check Sync (ฟังก์ชัน 25) ก่อนสั่ง CLOSE เบรกเกอร์ + การตั้งค่าแหล่งจ่าย (BUS / LINE มีไฟ-ไม่มีไฟ)
 *
 * แนวคิด
 * - แต่ละฝั่งของ CB ที่เปิดอยู่ได้ไฟจาก "แหล่งจ่าย" ชุดหนึ่ง (BUS1/BUS2 = ระบบของสถานีนี้, REMOTE = ระบบฝั่งปลายสาย)
 * - ถ้าสองฝั่งมีแหล่งจ่ายร่วมกัน (ต่อถึงกันทางอื่นอยู่แล้ว) → ขนานกันอยู่ มุมต่างน้อยมาก
 * - ถ้าฝั่งหนึ่งมีเฉพาะ REMOTE → มุม/ความถี่ต่างตามค่าที่ตั้งไว้ (มุมหมุนตามเวลาเมื่อมี slip)
 * - Live–Live ต้องผ่าน ΔV, Δf, Δθ ตามค่าตั้ง / Live–Dead และ Dead–Live สับได้ / Dead–Dead บล็อก
 */
import {
  LV_NODES,
  SW_POINT,
  addAlarms,
  isCb,
  manualToggle,
  nodeKv,
  sourcesByNode,
  switchEnds,
  type NodeId,
  type SimState,
  type SourceId,
  type SwId,
} from "./model";

/** ค่าตั้งของรีเลย์ 25 */
export const SYNC_LIMITS = { dvPct: 10, df: 0.1, dth: 20 } as const;

/** ชื่อของแต่ละฝั่ง CB (ฝั่ง A = node แรกใน EDGES) */
const SIDE_LABEL: Partial<Record<SwId, [string, string]>> = {
  CB1: ["BUS 1", "LINE NO.1"],
  CB2: ["LINE NO.1", "TR1"],
  CB3: ["TR1", "BUS 2"],
  CBLV: ["TR1 22 kV", "22 kV BUS"],
};

export interface SyncSide {
  label: string;
  live: boolean;
  kv: number;
  hz: number;
  /** องศา เทียบกับระบบของสถานีนี้ */
  angle: number;
}

export interface SyncCheckItem {
  label: string;
  value: number;
  limit: number;
  unit: string;
  digits: number;
  ok: boolean;
}

export type SyncMode = "LIVE / LIVE" | "LIVE / DEAD" | "DEAD / LIVE" | "DEAD / DEAD";

export interface SyncResult {
  a: SyncSide;
  b: SyncSide;
  mode: SyncMode;
  /** มีเฉพาะกรณี Live–Live */
  checks: SyncCheckItem[];
  ok: boolean;
  note: string;
}

/** มุมให้อยู่ในช่วง -180..180 */
function wrap(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

export function remoteAngle(s: SimState, ts: number): number {
  return wrap(s.remote.angle + (360 * s.remote.slip * (ts - s.remote.t0)) / 1000);
}

/** ผล Check Sync ของ CB ที่เปิดอยู่ (null = ไม่ต้องตรวจ: ไม่ใช่ CB, CB ปลายทาง หรือปิดอยู่แล้ว) */
export function syncCheck(s: SimState, sw: SwId, ts: number): SyncResult | null {
  if (!isCb(sw) || sw === "CBR" || s.sw[sw]) return null;
  const [na, nb] = switchEnds(sw);
  const srcs = sourcesByNode(s);
  const [la, lb] = SIDE_LABEL[sw] ?? ["SIDE A", "SIDE B"];

  const side = (node: NodeId, label: string): SyncSide => {
    const set = srcs.get(node);
    const kv = nodeKv(s, srcs, node);
    if (!set || kv === null) return { label, live: false, kv: 0, hz: 0, angle: 0 };
    const local = set.has("BUS1") || set.has("BUS2");
    return local
      ? { label, live: true, kv, hz: 50, angle: 0 }
      : { label, live: true, kv, hz: 50 + s.remote.slip, angle: remoteAngle(s, ts) };
  };
  const a = side(na, la);
  const b = side(nb, lb);

  if (a.live && b.live) {
    // มีแหล่งจ่ายร่วมกัน หรือได้ไฟจากระบบของสถานีนี้ทั้งคู่ (BUS1/BUS2 เชื่อมกันผ่านเบย์อื่น)
    // = ขนานกันอยู่แล้วทางอื่น มุมต่างน้อยมาก
    const local = (n: NodeId) => srcs.get(n)?.has("BUS1") || srcs.get(n)?.has("BUS2");
    const shared = [...(srcs.get(na) ?? [])].some((x) => srcs.get(nb)?.has(x as SourceId)) || (local(na) && local(nb));
    if (shared) b.angle = a.angle + 1.5;
    if (shared) b.hz = a.hz;
    const nominal = LV_NODES.has(na) ? 22 : 115;
    const dv = Math.abs(a.kv - b.kv);
    const df = Math.abs(a.hz - b.hz);
    const dth = Math.abs(wrap(a.angle - b.angle));
    const checks: SyncCheckItem[] = [
      { label: "ΔV", value: dv, limit: (nominal * SYNC_LIMITS.dvPct) / 100, unit: "kV", digits: 1, ok: dv <= (nominal * SYNC_LIMITS.dvPct) / 100 },
      { label: "Δf", value: df, limit: SYNC_LIMITS.df, unit: "Hz", digits: 2, ok: df <= SYNC_LIMITS.df },
      { label: "Δθ", value: dth, limit: SYNC_LIMITS.dth, unit: "°", digits: 1, ok: dth <= SYNC_LIMITS.dth },
    ];
    const ok = checks.every((c) => c.ok);
    return {
      a,
      b,
      mode: "LIVE / LIVE",
      checks,
      ok,
      note: ok
        ? shared
          ? "สองฝั่งเป็นระบบเดียวกัน (เชื่อมกันทางอื่นอยู่แล้ว) — Synchronized"
          : "อยู่ในหน้าต่าง Sync — สับได้"
        : "ไม่อยู่ในหน้าต่าง Sync — คำสั่ง CLOSE จะถูกบล็อก",
    };
  }
  if (a.live !== b.live) {
    return {
      a,
      b,
      mode: a.live ? "LIVE / DEAD" : "DEAD / LIVE",
      checks: [],
      ok: true,
      note: `จ่ายไฟเข้าฝั่งที่ไม่มีไฟ (${a.live ? b.label : a.label}) — อนุญาตตามค่าตั้ง`,
    };
  }
  return { a, b, mode: "DEAD / DEAD", checks: [], ok: false, note: "ไม่มีไฟทั้งสองฝั่ง — ค่าตั้งไม่อนุญาต Dead/Dead" };
}

/** สั่งงานจาก faceplate: CLOSE เบรกเกอร์ต้องผ่าน Check Sync ก่อน ไม่ผ่าน = ปฏิเสธคำสั่งและเกิด alarm */
export function operate(s: SimState, sw: SwId, ts: number): SimState {
  const sync = s.locked[sw] ? null : syncCheck(s, sw, ts);
  if (sync && !sync.ok) {
    return addAlarms(s, [{ point: `${SW_POINT[sw]} SYNC CHECK FAIL`, point_type: "DI", value: 1 }], ts);
  }
  return manualToggle(s, sw, ts);
}

/* ---------- แหล่งจ่าย (BUS / LINE มีไฟ-ไม่มีไฟ) ---------- */

export const SOURCE_LABEL: Record<SourceId, string> = {
  BUS1: "115 kV BUS 1",
  BUS2: "115 kV BUS 2",
  REMOTE: "LINE NO.1",
};

export const SOURCE_DESC: Record<SourceId, string> = {
  BUS1: "แหล่งจ่ายจากระบบ 115 kV ผ่านเบย์อื่นบน BUS 1",
  BUS2: "แหล่งจ่ายจากระบบ 115 kV ผ่านเบย์อื่นบน BUS 2",
  REMOTE: "แหล่งจ่ายจากสถานีปลายสาย (รวม CB ปลายทาง)",
};

const VOLT_POINT: { node: NodeId; point: string }[] = [
  { node: "BUS1", point: "BUS 1 VOLTAGE" },
  { node: "BUS2", point: "BUS 2 VOLTAGE" },
  { node: "LINE1", point: "LINE NO.1 VOLTAGE A-C" },
];

/** เกณฑ์ alarm แรงดัน (kV) — ตรงกับ low_th / high_th ที่ส่งไปกับ alarm */
export const VOLT_LIMITS = { low: 112, high: 117 } as const;

/** ช่วงที่ตั้งแรงดันได้ในหน้าจำลอง (kV) */
export const KV_RANGE = { min: 100, max: 125, step: 0.5 } as const;

type Band = "DEAD" | "LOW" | "NORMAL" | "HIGH";
const band = (kv: number | null): Band =>
  kv === null ? "DEAD" : kv < VOLT_LIMITS.low ? "LOW" : kv > VOLT_LIMITS.high ? "HIGH" : "NORMAL";

/**
 * alarm แรงดัน (AI) ของ BUS / LINE ที่ "ช่วง" เปลี่ยน: มีไฟ ↔ ไม่มีไฟ, ปกติ ↔ ต่ำ / สูงกว่าเกณฑ์
 * ค่าที่ส่งเป็นโวลต์ (ตรงกับรูปแบบของ SCADA)
 */
function voltageAlarms(before: SimState, after: SimState, ts: number): SimState {
  const sb = sourcesByNode(before);
  const sa = sourcesByNode(after);
  const alarms = VOLT_POINT.flatMap(({ node, point }) => {
    const kv = nodeKv(after, sa, node);
    if (band(nodeKv(before, sb, node)) === band(kv)) return [];
    return [
      {
        point,
        point_type: "AI" as const,
        value: kv === null ? 0 : Math.round(kv * 1000),
        low_th: VOLT_LIMITS.low * 1000,
        high_th: VOLT_LIMITS.high * 1000,
      },
    ];
  });
  return addAlarms(after, alarms, ts);
}

/** ตั้งแหล่งจ่ายให้มีไฟ/ไม่มีไฟ — เกิด alarm แรงดันของ BUS / LINE ที่สถานะไฟเปลี่ยน */
export function setSource(s: SimState, src: SourceId, live: boolean, ts: number): SimState {
  const next: SimState = {
    ...s,
    supply: { ...s.supply, [src]: live },
    // LINE มีไฟ = สถานีปลายทางมีไฟและ CB ปลายทางปิด
    sw: src === "REMOTE" && live ? { ...s.sw, CBR: true } : s.sw,
  };
  return voltageAlarms(s, next, ts);
}

/** ตั้งแรงดันของแหล่งจ่าย (kV) — เกิด alarm เมื่อแรงดันออกนอก / กลับเข้าเกณฑ์ */
export function setVoltage(s: SimState, src: SourceId, kv: number, ts: number): SimState {
  const v = Math.min(KV_RANGE.max, Math.max(KV_RANGE.min, Math.round(kv * 10) / 10));
  if (v === s.kv[src]) return s;
  return voltageAlarms(s, { ...s, kv: { ...s.kv, [src]: v } }, ts);
}

/** ตั้งมุม/ความถี่ต่างของระบบฝั่งปลายสาย (เริ่มนับการหมุนของมุมใหม่จาก ts) */
export function setRemoteSync(s: SimState, angle: number, slip: number, ts: number): SimState {
  return { ...s, remote: { angle, slip, t0: ts } };
}

/** ค่าที่เลือกได้ในหน้าตั้งค่า LINE */
export const REMOTE_PRESETS = [
  { id: "sync", label: "IN SYNC", desc: "Δθ 5° · Δf 0.00 Hz", angle: 5, slip: 0 },
  { id: "angle", label: "ANGLE 35°", desc: "มุมต่างเกินค่าตั้ง · Sync ไม่ผ่าน", angle: 35, slip: 0 },
  { id: "slip", label: "SLIP 0.05 Hz", desc: "มุมหมุนรอบละ 20 วินาที · รอหน้าต่าง Sync", angle: 120, slip: 0.05 },
] as const;
