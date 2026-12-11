"use client";

import { useState } from "react";
import { focusAlarm } from "@/lib/alarm-focus";
import type { AlarmRow } from "@/lib/types";
import { NewAlarmToast, type ToastAlarm } from "./NewAlarmToast";

interface Track {
  prevRows: AlarmRow[];
  /** received_at ล่าสุดที่เคยเห็น (epoch ms) — alarm ที่ใหม่กว่านี้เท่านั้นจึงนับว่า "ใหม่" */
  watermark: number;
  fresh: ToastAlarm[];
}

const toMs = (iso: string) => {
  const n = Date.parse(iso);
  return Number.isFinite(n) ? n : 0;
};

const latest = (rows: AlarmRow[], floor: number) => rows.reduce((m, r) => Math.max(m, toMs(r.received_at)), floor);

/**
 * แจ้ง popup เมื่อ auto refresh ของ Dashboard ได้ alarm ที่เข้าระบบใหม่
 * - รอบแรกที่เปิดหน้าไม่แจ้ง
 * - ใช้เวลา received_at เทียบ ไม่ใช่ id ที่ไม่เคยเห็น — เปลี่ยนตัวกรองแล้วแถวเก่าโผล่มาจะไม่ถูกนับว่าใหม่
 */
export function NewAlarmNotifier({ rows, fetchedAt }: { rows: AlarmRow[]; fetchedAt: string }) {
  const [track, setTrack] = useState<Track>(() => ({
    prevRows: rows,
    watermark: latest(rows, toMs(fetchedAt) - 1000),
    fresh: [],
  }));

  if (track.prevRows !== rows) {
    const newRows = rows.filter((r) => toMs(r.received_at) > track.watermark);
    setTrack({
      prevRows: rows,
      watermark: latest(newRows, track.watermark),
      fresh:
        newRows.length > 0
          ? newRows.map((r) => ({ id: r.id, point: r.point, sub: r.sub, severity: r.severity }))
          : track.fresh,
    });
  }

  return <NewAlarmToast alarms={track.fresh} onSelect={(a) => focusAlarm(a.id)} />;
}
