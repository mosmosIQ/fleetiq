import { db } from "../config/db";
import { getCurrentMonthKey } from "../utils/dateUtils";

export async function incrementMessageUsage(tenantId: string, channel: "sms" | "whatsapp") {
  const month = getCurrentMonthKey();

  await db.query(
    `INSERT INTO message_usage (tenant_id, month, sms_sent, whatsapp_sent)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (tenant_id, month)
     DO UPDATE SET
       sms_sent = message_usage.sms_sent + EXCLUDED.sms_sent,
       whatsapp_sent = message_usage.whatsapp_sent + EXCLUDED.whatsapp_sent,
       updated_at = NOW()`,
    [tenantId, month, channel === "sms" ? 1 : 0, channel === "whatsapp" ? 1 : 0]
  );
}
