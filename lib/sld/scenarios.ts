import { switchAlarm, type AlarmSpec, type Step } from "./model";

export interface Scenario {
  id: string;
  title: string;
  /** คำอธิบายสั้นบนปุ่มเลือก */
  short: string;
  kind: "fault" | "equipment";
  steps: Step[];
  /** สรุปหลังจบ: ระบบ breaker-and-a-half ช่วยอะไร */
  outcome: string;
}

/* ---------- alarm ที่ใช้บ่อย ---------- */

const tripOpen = (sw: Parameters<typeof switchAlarm>[0], why: string) => switchAlarm(sw, false, "CRITICAL", why);
const close = (sw: Parameters<typeof switchAlarm>[0], why: string) => switchAlarm(sw, true, "INFO", why);

const line1Relay: AlarmSpec = {
  point: "LINE NO.1 DISTANCE RELAY OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
  action: "ตรวจสอบโซน/เฟสที่ทำงานและระยะทางถึงจุด fault จากรีเลย์\nแจ้งศูนย์ควบคุมระบบและสถานีปลายทาง",
};
const line1Current: AlarmSpec = {
  point: "LINE NO.1 CURRENT", point_type: "AI", value: 8600, low_th: null, high_th: 2000, caption: "ABNORMAL", severity: "CRITICAL",
  action: "กระแสลัดวงจรสูงกว่าพิกัดมาก รอรีเลย์ป้องกันตัดวงจร",
};
const line1VoltLost: AlarmSpec = {
  point: "LINE NO.1 VOLTAGE A-C", point_type: "AI", value: 0, low_th: 112000, high_th: 117000, caption: "ABNORMAL", severity: "CRITICAL",
  action: "สาย LINE NO.1 ไม่มีแรงดัน ตรวจสอบว่า CB ทั้งสองฝั่งเปิดครบ",
};
const line1VoltOk: AlarmSpec = {
  point: "LINE NO.1 VOLTAGE A-C", point_type: "AI", value: 115000, low_th: 112000, high_th: 117000, caption: "NORMAL", severity: "INFO",
  action: "แรงดันกลับมาปกติ",
};

/* ---------- scenarios ---------- */

export const SCENARIOS: readonly Scenario[] = [
  {
    id: "line1-transient",
    title: "Line fault ชั่วคราว (Auto reclose สำเร็จ)",
    short: "ฟ้าผ่าสาย LINE NO.1 → ทริป 2 CB → reclose กลับมาจ่ายไฟได้",
    kind: "fault",
    steps: [
      {
        at: 0,
        note: "ฟ้าผ่าสายส่ง LINE NO.1 เกิดลัดวงจรเฟส A ลงดิน กระแส fault ไหลจากทั้ง BUS 1, BUS 2 และสถานีปลายทาง",
        ops: [{ kind: "fault", loc: "LINE1" }],
        alarms: [line1Current],
      },
      {
        at: 18,
        note: "Distance relay (21) ของ LINE NO.1 ตรวจพบ fault ในโซน 1 สั่งทริปทันที",
        ops: [{ kind: "tag", slot: "LINE1", label: "21 Z1 TRIP" }],
        alarms: [line1Relay],
      },
      {
        at: 62,
        note: "ระบบ breaker-and-a-half ต้องเปิด 2 CB เพื่อแยกสายออก: GIS01CB (ฝั่ง BUS 1) และ GIS02CB (CB กลาง) — สถานีปลายทางเปิด CB ของตัวเองด้วย",
        ops: [
          { kind: "sw", sw: "CB1", closed: false },
          { kind: "sw", sw: "CB2", closed: false },
          { kind: "sw", sw: "CBR", closed: false },
        ],
        alarms: [tripOpen("CB1", "ทริปโดย distance relay"), tripOpen("CB2", "ทริปโดย distance relay")],
      },
      {
        at: 80,
        note: "fault ดับไปเองเมื่อไม่มีไฟ (ชั่วคราว) — สังเกตว่า TR1 ยังมีไฟจาก BUS 2 ผ่าน GIS03CB ไม่มีโหลดดับ",
        ops: [{ kind: "fault", loc: null }],
        alarms: [line1VoltLost],
      },
      {
        at: 1080,
        note: "Auto reclose (79) สับ GIS01CB (leader) กลับเข้าไปหลัง dead time 1 วินาที — สถานีปลายทางสับกลับด้วย",
        ops: [
          { kind: "tag", slot: "LINE1", label: "79 RECLOSE" },
          { kind: "sw", sw: "CB1", closed: true },
          { kind: "sw", sw: "CBR", closed: true },
        ],
        alarms: [
          {
            point: "LINE NO.1 AUTO RECLOSE OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "WARNING",
            action: "ติดตามผลการ reclose ถ้าทริปซ้ำให้ตรวจสอบสายส่ง",
          },
          close("CB1", "auto reclose (leader)"),
        ],
      },
      {
        at: 1120,
        note: "ไม่มี fault ซ้ำ แรงดันสายกลับมาปกติ",
        alarms: [line1VoltOk],
      },
      {
        at: 1580,
        note: "สับ GIS02CB (follower) ตามเข้าไป วงจรกลับสู่สภาพปกติทั้งเบย์",
        ops: [{ kind: "sw", sw: "CB2", closed: true }, { kind: "tag", slot: "LINE1", label: null }],
        alarms: [
          close("CB2", "auto reclose (follower)"),
          { ...line1Relay, value: 0, caption: "NORMAL", severity: "INFO", action: "รีเลย์รีเซ็ตแล้ว บันทึกเหตุการณ์และดึง fault record" },
        ],
      },
    ],
    outcome:
      "ตลอดเหตุการณ์ TR1 ไม่ดับเลย เพราะยังต่อกับ BUS 2 ผ่าน GIS03CB — ระบบ breaker-and-a-half แยกเฉพาะสายที่เสียโดยไม่กระทบวงจรข้างเคียง",
  },
  {
    id: "line1-permanent",
    title: "Line fault ถาวร (Auto reclose lockout)",
    short: "ต้นไม้ล้มพาดสาย → reclose แล้วทริปซ้ำ → ล็อกเอาต์",
    kind: "fault",
    steps: [
      {
        at: 0,
        note: "ต้นไม้ล้มพาดสาย LINE NO.1 เกิด fault ถาวร",
        ops: [{ kind: "fault", loc: "LINE1" }],
        alarms: [line1Current],
      },
      {
        at: 18,
        note: "Distance relay (21) สั่งทริป",
        ops: [{ kind: "tag", slot: "LINE1", label: "21 Z1 TRIP" }],
        alarms: [line1Relay],
      },
      {
        at: 62,
        note: "เปิด GIS01CB และ GIS02CB แยกสายออก (สถานีปลายทางเปิดด้วย) — TR1 ยังมีไฟจาก BUS 2",
        ops: [
          { kind: "sw", sw: "CB1", closed: false },
          { kind: "sw", sw: "CB2", closed: false },
          { kind: "sw", sw: "CBR", closed: false },
        ],
        alarms: [tripOpen("CB1", "ทริปโดย distance relay"), tripOpen("CB2", "ทริปโดย distance relay"), line1VoltLost],
      },
      {
        at: 1080,
        note: "Auto reclose สับ GIS01CB กลับเข้าไป แต่ fault ยังอยู่",
        ops: [{ kind: "tag", slot: "LINE1", label: "79 RECLOSE" }, { kind: "sw", sw: "CB1", closed: true }],
        alarms: [
          {
            point: "LINE NO.1 AUTO RECLOSE OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "WARNING",
            action: "ติดตามผลการ reclose ถ้าทริปซ้ำให้ตรวจสอบสายส่ง",
          },
          close("CB1", "auto reclose (leader)"),
        ],
      },
      {
        at: 1100,
        note: "รีเลย์เห็น fault ซ้ำ ทริป GIS01CB ทันที",
        ops: [{ kind: "sw", sw: "CB1", closed: false }, { kind: "tag", slot: "LINE1", label: "79 LOCKOUT" }],
        alarms: [line1Relay, tripOpen("CB1", "ทริปซ้ำหลัง reclose")],
      },
      {
        at: 1130,
        note: "Auto reclose เข้าสถานะ lockout ไม่สับซ้ำอีก สาย LINE NO.1 ต้องรอทีมลาดตระเวนตรวจสาย (fault ยังอยู่บนสาย)",
        alarms: [
          {
            point: "LINE NO.1 AUTO RECLOSE LOCKOUT", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "ห้ามสับ LINE NO.1 ด้วยมือจนกว่าจะตรวจสายเสร็จ\nส่งทีมลาดตระเวนตามระยะ fault ที่รีเลย์ระบุ\nแจ้งศูนย์ควบคุมระบบเพื่อจัดการโหลด",
          },
        ],
      },
    ],
    outcome:
      "สาย LINE NO.1 หลุดออกจากระบบ แต่ TR1 และ BUS ทั้งสองยังจ่ายไฟปกติ — ลองคลิก GIS02CB เพื่อสับ จะเห็นรีเลย์ทริปทันที (switch-onto-fault) เพราะ fault ยังอยู่ ต้องคลิก LINE NO.1 DS แยกสายออกก่อน จึงสับ GIS01CB / GIS02CB คืน diameter ได้",
  },
  {
    id: "bus1-fault",
    title: "Busbar fault ที่ BUS 1",
    short: "BUS 1 ลัดวงจร → 87B ทริปทุก CB บน BUS 1 → ไม่มีวงจรใดดับ",
    kind: "fault",
    steps: [
      {
        at: 0,
        note: "ฉนวนบัสบาร์ BUS 1 เสียหาย เกิด fault บนบัส",
        ops: [{ kind: "fault", loc: "BUS1" }],
      },
      {
        at: 14,
        note: "Busbar differential protection (87B) ของ BUS 1 ทำงาน",
        ops: [{ kind: "tag", slot: "BUS1", label: "87B TRIP" }],
        alarms: [
          {
            point: "BUS 1 BUSBAR PROTECTION OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "ตรวจสอบว่า CB ทุกตัวที่ต่อกับ BUS 1 เปิดครบ\nห้ามจ่ายไฟเข้า BUS 1 จนกว่าจะตรวจสอบบัสเสร็จ",
          },
        ],
      },
      {
        at: 55,
        note: "ทริป CB ทุกตัวที่ต่อกับ BUS 1 (ในเบย์นี้คือ GIS01CB และ CB ของเบย์อื่นบน BUS 1)",
        ops: [{ kind: "sw", sw: "CB1", closed: false }, { kind: "supply", bus: "BUS1", live: false }],
        alarms: [
          tripOpen("CB1", "ทริปโดย busbar protection"),
          {
            point: "BUS 1 VOLTAGE", point_type: "AI", value: 0, low_th: 112000, high_th: 117000, caption: "ABNORMAL", severity: "CRITICAL",
            action: "BUS 1 ไม่มีแรงดัน ตรวจสอบโหลดที่ย้ายไปจ่ายจาก BUS 2",
          },
        ],
      },
      {
        at: 70,
        note: "Lockout relay (86B) ทำงาน กันการสับเข้า BUS 1 — LINE NO.1 และ TR1 ยังจ่ายไฟได้ทั้งคู่ผ่าน GIS02CB / GIS03CB จาก BUS 2",
        ops: [{ kind: "lock", sw: "CB1", reason: "BUS 1 lockout relay (86B) ทำงาน" }, { kind: "tag", slot: "CB1", label: "86B" }],
        alarms: [
          {
            point: "BUS 1 LOCKOUT RELAY OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "แยก BUS 1 ออก (เปิด DS ฝั่งบัส) ก่อนส่งทีมเข้าตรวจ\nรีเซ็ต 86B หลังซ่อมเสร็จเท่านั้น",
          },
        ],
      },
    ],
    outcome:
      "Bus fault ไม่ทำให้วงจรใดดับเลย เพราะทุกวงจรยังต่ออยู่กับ BUS 2 — นี่คือข้อดีหลักของ breaker-and-a-half เทียบกับระบบบัสเดี่ยว",
  },
  {
    id: "tr1-internal",
    title: "Transformer TR1 fault ภายใน",
    short: "Buchholz + 87T ทำงาน → เปิด GIS02CB, GIS03CB, CB 22 kV",
    kind: "fault",
    steps: [
      {
        at: 0,
        note: "ขดลวดภายใน TR1 ลัดวงจร เกิดแก๊สในถังน้ำมัน",
        ops: [{ kind: "fault", loc: "TR1HV" }],
      },
      {
        at: 20,
        note: "Transformer differential (87T) และ Buchholz relay ทำงาน",
        ops: [{ kind: "tag", slot: "TR1", label: "87T · BUCHHOLZ" }],
        alarms: [
          {
            point: "TR1 DIFFERENTIAL RELAY OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "fault ภายในหม้อแปลง ห้ามจ่ายไฟเข้า TR1\nเก็บตัวอย่างแก๊ส/น้ำมันวิเคราะห์ (DGA)",
          },
          {
            point: "TR1 BUCHHOLZ TRIP", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "ตรวจสอบแก๊สใน Buchholz relay\nแจ้งทีมบำรุงรักษาหม้อแปลง",
          },
        ],
      },
      {
        at: 60,
        note: "เปิด GIS02CB และ GIS03CB (ฝั่ง 115 kV) และ CB 22 kV แยกหม้อแปลงออก — LINE NO.1 ยังจ่ายไฟได้ผ่าน GIS01CB จาก BUS 1",
        ops: [
          { kind: "sw", sw: "CB2", closed: false },
          { kind: "sw", sw: "CB3", closed: false },
          { kind: "sw", sw: "CBLV", closed: false },
        ],
        alarms: [
          tripOpen("CB2", "ทริปโดย 87T"),
          tripOpen("CB3", "ทริปโดย 87T"),
          tripOpen("CBLV", "ทริปโดย 87T"),
          {
            point: "22KV BUS VOLTAGE", point_type: "AI", value: 0, low_th: 21000, high_th: 23500, caption: "ABNORMAL", severity: "CRITICAL",
            action: "บัส 22 kV ไม่มีไฟ ย้ายโหลดไปหม้อแปลงตัวอื่น (ถ้ามี)",
          },
        ],
      },
      {
        at: 4000,
        note: "ผู้ควบคุมเปิด TR1 HV DS แยกหม้อแปลงออก แล้วสับ GIS02CB / GIS03CB กลับ เพื่อคืนสภาพ diameter ให้ LINE NO.1 รับไฟได้จากทั้งสองบัส",
        ops: [
          { kind: "sw", sw: "DST1", closed: false },
          { kind: "lock", sw: "CBLV", reason: "TR1 lockout relay (86T) ทำงาน" },
        ],
        alarms: [switchAlarm("DST1", false, "INFO", "สั่งงานโดยผู้ควบคุม")],
      },
      {
        at: 6000,
        note: "Diameter กลับมาครบ LINE NO.1 มีไฟจากทั้ง BUS 1 และ BUS 2 อีกครั้ง",
        ops: [{ kind: "sw", sw: "CB2", closed: true }, { kind: "sw", sw: "CB3", closed: true }],
        alarms: [close("CB2", "สั่งงานโดยผู้ควบคุม"), close("CB3", "สั่งงานโดยผู้ควบคุม")],
      },
    ],
    outcome:
      "TR1 ถูกแยกออกเพื่อซ่อม แต่ LINE NO.1 ไม่ดับตลอดเหตุการณ์ และหลังแยก DS แล้วสับ CB กลับ ระบบได้ความเชื่อถือได้กลับมาเต็มเหมือนเดิม",
  },
  {
    id: "cb2-stuck",
    title: "CB กลางค้าง (Breaker failure)",
    short: "Line fault + GIS02CB ไม่ยอมเปิด → 50BF ทริป GIS03CB → TR1 ดับ",
    kind: "fault",
    steps: [
      {
        at: 0,
        note: "เกิด fault ที่สาย LINE NO.1",
        ops: [{ kind: "fault", loc: "LINE1" }],
        alarms: [line1Current],
      },
      {
        at: 18,
        note: "Distance relay (21) สั่งทริป GIS01CB และ GIS02CB",
        ops: [{ kind: "tag", slot: "LINE1", label: "21 Z1 TRIP" }],
        alarms: [line1Relay],
      },
      {
        at: 62,
        note: "GIS01CB เปิดได้ แต่กลไกของ GIS02CB ค้าง ไม่เปิด — กระแส fault ยังไหลจาก BUS 2 ผ่าน GIS03CB → GIS02CB เข้าสาย",
        ops: [
          { kind: "sw", sw: "CB1", closed: false },
          { kind: "sw", sw: "CBR", closed: false },
          { kind: "tag", slot: "CB2", label: "FAIL TO OPEN" },
        ],
        alarms: [tripOpen("CB1", "ทริปโดย distance relay")],
      },
      {
        at: 200,
        note: "Breaker failure protection (50BF) ของ GIS02CB ตรวจพบว่ายังมีกระแสหลังหมดเวลา 150 ms",
        ops: [{ kind: "lock", sw: "CB2", reason: "กลไก GIS02CB ค้าง (breaker failure)" }],
        alarms: [
          {
            point: "GIS02CB BREAKER FAILURE OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "GIS02CB สั่งเปิดแล้วไม่เปิด ห้ามสั่งงาน GIS02CB\nแยก GIS02CB ออกด้วย DS ทั้งสองฝั่งหลัง CB ข้างเคียงเปิดครบ",
          },
        ],
      },
      {
        at: 240,
        note: "50BF ทริป CB ข้างเคียงทั้งหมด: GIS03CB และ CB 22 kV ของ TR1 — fault ถูกตัดออก แต่ TR1 ดับไปด้วย",
        ops: [
          { kind: "sw", sw: "CB3", closed: false },
          { kind: "sw", sw: "CBLV", closed: false },
          { kind: "fault", loc: null },
        ],
        alarms: [
          tripOpen("CB3", "ทริปโดย breaker failure"),
          tripOpen("CBLV", "ทริปโดย breaker failure"),
          line1VoltLost,
          {
            point: "22KV BUS VOLTAGE", point_type: "AI", value: 0, low_th: 21000, high_th: 23500, caption: "ABNORMAL", severity: "CRITICAL",
            action: "บัส 22 kV ดับจาก breaker failure\nแยก GIS02CB ออกแล้วสับ GIS03CB เพื่อคืนไฟให้ TR1",
          },
        ],
      },
    ],
    outcome:
      "เมื่อ CB กลางค้าง ระบบต้องตัดวงจรข้างเคียงเพิ่ม (TR1) — ลองคืนไฟเอง: คลิก GIS02 DS-1 / DS-2 เพื่อแยก CB ที่ค้าง แล้วคลิก GIS03CB และ TR1 22KV CB เพื่อสับกลับ",
  },
  {
    id: "cb1-sf6",
    title: "SF6 รั่วที่ GIS01CB",
    short: "แก๊สต่ำ stage 1 → stage 2 → lockout เปิด CB และห้ามสั่งงาน",
    kind: "equipment",
    steps: [
      {
        at: 0,
        note: "ความดันแก๊ส SF6 ใน GIS01CB ค่อยๆ ลดลงจากรอยรั่ว",
        alarms: [
          {
            point: "GIS01CB SF6 PRESSURE", point_type: "AI", value: 0.58, low_th: 0.6, high_th: 0.75, caption: "ABNORMAL", severity: "WARNING",
            action: "ติดตามแนวโน้มความดัน SF6\nเตรียมทีมเติมแก๊ส",
          },
        ],
      },
      {
        at: 1800000,
        note: "ความดันต่ำถึงระดับเตือนแรก (stage 1)",
        ops: [{ kind: "tag", slot: "CB1", label: "LOW GAS 1" }],
        alarms: [
          {
            point: "GIS01CB LOW GAS STAGE 1", point_type: "DI", value: 1, caption: "ALARM", severity: "WARNING",
            action: "ส่งทีมตรวจสอบและเติมแก๊ส SF6\nหลีกเลี่ยงการสั่งงาน GIS01CB ถ้าไม่จำเป็น",
          },
        ],
      },
      {
        at: 5400000,
        note: "ความดันต่ำถึง stage 2 — CB อาจดับอาร์กไม่ได้แล้ว",
        ops: [{ kind: "tag", slot: "CB1", label: "LOW GAS 2" }],
        alarms: [
          {
            point: "GIS01CB LOW GAS STAGE 2", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "เตรียมแยก GIS01CB ออกจากระบบ\nตรวจว่า LINE NO.1 ยังรับไฟผ่าน GIS02CB ได้",
          },
        ],
      },
      {
        at: 5400200,
        note: "Low gas lockout ทำงาน ระบบสั่งเปิด GIS01CB แล้วบล็อกการสั่งงาน — LINE NO.1 ยังมีไฟจาก BUS 2 ผ่าน GIS02CB",
        ops: [
          { kind: "sw", sw: "CB1", closed: false },
          { kind: "lock", sw: "CB1", reason: "SF6 low gas lockout" },
          { kind: "tag", slot: "CB1", label: "SF6 LOCKOUT" },
        ],
        alarms: [
          {
            point: "GIS01CB LOW GAS LOCKOUT OPERATED", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "ห้ามสั่งงาน GIS01CB\nเปิด DS ทั้งสองฝั่งเพื่อแยก CB ก่อนซ่อม",
          },
          tripOpen("CB1", "เปิดโดย low gas lockout"),
        ],
      },
      {
        at: 5520000,
        note: "ผู้ควบคุมเปิด DS ทั้งสองฝั่งของ GIS01CB เพื่อแยกออกซ่อม",
        ops: [{ kind: "sw", sw: "DS11", closed: false }, { kind: "sw", sw: "DS12", closed: false }],
        alarms: [
          switchAlarm("DS11", false, "INFO", "แยก GIS01CB ออกซ่อม"),
          switchAlarm("DS12", false, "INFO", "แยก GIS01CB ออกซ่อม"),
        ],
      },
    ],
    outcome:
      "ถอด CB ตัวหนึ่งออกซ่อมได้โดยไม่ต้องดับวงจรใดเลย — LINE NO.1 และ TR1 ยังรับไฟผ่าน GIS02CB / GIS03CB ต่อไป",
  },
  {
    id: "dc-supply",
    title: "ระบบไฟ DC ผิดปกติ",
    short: "DC earth fault + แบตเตอรี่ต่ำ + วงจรทริป GIS02CB ขาด",
    kind: "equipment",
    steps: [
      {
        at: 0,
        note: "เกิดการรั่วลงดินในระบบไฟ DC 110 V ของสถานี",
        alarms: [
          {
            point: "DC EARTH FAULT", point_type: "DI", value: 1, caption: "ALARM", severity: "WARNING",
            action: "ไล่หาวงจร DC ที่รั่วลงดินทีละวงจร\nถ้ามี earth fault ซ้ำจุดที่สองอาจทำให้ CB ทริปเองหรือทริปไม่ได้",
          },
        ],
      },
      {
        at: 600000,
        note: "Charger ทำงานผิดปกติ แรงดันแบตเตอรี่ลดต่ำกว่าเกณฑ์",
        alarms: [
          {
            point: "DC 110V BATTERY VOLTAGE", point_type: "AI", value: 101, low_th: 105, high_th: 125, caption: "ABNORMAL", severity: "CRITICAL",
            action: "ตรวจสอบ battery charger และ AC supply\nเตรียม charger สำรอง — รีเลย์และคอยล์ทริปอาจทำงานไม่ได้",
          },
        ],
      },
      {
        at: 900000,
        note: "Trip circuit supervision ตรวจพบวงจรคอยล์ทริปของ GIS02CB ขาด — ถ้าเกิด fault ตอนนี้ GIS02CB จะเปิดไม่ได้",
        ops: [{ kind: "tag", slot: "CB2", label: "TCS FAIL" }],
        alarms: [
          {
            point: "GIS02CB TRIP CIRCUIT SUPERVISION FAIL", point_type: "DI", value: 1, caption: "ALARM", severity: "CRITICAL",
            action: "GIS02CB อาจทริปไม่ได้เมื่อเกิด fault\nตรวจสอบฟิวส์/สายไฟวงจรทริปโดยด่วน\nพิจารณาเปิด GIS02CB ไว้ก่อน (ระบบยังจ่ายไฟได้ผ่าน CB อีก 2 ตัว)",
          },
        ],
      },
    ],
    outcome:
      "เป็น alarm สุขภาพอุปกรณ์ ยังไม่มีไฟดับ แต่ความเสี่ยงสูงขึ้น — ลองคลิก GIS02CB เพื่อเปิดไว้ก่อน จะเห็นว่า LINE NO.1 และ TR1 ยังมีไฟครบ",
  },
];
