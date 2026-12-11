"use server";

import { z } from "zod";
import { DataError, deleteSimulatedAlarms, insertSimulatedAlarms } from "@/lib/alarms";
import { getCurrentUser } from "@/lib/auth";
import { lookupAlarm } from "@/lib/sld/catalog";
import { SUB } from "@/lib/sld/model";
import { ConfigError } from "@/lib/supabase-server";
import { POINT_TYPES, SEVERITIES, type SimulatedAlarm } from "@/lib/types";

export type SldActionResult = { ok: true; count: number } | { ok: false; error: string };
export type SldPushResult = { ok: true; ids: string[] } | { ok: false; error: string };

const MAX_PER_CALL = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

const itemSchema = z.object({
  ts: z.number(),
  alarm: z.object({
    point: z.string().max(200),
    point_type: z.enum(POINT_TYPES),
    value: z.number(),
    low_th: z.number().nullable().optional(),
    high_th: z.number().nullable().optional(),
    caption: z.string().max(40),
    severity: z.enum(SEVERITIES),
    action: z.string().max(1000),
  }),
});
const pushSchema = z.array(itemSchema).min(1).max(MAX_PER_CALL);

const TIME_FMT = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Bangkok",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof ConfigError) return err.message;
  if (err instanceof DataError) return err.userMessage;
  console.error("[sld/actions]", err);
  return fallback;
}

/**
 * ส่ง alarm จากตัวจำลองไปแสดงใน Dashboard (บันทึกพร้อมผลวิเคราะห์ ไม่เรียก Make / AI ไม่ส่ง Gmail / LINE)
 * รับเฉพาะ alarm ที่ตัวจำลองสร้างได้จริง (ตรวจกับ catalog) — ข้อความที่บันทึกมาจาก catalog ฝั่ง server
 */
export async function pushSldAlarmsAction(input: unknown): Promise<SldPushResult> {
  if (!(await getCurrentUser())) return { ok: false, error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };

  const parsed = pushSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "ข้อมูล alarm ไม่ถูกต้อง" };

  const now = Date.now();
  const rows: SimulatedAlarm[] = [];
  for (const [i, item] of parsed.data.entries()) {
    const known = lookupAlarm(item.alarm);
    if (!known) return { ok: false, error: `ไม่รู้จัก alarm "${item.alarm.point.slice(0, 60)}" จากตัวจำลอง` };
    // เวลาเหตุการณ์ (SOE) ต้องไม่อยู่ในอนาคตและไม่เก่ากว่า 1 วัน
    const ts = Math.min(now, Math.max(now - DAY_MS, item.ts));
    rows.push({
      event_time: TIME_FMT.format(ts),
      sub: SUB,
      point: known.point,
      point_type: known.point_type,
      value: known.value,
      low_th: known.low_th ?? null,
      high_th: known.high_th ?? null,
      caption: known.caption,
      severity: known.severity,
      recommended_action: known.action,
      // เวลารับเข้าระบบ = ตอนนี้ (+i ms ให้เรียงตามลำดับใน Dashboard)
      created_at: new Date(now + i).toISOString(),
    });
  }

  try {
    return { ok: true, ids: await insertSimulatedAlarms(rows) };
  } catch (err) {
    return { ok: false, error: errorMessage(err, "ส่ง alarm ไป Dashboard ไม่สำเร็จ") };
  }
}

/** ลบ alarm จำลองจากหน้า /sld ออกจาก Dashboard ทั้งหมด (ไม่กระทบ alarm อื่น) */
export async function clearSldAlarmsAction(): Promise<SldActionResult> {
  if (!(await getCurrentUser())) return { ok: false, error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };
  try {
    return { ok: true, count: await deleteSimulatedAlarms() };
  } catch (err) {
    return { ok: false, error: errorMessage(err, "ลบ alarm จำลองไม่สำเร็จ") };
  }
}
