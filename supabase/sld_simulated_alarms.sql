-- ไม่ต้องรันไฟล์นี้สำหรับการติดตั้งใหม่
--
-- หน้า /sld เวอร์ชันก่อนส่ง alarm จำลองเข้า Dashboard พร้อม "ผลวิเคราะห์ที่กำหนดไว้เอง" (ai_model = 'simulated-sld')
-- ผ่านฟังก์ชัน insert_simulated_alarms ซึ่งปิด webhook ชั่วคราว
-- เวอร์ชันปัจจุบันเลิกทำแบบนั้นแล้ว: ระดับความรุนแรงต้องมาจาก Make + AI (Gemini) เท่านั้น
-- alarm ที่สนใจจากหน้า /sld ถูกส่งผ่านฟอร์มหน้า /test (INSERT ปกติ → webhook → Make)
--
-- ถ้าเคยรันไฟล์เวอร์ชันก่อนไว้ ให้รันส่วนล่างนี้ใน Supabase → SQL Editor เพื่อเก็บกวาด (รันซ้ำได้)

-- 1) ลบข้อมูลจำลองเดิมออกจาก Dashboard (หน้า /sld มีปุ่มทำสิ่งนี้ให้ด้วย; การลบไม่เรียก Make)
delete from public.scada_events
  where id in (select alarm_id from public.alarm_analyses where ai_model = 'simulated-sld');

-- 2) ลบฟังก์ชันที่ไม่ใช้แล้ว
drop function if exists public.insert_simulated_alarms(jsonb);
