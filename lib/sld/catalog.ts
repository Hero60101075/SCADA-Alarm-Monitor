/**
 * รายการ alarm ทั้งหมดที่หน้าจำลอง /sld สร้างได้
 * server ใช้ตรวจว่า alarm ที่ส่งมามาจากตัวจำลองจริง (กันการส่งข้อความอื่นขึ้น Dashboard ที่ทุกคนเห็น)
 */
import { MANUAL_WHY, OPERABLE, blockedAlarm, interlockAlarm, isCb, sotfAlarms, switchAlarm, type AlarmSpec } from "./model";
import { SCENARIOS } from "./scenarios";

/** key ที่ไม่ขึ้นกับลำดับ property */
export function alarmKey(a: AlarmSpec): string {
  return JSON.stringify([a.point, a.point_type, a.value, a.low_th ?? null, a.high_th ?? null, a.caption, a.severity, a.action]);
}

function build(): Map<string, AlarmSpec> {
  const out = new Map<string, AlarmSpec>();
  const add = (a: AlarmSpec) => out.set(alarmKey(a), a);

  const lockReasons = new Set<string>();
  for (const sc of SCENARIOS) {
    for (const step of sc.steps) {
      step.alarms?.forEach(add);
      for (const op of step.ops ?? []) if (op.kind === "lock" && op.reason) lockReasons.add(op.reason);
    }
  }
  for (const sw of OPERABLE) {
    add(switchAlarm(sw, true, "INFO", MANUAL_WHY));
    add(switchAlarm(sw, false, "INFO", MANUAL_WHY));
    if (isCb(sw)) sotfAlarms(sw).forEach(add);
    else add(interlockAlarm(sw));
    lockReasons.forEach((r) => add(blockedAlarm(sw, r)));
  }
  return out;
}

let catalog: Map<string, AlarmSpec> | null = null;

/** คืน AlarmSpec จากรายการที่รู้จัก (สำเนาจาก catalog ไม่ใช่ค่าที่ส่งมา) หรือ null */
export function lookupAlarm(a: AlarmSpec): AlarmSpec | null {
  catalog ??= build();
  return catalog.get(alarmKey(a)) ?? null;
}
