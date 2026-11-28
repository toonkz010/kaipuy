# คู่มือ Backup และ Restore ฐานข้อมูล (Supabase Free Tier)

เนื่องจาก Supabase แผน Free ไม่ได้เปิดระบบ Point-in-Time Recovery อัตโนมัติ แนะนำให้เจ้าของร้านสำรองข้อมูลเดือนละ 1-2 ครั้งตามวิธีง่าย ๆ ดังนี้:

## วิธีที่ 1: สำรองข้อมูลเป็นไฟล์ CSV ผ่านหน้าเว็บ (ง่ายที่สุด)
1. เข้าเว็บระบบสินเชื่อปุ๋ย -> เมนู **รายงาน**
2. เลือกทีละแท็บ: **รายงานลูกหนี้**, **รายงานสินเชื่อ**, **รายงานรับชำระ**
3. กดปุ่ม **ส่งออก CSV** เก็บไว้ใน Google Drive หรือคอมพิวเตอร์

## วิธีที่ 2: สำรองข้อมูลทั้งฐานข้อมูลด้วย `pg_dump` (ฉบับสมบูรณ์)
1. ไปที่ **Supabase Dashboard** -> **Project Settings** -> **Database**
2. คัดลอก **Connection string (URI)** (แบบ Direct หรือ Session Pooler)
3. รันคำสั่งในเครื่องที่มี PostgreSQL Client:
```bash
pg_dump "YOUR_SUPABASE_DB_URI" --schema=public --no-owner --no-acl -f backup_fertilizer_$(date +%Y%m%d).sql
```

## วิธี Restore (กู้คืนข้อมูล)
1. สร้างโปรเจกต์ใหม่ หรือใช้ฐานข้อมูลเป้าหมาย
2. รันคำสั่งกู้คืน:
```bash
psql "YOUR_SUPABASE_DB_URI" -f backup_fertilizer_YYYYMMDD.sql
```
> **คำเตือนด้านความปลอดภัย:** ห้ามนำไฟล์ Backup หรือ Database Password ไปอัปโหลดลง GitHub Repository สาธารณะเด็ดขาด
