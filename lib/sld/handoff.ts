/**
 * ส่ง alarm จากหน้าจำลอง /sld ไปเติมฟอร์มในหน้า /test (ให้ Make + AI วิเคราะห์จริงเฉพาะ alarm ที่เลือก)
 * ส่งเฉพาะข้อมูลดิบ — ไม่มี severity ที่ตั้งไว้ล่วงหน้า ผลวิเคราะห์มาจาก AI เท่านั้น
 * - ใช้ localStorage: อยู่รอดผ่านการ login ของหน้า /test และแท็บ /test ที่เปิดอยู่แล้วรับได้ทันทีผ่าน storage event
 * - ใช้ได้ครั้งเดียว (หน้า /test เติมฟอร์มแล้วลบทิ้ง) และหมดอายุใน 30 นาที
 * - ฟังก์ชันในไฟล์นี้เรียกได้เฉพาะฝั่งเบราว์เซอร์
 */
import { POINT_TYPES, type PointType } from "@/lib/types";

export const HANDOFF_KEY = "sld-handoff:v1";
const MAX_AGE_MS = 30 * 60 * 1000;

export interface SldHandoff {
  createdAt: number;
  /** ที่มา เช่น "Line fault ถาวร · ขั้นที่ 3/6" หรือ "สั่งงานด้วยมือ" */
  origin: string;
  /** ค่าสำหรับฟอร์ม (string ทั้งหมด เหมือน preset) */
  form: {
    event_time: string;
    sub: string;
    point: string;
    point_type: PointType;
    value: string;
    low_th: string;
    high_th: string;
  };
}

export function writeHandoff(h: SldHandoff): boolean {
  try {
    window.localStorage.setItem(HANDOFF_KEY, JSON.stringify(h));
    return true;
  } catch {
    return false;
  }
}

const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : null);

export function parseHandoff(raw: string): SldHandoff | null {
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    const f = (o.form ?? {}) as Record<string, unknown>;
    const createdAt = typeof o.createdAt === "number" ? o.createdAt : 0;
    if (Date.now() - createdAt > MAX_AGE_MS) return null;

    const pointType = (POINT_TYPES as readonly unknown[]).includes(f.point_type) ? (f.point_type as PointType) : null;
    const form = {
      event_time: str(f.event_time, 8),
      sub: str(f.sub, 50),
      point: str(f.point, 200),
      value: str(f.value, 40),
      low_th: str(f.low_th, 40),
      high_th: str(f.high_th, 40),
    };
    if (!pointType || Object.values(form).some((v) => v === null)) return null;

    return {
      createdAt,
      origin: str(o.origin, 120) ?? "",
      form: { ...(form as Record<keyof typeof form, string>), point_type: pointType },
    };
  } catch {
    return null;
  }
}

/* ---------- สำหรับ useSyncExternalStore ในหน้า /test ---------- */

/** ค่าดิบใน localStorage (string เทียบกันได้ จึงใช้เป็น snapshot ได้) */
export function readHandoffRaw(): string | null {
  try {
    return window.localStorage.getItem(HANDOFF_KEY);
  } catch {
    return null;
  }
}

export function clearHandoff(): void {
  try {
    window.localStorage.removeItem(HANDOFF_KEY);
  } catch {
    /* ไม่เป็นไร */
  }
}

/** แจ้งเมื่อแท็บอื่น (หน้า /sld) เขียนข้อมูลใหม่ */
export function subscribeHandoff(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === HANDOFF_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
