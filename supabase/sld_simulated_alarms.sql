-- ฟังก์ชันสำหรับหน้า /sld (จำลอง Breaker-and-a-half): ส่ง alarm จำลองไปแสดงใน Dashboard
-- โดยไม่เรียก Make (ไม่เสีย credit, ไม่ส่ง Gmail/LINE)
-- วิธีใช้: Supabase → SQL Editor → วางทั้งไฟล์แล้วกด Run (ครั้งเดียว รันซ้ำได้)
--
-- ทำงานแบบเดียวกับ simulate_alarms.sql:
--   ปิด trigger ของ user บน scada_events (ซึ่งรวม Database Webhook) ชั่วคราว "ภายใน transaction ของการเรียกครั้งนั้น"
--   แล้วเปิดคืนก่อนจบ → INSERT ชุดนี้ไม่ยิง webhook
--   ระหว่างนั้น INSERT จริงจากที่อื่นจะ "รอ" (ALTER TABLE ล็อกตาราง) ไม่ใช่ "หลุด"
--   ถ้ามี error กลางทาง ทั้งหมด rollback trigger กลับเป็นเปิดตามเดิม
--
-- ผลวิเคราะห์ถูกเขียนตรงลง alarm_analyses ด้วย ai_model = 'simulated-sld' (ใช้แยกและลบข้อมูลจำลองชุดนี้)
-- เรียกได้เฉพาะ service_role (server ของแอป) ผู้ใช้ทั่วไปเรียกตรงไม่ได้

create or replace function public.insert_simulated_alarms(p_alarms jsonb)
returns setof uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  r jsonb;
  v_id uuid;
begin
  if jsonb_typeof(p_alarms) <> 'array' or jsonb_array_length(p_alarms) = 0 then
    return;
  end if;
  if jsonb_array_length(p_alarms) > 20 then
    raise exception 'too many alarms in one call (max 20)';
  end if;

  alter table public.scada_events disable trigger user;

  for r in select * from jsonb_array_elements(p_alarms) loop
    insert into public.scada_events (event_time, sub, point, point_type, value, low_th, high_th, created_at)
    values (
      (r->>'event_time')::time(0),
      r->>'sub',
      r->>'point',
      r->>'point_type',
      (r->>'value')::numeric,
      (r->>'low_th')::numeric,
      (r->>'high_th')::numeric,
      (r->>'created_at')::timestamptz
    )
    returning id into v_id;

    insert into public.alarm_analyses (alarm_id, caption, severity, recommended_action, ai_model, created_at)
    values (v_id, r->>'caption', r->>'severity', r->>'recommended_action', 'simulated-sld', (r->>'created_at')::timestamptz);

    return next v_id;
  end loop;

  alter table public.scada_events enable trigger user;
end;
$$;

revoke all on function public.insert_simulated_alarms(jsonb) from public, anon, authenticated;
grant execute on function public.insert_simulated_alarms(jsonb) to service_role;

-- ลบ alarm จำลองจากหน้า /sld ทั้งหมด (หน้า /sld มีปุ่มทำสิ่งนี้ให้แล้ว; การลบไม่เรียก Make)
-- delete from public.scada_events
--   where id in (select alarm_id from public.alarm_analyses where ai_model = 'simulated-sld');
