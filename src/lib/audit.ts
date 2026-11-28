import { supabase } from './supabase';

export async function recordAuditLog(
  action: string,
  entityType: string,
  entityId?: string | null,
  details: Record<string, unknown> = {}
) {
  try {
    const { data: userData } = await supabase.auth.getUser();
    await supabase.from('audit_logs').insert({
      actor_id: userData.user?.id ?? null,
      action,
      entity_type: entityType,
      entity_id: entityId ?? null,
      details,
    });
  } catch {
    // ไม่ให้ error ของ audit log ขัดขวางการทำงานหลัก
  }
}
