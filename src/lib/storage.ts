import { supabase } from './supabase';

export const PRIVATE_BUCKET = 'credit-documents';

export async function uploadPrivateDocument(
  folder: 'id-cards' | 'customer-delivery' | 'loan-delivery',
  entityId: string,
  file: File
): Promise<{ path: string; error: string | null }> {
  if (file.size > 5 * 1024 * 1024) {
    return { path: '', error: 'ไฟล์มีขนาดเกิน 5 MB กรุณาย่อขนาดรูปภาพก่อนอัปโหลด' };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const safeExt = ['jpg', 'jpeg', 'png', 'webp', 'pdf'].includes(ext) ? ext : 'jpg';
  const filePath = `${folder}/${entityId}/${Date.now()}.${safeExt}`;

  const { error } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .upload(filePath, file, { upsert: true, contentType: file.type });

  if (error) {
    return { path: '', error: `อัปโหลดไฟล์ไม่สำเร็จ: ${error.message}` };
  }

  return { path: filePath, error: null };
}

export async function getSignedDocumentUrl(
  filePath: string | null | undefined,
  expiresInSeconds = 300
): Promise<string | null> {
  if (!filePath) return null;
  const { data, error } = await supabase.storage
    .from(PRIVATE_BUCKET)
    .createSignedUrl(filePath, expiresInSeconds);

  if (error || !data?.signedUrl) {
    return null;
  }
  return data.signedUrl;
}
