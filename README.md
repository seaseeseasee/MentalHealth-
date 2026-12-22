# MindEase

เว็บแอปประเมินสุขภาพจิตแบบ Mobile-First มีแบบประเมิน 9 ชุด บันทึกอารมณ์ กราฟแนวโน้ม กิจกรรมดูแลใจ อวตารคู่ใจ และแดชบอร์ดสำหรับเจ้าหน้าที่

> ผลการประเมินใช้เพื่อคัดกรองเบื้องต้นเท่านั้น ไม่ใช่การวินิจฉัยทางการแพทย์

- ผู้ใช้ไม่ต้องมีบัญชี กรอกชื่อที่ให้เรียก (เก็บในเบราว์เซอร์เท่านั้น) ช่วงอายุ และเพศ
- เจ้าหน้าที่เข้าแดชบอร์ดที่ `/admin` ด้วยรหัสผ่านจาก environment
- รายละเอียดการออกแบบ ฐานข้อมูล API และนิยามตัวชี้วัด: [docs/anonymous-registration.md](docs/anonymous-registration.md)

## ตั้งค่า MariaDB ก่อนเปิด API

ทดสอบกับ MariaDB 10.11.14 และ Node.js 24 ดู [ผลตรวจล่าสุด](docs/PRE_PRODUCTION_AUDIT.md) ก่อนเปิดบริการ

สำหรับฐานที่จัดเตรียมไว้แล้ว ให้ผู้ดูแลเปิด MariaDB client จากรากโปรเจกต์ด้วย charset utf8mb4 และเลือกฐานให้ตรงกับ DB_NAME รันส่วนแรกแยกก่อน

```sql
USE mch_db;
SELECT DATABASE(), VERSION();
SHOW TABLES;
```

ดำเนินการต่อเมื่อยืนยันปลายทางและฐานว่างเท่านั้น ถ้าพบตารางหรือเกิดข้อผิดพลาดกลางทาง ให้หยุดตรวจสอบก่อน เพราะ DDL อาจมีผลไปแล้วบางส่วน

```sql
SOURCE database/schema.sql;
SHOW TABLES;
SELECT COUNT(*) FROM app_settings;
```

ตรวจว่ามี 14 ตารางและการตั้งค่า 3 แถว ชุดคำสั่งนี้ใช้กับฐานว่างเท่านั้น API ไม่สร้างหรือเปลี่ยนตารางเอง เก็บฐานเก่าแยกไว้ ไม่มีการคัดลอกข้อมูลหรือ session เดิม

ให้ DBA สร้างบัญชี API ที่มี SELECT, INSERT, UPDATE, DELETE เฉพาะฐานนี้ ใช้เครือข่ายส่วนตัวหรือช่องทางเข้ารหัส ตั้งค่า DB_HOST, DB_PORT (3306), DB_USER, DB_PASSWORD, DB_NAME และ DB_CONNECTION_LIMIT (10) ผ่าน environment หรือเพิ่มเฉพาะค่าที่ขาดใน .env ที่รากโปรเจกต์ เก็บไฟล์นี้นอก Git ถ้าใช้ Compose ให้ใช้ชื่อโฮสต์ที่เข้าถึงได้จากคอนเทนเนอร์ ซึ่งต้องเชื่อมต่อ MariaDB ภายนอก

### ตรวจสอบและรันโดยตรงจากรากโปรเจกต์

```bash
npm --prefix api ci
npm --prefix api run build
npm --prefix api test
node --env-file-if-exists=.env api/src/migrate.ts status
npm --prefix api start
```

build ตรวจ TypeScript แบบ noEmit เพราะ Node 24 รันไฟล์ .ts โดยตรง การทดสอบใช้ Docker สร้าง MariaDB ชั่วคราวบน loopback และใช้ข้อมูลจำลอง ตรวจ GET /api/health หลังเปิดบริการ ตั้ง COOKIE_SECURE=true เมื่อให้บริการผ่าน HTTPS การเริ่ม API ใหม่จะยกเลิก session เจ้าหน้าที่ทั้งหมดตามพฤติกรรมเดิม

## รันด้วย Docker

ใช้ Docker Engine 25+ และ Compose 2.20.2+ ที่รองรับ start_interval เตรียมฐานก่อนรัน หาก MariaDB อยู่บน host ต้องตั้ง DB_HOST เป็นชื่อหรือที่อยู่ที่ container เข้าถึงได้ localhost ภายใน API หมายถึง container เอง ตรวจ bind-address, firewall และสิทธิ์จากเครือข่าย Docker จำกัดพอร์ตฐานเฉพาะเครือข่ายภายในที่ต้องใช้

ADMIN_EMAILS ไม่มีผลต่อสิทธิ์ ระบบใช้รหัสผ่านแยกสำหรับ admin และ analyst หากตั้งทั้งสองค่าต้องต่างกัน กำหนดค่าสุ่มผ่านระบบจัดเก็บ secret สำหรับ production

```bash
test -e .env || cp .env.example .env  # เติมการตั้งค่าก่อนเปิดบริการ
docker compose config --quiet
docker compose up -d --build --wait
docker compose ps
```

สำหรับทดสอบภายในเครื่องที่ COOKIE_SECURE=false เปิด http://localhost:8480 (แดชบอร์ด: http://localhost:8480/admin)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- |
| `MINDEASE_PORT` | `8480` | พอร์ตบนเครื่อง host |
| `MINDEASE_BIND` | `127.0.0.1` | ตั้งเป็น `0.0.0.0` เพื่อให้เครื่องอื่นในเครือข่ายเข้าได้ |
| `COOKIE_SECURE` | `false` | **ตั้งเป็น `true` เมื่อให้บริการผ่าน HTTPS** |
| `ADMIN_PASSWORD` | (ว่าง) | รหัสผ่านร่วมของผู้ดูแลระบบ อย่างน้อย 12 ตัวอักษร ใช้สร้างบัญชีเจ้าหน้าที่คนแรก |
| `ANALYST_PASSWORD` | (ว่าง) | รหัสผ่านแบบดูอย่างเดียว (ไม่บังคับ) |
| `ANALYTICS_RETENTION_DAYS` | `400` | จำนวนวันที่เก็บรายการเข้าชมรายครั้ง (ต่ำสุด 90) |

เปลี่ยนรหัสผ่าน: แก้ `.env` แล้ว `docker compose up -d` (session เจ้าหน้าที่เดิมถูกยกเลิก)

ดูรายละเอียดการเปลี่ยนฐานและผลทดสอบใน [รายงาน MariaDB](docs/mariadb.md)

สถิติสาธารณะที่ `/dashboard` และการจัดการบัญชีเจ้าหน้าที่ รายงาน Excel/PDF ที่ `/admin` ดู [docs/dashboard-and-staff.md](docs/dashboard-and-staff.md) (ฐานที่ใช้งานอยู่แล้วต้องรัน `add-staff-accounts` ก่อน)

## อัปเดตเพื่อความปลอดภัย

ทำเป็นระยะ (เช่น เดือนละครั้ง) เพื่อดึง base image และแพ็กเกจที่แก้ช่องโหว่แล้ว:

```bash
docker compose build --pull --no-cache
docker compose up -d
```

เวอร์ชัน nginx ระบุตายตัวใน `web/Dockerfile` ให้ตรวจ https://nginx.org/en/security_advisories.html แล้วปรับเลขเอง
ดูการเข้าสู่ระบบเจ้าหน้าที่: `docker compose logs api | grep "staff sign-in"`

## สำรองข้อมูล

สร้างโฟลเดอร์ปลายทางที่จำกัดสิทธิ์ก่อน ใช้ mariadb-dump บนเครื่องสำรองข้อมูล โดยตั้งค่า host, port, user และ password ในกลุ่ม [client] ของ option file ที่จำกัดสิทธิ์อ่าน เก็บไฟล์นี้และสำเนาข้อมูลสุขภาพนอก repository บนดิสก์เข้ารหัส

```powershell
powershell -File scripts\backup.ps1 -Destination D:\mindease-backup -DefaultsFile D:\private\backup.cnf -Database mch_db
```

กรณีใช้ Docker ให้เพิ่ม -Container ตามด้วยชื่อ container ฐานข้อมูล และใช้ -DefaultsFile เป็น absolute path ของไฟล์ [client] ภายใน container ไม่มีการตั้งเวลาสำรองอัตโนมัติ

สคริปต์สร้าง .bak และ .bak.sha256 ห้ามใช้ไฟล์ .partial ตรวจ hash ก่อนกู้คืน เช่น กำหนด $file เป็น path ของ .bak แล้วรันใน PowerShell

```powershell
if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne (Get-Content -LiteralPath "$file.sha256" -Raw).Trim()) { throw 'Checksum mismatch' }
```

ใช้ MariaDB client รุ่นที่เข้ากันได้กับ mariadb-dump เลือกฐานทดสอบว่างใหม่คนละฐานกับต้นทาง ตรวจ SELECT DATABASE() และ SHOW TABLES ก่อนใช้ SOURCE ตามด้วย path ของไฟล์ .bak โดยไม่ต้อง import schema ซ้ำ ตรวจจำนวนแถว CHECKSUM TABLE, FK และ API ในสภาพแวดล้อมแยก สำเนารวม token hash ของ sessions และข้อมูลสุขภาพ ควบคุมสิทธิ์และพิจารณาเพิกถอน session ที่กู้คืนก่อนให้บริการ

### แก้ปัญหาเบื้องต้น

หาก API ไม่ healthy ตรวจ docker compose ps และ docker compose logs --tail 50 api ในเครื่องที่อนุญาต ตรวจ DB_HOST, DB_PORT, สิทธิ์ของบัญชีและ app_settings ทั้งสามแถว หาก DB เริ่มช้าเกินช่วงรอให้ตรวจ DB จนพร้อมแล้วรัน docker compose up -d --wait อีกครั้ง หากเว็บตอบ 502 ให้ตรวจ health ของ api และ DNS บน network ของ Compose หาก login แล้ว session หายให้ตรวจ HTTPS, COOKIE_SECURE และการ restart ของ API หลีกเลี่ยงการแชร์ logs หรือผล config ที่มีค่าจริง

## ก่อนเปิดให้เครื่องอื่นเข้าใช้

ค่าเริ่มต้นรับเฉพาะเครื่องนี้ (`127.0.0.1`) **อย่าตั้ง `MINDEASE_BIND=0.0.0.0` จนกว่าจะมี HTTPS** และตั้ง `COOKIE_SECURE=true` แล้ว

## คำขอของเจ้าของข้อมูล และการลบข้อมูลที่ไม่ใช้งาน

ผู้ใช้ปัจจุบันดาวน์โหลดและลบข้อมูลเองได้จากหน้าโปรไฟล์ สำหรับเจ้าของบัญชีเดิม (ก่อน `purge-identities`) ให้ยืนยันตัวตนผู้ขอก่อน:

```bash
D="docker compose exec -T api node --disable-warning=ExperimentalWarning src/data.ts"
$D export-account someone@example.org > export.json    # มีข้อมูลสุขภาพ ส่งอย่างปลอดภัยแล้วลบไฟล์
$D delete-account someone@example.org                  # ดูตัวอย่าง
$D delete-account someone@example.org --confirm        # ลบจริง
```

ประวัติของ session ที่หมดอายุยังอยู่ในฐานข้อมูลและ **ไม่ถูกลบอัตโนมัติ** เมื่อองค์กรกำหนดระยะเวลาเก็บแล้ว:

```bash
$D purge-inactive --days 365               # ดูตัวอย่าง
$D purge-inactive --days 365 --confirm     # ลบจริง เติม --include-accounts ถ้าจะรวมบัญชีเดิม
```

การลบทำให้ยอดย้อนหลังในแดชบอร์ดของผู้ใช้เหล่านั้นหายไปด้วย

## โครงสร้าง

```
shared/assessments.ts   นิยามแบบประเมิน 9 ชุด + ฟังก์ชันให้คะแนน
shared/profile.ts       ช่วงอายุและเพศที่ยอมรับ
api/                    Node 24 + Express + mysql2/promise + MariaDB
web/                    React 18 + Vite + TypeScript, เสิร์ฟด้วย nginx และ proxy /api ไปที่ api
```

- `web` เป็น service เดียวที่เปิดพอร์ตออกมา ส่วน `api` อยู่ใน network ภายในของ compose เท่านั้น
- เซิร์ฟเวอร์เป็นผู้คำนวณคะแนนเอง
- PHQ-9 ข้อ 9 ที่ตอบมากกว่า 0 จะแสดงสายด่วน 1323 ทันที

## พัฒนาบนเครื่อง

```bash
npm --prefix api ci && npm --prefix api run dev     # http://localhost:3000 (ตั้ง ADMIN_PASSWORD ถ้าจะใช้แดชบอร์ด)
npm --prefix web ci && npm --prefix web run dev     # http://localhost:5180
npm --prefix api test
npm --prefix web run build
```

## สถานะเนื้อหาแบบประเมิน

| แบบประเมิน | สถานะ |
| --- | --- |
| THI-15, ST-5, PHQ-9, AUDIT-C | ข้อคำถามและเกณฑ์ตามต้นฉบับ (ควรให้ทีมคลินิกตรวจทานถ้อยคำ) |
| EQ (15 ข้อ), RQ (5 ข้อ), ความจำและสมาธิ, ติดเกม/หน้าจอ, Burnout | **ฉบับทดลองที่ทีมพัฒนาเขียนขึ้น** ต้องให้ผู้เชี่ยวชาญตรวจสอบก่อนใช้งานจริง |

แก้ไขข้อคำถามและเกณฑ์ได้ที่ `shared/assessments.ts` ไฟล์เดียว
