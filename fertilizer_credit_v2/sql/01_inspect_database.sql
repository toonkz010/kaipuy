-- ============================================================================
-- 01_inspect_database.sql
-- ตรวจสอบโครงสร้างฐานข้อมูลเดิม + บัญชี Auth + Profiles + RLS + Storage
-- วิธีใช้: เปิด Supabase Dashboard -> SQL Editor -> ตรวจสอบ Role ด้านบนเป็น postgres -> กด Run
-- หมายเหตุ: คำสั่งนี้เป็นการอ่านข้อมูลอย่างเดียว (Read-Only) ไม่มีการลบหรือแก้ไขข้อมูลใดๆ
-- ============================================================================

-- 1. ตรวจสอบบัญชีเดิมทั้ง 2 UID ใน auth.users
SELECT
  id,
  email,
  phone,
  email_confirmed_at,
  created_at,
  last_sign_in_at,
  raw_user_meta_data
FROM auth.users
WHERE id IN (
  '8f2824f1-0b94-4faa-8d73-e167193b6406',
  '7c51d48e-a13f-4625-94c3-1e7c29c7f35c'
)
ORDER BY created_at;

-- 2. ตรวจสอบตารางทั้งหมดใน schema public
SELECT table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 3. ตรวจสอบคอลัมน์ทั้งหมดของตาราง public.profiles (ถ้ามี)
SELECT
  column_name,
  data_type,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name = 'profiles'
ORDER BY ordinal_position;

-- 4. ตรวจสอบแถวข้อมูลที่มีอยู่แล้วใน public.profiles (เฉพาะ 2 UID หรือทั้งหมด 20 แถวแรก)
SELECT *
FROM public.profiles
LIMIT 20;

-- 5. ตรวจสอบ Primary Key, Foreign Key และ Unique Constraints ใน schema public
SELECT
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
ORDER BY tc.table_name, tc.constraint_type;

-- 6. ตรวจสอบ Indexes ใน schema public
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- 7. ตรวจสอบสถานะ RLS และ Policies ทั้งหมดใน schema public
SELECT
  schemaname,
  tablename,
  rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 8. ตรวจสอบ Table Grants สำหรับ authenticated และ anon
SELECT
  table_name,
  grantee,
  privilege_type
FROM information_schema.role_table_grants
WHERE table_schema = 'public'
  AND grantee IN ('anon', 'authenticated', 'service_role')
ORDER BY table_name, grantee, privilege_type;

-- 9. ตรวจสอบ Triggers ใน schema public และ auth.users
SELECT
  event_object_schema,
  event_object_table,
  trigger_name,
  event_manipulation,
  action_timing,
  action_statement
FROM information_schema.triggers
WHERE event_object_schema IN ('public', 'auth')
ORDER BY event_object_schema, event_object_table, trigger_name;

-- 10. ตรวจสอบ Functions ใน schema public
SELECT
  routine_name,
  security_type,
  routine_definition
FROM information_schema.routines
WHERE routine_schema = 'public'
ORDER BY routine_name;

-- 11. ตรวจสอบ Storage Buckets ที่มีอยู่
SELECT id, name, public, file_size_limit, allowed_mime_types, created_at
FROM storage.buckets
ORDER BY created_at;
