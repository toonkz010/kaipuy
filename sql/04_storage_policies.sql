-- ============================================================================
-- 04_storage_policies.sql
-- สร้าง Private Bucket สำหรับเก็บรูปบัตรประชาชนและรูปส่งมอบสินค้า (ห้ามเป็น Public)
-- ต้องรันด้วย Role: postgres ใน Supabase SQL Editor
-- ============================================================================

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'credit-documents',
  'credit-documents',
  false,
  5242880, -- จำกัดขนาดไฟล์ 5 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
ON CONFLICT (id) DO UPDATE
SET public = false,
    file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

-- Policies บน storage.objects เฉพาะ Admin และ Staff ที่อนุมัติแล้วเท่านั้น
DROP POLICY IF EXISTS "credit_docs_select_staff_admin" ON storage.objects;
CREATE POLICY "credit_docs_select_staff_admin"
  ON storage.objects FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'credit-documents'
    AND public.is_staff_or_admin()
  );

DROP POLICY IF EXISTS "credit_docs_insert_staff_admin" ON storage.objects;
CREATE POLICY "credit_docs_insert_staff_admin"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'credit-documents'
    AND public.is_staff_or_admin()
  );

DROP POLICY IF EXISTS "credit_docs_update_staff_admin" ON storage.objects;
CREATE POLICY "credit_docs_update_staff_admin"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'credit-documents'
    AND public.is_staff_or_admin()
  );

DROP POLICY IF EXISTS "credit_docs_delete_admin" ON storage.objects;
CREATE POLICY "credit_docs_delete_admin"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'credit-documents'
    AND public.is_admin()
  );

-- ตรวจสอบผลลัพธ์
SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'credit-documents';
