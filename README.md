# MindEase

เว็บแอปประเมินสุขภาพจิตแบบ Mobile-First มีแบบประเมิน 9 ชุด บันทึกอารมณ์ กราฟแนวโน้ม กิจกรรมดูแลใจ อวตารคู่ใจ และแดชบอร์ดสำหรับเจ้าหน้าที่

> ผลการประเมินใช้เพื่อคัดกรองเบื้องต้นเท่านั้น ไม่ใช่การวินิจฉัยทางการแพทย์

- ผู้ใช้ไม่ต้องมีบัญชี กรอกชื่อที่ให้เรียก (เก็บในเบราว์เซอร์เท่านั้น) ช่วงอายุ และเพศ
- เจ้าหน้าที่เข้าแดชบอร์ดที่ `/admin` ด้วยรหัสผ่านจาก environment
- รายละเอียดการออกแบบ ฐานข้อมูล API และนิยามตัวชี้วัด: [docs/anonymous-registration.md](docs/anonymous-registration.md)

**ถ้ามีฐานข้อมูลจากเวอร์ชันเดิมอยู่แล้ว อ่านหัวข้อ "อัปเกรด" ก่อน** API จะไม่ยอมเริ่มจนกว่าจะ migrate

## รันด้วย Docker

```bash
cp .env.example .env      # แล้วใส่ ADMIN_PASSWORD
docker compose up -d --build
```

เปิด http://localhost:8480 (แดชบอร์ด: http://localhost:8480/admin)

| ตัวแปร | ค่าเริ่มต้น | ความหมาย |
| --- | --- | --- |
| `MINDEASE_PORT` | `8480` | พอร์ตบนเครื่อง host |
| `MINDEASE_BIND` | `127.0.0.1` | ตั้งเป็น `0.0.0.0` เพื่อให้เครื่องอื่นในเครือข่ายเข้าได้ |
| `COOKIE_SECURE` | `false` | **ตั้งเป็น `true` เมื่อให้บริการผ่าน HTTPS** |
| `ADMIN_PASSWORD` | (ว่าง) | รหัสผ่านผู้ดูแลระบบ อย่างน้อย 12 ตัวอักษร |
| `ANALYST_PASSWORD` | (ว่าง) | รหัสผ่านแบบดูอย่างเดียว (ไม่บังคับ) |
| `ANALYTICS_RETENTION_DAYS` | `400` | จำนวนวันที่เก็บรายการเข้าชมรายครั้ง (ต่ำสุด 90) |

เปลี่ยนรหัสผ่าน: แก้ `.env` แล้ว `docker compose up -d` (session เจ้าหน้าที่เดิมถูกยกเลิก)

ข้อมูลเก็บใน SQLite บน volume `mindease_mindease-data` (`docker compose down -v` จะลบข้อมูลทั้งหมด)

## อัปเดตเพื่อความปลอดภัย

ทำเป็นระยะ (เช่น เดือนละครั้ง) เพื่อดึง base image และแพ็กเกจที่แก้ช่องโหว่แล้ว:

```bash
docker compose build --pull --no-cache
docker compose up -d
```

เวอร์ชัน nginx ระบุตายตัวใน `web/Dockerfile` ให้ตรวจ https://nginx.org/en/security_advisories.html แล้วปรับเลขเอง
ดูการเข้าสู่ระบบเจ้าหน้าที่: `docker compose logs api | grep "staff sign-in"`

## สำรองข้อมูล

```powershell
powershell -File scripts\backup.ps1 -Destination D:\mindease-backup
```

รันได้ขณะเว็บทำงาน ไฟล์มีข้อมูลสุขภาพ ให้เก็บบนดิสก์ที่เข้ารหัสและจำกัดสิทธิ์ ตั้งให้ทำทุกวันด้วย Task Scheduler (สคริปต์ไม่ลบไฟล์เก่าให้):

```powershell
schtasks /Create /SC DAILY /ST 02:00 /TN "MindEase backup" /TR "powershell -NoProfile -ExecutionPolicy Bypass -File C:\path\to\MentalHealth\scripts\backup.ps1 -Destination D:\mindease-backup"
```

ลองกู้คืนกับสำเนาเป็นระยะ: `DB_PATH=<สำเนา> node api/src/migrate.ts status`

## ก่อนเปิดให้เครื่องอื่นเข้าใช้

ค่าเริ่มต้นรับเฉพาะเครื่องนี้ (`127.0.0.1`) **อย่าตั้ง `MINDEASE_BIND=0.0.0.0` จนกว่าจะมี HTTPS** และตั้ง `COOKIE_SECURE=true` แล้ว

## อัปเกรดจากเวอร์ชันที่ใช้บัญชี

migration ย้อนกลับด้วยการกู้ไฟล์สำรอง ลองกับสำเนาก่อน และขออนุมัติก่อนรันบน production
บน Git Bash (Windows) ให้ `export MSYS_NO_PATHCONV=1` ก่อน

```bash
docker compose build
docker compose stop api web
M="docker compose run --rm --no-deps api node --disable-warning=ExperimentalWarning src/migrate.ts"
$M status                                   # แสดงจำนวนรายการเท่านั้น
$M backup /data/before-upgrade.bak
docker compose cp api:/data/before-upgrade.bak ./before-upgrade.bak   # เก็บนอก volume (มีข้อมูลสุขภาพ)
$M migrate                                  # สำรองอัตโนมัติอีกชุด และตรวจว่าจำนวนแถวไม่เปลี่ยน
docker compose up -d
```

สิ่งที่เกิดกับข้อมูลเดิม

- ผลประเมิน บันทึกอารมณ์ และ session อยู่ครบและผูกกับผู้ใช้เดิม
- อีเมล ชื่อ และรหัสผ่านถูกย้ายออกจากตาราง `users` ไปตาราง `legacy_identities` ที่แอปไม่อ่าน
- **ยังไม่ถูกลบ** จนกว่าจะสั่งเอง เมื่อได้รับอนุมัติแล้ว: `$M purge-identities` (ดูตัวอย่าง) แล้ว `$M purge-identities --confirm`
- เบราว์เซอร์ที่ยังมี session เดิม (ภายใน 30 วัน) เลือกช่วงอายุและเพศแล้วใช้ประวัติเดิมต่อได้ เบราว์เซอร์อื่นเริ่มจากว่าง
- บัญชีเจ้าหน้าที่เดิมใช้ไม่ได้แล้ว ให้ตั้ง `ADMIN_PASSWORD`

กู้คืน (แล้วต้องรันโค้ดเวอร์ชันเดิม):

```bash
docker compose stop api web
$M restore /data/before-upgrade.bak --confirm
```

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
api/                    Node 24 + Express + node:sqlite
web/                    React 18 + Vite + TypeScript, เสิร์ฟด้วย nginx และ proxy /api ไปที่ api
```

- `web` เป็น service เดียวที่เปิดพอร์ตออกมา ส่วน `api` อยู่ใน network ภายในของ compose เท่านั้น
- เซิร์ฟเวอร์เป็นผู้คำนวณคะแนนเอง
- PHQ-9 ข้อ 9 ที่ตอบมากกว่า 0 จะแสดงสายด่วน 1323 ทันที

## พัฒนาบนเครื่อง

```bash
cd api && npm install && npm run dev     # http://localhost:3000 (ตั้ง ADMIN_PASSWORD ถ้าจะใช้แดชบอร์ด)
cd web && npm install && npm run dev     # http://localhost:5180
cd api && npm test
cd web && npm run build
```

## สถานะเนื้อหาแบบประเมิน

| แบบประเมิน | สถานะ |
| --- | --- |
| THI-15, ST-5, PHQ-9, AUDIT-C | ข้อคำถามและเกณฑ์ตามต้นฉบับ (ควรให้ทีมคลินิกตรวจทานถ้อยคำ) |
| EQ (15 ข้อ), RQ (5 ข้อ), ความจำและสมาธิ, ติดเกม/หน้าจอ, Burnout | **ฉบับทดลองที่ทีมพัฒนาเขียนขึ้น** ต้องให้ผู้เชี่ยวชาญตรวจสอบก่อนใช้งานจริง |

แก้ไขข้อคำถามและเกณฑ์ได้ที่ `shared/assessments.ts` ไฟล์เดียว
