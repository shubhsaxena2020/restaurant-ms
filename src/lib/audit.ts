import type { Executor } from "@/db";
import { auditLog } from "@/db/schema";

/**
 * Append-only audit trail. `details` must never contain personal data (guest names or phones):
 * only ids, numbers, amounts, reasons and field names.
 */
export async function audit(
  db: Executor,
  e: { userId?: string | null; userName?: string; outletId?: string | null; action: string; entity?: string; entityId?: string; details?: Record<string, unknown>; ip?: string },
) {
  try {
    await db.insert(auditLog).values({
      userId: e.userId ?? null,
      userName: e.userName ?? "",
      outletId: e.outletId ?? null,
      action: e.action,
      entity: e.entity ?? "",
      entityId: e.entityId ?? "",
      details: e.details ?? {},
      ip: e.ip ?? "",
    });
  } catch (err) {
    console.error("audit write failed for action", e.action, (err as Error).name);
  }
}
