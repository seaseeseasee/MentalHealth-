# รายงานเปลี่ยนฐานข้อมูล MindEase

สาขา `mariadb-backend` แยกจาก `feat/anonymous-start-and-admin-report` ใช้ฐานใหม่ตาม [วิธีติดตั้งและรัน](../README.md) ไม่มีการนำข้อมูลเดิมเข้า ไม่มีการเชื่อมต่อ Production หรือแก้ .env

## ตรวจสอบแล้ว

ตรวจรายการไฟล์ทั้ง repository ค้นจุดใช้งาน SQL และไล่การเรียกจาก API, middleware, รายงาน, CLI, Docker และ tests เดิมใช้ DatabaseSync กับ WAL เปิด foreign_keys และตรวจ user_version ตอนเริ่มระบบ โครงสร้างที่ใช้งานจริงคือรุ่น 2 หลังเปลี่ยนระบบบัญชีเป็นแบบไม่ระบุตัวตน

| ตาราง | ความสัมพันธ์และการใช้งาน |
| --- | --- |
| users | id ภายในและ public_id ไม่ซ้ำ ข้อมูลประชากรบางช่องว่างได้ avatar เป็น JSON คง sex และ legacy_staff |
| sessions, admin_sessions | token_hash เป็น PK ตรวจเวลาหมดอายุ ผู้ใช้มี FK ส่วนเจ้าหน้าที่มี role admin หรือ analyst และตรวจรหัสจาก environment |
| results, assessment_attempts | ผูก users เก็บ answers และ domains เป็น JSON เก็บ profile_gender ณ วันส่ง ปิด attempt ด้วย result_id ไม่ซ้ำ ลบผลแล้วตั้ง FK เป็น NULL |
| moods | PK ร่วม user_id และ day ค่าระหว่าง 0 ถึง 4 บันทึกซ้ำในวันเดียวกันแก้แถวเดิม |
| usage_events, visits, visit_monthly | usage อ้างผู้ใช้ ส่วน visit เก็บ hash แยกจากตัวตน ตัดรอบเมื่อไม่มีการใช้งาน 30 นาที รวมข้อมูลเก่ารายเดือน |
| assessment_settings, app_settings | PK ตามแบบประเมินหรือชื่อค่า เริ่มต้น tracking_started_at, stats_started_at และ min_group_size เท่ากับ 5 สำหรับเกณฑ์กลุ่ม |
| admin_audit | คงรายการเมื่อผู้ดูแลถูกลบด้วย SET NULL |
| legacy_identities, legacy_audit_details | เริ่มว่าง คงโครงสร้างสำหรับ CLI และเงื่อนไขคัดกรองข้อมูล |

ดูชนิดข้อมูล NULL, defaults, CHECK, PK, FK และ index รายคอลัมน์ใน [schema.sql](../database/schema.sql) ใช้ InnoDB, utf8mb4_bin, DATETIME แบบ UTC และ DATE สำหรับวันไทย เก็บข้อมูลผู้ใช้ที่เกี่ยวข้องด้วย FK แบบ ON DELETE CASCADE

## แก้ไขแล้ว

| ไฟล์ | งาน |
| --- | --- |
| database/schema.sql, api/src/schema.ts | แยก DDL เป็น SQL ใช้ครั้งเดียว ยกเลิกตัวสร้างตารางและ migration เดิม |
| api/src/db.ts | mysql2/promise, execute พร้อม parameter, pool จำกัดคิว, transaction ใช้ connection เดียวและคืนใน finally |
| api/src/server.ts, auth.ts | async routes, ตรวจการตั้งค่าเมื่อเปิด API, session และ expiry, transaction สำหรับลงทะเบียนพร้อม session และผลพร้อม attempt, ล็อกแถวก่อนเปิด attempt, mood upsert และ export |
| api/src/admin.ts, analytics.ts, dashboard.ts | รอผลรายงานและ CSV, เปลี่ยน GROUP BY และ subquery, DATE_FORMAT หลังบวก 7 ชั่วโมง, transaction สำหรับการตั้งค่าพร้อม audit และการรวมสถิติเก่า |
| api/src/data.ts, migrate.ts | CLI ส่งออก ลบและบันทึก audit ตรวจตารางและจัดการข้อมูล legacy เปลี่ยนการสำรองและกู้คืนเป็นเครื่องมือ MariaDB |
| api/package.json, api/package-lock.json, api/tsconfig.json | mysql2, express-async-errors สำหรับ Express 4 และ TypeScript ตรวจแบบ strict |
| .env.example, docker-compose.yml, api/Dockerfile, scripts/backup.ps1 | ใช้ฐานภายนอก ยกเลิกการ mount ไฟล์ฐานเดิม สำรองด้วย mariadb-dump |
| api/test/run.ts, database.ts, helpers.ts, mariadb.test.ts | สร้าง MariaDB ชั่วคราว แยกฐานรายไฟล์ เพิ่มทดสอบ transaction และ concurrent requests |
| api/test/{abuse,access,admin,dashboard-http,dashboard,data,hardening,log-safety,timezone}.test.ts | ปรับ fixture และการอ่านผลเป็น async ยกเลิก legacy-db.ts และ migrate.test.ts ที่ทดสอบการย้าย SQLite |
| README.md, docs/anonymous-registration.md, docs/mariadb.md | วิธีตั้งค่าและรายงาน |

## ทดสอบผ่านแล้ว

- Node 24 และ MariaDB 11.4 ใน Docker ด้วยข้อมูลจำลอง สร้างครบ 14 ตาราง รัน npm --prefix api test ผ่าน 43 จาก 43 ไม่มีข้าม
- ตรวจ CRUD, session หมดอายุและ logout, สิทธิ์เจ้าหน้าที่, แบบประเมินทั้ง 9, mood, CSV/JSON, CLI, dashboard, การซ่อนกลุ่มเล็ก, วันและเดือน Asia/Bangkok, retention, การปฏิเสธ query ไม่ถูกต้องและ log
- บังคับให้เขียนผิด FK หลังคำสั่งแรก 5 รอบด้วย pool 3 connections ตรวจว่า rollback และยังใช้ pool ได้ ตรวจ unique, JSON ผิดรูปแบบ, SET NULL, CASCADE และเปิด attempt พร้อมกัน
- รอบแรกพบ mysql2 คืน JSON เป็น object ทำให้ parse ซ้ำ แก้ด้วย jsonStrings และทดสอบซ้ำผ่าน
- npm ls, TypeScript API, production build ของ web, docker compose config ด้วยค่าจำลอง, PowerShell parser และ git diff --check ผ่าน ค้น api/src และ api/test ไม่พบการเรียก SQLite ที่ตรวจหา

## ยังไม่ได้ทดสอบและข้อจำกัด

- ยังไม่ได้ deploy, ทดสอบโหลดจริง, ทดสอบ TLS กับฐานปลายทาง หรือเปิดทั้งระบบผ่าน Compose ตรวจสอบเครือข่ายและสิทธิ์บัญชีแอปบน staging ชุดทดสอบใช้บัญชีผู้ดูแลใน container ชั่วคราว
- ไม่มี mariadb-dump ใน PATH ของ Windows จึงยังไม่ได้สำรองและกู้คืนจริงด้วยสคริปต์ ควรทดสอบกู้ลงฐานว่างก่อนเปิดบริการ
- ระบบเดิมยกเลิก session เจ้าหน้าที่เมื่อเริ่ม API และจำกัดจำนวนคำขอในหน่วยความจำของแต่ละ process ต้องพิจารณาพฤติกรรมนี้ก่อนใช้หลาย instance
