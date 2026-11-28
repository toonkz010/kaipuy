-- ============================================================================
-- 05_setup_admin_account.sql
-- ตรวจสอบ UID เดิม และกำหนดสิทธิ์ Admin ให้บัญชีเจ้าของร้านอย่างปลอดภัย
-- ต้องรันด้วย Role: postgres ใน Supabase SQL Editor (ห้ามใช้ authenticated)
-- ============================================================================

-- ขั้นที่ 1: ตรวจสอบว่าทั้ง 2 UID มีอยู่ใน auth.users และ public.profiles หรือไม่
SELECT
  u.id AS auth_uid,
  u.email AS auth_email,
  u.phone AS auth_phone,
  u.raw_user_meta_data ->> 'phone' AS meta_phone,
  p.id AS profile_id,
  p.phone AS profile_phone,
  p.role AS profile_role,
  p.is_active AS profile_active
FROM auth.users u
LEFT JOIN public.profiles p ON p.id = u.id
WHERE u.id IN (
  '8f2824f1-0b94-4faa-8d73-e167193b6406', -- บัญชีเดิม
  '7c51d48e-a13f-4625-94c3-1e7c29c7f35c'  -- บัญชีใหม่ที่ตั้งใจเป็นเจ้าของร้าน (Admin)
);

-- ขั้นที่ 2: สร้างหรืออัปเดต Profile ของบัญชีเจ้าของร้าน (7c51d48e-a13f-4625-94c3-1e7c29c7f35c)
-- จะทำงานเฉพาะเมื่อมี UID นี้จริงใน auth.users เท่านั้น (ไม่สร้างบัญชีซ้ำ ไม่ลบบัญชีเดิม)
INSERT INTO public.profiles (id, phone, full_name, role, is_active, created_at, updated_at)
SELECT
  u.id,
  COALESCE(
    NULLIF(TRIM(u.raw_user_meta_data ->> 'phone'), ''),
    NULLIF(TRIM(u.phone), ''),
    CASE
      WHEN u.email LIKE 'phone-%@%' THEN '+' || split_part(replace(u.email, 'phone-', ''), '@', 1)
      ELSE NULL
    END
  ) AS phone,
  COALESCE(NULLIF(TRIM(u.raw_user_meta_data ->> 'full_name'), ''), 'เจ้าของร้าน') AS full_name,
  'admin' AS role,
  true AS is_active,
  now(),
  now()
FROM auth.users u
WHERE u.id = '7c51d48e-a13f-4625-94c3-1e7c29c7f35c'
ON CONFLICT (id) DO UPDATE
SET role = 'admin',
    is_active = true,
    updated_at = now()
RETURNING id, phone, full_name, role, is_active, updated_at;

-- ขั้นที่ 3: ตรวจสอบผลลัพธ์สุดท้ายของทั้งสองบัญชี
SELECT id, phone, full_name, role, is_active, created_at, updated_at
FROM public.profiles
WHERE id IN (
  '8f2824f1-0b94-4faa-8d73-e167193b6406',
  '7c51d48e-a13f-4625-94c3-1e7c29c7f35c'
);
