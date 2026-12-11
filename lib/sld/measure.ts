/**
 * ค่าวัด (analog) ที่แสดงบน HMI — คำนวณจากสถานะการจ่ายไฟของแบบจำลอง
 * ค่าขยับเล็กน้อยตาม tick (ทุก ~1 วินาที) ให้เหมือนค่าที่อัปเดตจาก RTU
 * noise เป็นฟังก์ชันบริสุทธิ์ของ tick + key จึงเรียกระหว่าง render ได้
 */
import { nodeKv, sourcesByNode, type NodeId, type SimState } from "./model";

/** ค่า -1..1 ที่คงที่สำหรับ (tick, key) เดียวกัน */
function noise(tick: number, key: string): number {
  let h = 2166136261 ^ tick;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

export interface Reading {
  value: number | null;
  unit: string;
  digits: number;
  /** ค่าผิดปกติ (เช่น กระแส fault) — แสดงกะพริบ */
  abnormal?: boolean;
}

export interface Measurements {
  BUS1: Reading[];
  BUS2: Reading[];
  LINE1: Reading[];
  TR1: Reading[];
  LV22: Reading[];
}

const r = (value: number | null, unit: string, digits: number, abnormal = false): Reading => ({ value, unit, digits, abnormal });

export function measure(s: SimState, live: Set<NodeId>, tick: number): Measurements {
  const n = (key: string, amp: number) => noise(tick, key) * amp;
  const on = (node: NodeId) => live.has(node);
  const hot = s.fault && live.has(s.fault) ? s.fault : null;

  const srcs = sourcesByNode(s);
  /** แรงดันตามค่าที่ตั้ง + ค่าแกว่งเล็กน้อย */
  const kv = (node: NodeId, amp: number) => {
    const v = on(node) ? nodeKv(s, srcs, node) : null;
    return v === null ? 0 : v + n(`${node}kv`, amp);
  };

  const busKv = (bus: "BUS1" | "BUS2") =>
    on(bus) ? [r(kv(bus, 0.25), "kV", 1), r(50 + n(`${bus}hz`, 0.02), "Hz", 2)] : [r(0, "kV", 1), r(null, "Hz", 2)];

  // LINE NO.1 มีโหลดไหลเมื่อทั้งสองปลายต่ออยู่ (สถานีนี้ ↔ สถานีปลายทาง)
  const lineFlow = on("LINE1") && on("NA") && s.sw.DSL1 && s.sw.CBR;
  let line: Reading[];
  if (hot === "LINE1") {
    line = [r(38 + n("l1kv", 3), "kV", 1, true), r(8600 + n("l1a", 120), "A", 0, true), r(null, "MW", 1), r(null, "MVAr", 1)];
  } else if (lineFlow) {
    line = [r(kv("LINE1", 0.25), "kV", 1), r(382 + n("l1a", 8), "A", 0), r(72.4 + n("l1mw", 1.2), "MW", 1), r(18.1 + n("l1mvar", 0.8), "MVAr", 1)];
  } else {
    line = [r(kv("LINE1", 0.25), "kV", 1), r(0, "A", 0), r(0, "MW", 1), r(0, "MVAr", 1)];
  }

  // TR1: โหลดไหลเมื่อฝั่ง 22 kV มีไฟ
  let tr: Reading[];
  if (hot === "TR1HV") {
    tr = [r(6200 + n("tra", 150), "A", 0, true), r(null, "MW", 1), r(null, "MVAr", 1), r(9, "TAP", 0)];
  } else if (on("LV22")) {
    tr = [r(181 + n("tra", 4), "A", 0), r(35.2 + n("trmw", 0.8), "MW", 1), r(9.3 + n("trmvar", 0.4), "MVAr", 1), r(9, "TAP", 0)];
  } else {
    tr = [r(0, "A", 0), r(0, "MW", 1), r(0, "MVAr", 1), r(9, "TAP", 0)];
  }

  return {
    BUS1: busKv("BUS1"),
    BUS2: busKv("BUS2"),
    LINE1: line,
    TR1: tr,
    LV22: [r(kv("LV22", 0.06), "kV", 2)],
  };
}

export function formatReading(m: Reading): string {
  return m.value === null ? "----" : m.value.toFixed(m.digits);
}
