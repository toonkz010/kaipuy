-- ============================================================================
-- 03_rls_policies.sql
-- เปิด Row Level Security (RLS) ทุกตาราง + ฟังก์ชันตรวจสิทธิ์แบบไม่วนซ้ำ (No Recursion)
-- ต้องรันด้วย Role: postgres ใน Supabase SQL Editor
-- ============================================================================

-- 1. ฟังก์ชันตรวจสอบสิทธิ์แบบ SECURITY DEFINER (แก้ปัญหา RLS วนซ้ำใน profiles)
CREATE OR REPLACE FUNCTION public.get_my_role()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT p.role
  FROM public.profiles p
  WHERE p.id = auth.uid()
    AND p.is_active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.get_my_role() = 'admin', false);
$$;

CREATE OR REPLACE FUNCTION public.is_staff_or_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT COALESCE(public.get_my_role() IN ('admin', 'staff'), false);
$$;

REVOKE ALL ON FUNCTION public.get_my_role() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_staff_or_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_my_role() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_staff_or_admin() TO authenticated;

-- 2. กำหนด Table Grants พื้นฐาน (สิทธิ์จริงควบคุมด้วย RLS)
GRANT USAGE ON SCHEMA public TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon;

-- 3. เปิด RLS ทุกตาราง
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.loan_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- ----------------------------------------------------------------------------
-- POLICIES: public.profiles
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "profiles_update_own_basic" ON public.profiles;
CREATE POLICY "profiles_update_own_basic"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (id = auth.uid() OR public.is_admin())
  WITH CHECK (
    public.is_admin()
    OR (
      id = auth.uid()
      AND role = (SELECT p.role FROM public.profiles p WHERE p.id = auth.uid())
      AND is_active = (SELECT p.is_active FROM public.profiles p WHERE p.id = auth.uid())
    )
  );

DROP POLICY IF EXISTS "profiles_insert_admin_only" ON public.profiles;
CREATE POLICY "profiles_insert_admin_only"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.shop_settings
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "shop_settings_select_staff_admin" ON public.shop_settings;
CREATE POLICY "shop_settings_select_staff_admin"
  ON public.shop_settings FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "shop_settings_update_admin" ON public.shop_settings;
CREATE POLICY "shop_settings_update_admin"
  ON public.shop_settings FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.customers
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "customers_select_staff_admin" ON public.customers;
CREATE POLICY "customers_select_staff_admin"
  ON public.customers FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "customers_insert_staff_admin" ON public.customers;
CREATE POLICY "customers_insert_staff_admin"
  ON public.customers FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "customers_update_staff_admin" ON public.customers;
CREATE POLICY "customers_update_staff_admin"
  ON public.customers FOR UPDATE
  TO authenticated
  USING (public.is_staff_or_admin())
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "customers_delete_admin" ON public.customers;
CREATE POLICY "customers_delete_admin"
  ON public.customers FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.products
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "products_select_staff_admin" ON public.products;
CREATE POLICY "products_select_staff_admin"
  ON public.products FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "products_insert_admin" ON public.products;
CREATE POLICY "products_insert_admin"
  ON public.products FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "products_update_staff_admin" ON public.products;
CREATE POLICY "products_update_staff_admin"
  ON public.products FOR UPDATE
  TO authenticated
  USING (public.is_staff_or_admin())
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "products_delete_admin" ON public.products;
CREATE POLICY "products_delete_admin"
  ON public.products FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.loans
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "loans_select_staff_admin" ON public.loans;
CREATE POLICY "loans_select_staff_admin"
  ON public.loans FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "loans_insert_staff_admin" ON public.loans;
CREATE POLICY "loans_insert_staff_admin"
  ON public.loans FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

-- เฉพาะ Admin แก้ไขสัญญาย้อนหลังได้ (ยอดคงเหลือถูกคำนวณโดย Trigger อยู่แล้ว)
DROP POLICY IF EXISTS "loans_update_admin" ON public.loans;
CREATE POLICY "loans_update_admin"
  ON public.loans FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "loans_delete_admin" ON public.loans;
CREATE POLICY "loans_delete_admin"
  ON public.loans FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.loan_items
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "loan_items_select_staff_admin" ON public.loan_items;
CREATE POLICY "loan_items_select_staff_admin"
  ON public.loan_items FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "loan_items_insert_staff_admin" ON public.loan_items;
CREATE POLICY "loan_items_insert_staff_admin"
  ON public.loan_items FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "loan_items_delete_admin" ON public.loan_items;
CREATE POLICY "loan_items_delete_admin"
  ON public.loan_items FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.payment_schedules
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "schedules_select_staff_admin" ON public.payment_schedules;
CREATE POLICY "schedules_select_staff_admin"
  ON public.payment_schedules FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "schedules_insert_staff_admin" ON public.payment_schedules;
CREATE POLICY "schedules_insert_staff_admin"
  ON public.payment_schedules FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "schedules_update_admin" ON public.payment_schedules;
CREATE POLICY "schedules_update_admin"
  ON public.payment_schedules FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.payments
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "payments_select_staff_admin" ON public.payments;
CREATE POLICY "payments_select_staff_admin"
  ON public.payments FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "payments_insert_staff_admin" ON public.payments;
CREATE POLICY "payments_insert_staff_admin"
  ON public.payments FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

-- ป้องกันการแก้ไข/ลบประวัติรับชำระย้อนหลัง (เฉพาะ Admin เท่านั้น)
DROP POLICY IF EXISTS "payments_update_admin" ON public.payments;
CREATE POLICY "payments_update_admin"
  ON public.payments FOR UPDATE
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "payments_delete_admin" ON public.payments;
CREATE POLICY "payments_delete_admin"
  ON public.payments FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.attachments
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "attachments_select_staff_admin" ON public.attachments;
CREATE POLICY "attachments_select_staff_admin"
  ON public.attachments FOR SELECT
  TO authenticated
  USING (public.is_staff_or_admin());

DROP POLICY IF EXISTS "attachments_insert_staff_admin" ON public.attachments;
CREATE POLICY "attachments_insert_staff_admin"
  ON public.attachments FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

DROP POLICY IF EXISTS "attachments_delete_admin" ON public.attachments;
CREATE POLICY "attachments_delete_admin"
  ON public.attachments FOR DELETE
  TO authenticated
  USING (public.is_admin());

-- ----------------------------------------------------------------------------
-- POLICIES: public.audit_logs
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS "audit_logs_select_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_select_admin"
  ON public.audit_logs FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "audit_logs_insert_staff_admin" ON public.audit_logs;
CREATE POLICY "audit_logs_insert_staff_admin"
  ON public.audit_logs FOR INSERT
  TO authenticated
  WITH CHECK (public.is_staff_or_admin());

-- ตรวจสอบผลลัพธ์ Policies ทั้งหมด
SELECT tablename, policyname, cmd
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;
