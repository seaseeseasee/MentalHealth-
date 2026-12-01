# การลงทะเบียนแบบไม่ระบุตัวตน และแดชบอร์ดวิเคราะห์

## 1. Authentication flow

```
เปิดเว็บ ── มี session? ── ใช่ ─▶ /home (ชื่ออ่านจาก localStorage; ถ้าไม่มีให้กรอกใหม่บนเครื่อง)
              └ ไม่ ─▶ /welcome ── กดเริ่มใช้งาน / เริ่มทำแบบประเมิน ─▶ /start

/start: ชื่อ ▶ ช่วงอายุ ▶ เพศ ▶ ยืนยัน + ยินยอม
        POST /api/auth/register {ageRange, gender}      (ไม่มีชื่อ)
        ◀ cookie me_session (รหัสสุ่ม เก็บในฐานข้อมูลเป็นค่าแฮช)
```

- Anonymous User ID คือ UUID v4 (`users.public_id`) ส่วน `users.id` เป็นกุญแจภายในที่ไม่ส่งออก
- session อายุ 30 วันนับจากการใช้ล่าสุด หมดอายุหรือออกจากระบบแล้วเปิดประวัติเดิมไม่ได้
- ระบุผู้ใช้จาก session เท่านั้น ค่าอื่นจาก client ไม่ถูกเชื่อ และฟิลด์ที่ไม่ได้กำหนดถูกปฏิเสธ
- CSRF: ทุกคำขอที่เปลี่ยนข้อมูลต้องมี header `X-MindEase: 1` (หน้าเว็บอื่นใส่ไม่ได้เพราะไม่เปิด CORS) ปฏิเสธเมื่อ `Sec-Fetch-Site` เป็นเว็บอื่น และคุกกี้เป็น SameSite
- ความยินยอม: ช่องติ๊กบังคับที่หน้าฟอร์ม (ไม่ใช่ฟิลด์ใน API) `consent_at` คือเวลาที่ลงทะเบียน

| คุกกี้ | ใช้ทำอะไร | อายุ | แอตทริบิวต์ |
| --- | --- | --- | --- |
| `me_session` | ผู้ใช้ที่ลงทะเบียน | 30 วัน (เลื่อน) | HttpOnly, SameSite=Lax |
| `me_visit` | รอบการเข้าชม | 30 นาที (เลื่อน) | HttpOnly, SameSite=Lax |
| `me_browser` | นับเบราว์เซอร์ไม่ซ้ำ | 400 วัน | HttpOnly, SameSite=Lax |
| `me_admin` | เจ้าหน้าที่ | 12 ชม. | HttpOnly, SameSite=Strict, path `/api/admin` |

ทุกคุกกี้เป็น `Secure` เมื่อ `COOKIE_SECURE=true`

หน้า `/welcome` แจ้งการใช้คุกกี้ให้ทราบ (ไม่ได้ขอความยินยอมก่อนนับ) ถ้าแก้อายุคุกกี้ ต้องแก้ข้อความใน `web/src/pages/Welcome.tsx` ด้วย
ผู้ที่เปิดลิงก์หน้าอื่นโดยตรงจะไม่เห็นข้อความนี้ก่อน

## 2. Database schema (เวอร์ชัน 2)

| ตาราง | คอลัมน์ | หมายเหตุ |
| --- | --- | --- |
| `users` | id, public_id, age_range, gender, sex, avatar, notify_mood, consent_at, created_at, updated_at, legacy_staff | ไม่มีชื่อ อีเมล username รหัสผ่าน หรือวันเกิด · `sex` คือค่าจากบัญชีเดิม |
| `sessions` | token_hash, user_id, expires_at | |
| `results` | …เดิม…, profile_gender | เพศ ณ ตอนส่ง (ว่างสำหรับผลเดิม) |
| `moods`, `assessment_attempts`, `usage_events` | เดิม | |
| `visits` | id, token_hash, visitor_hash, started_at, last_seen_at, registered | ไม่ผูกกับ user id ไม่มี IP หรือ User-Agent |
| `visit_monthly` | month, visits, unique_visitors, registered_visits, registered_visitors | ยอดรวมของเดือนที่เกินระยะเก็บ |
| `admin_sessions` | token_hash, role, expires_at | ไม่มีตัวตนเจ้าหน้าที่ |
| `legacy_identities`, `legacy_audit_details` | อีเมล/ชื่อ/รหัสผ่านแฮชของบัญชีเดิม | แอปไม่อ่าน ลบด้วย `migrate.ts purge-identities` |
| `assessment_settings`, `app_settings`, `admin_audit` | เดิม | |

ค่าที่ยอมรับ: ช่วงอายุ `under_20, 20_29, 30_39, 40_49, 50_59, 60_plus` · เพศ `male, female, other, prefer_not_to_say`

### Migration (`api/src/schema.ts`)

1. API ปฏิเสธการเริ่มเมื่อพบฐานข้อมูลเดิมที่มีข้อมูล
2. `migrate.ts migrate` สำรองด้วย `VACUUM INTO` แล้วทำทั้งหมดใน transaction เดียว
3. สร้าง `users` ใหม่ (SQLite ลบคอลัมน์ UNIQUE ตรงๆ ไม่ได้ จึงคัดลอกทุกแถวไปตารางใหม่แล้วสลับ) คง id เดิมและลำดับ AUTOINCREMENT
4. ยกเลิกทั้งหมดถ้าจำนวนแถวของ users, sessions, results, moods, assessment_attempts, usage_events เปลี่ยน หรือ foreign key เสีย
5. ย้อนกลับ: `migrate.ts restore <ไฟล์สำรอง> --confirm`

## 3. API

ทุกคำขอที่ไม่ใช่ GET ต้องมี `X-MindEase: 1`

### ผู้ใช้
| Method | Path | หมายเหตุ |
| --- | --- | --- |
| POST | `/api/visits` | บันทึกการเปิดหน้า (ไม่ต้องลงทะเบียน) body `{}` |
| POST | `/api/auth/register` | `{ageRange, gender}` → 201 `{user}` (200 ถ้ามี session อยู่แล้ว) |
| GET | `/api/auth/me` | `{user}` หรือ 401 |
| POST | `/api/auth/logout` | |
| PUT | `/api/profile` | `{ageRange, gender}` |
| PUT | `/api/preferences` | `{avatar?, notifyMood?}` |
| GET/DELETE | `/api/me/export`, `/api/me` | ดาวน์โหลด / ลบข้อมูลของตน |
| POST | `/api/attempts`, `/api/results` | ต้องมี session |
| GET/DELETE | `/api/results`, `/api/results/:id` | ของตนเองเท่านั้น |
| PUT/GET | `/api/moods/today`, `/api/moods`, `/api/stats` | |
| GET | `/api/assessments/availability` | เปิดสาธารณะ |

ยกเลิก: `POST /api/auth/login` · `register` เปลี่ยนความหมายเป็นการลงทะเบียนแบบไม่ระบุตัวตน

### เจ้าหน้าที่ (ตรวจ session เจ้าหน้าที่ทุกคำขอ)
| Method | Path | พารามิเตอร์ |
| --- | --- | --- |
| POST | `/api/admin/login`, `/logout` | `{password}` |
| GET | `/api/admin/me` | |
| GET | `/api/admin/dashboard/overview` | |
| GET | `/api/admin/dashboard/users` | `year, month, gender` |
| GET | `/api/admin/dashboard/assessments` | `year, month` หรือ `from, to` · `assessmentId, gender` |
| GET | `/api/admin/dashboard/visitors` | `year, month` หรือ `from, to` |
| GET | `/api/admin/overview, users, assessments, risk, activity, reports/:type` | หน้าเดิม |
| GET/PUT | `/api/admin/assessment-settings`, `/settings` | แก้ไขได้เฉพาะ admin |

ยกเลิก: `/api/admin/roles` (ไม่เก็บอีเมลเจ้าหน้าที่แล้ว)

### การจำกัดคำขอ (ต่อ 15 นาที, เก็บในหน่วยความจำ)

| การกระทำ | จำกัด |
| --- | --- |
| สร้างรอบการเข้าชมใหม่ | 300 ต่อ IP (การใช้งานในรอบเดิมไม่ถูกจำกัด) |
| ลงทะเบียน | 100 ต่อ IP |
| ส่งฟอร์มลงทะเบียนซ้ำด้วย session เดิม | 30 ต่อผู้ใช้ (ไม่นับเป็นการเข้าใช้ใหม่) |
| ส่งแบบประเมิน / เริ่มทำ | 30 / 60 ต่อผู้ใช้ |
| เข้าสู่ระบบเจ้าหน้าที่ผิด | 10 ต่อ IP |

บางการติดตั้ง Docker ทำให้ผู้ใช้ทุกคนมี IP เดียวกัน ขีดจำกัดต่อ IP จึงใช้ร่วมกันทั้งระบบ

## 4. นิยามตัวชี้วัด

ทุกช่วงเวลาเป็นเวลา Asia/Bangkok

| ตัวชี้วัด | นิยาม |
| --- | --- |
| ผู้ใช้งานทั้งหมด / รายปี / รายเดือน | จำนวนแถว `users` ตาม `created_at` (ไม่นับบัญชีเจ้าหน้าที่เดิม) ใช้เพศปัจจุบัน ผู้ที่ลบข้อมูลไม่ถูกนับ |
| ผู้ใช้ที่ทำแบบประเมิน | ผู้ใช้ไม่ซ้ำต่อแบบประเมินในช่วง ใช้เพศ ณ การส่งล่าสุด |
| จำนวนครั้ง | การส่งแบบประเมินสำเร็จทุกครั้ง |
| รอบการเข้าชม (Visits) | แถว `visits` จัดตามเวลาเริ่มรอบ รอบสิ้นสุดเมื่อไม่ใช้งาน 30 นาที |
| Website Visitors | เบราว์เซอร์ไม่ซ้ำในช่วง (ไม่ใช่จำนวนบุคคล) |
| Registered | เบราว์เซอร์ที่มีอย่างน้อย 1 รอบในช่วงซึ่งลงทะเบียนสำเร็จหรือมี session อยู่ |
| Unregistered | Website Visitors − Registered |
| Conversion Rate | Registered ÷ Website Visitors |

- ช่วงก่อนเริ่มเก็บหรืออนาคตแสดง "—" ไม่ใช่ 0 (ยกเว้นตารางผู้ลงทะเบียน ซึ่งนับจากข้อมูลจริงย้อนหลังได้)
- **กลุ่มเล็ก:** ตัวเลขแยกเพศที่เป็น 1 ถึง k−1 แสดงเป็น `<k` (ค่าเริ่มต้น 5 ปรับได้ 5–50) พร้อมซ่อนเพิ่มเพื่อไม่ให้คำนวณย้อนจากยอดรวม ยอดผู้เข้าชมไม่มีข้อมูลประชากรจึงไม่ซ่อน
- ข้อจำกัด: การลบตัวเลขข้ามตัวกรองหรือข้ามช่วงเวลายังอาจเผยกลุ่มเล็กได้ จึงจำกัดเฉพาะเจ้าหน้าที่

## 5. ระยะเวลาเก็บข้อมูล

| ข้อมูล | นโยบาย |
| --- | --- |
| `visits`, `usage_events` | เก็บ `ANALYTICS_RETENTION_DAYS` วัน (400) ลบทุกครั้งที่ API เริ่มและวันละครั้ง `visits` เหลือยอดรายเดือน |
| ผู้ใช้ ผลประเมิน อารมณ์ | ไม่ลบอัตโนมัติ ใช้ `data.ts purge-inactive` เมื่อองค์กรกำหนดระยะเวลา |
| `legacy_identities` | ลบเมื่อได้รับอนุมัติ (`migrate.ts purge-identities --confirm`) |
| ไฟล์สำรอง `*.bak` | มีข้อมูลสุขภาพและอีเมลเดิม ต้องจัดการแยกต่างหาก |

## 6. ข้อมูลส่วนบุคคลและ log

- ชื่ออยู่ใน `localStorage` คีย์ `mindease:name` เท่านั้น
- API ไม่บันทึก body ของคำขอลง log และไม่เก็บ IP ในฐานข้อมูล (ใช้ในหน่วยความจำเพื่อจำกัดการยิงคำขอ)
- access log ของ nginx ยังบันทึก IP ตามค่าเริ่มต้น (ไม่ได้ใช้วิเคราะห์) ปิดได้ใน `web/nginx.conf` หากนโยบายต้องการ
