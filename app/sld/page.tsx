import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BreakerAndHalfDemo } from "@/components/sld/BreakerAndHalfDemo";
import { getCurrentUser } from "@/lib/auth";

export const metadata: Metadata = { title: "จำลอง Breaker-and-a-half" };

export default function SldPage() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">
          จำลองเหตุการณ์ · Breaker-and-a-half 1 Bay 2 Bus
        </h1>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-600">
          สาธิตว่าเมื่อเกิด fault หรืออุปกรณ์มีปัญหา ระบบป้องกันสั่งเปิด CB ตัวไหน วงจรใดยังมีไฟ และเกิด alarm อะไรบ้างตามลำดับเวลา
          — ทุกอย่างจำลองในเบราว์เซอร์ ไม่เชื่อมต่อระบบจริง
        </p>
      </div>
      <Suspense fallback={<div aria-busy="true" aria-label="กำลังโหลด" className="glass h-[36rem] rounded-xl" />}>
        <Gate />
      </Suspense>
    </div>
  );
}

/** ตรวจ login ซ้ำฝั่ง server (ไม่พึ่ง proxy อย่างเดียว) */
async function Gate() {
  if (!(await getCurrentUser())) redirect("/login?next=/sld");
  return <BreakerAndHalfDemo />;
}
