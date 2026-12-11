"use server";

import { DataError, deleteSimulatedAlarms } from "@/lib/alarms";
import { getCurrentUser } from "@/lib/auth";
import { ConfigError } from "@/lib/supabase-server";

export type SldActionResult = { ok: true; count: number } | { ok: false; error: string };

/**
 * ลบ alarm จำลองที่หน้า /sld เวอร์ชันก่อนเคยส่งเข้า Dashboard (ai_model = simulated-sld)
 * ปัจจุบันหน้า /sld ไม่ส่งเองแล้ว — alarm ที่สนใจถูกส่งผ่านฟอร์มหน้า /test ให้ Make + AI วิเคราะห์
 */
export async function clearSldAlarmsAction(): Promise<SldActionResult> {
  if (!(await getCurrentUser())) return { ok: false, error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };
  try {
    return { ok: true, count: await deleteSimulatedAlarms() };
  } catch (err) {
    if (err instanceof ConfigError) return { ok: false, error: err.message };
    if (err instanceof DataError) return { ok: false, error: err.userMessage };
    console.error("[sld/actions]", err);
    return { ok: false, error: "ลบ alarm จำลองไม่สำเร็จ" };
  }
}
