# MindEase Pre-Production Audit

21 ธันวาคม 2569 · branch `mariadb-backend` · ตรวจ working tree ก่อน commit

## A. Executive Summary

**READY WITH CONDITIONS — พร้อมเข้าสู่ขั้นตอนเตรียม Deploy สำหรับ API หนึ่ง instance** ยังไม่ควรเปิดรับข้อมูลจริงจนกว่าจะตรวจข้อ K ครบ โดยเฉพาะ HTTPS, เส้นทางฐานข้อมูลที่ป้องกันการดักอ่าน, สิทธิ์บัญชี และการกู้คืนในสภาพแวดล้อมปลายทาง

การทดสอบในเครื่องใช้ MariaDB **10.11.14-MariaDB-ubu2204** จริงใน Docker Desktop Linux ร่วมกับข้อมูลทดสอบ สร้างฐานว่าง สำรอง กู้คืน และสลับ API ไปฐานที่กู้สำเร็จ ผ่าน automated tests 46/46 และทดสอบเส้นทางสำคัญใน Edge ไม่พบ Critical หรือ High ที่ยังเปิดอยู่ในขอบเขตที่ตรวจ การประเมินนี้ไม่รับรองความปลอดภัยทุกกรณีหรือจำนวนผู้ใช้พร้อมกัน

ไม่ได้ SSH เข้า somdet-mhc ไม่ได้ตรวจหรือเขียน mch_db ไม่ได้เปิด .env จริง ไม่ได้ Deploy สถานะฐานว่างบนปลายทางเป็นข้อมูลจากผู้ดูแล ต้องยืนยันอีกครั้งในขั้นตอนติดตั้ง ใช้สำเนาไฟล์ที่ Git ติดตามและ credentials สุ่มเฉพาะการทดสอบ ไม่มีการนำข้อมูล SQLite มาใช้

## B. Repository Audit

สำรวจ 92 ไฟล์ที่ติดตามก่อนสร้างรายงาน ตรวจไฟล์ข้อความโดยค้นข้าม repository และอ่านตามเส้นทางการทำงาน ตรวจรายการ asset และการรวมเข้าเว็บผ่าน build ไม่ได้ตรวจเนื้อหาภาพทีละภาพ

| ขอบเขตที่ตรวจ | ไฟล์ที่เปลี่ยนในรอบนี้ |
|---|---|
| Root, Docker, ตัวแปร, CLI, เอกสาร รวม README, .env.example, api/Dockerfile, web/Dockerfile, docs/redesign ทั้งสามฉบับ | .gitignore, .dockerignore, docker-compose.yml, scripts/backup.ps1, README.md, docs/anonymous-registration.md, docs/mariadb.md, docs/PRE_PRODUCTION_AUDIT.md |
| database/schema.sql และ api/src ทั้งหมด รวม password.ts, data.ts และ migrate.ts | api/src/{db,auth,server,admin,analytics,dashboard}.ts |
| api/test ทั้งหมด รวม helper, fixtures, scoring, hardening และ HTTP integration | api/test/run.ts และ api/test/{access,mariadb,timezone}.test.ts |
| package.json, package-lock.json และ tsconfig.json ทั้งสองฝั่ง, Vite, nginx, index.html | web/package.json, web/package-lock.json, web/nginx.conf |
| shared/{assessments,profile}.ts, web/src ทั้ง App, auth, routing, API clients, components, pages, admin/analytics, styles และ public | web/src/api.ts, web/src/admin/{Overview,Reports}.tsx, web/src/pages/{Dashboard,History,Profile,Questionnaire}.tsx |

ค้น api, shared, web/src, scripts และ database ไม่พบ node:sqlite, DatabaseSync, DB_PATH, PRAGMA, strftime, lastInsertRowid หรือ UPSERT แบบ SQLite ที่ตรวจหา พบคำสั่ง backup เก่าใน branch ที่รับมาซึ่งไม่ตรง README แก้ใน G ส่วนรายงาน redesign เก็บเป็นประวัติ ใช้ [README](../README.md) สำหรับการติดตั้งและ [สัญญา API](anonymous-registration.md) สำหรับพฤติกรรมล่าสุด

## C. Database Audit

ตรวจ [schema.sql](../database/schema.sql) และการเรียกจริงจาก server, auth, admin, analytics, dashboard, data และ migrate นำเข้าบน 10.11.14 ได้ครบ **14 ตาราง 9 FK** ทุกตารางใช้ InnoDB และ utf8mb4_bin กำหนดแยกที่ตาราง แม้ฐานเดิมมีค่าเริ่มต้นต่างกัน มีค่าเริ่มต้นใน app_settings สามแถว ไม่พบตารางหรือคอลัมน์ที่ขาดจากเส้นทางที่ตรวจ

| ตาราง | คีย์ ชนิดข้อมูล และความสัมพันธ์ที่สำคัญ |
|---|---|
| users | INT AUTO_INCREMENT, public_id UNIQUE, age_range/gender ตรวจ CHECK และยอม NULL, avatar JSON, notify_mood เริ่ม 1, legacy_staff เริ่ม 0 |
| sessions / admin_sessions | PK token_hash CHAR(64), expires_at DATETIME พร้อม index, session ผู้ใช้ FK CASCADE ส่วน staff ตรวจ role admin/analyst |
| results | FK user_id, answers และ domains เป็น JSON ค่าเริ่มต้น domains เป็น [] เก็บ score, max_score, level, band_label, crisis, sex และ profile_gender ณ เวลาส่ง มี index ตามผู้ใช้ แบบประเมินและเวลา |
| assessment_attempts | FK user_id, started_at, completed_at ยอม NULL, result_id UNIQUE ยอม NULL และ SET NULL เมื่อลบผล index ตามผู้ใช้และแบบประเมิน |
| moods | PK (user_id, day), DATE ไทย, CHECK 0–4, UPSERT ด้วย VALUES(mood) |
| usage_events / visits / visit_monthly | usage_events.user_id ยอม NULL, visits แยกจาก user มี token_hash UNIQUE และ index เริ่มรอบ, ยอดรายเดือนใช้ PK CHAR(7) |
| assessment_settings / app_settings | PK assessment_id หรือ key, enabled เริ่ม 1, เกณฑ์กลุ่มเริ่ม 5, เวลาเริ่มติดตามสองค่าเป็นข้อความ UTC |
| admin_audit | admin_id ยอม NULL และ SET NULL เมื่อลบ user, เก็บ action, detail และเวลา |
| legacy_identities / legacy_audit_details | PK เป็น FK ไป users หรือ admin_audit ลบตามต้นทาง เริ่มว่าง รองรับ CLI เท่านั้น |

ทุก FK ใช้ ON UPDATE CASCADE การลบผู้ใช้ลบ session, ผล, attempt, mood, usage และ legacy identity ที่เกี่ยวข้อง ไม่ลบสถิติ visits ที่ไม่ผูกผู้ใช้ คอลัมน์ users.sex, legacy_staff และ legacy password_hash ยังคงเพื่อความเข้ากันได้กับ CLI และตัวกรอง เดิมไม่มีการตรวจรหัสผ่านของผู้ใช้ทั่วไปในรุ่นนี้ admin_audit.admin_id เป็น NULL สำหรับ staff ที่ยืนยันตัวตนแบบรหัสผ่านร่วม ไม่มีเหตุผลให้ตัดคอลัมน์เหล่านี้ระหว่างตรวจ

ทดสอบ schema และ SQL กับ MariaDB จริง รวม execute แบบ bind, JOIN, HAVING, COUNT DISTINCT, SUM, derived table, ROW_NUMBER, GROUP BY, ON DUPLICATE KEY UPDATE, DATE_FORMAT, INTERVAL และการตรวจ JSON รอบ Compose เปิด ONLY_FULL_GROUP_BY, STRICT_TRANS_TABLES, ERROR_FOR_DIVISION_BY_ZERO, NO_ENGINE_SUBSTITUTION และตั้งเวลา DB +07:00 ทดสอบ HTTP รายงาน 9 เส้นทางได้ 200 รอบ npm test ใช้ 10.11.14 ตามค่าเริ่มต้น image ไม่ได้ทดสอบ SQL mode ทุกแบบ

## D. Backend Audit

- api/src/db.ts ใช้ pool เดียวต่อ process สร้าง connection ตามการใช้งาน ใช้ execute สำหรับข้อมูลจาก request จำกัดค่า dynamic SQL ด้วยรายการที่โค้ดกำหนด ตั้ง connectionLimit เริ่ม 10, queueLimit 500, waitForConnections, keepAlive และ connectTimeout 10 วินาที ค่า idle ใช้ค่า driver โดย maxIdle เริ่มเท่ากับ limit จึงไม่ควรคาดว่าจะคืนทุก connection ที่ว่างทันที ไม่มี deadline แยกสำหรับการรอคิวหรือ query
- transaction ใช้ connection เดียว beginTransaction/commit/rollback ปิด connection ที่ rollback ไม่สำเร็จ คืนผ่าน finally ทดสอบ FK failure 5 ครั้งใน pool 3 ช่องแล้วอ่านต่อสำเร็จ เมื่อ SIGTERM/SIGINT ปิด HTTP ก่อน pool ทดสอบ restart แล้ว ยังไม่ได้จำลอง shutdown ขณะ export ขนาดใหญ่
- dateStrings และ jsonStrings รักษา string ก่อนแปลงเป็น API, timezone Z สำหรับ driver, SQL ใช้ UTC_TIMESTAMP และ DATETIME เก็บ UTC พร้อมคำนวณช่วง [เริ่ม, วันถัดไป) ตามกรุงเทพฯ ใช้ decimalNumbers กับยอดรวม ไม่มี BIGINT PK ปัจจุบัน ใช้ INT signed และ JS number ต้องทบทวนก่อนปริมาณใกล้ขีดจำกัด INT หรือผลรวมเกิน safe integer
- การตั้งค่าและ audit เขียนร่วม transaction ที่ admin.ts:227,243 การลบบัญชีอาศัย FK การลบผ่าน data.ts:45,70 และ purge-identities ผ่าน migrate.ts ใช้ transaction และต้องยืนยันก่อนลบจริง ผลจาก preview อาจเปลี่ยนหากมีการเขียนระหว่างรอคำสั่ง
- ไม่มีการเปลี่ยนชื่อ endpoint ฝั่งเว็บใช้ /api แบบ same-origin มีผลตอบกลับเพิ่มสำหรับ retry ตามตารางต่อไปนี้

| ระดับก่อนแก้ / ตำแหน่ง | สาเหตุและผลกระทบ | สิ่งที่แก้และหลักฐาน |
|---|---|---|
| High · server.ts:290–323 | คำขอส่ง attempt เดียวกัน 4 ครั้งพร้อมกันได้ 201 ทั้งสี่ครั้ง ทำให้ยอดและผลซ้ำ | ล็อก user และ attempt ตรวจเจ้าของ แบบประเมิน และข้อมูลก่อน insert ผลใหม่ได้ 201 ซ้ำตรงกันได้ 200 และ id เดิม ขัดกันหรือไม่พบได้ 409 รหัสผิดรูปแบบได้ 400 ทดสอบเหลือผลและ attempt อย่างละหนึ่ง |
| High · server.ts:222 | การสร้าง user และ session commit ก่อน visit และ usage หากขั้นหลังผิดพลาดอาจมีข้อมูลค้าง | ส่ง tx เดียวไปทุกฟังก์ชัน ไม่ส่ง cookie เมื่อเกิดข้อผิดพลาด บังคับ trigger ให้การเขียนสุดท้ายล้มเหลว ตรวจ rollback และ cookie แล้ว |
| Medium · server.ts:254–270,372 | อ่านค่าเก่าก่อนเขียน preferences, export หลาย query และเรียกวันซ้ำระหว่างเขียน mood | ใช้ COALESCE, transaction อ่าน export และคำนวณวันครั้งเดียว ตรวจผ่านชุด API ไม่ได้จำลองเปลี่ยนวันระหว่างคำสั่งจริง |
| Medium · analytics.ts:47, web/src/api.ts และหน้าที่แสดงเวลา | JS ปรับ 29 ก.พ. ที่ไม่มีจริงเป็นเดือนถัดไป และ UI อิง timezone ของเครื่อง | ตรวจวันที่แบบแปลงกลับ ใช้เวลาไทยในการแสดงผล ทดสอบ 23:59/00:00, วันสิ้นเดือน/ปี, leap day และข้อมูล UTC ข้ามวัน ทดสอบเว็บบน Edge timezone New York |
| Medium · Questionnaire.tsx:127 | เมื่อ attempt ปิดแล้ว draft อาจส่งซ้ำไม่ได้ | ขอ attempt ก่อนส่งเมื่อยังไม่มี id แจ้งเมื่อ 409 เก็บคำตอบไว้และให้ผู้ใช้ตัดสินใจส่งใหม่ ทดสอบ ST-5 ผ่าน UI และ 409 ผ่าน API แยกกัน |

## E. Security Audit

| ระดับก่อนแก้ | ตำแหน่งและผลกระทบ | ผลหลังแก้ |
|---|---|---|
| High | web/package-lock.json พบ npm audit 1 High และ 2 Moderate ในกลุ่ม React Router และ semver อาจกระทบ navigation หรือขั้นตอน build ไม่ได้ยืนยันว่า exploit ใช้งานได้ใน SPA นี้ | อัปเดต react-router-dom เป็น 7.18.8 และ semver ใน lockfile ตรวจ npm audit ทั้งสองฝั่ง 0 รายการ ทดสอบ routing จริงหลังเปลี่ยน major version ดู [React Router advisory](https://github.com/advisories/GHSA-wrjc-x8rr-h8h6) |
| High หากตั้งรหัสตรงกัน | auth.ts:50 เดิมตรวจ admin ก่อน analyst จึงให้สิทธิ์ admin หากใช้รหัสเดียวกัน | ปฏิเสธ startup เมื่อตั้งค่าทั้งสอง role ซ้ำกัน ทดสอบแล้ว |
| Medium | analytics.ts ส่วน trend อัตรากลุ่มเสี่ยงอาจเผยจำนวนกลุ่มตรงข้ามขนาดเล็ก | ตรวจเกณฑ์ทั้งสองฝั่งก่อนแสดงค่า ทดสอบ suppression และ analytics ไม่รับรองการป้องกันการอนุมานจากทุกชุดตัวกรอง |
| Medium | web/nginx.conf:15 และ .dockerignore เดิม access log เก็บ IP/URL และ build context อาจรวมไฟล์ตั้งค่าหรือสำรองบางชนิด | ปิด access log ในเว็บ จำกัด context เฉพาะไฟล์ build และเพิ่ม ignore สำหรับ option file กับสำเนา ต้องตั้ง policy ที่ proxy ภายนอกด้วย |

- ผู้ใช้ทั่วไปลงทะเบียนแบบไม่ระบุตัวตน ไม่มี email login หรือ ADMIN_EMAILS ไม่รองรับเปลี่ยน role ผู้ใช้ผ่าน API ค่ารหัสผ่านร่วมของ staff อ่านจาก environment ต้องยาวอย่างน้อย 12 ตัวอักษร เปรียบเทียบ digest แบบ timingSafeEqual ไม่มีฐานบัญชี staff หรือ salted password KDF ในระบบนี้ กำหนดรหัสสุ่มยาว แยก role จำกัดผู้เข้าถึง environment และหมุนรหัสเมื่อเปลี่ยนบุคลากร
- password.ts ใช้ randomBytes(32) เก็บ SHA-256 ของ token อายุผู้ใช้ 30 วัน ต่ออายุผ่าน auth/me ส่วน staff 12 ชั่วโมง logout ลบ session ตรวจ role ฝั่ง API โดย requireStaff และ requireAdminRole ทดสอบ analyst แก้ค่าถูกปฏิเสธและผู้ใช้อื่นอ่านผลไม่ได้ การ export และ print มี audit แต่ระบุตัวบุคคลไม่ได้
- Cookie HttpOnly และ SameSite Lax สำหรับผู้ใช้ Strict สำหรับ staff ตั้ง Secure ตาม COOKIE_SECURE เท่านั้น API ใช้ no-store ไม่เปิด CORS กำหนด X-MindEase และตรวจ sec-fetch-site สำหรับคำขอเปลี่ยนข้อมูล จำกัด JSON 32 KB และตรวจฟิลด์ ฝั่ง React ใช้ text rendering, nginx ตั้ง CSP, DENY, nosniff และ Permissions-Policy อนุญาต inline style สำหรับ React ไม่เปิด inline script มี CSV escaping และ error handler ไม่พิมพ์ body, SQL หรือค่า credential
- การทดสอบใช้ loopback HTTP และแยกตรวจ Secure flag ใน automated test การใช้งานจริงต้องบังคับ HTTPS ทุกหน้าและตั้ง Secure ตาม [OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) ไม่ได้ทดสอบ TLS ปลายทางหรือทำ penetration test

## F. Docker / Deployment Audit

- Docker Desktop Linux Engine 29.10.2, Compose 5.8.1, API node:24-slim (ตรวจ Node 24.24.0 ใน image) npm ci --omit=dev, USER node, 352 MB ส่วน web build หลาย stage ใช้ nginx:1.30.8-alpine, 107 MB มี master ใช้ root พร้อม capability ที่จำกัด ทั้งสองบริการ read_only, tmpfs, no-new-privileges, pids_limit, หมุน log และ restart unless-stopped
- Compose มี web กับ api บน default network เผยเฉพาะ web โดยปริยาย 127.0.0.1:8480 ทดสอบที่ 127.0.0.1:38499 ฐานทดสอบเชื่อมผ่าน network alias ไม่ได้ publish พอร์ตในรอบ Compose ไม่มี volume สำหรับฐานใน Compose ต้องจัดเก็บและสำรองฝั่ง MariaDB แยก
- Medium แก้ server.ts:431 และ docker-compose.yml:33,59 รอบแรก API เริ่มก่อนฐานแล้ว Compose หยุดรอ dependency เร็วเกินไป เพิ่ม retry สำหรับ connection error ชั่วคราว สูงสุด 10 ครั้ง พัก 2 วินาทีต่อรอบ เพิ่ม start_period และ start_interval ใช้ 127.0.0.1 ใน health check ทดสอบ API เริ่มก่อน DB และกลับมา healthy ได้ หาก DB ช้ากว่าช่วงรอ ต้องตรวจและสั่ง up --wait ใหม่
- Medium แก้ web/nginx.conf:31 ให้ resolve ชื่อ api ผ่าน Docker DNS ทุก 10 วินาที ป้องกันการจำ IP เก่า ทดสอบ recreate API ไปยังฐาน restored และ restart สองบริการสำเร็จ Health ผ่านทั้ง proxy และ API ซึ่งอ่าน app_settings ไม่ได้ตรวจทุกตารางทุกครั้ง
- ตัวแปร DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, DB_CONNECTION_LIMIT, COOKIE_SECURE, ADMIN_PASSWORD, ANALYST_PASSWORD, ANALYTICS_RETENTION_DAYS, MINDEASE_PORT, MINDEASE_BIND มีใน .env.example และ Compose ตัวแปร NODE_ENV และ PORT กำหนดใน image ส่วน API_URL เป็นทางเลือกสำหรับ Vite dev proxy เท่านั้น ตรวจชื่อและค่าเริ่มต้น ไม่อ่านค่าจริง ห้ามชี้ DB_HOST ไป localhost ภายใน API สำหรับฐานบน host

## G. Backup / Restore Audit

**High ก่อนแก้** scripts/backup.ps1 เดิมยังอ้าง migrate.ts backup และ /data ซึ่งไม่มีใน image ปัจจุบัน ทำให้สร้างสำเนาไม่ได้ แก้ใช้ [mariadb-dump](https://mariadb.com/docs/server/clients-and-utilities/backup-restore-and-import-clients/mariadb-dump) พร้อม --single-transaction, --quick, --hex-blob, --skip-add-drop-table และ utf8mb4 อ่าน [client] ผ่าน --defaults-file ไม่ส่งรหัสผ่านใน arguments ใช้ไฟล์ .partial จน exit code และขนาดถูกต้อง แล้วสร้าง SHA-256 แยก ตรวจ docker.exe ตัวแรกเมื่อ PATH มีหลายรายการ

**ผลทดสอบผ่านแบบ -Container** ใช้ PowerShell บน Windows เรียก client ใน MariaDB 10.11.14 ผ่าน docker exec เก็บ bytes โดยตรง สร้างข้อมูลผ่าน API รวมผู้ใช้ session คำตอบ ภาษาไทย mood และ audit ตรวจ SHA-256 ของ dump 15,491 bytes ก่อนนำเข้าอีกฐานที่ว่าง ไม่พบคำสั่งลบฐานหรือตารางในไฟล์ เปรียบเทียบ COUNT และ CHECKSUM TABLE ครบ 14 ตารางตรงกัน รวมตารางว่าง ตรวจ FK 9 รายการและ JOIN user–result–attempt จากนั้นสลับ API ไปยังฐานใหม่ cookie เดิมเรียก /api/me/export ได้คำตอบและ mood ตรงต้นฉบับ

เครื่องนี้ไม่มี mariadb-dump ใน Windows PATH จึงไม่ได้รันโหมด native และไม่ได้ทดสอบการกู้หลังระบบขัดข้องจริง สำเนาไม่รวมบัญชี DB หรือ grants ไม่มี scheduler, การเข้ารหัสไฟล์ หรือ retention สำหรับ backup ในตัว ห้ามให้ผู้ที่แก้ไฟล์ backup ได้แก้ checksum ได้โดยไร้การตรวจสอบ เก็บบนพื้นที่เข้ารหัสที่จำกัดสิทธิ์และแยกสำเนานอกเครื่อง ตรวจ session ที่อาจกลับมาใช้ได้หลัง restore หลีกเลี่ยง DDL ระหว่าง dump ดู [ขั้นตอนติดตั้งและกู้ข้อมูล](../README.md)

## H. Performance Audit

| รายการ | ผลตรวจและข้อจำกัด |
|---|---|
| EXPLAIN บนข้อมูลจำลอง | ผลล่าสุดของ user ใช้ results_user แบบ ref, attempt ที่เปิดอยู่ใช้ attempts_user แบบ ref และ Using index, ค้น visit ตามเวลาใช้ visits_started แบบ range การค้น session ด้วย hash ที่ไม่มีพบ const lookup ไม่มีผลลัพธ์ ไม่ใช้ข้อมูลขนาดเล็กนี้ประเมิน throughput |
| dashboard.ts:139 | แก้ N+1 ของ visitor series จากหนึ่ง query ต่อช่วงย่อยเป็น GROUP BY ตามวันหรือเดือน บวก query ยอดรวมที่นับ distinct ข้ามช่วง ทดสอบผลรายงานและ archive แล้ว |
| analytics.ts:244,307 | assessmentStats มี 5 COUNT ต่อแบบ รวม 45 ครั้งสำหรับ 9 แบบ และ riskStats มี query แยกแต่ละแบบ ควร benchmark และรวม aggregation หากเกิดคิว รายงาน users ทุกปีและ retention ที่ครอบ started_at ด้วย DATE_FORMAT อาจ scan จำนวนมาก |
| API, pool และ export | JSON export และประวัติอ่านข้อมูลทุกแถวของผู้ใช้ในหน่วยความจำ ยังไม่มี pagination ระวัง queue 500 และ pool ต่อ instance ทดสอบเพียง 4 คำขอพร้อมกัน ภาพขณะจบ smoke test API 43.58 MiB จาก 512 MiB, CPU 0.01% และ web 7.527 MiB จาก 128 MiB, CPU 0.00% เป็นค่า ณ จุดเดียว ไม่ใช่ peak |
| หลาย instance | session อยู่ฐานร่วม แต่ startup ล้าง admin_sessions ทุกครั้ง limiter อยู่ใน process และ retention ทำงานทุก instance ต้องแยกงานตามเวลาและกระจาย limiter ก่อนเพิ่มจำนวน instance |

## I. Test Results

| รายการทดสอบ | ผลลัพธ์ | หมายเหตุ |
|---|---|---|
| Dependency Installation | PASS | npm ci ในสำเนาแยกทั้งสองฝั่งและ Docker build |
| TypeScript | PASS | strict noEmit ของ API/shared และเว็บตาม tsconfig ไม่รวม type check ไฟล์ api/test |
| Backend Build | PASS | npm --prefix api run build ใช้ Node 24 รัน TypeScript โดยตรง |
| Frontend Build | PASS | tsc และ Vite production build หลังอัปเดต dependency |
| MariaDB 10.11.14 | PASS | ตรวจ SELECT VERSION() และรัน schema จริงใน Docker |
| Database Tests | PASS | CRUD, FK, CHECK, UNIQUE, JSON, CASCADE, SET NULL และ CLI จัดการข้อมูลจำลอง |
| Unit / Integration | PASS | npm --prefix api test รอบสุดท้าย 46/46 ข้าม 0 ก่อนแก้เคสใหม่ผ่าน 42/44 |
| API Tests | PASS | ลงทะเบียน โปรไฟล์ สิทธิ์ ผลประเมินทั้ง 9 แบบ mood ลบบัญชี เก็บสถิติและ retention |
| Authentication / Authorization | PASS | user/staff, expiry, logout, analyst, role checks, IDOR และปฏิเสธรหัสสองบทบาทซ้ำ |
| Transaction / Concurrency | PASS | FK rollback ซ้ำ, จำลอง usage write ล้มเหลว, เปิดและส่ง attempt พร้อมกันอย่างละ 4 คำขอ |
| Timezone | PASS | UTC+7 ข้ามวัน เดือน ปี 29 ก.พ. และปฏิเสธวันที่ไม่มีจริง |
| CSV / JSON Export | PASS | รายงาน staff และข้อมูลส่วนตัวหลัง restore |
| Security | PASS | เฉพาะ automated controls และตรวจ config ที่ระบุใน E รวม npm audit 0 ทั้งสองฝั่ง ณ เวลาตรวจ |
| Docker Compose Validation | PASS | config --quiet ด้วยค่าทดสอบ |
| Docker Build | PASS | build ทั้งสอง image และ rebuild ส่วนที่เปลี่ยนก่อนรอบสุดท้าย |
| Full Application | PASS | Edge headless ผ่าน nginx ลงทะเบียน เข้า home, history, profile, assessments, ทำ ST-5 ถึงหน้าผล และ login dashboard เจ้าหน้าที่ |
| Health Check / DB Connection | PASS | ฐานเริ่มช้า restart และเปลี่ยนฐานผ่าน Compose พร้อมบัญชี API จำกัด SELECT, INSERT, UPDATE, DELETE |
| Backup / Restore | PASS | scripts/backup.ps1 -Container, dump, checksum, restore และ API จากฐานใหม่ |
| Native Windows mariadb-dump | NOT TESTED | ไม่มี executable ใน PATH |
| Production security / TLS / SSH | NOT TESTED | ไม่เชื่อมต่อปลายทางตามขอบเขต |
| Load / soak / multi-instance / image CVE scan | NOT TESTED | npm audit ครอบคลุม dependency ของ Node เท่านั้น |

รันซ้ำจากรากโปรเจกต์ด้วย npm --prefix api ci, npm --prefix web ci, npm --prefix api run build, npm --prefix web run build และ npm --prefix api test ตาม [คู่มือ](../README.md) ชุด npm test สร้างฐานชั่วคราวแยกไฟล์ ใช้บัญชี root เฉพาะ container ทดสอบ ขั้นตอน Compose, EXPLAIN, Edge และกู้คืนเป็นการตรวจเพิ่มในสำเนาชั่วคราว ไม่รวมใน 46 tests

## J. Remaining Issues

| ระดับ | ข้อจำกัด | แนวทาง |
|---|---|---|
| Medium · ก่อนเปิดใช้ | ค่าเริ่มต้น COOKIE_SECURE=false สำหรับ local และ mysql2 ยังไม่ตั้ง TLS โดยตรง | บังคับ HTTPS ผ่าน reverse proxy และ Secure cookies ใช้ช่องทางเข้ารหัสที่ยืนยันปลายทางสำหรับ DB ข้ามเครื่อง หากมีเพียงเครือข่ายไม่ปลอดภัยให้ระงับการเปิดใช้ |
| Medium · ก่อนเปิดใช้ | รหัสร่วมและ log ไม่ระบุเจ้าหน้าที่รายคน ข้อมูลแบบร่างกับชื่ออยู่ใน localStorage | จำกัดผู้มีสิทธิ์ใช้ admin และอุปกรณ์ ห้ามแชร์ browser profile ระหว่างผู้รับบริการโดยไม่จบ session หากต้องระบุผู้ปฏิบัติรายคน ต้องเพิ่มระบบยืนยันตัวตนก่อน |
| Medium | trust proxy = 1 และ nginx ต่อ X-Forwarded-For หากมี proxy เพิ่ม ผู้ใช้หลายคนอาจถูกจำกัดด้วย IP เดียว | ยืนยันจำนวน proxy และ IP ที่ API มองเห็น ห้ามเปิด API ตรงหรือเชื่อ header จากภายนอกโดยไม่ตรวจ |
| Medium | ความจุ, export, aggregate queries และ multiple instances ตาม H | เริ่มหนึ่ง API และทดสอบโหลดเป้าหมายบน staging เก็บ latency, pool wait, error rate, memory และ slow query |
| Medium | backup native, สิทธิ์ที่เก็บและการกู้จริงปลายทางยังไม่ยืนยัน | กำหนดรอบสำรอง อายุเก็บ ผู้รับผิดชอบ RPO/RTO และซ้อม restore ด้วยเครื่องมือที่จะใช้จริง |
| Low | Client เดิมที่ไม่ส่ง attemptId จะได้รายการใหม่ทุกครั้ง | คง compatibility เดิม ใช้ attemptId เพื่อ retry อย่างปลอดภัยในเว็บปัจจุบัน |
| Low | เวอร์ชัน base image เคลื่อนได้และยังไม่ได้ scan OS packages | ตรวจ image ที่จะปล่อยจริง บันทึก digest และทบทวน security updates ก่อน release |

## K. Deployment Checklist

รายการต่อไปนี้เป็นงานของขั้นตอนถัดไป ไม่มีการสั่งงานกับ Production ในการตรวจรอบนี้

- [ ] ตรวจ diff และจัดทำ release จาก working tree ที่ทดสอบ รวม schema, lockfiles และรายงาน ตรวจว่าไม่มี .env, option file หรือ backup ใน Git หรือ image
- [ ] ตรวจ Node 24, Docker Engine และ Compose ที่รองรับ start_interval, เวอร์ชัน MariaDB รวม security patches ที่องค์กรอนุมัติ และผลสแกน image
- [ ] เมื่อได้รับอนุญาตให้ติดตั้ง ยืนยันชื่อฐาน mch_db และความว่างก่อน import schema.sql ครั้งเดียว ตรวจ 14 ตาราง 9 FK 3 settings และสิทธิ์ DML ของบัญชี API แยกจาก DBA
- [ ] ตรวจ DB_HOST จาก container, DNS, firewall, การป้องกันข้อมูลระหว่างทาง, pool limit และ max_connections ห้ามเผยพอร์ต API/DB ต่อ Internet
- [ ] กำหนด secret แยกแต่ละ role, จำกัดสิทธิ์อ่าน, ตรวจการหมุนรหัส, HTTPS, COOKIE_SECURE=true, HSTS ที่ proxy, CSP และการส่ง IP ผ่าน proxy จริง
- [ ] กำหนด retention และการคุ้มครองข้อมูลบนอุปกรณ์ผู้ใช้และ log รวมสิทธิ์ใช้งาน dashboard กับ export
- [ ] ซ้อม backup และ restore แยกฐานบน staging ยืนยัน checksum จำนวนแถว FK ตัวอย่างผล และนโยบาย session หลัง restore ระบุขั้นตอนย้อนกลับโดยแยกฐานเดิมไว้
- [ ] ทดสอบโหลดตัวแทน ตรวจ restart, health, login, consent, assessment, mood, report และ export ผ่าน HTTPS วางระบบติดตามและแจ้งเตือนก่อนเปิดใช้จริง
