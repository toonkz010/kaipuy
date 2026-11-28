# คู่มือติดตั้งและเปิดใช้งานระบบทีละขั้น (ฉบับทำตามได้ทันที)

---

## ขั้นตอนที่ 1: ตั้งค่า Supabase Authentication (ปิด Confirm Email)
1. เข้าเว็บ [Supabase Dashboard](https://supabase.com/dashboard) แล้วเปิดโปรเจกต์ `dgqugxsrnujidmbwywvh`
2. เมนูซ้ายมือ กด **Authentication** -> **Providers** -> **Email**
3. ตรวจสอบการตั้งค่าดังนี้:
   - **Enable Email provider**: เปิด (ON)
   - **Confirm email**: **ปิด (OFF)** *(สำคัญมาก! เพื่อให้สมัครด้วยเบอร์โทรแล้วเข้าใช้งานได้ทันทีโดยไม่ส่งอีเมล)*
4. กด **Save**
5. **ห้าม**เปิด Phone Provider (เพราะต้องใช้ Twilio แบบเสียเงิน)

---

## ขั้นตอนที่ 2: รันไฟล์ SQL ตามลำดับ (ห้ามสลับลำดับ)
ไปที่เมนูซ้ายมือ **SQL Editor** -> กด **+ New query**
> **ข้อควรระวัง:** ดูแถบด้านบนขวาของ SQL Editor ต้องเป็นบทบาท **`postgres`** เท่านั้น (ห้ามเปลี่ยนเป็น `authenticated`)

รันทีละไฟล์ตามลำดับดังนี้:
1. เปิดไฟล์ `sql/01_inspect_database.sql` -> คัดลอกทั้งหมดวางใน SQL Editor -> กด **Run**
   *(ขั้นตอนนี้เป็นการตรวจดูโครงสร้างเดิมและเช็กบัญชีทั้ง 2 UID ไม่มีการแก้ไขข้อมูล)*
2. เปิดไฟล์ `sql/02_migration_schema.sql` -> คัดลอกทั้งหมดวาง -> กด **Run**
   *(สร้างตารางทั้งหมด + ปรับ `profiles` เดิมให้ครบ + สร้าง Trigger คำนวณยอดหนี้อัตโนมัติ โดยไม่ลบข้อมูลเดิม)*
3. เปิดไฟล์ `sql/03_rls_policies.sql` -> คัดลอกทั้งหมดวาง -> กด **Run**
   *(เปิด RLS ทุกตาราง และแก้ปัญหาบัญชีเจ้าของร้านอ่าน/แก้ `profiles` ไม่ได้)*
4. เปิดไฟล์ `sql/04_storage_policies.sql` -> คัดลอกทั้งหมดวาง -> กด **Run**
   *(สร้าง Private Storage ชื่อ `credit-documents` สำหรับเก็บรูปบัตรประชาชนและรูปรับสินค้า)*
5. เปิดไฟล์ `sql/05_setup_admin_account.sql` -> คัดลอกทั้งหมดวาง -> กด **Run**
   *(ตั้งค่าสิทธิ์ Admin ให้ UID `7c51d48e-a13f-4625-94c3-1e7c29c7f35c` อย่างปลอดภัย)*

---

## ขั้นตอนที่ 3: อัปโหลดขึ้น GitHub และเปิด GitHub Pages
1. แตกไฟล์ ZIP `fertilizer-credit.zip` ลงในโฟลเดอร์โปรเจกต์ `kaipuy` ของคุณ
2. เปิด Terminal / Command Prompt ในโฟลเดอร์นั้น แล้วรันคำสั่ง:
```bash
git add .
git commit -m "Deploy Fertilizer Credit system"
git push origin main
```
3. ไปที่ GitHub Repository `toonkz010/kaipuy`
4. กดเมนูด้านบน **Settings** -> เมนูซ้าย **Pages**
5. ตรงหัวข้อ **Build and deployment** -> **Source** เลือกเป็น **GitHub Actions**
6. ไปที่แท็บ **Actions** ด้านบน รอให้ Workflow ชื่อ `Deploy Fertilizer Credit to GitHub Pages` ขึ้นเครื่องหมายถูกสีเขียว (ประมาณ 1-2 นาที)
7. เปิดใช้งานเว็บได้ที่: **https://toonkz010.github.io/kaipuy/**

---

## ขั้นตอนที่ 4: ทดสอบรันบนเครื่องตัวเอง (ถ้าต้องการ)
ต้องมี Node.js เวอร์ชัน 20 ขึ้นไป จากนั้นรันคำสั่ง:
```bash
cp .env.example .env
npm install
npm run dev
```
