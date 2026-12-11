/**
 * สั่งให้รายการ alarm ใน Dashboard เลื่อนไปหาและเปิดรายละเอียดของ alarm (ใช้จาก popup แจ้ง alarm ใหม่)
 * ใช้ CustomEvent บน window เพราะ popup และรายการอยู่คนละ component
 */
export const ALARM_FOCUS_EVENT = "alarm:focus";

export function focusAlarm(id: string): void {
  window.dispatchEvent(new CustomEvent<string>(ALARM_FOCUS_EVENT, { detail: id }));
}

/** query param ของ Dashboard สำหรับเปิดรายละเอียด alarm ตั้งแต่โหลดหน้า เช่น /?alarm=<uuid> */
export const ALARM_PARAM = "alarm";
