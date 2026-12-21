# MindEase Release Checklist

ตรวจเมื่อ 21 ธันวาคม 2569 บน branch `mariadb-backend` จาก working tree ในเครื่อง

**Release Readiness — Ready with Conditions** ผล build และการทดสอบรอบนี้พร้อมสำหรับการพิจารณา commit ส่วนการเปิดบริการจริงยังต้องตรวจเงื่อนไขด้านล่าง ยังไม่ได้ stage, commit, push หรือ deploy ไม่มีการใช้ SSH หรือฐานข้อมูล Production

## Git Status

| รายการ | ผลตรวจ |
|---|---|
| Branch และ upstream | `mariadb-backend` ติดตาม `origin/mariadb-backend` |
| HEAD และ remote-tracking ref ในเครื่อง | `61c7353968f0ed20c75c0011b3bdd6c1c39ad66c` |
| Ahead / behind | 0 / 0 เทียบกับ ref ในเครื่อง ไม่มี fetch จึงไม่ยืนยันสถานะล่าสุดบน remote |
| ไฟล์ก่อนจัดทำ checklist | 27 modified, 1 untracked คือรายงาน audit, 0 staged, 0 deleted |
| รายการที่เสนอหลังเพิ่ม checklist | 27 modified + 2 untracked รวม 29 ไฟล์ ไม่มี rename หรือการเปลี่ยน file mode |
| Diff เทียบ HEAD | 349 บรรทัดเพิ่ม 173 บรรทัดลบ เฉพาะ 27 ไฟล์ที่ติดตาม ตรวจไฟล์ใหม่แยกจาก diff |
| ประวัติ | Git repository แบบเต็มในเครื่อง มี 27 commits ที่เข้าถึงได้จาก local refs ทั้งหมด ตรวจรายการ path และ Git blobs 286 รายการ |

## ไฟล์ที่จะ Commit

M คือแก้ไขไฟล์ที่ติดตามอยู่แล้ว ส่วน ?? คือไฟล์ใหม่ที่ต้องระบุชื่อเมื่อ stage

| สถานะ | ไฟล์ | ขอบเขต |
|---|---|---|
| M | `.dockerignore`, `.gitignore` | กำหนดไฟล์ที่ Git และ Docker รับเข้า |
| M | `README.md`, `docs/anonymous-registration.md`, `docs/mariadb.md` | คู่มือการติดตั้งฐานว่างและการสำรองข้อมูล |
| M | `api/src/admin.ts`, `api/src/auth.ts` | ตรวจ role และรหัสเจ้าหน้าที่ ปรับการบันทึก log |
| M | `api/src/analytics.ts`, `api/src/dashboard.ts` | ตรวจวันไทย การซ่อนกลุ่มเล็ก และลด query ต่อช่วงเวลา |
| M | `api/src/db.ts`, `api/src/server.ts` | Pool, startup retry, transaction และการส่งผลซ้ำ |
| M | `api/test/access.test.ts`, `api/test/mariadb.test.ts`, `api/test/run.ts`, `api/test/timezone.test.ts` | ทดสอบสิทธิ์ การส่งพร้อมกัน rollback และวันอธิกสุรทิน ใช้ MariaDB 10.11.14 |
| M | `docker-compose.yml`, `web/nginx.conf` | Health check, Docker DNS และนโยบาย access log |
| M | `scripts/backup.ps1` | สำรอง MariaDB และตรวจ checksum |
| M | `web/package.json`, `web/package-lock.json` | React Router 7.18.8 และ semver 6.3.2 ใน lockfile |
| M | `web/src/admin/Overview.tsx`, `web/src/admin/Reports.tsx`, `web/src/api.ts`, `web/src/pages/Dashboard.tsx`, `web/src/pages/History.tsx`, `web/src/pages/Profile.tsx` | เวลาไทยบนเว็บและรายงาน |
| M | `web/src/pages/Questionnaire.tsx` | จัดการ attempt ก่อนส่งคำตอบและข้อขัดแย้ง HTTP 409 |
| ?? | `docs/PRE_PRODUCTION_AUDIT.md`, `docs/RELEASE_CHECKLIST.md` | รายงานก่อน Production และรายการตรวจ Release |

ตรวจพบ `database/schema.sql`, `api/Dockerfile`, `web/Dockerfile`, `.env.example`, `api/package.json` และ `api/package-lock.json` ใน HEAD และไม่มี diff จึงไม่ต้อง stage ซ้ำ ไฟล์ Compose, backup และเอกสารในตารางข้างต้นอยู่ครบ

## Security Check

- ตรวจ diff ทั้งหมดเทียบ HEAD, index, ไฟล์ใหม่ และค้นรูปแบบ private key, token, JWT, credential ใน URL, รหัสแบบ literal, อีเมล, เบอร์โทรและเลขประจำตัวในไฟล์ข้อความ ไม่พบหลักฐานของ credential จริงหรือข้อมูลผู้รับบริการจริงในชุดที่จะ commit ไม่มีไฟล์ .env จริงหรือข้อมูลฐานเก่ารวมอยู่ ไม่เปิดหรือแก้ไข .env จริง
- ค่าที่เข้ารูปแบบ password และ token ในประวัติไฟล์อยู่ใน api/test ที่ใช้ข้อมูลทดสอบ อีเมลในไฟล์เป็นตัวอย่าง อีเมลที่พบในข้อความ commit เดิม 19 บรรทัดอยู่ใน Git trailers ไม่ได้เปลี่ยนประวัติเดิม ตรวจตัวตน Git ของผู้ทำ commit ก่อนเผยแพร่
- **ต้องพิจารณาก่อนเผยแพร่** README มีชื่อฐานเป้าหมาย และรายงาน PRE_PRODUCTION_AUDIT มีชื่อโฮสต์และฐานเป้าหมาย เป็นข้อมูลระบบภายในที่ไม่มีรหัสผ่าน ตรวจนโยบายการเผยแพร่และสิทธิ์ผู้เข้าถึง remote ก่อน stage หากจะเปิดเป็นสาธารณะ ให้แทนค่าเหล่านี้ด้วยตัวอย่างก่อน รอบนี้รักษาไฟล์เดิมไว้
- ตรวจ .env.example เฉพาะไฟล์ตัวอย่าง ช่องเชื่อมฐานและรหัสที่ต้องใส่จริงยังว่าง ตรวจ lockfile ทั้งสองฝั่ง รายการที่มี resolved ใช้ registry.npmjs.org และมี integrity ครบ
- ทดสอบ git check-ignore แล้วพบว่า .env, .env.* ทั้งที่รากและในโฟลเดอร์ย่อย, *.db, *.bak, *.bak.partial, *.bak.sha256, *.cnf, data/, node_modules/ และ dist/ มีข้อกำหนดป้องกัน โดย .env.example ติดตามได้ ตรวจ path ย้อนหลังพบเพียงไฟล์ schema, สคริปต์และ template ที่เกี่ยวข้อง ไม่พบ dump หรือไฟล์กุญแจในรายการที่จะ commit
- **ข้อจำกัดของ .gitignore** ตัวอย่าง backup.sql, cert.pem, id_rsa และ keys.p12 ยังไม่ถูกละเว้น ห้ามเก็บไฟล์เหล่านี้ใน repository ใช้รายชื่อไฟล์เจาะจงด้านล่างและตรวจ staged diff ทุกครั้ง หลีกเลี่ยง git add แบบครอบคลุมทุกไฟล์
- การตรวจแบบ pattern และทบทวน source ไม่รับรองว่าไม่มีข้อมูลแฝงในไบนารี ค่าที่เข้ารหัส หรือประวัติที่ไม่มีในเครื่อง ไม่ได้ใช้ Gitleaks หรือส่ง source ไปสแกนภายนอก

## ผลทดสอบล่าสุด

ใช้สำเนาชั่วคราวจากไฟล์ที่ Git ติดตามใน working tree รวมการแก้ไขที่ยังไม่ stage ติดตั้งจาก lockfile โดยไม่ใช้ node_modules เดิม ทดสอบด้วย Node.js 24.21.0 และ Docker Desktop Linux

| รายการ | ผล | หลักฐาน |
|---|---|---|
| Diff และ index | PASS | git diff HEAD --check ไม่มีข้อผิดพลาด ไม่มี staged diff |
| npm ci ทั้งสองส่วน | PASS | API 93 packages, เว็บ 77 packages ผล audit ระหว่างติดตั้ง 0 vulnerabilities ทั้งคู่ |
| Backend build | PASS | npm --prefix api run build ใช้ tsc --noEmit |
| Backend tests | PASS | npm --prefix api test ผ่าน 46/46 ล้มเหลว 0 ข้าม 0 ใช้ MariaDB 10.11.14 ใน Docker ชั่วคราว |
| Frontend build | PASS | npm --prefix web run build ตรวจ TypeScript และสร้าง Vite production bundle |
| Docker Compose validation | PASS | docker compose --env-file .env.example -p mereleasecheck config --quiet ใช้ค่าทดสอบ DB จาก process เท่านั้น |
| Docker image build, Edge, backup และ restore | NOT RUN รอบนี้ | ดูผลทดสอบก่อนหน้าที่ [Pre-Production Audit](PRE_PRODUCTION_AUDIT.md) |
| Production, TLS และ load test | NOT TESTED | อยู่นอกขอบเขตการเตรียม branch |

npm แจ้งเตือนเรื่อง allowScripts ของ esbuild@0.25.12 ขณะติดตั้งเว็บ การติดตั้งและ build จบสำเร็จ ทบทวนนโยบาย install scripts ของ CI ก่อน release ไม่ได้เปลี่ยนนโยบาย npm

## Release Readiness

- [x] ยืนยัน branch และตรวจรายการทั้ง working tree, index และ Git history ในเครื่อง
- [x] ตรวจไฟล์จำเป็นและทดสอบ build, backend tests และ Compose validation ใหม่
- [ ] ยืนยันว่าผู้เข้าถึง repository มีสิทธิ์เห็นข้อมูลโครงสร้างระบบในเอกสาร และตรวจ diff ที่ stage ตามรายการ 29 ไฟล์
- [ ] รับอนุมัติ commit โดยชัดแจ้ง จากนั้นตรวจ hash และรายการไฟล์ใน commit ที่สร้างจริง
- [ ] รับอนุมัติ push แยกต่างหาก ตรวจปลายทางและความเปลี่ยนแปลงของ upstream ก่อน push ห้าม force push
- [ ] ก่อนเปิดบริการจริง ตรวจ HTTPS, Secure cookie, สิทธิ์ DB และการเชื่อมต่อที่ปลอดภัย, load test, backup และแผนกู้คืนตาม [ข้อ K](PRE_PRODUCTION_AUDIT.md#k-deployment-checklist) เริ่มด้วย API หนึ่ง instance

## คำสั่ง Git ที่แนะนำสำหรับ PowerShell

ยังไม่ได้รันคำสั่งที่เปลี่ยน Git ด้านล่าง รันจากราก repository หลังได้รับอนุมัติสำหรับขั้นตอนนั้น หาก branch, HEAD, index หรือรายการไฟล์ต่างจากที่ตรวจ ให้หยุดทบทวนก่อน

### ขั้นที่ 1 หลังอนุมัติให้เตรียม commit

```powershell
if ((git branch --show-current) -ne 'mariadb-backend') { throw 'Unexpected branch' }
if ((git rev-parse HEAD) -ne '61c7353968f0ed20c75c0011b3bdd6c1c39ad66c') { throw 'HEAD changed' }
git diff --cached --quiet
if ($LASTEXITCODE -ne 0) { throw 'Review existing index first' }
$releaseFiles = @(
    '.dockerignore'
    '.gitignore'
    'README.md'
    'docs/anonymous-registration.md'
    'docs/mariadb.md'
    'api/src/admin.ts'
    'api/src/auth.ts'
    'api/src/analytics.ts'
    'api/src/dashboard.ts'
    'api/src/db.ts'
    'api/src/server.ts'
    'api/test/access.test.ts'
    'api/test/mariadb.test.ts'
    'api/test/run.ts'
    'api/test/timezone.test.ts'
    'docker-compose.yml'
    'web/nginx.conf'
    'scripts/backup.ps1'
    'web/package.json'
    'web/package-lock.json'
    'web/src/admin/Overview.tsx'
    'web/src/admin/Reports.tsx'
    'web/src/api.ts'
    'web/src/pages/Dashboard.tsx'
    'web/src/pages/History.tsx'
    'web/src/pages/Profile.tsx'
    'web/src/pages/Questionnaire.tsx'
    'docs/PRE_PRODUCTION_AUDIT.md'
    'docs/RELEASE_CHECKLIST.md'
)
git status --short --branch --untracked-files=all
git add -- $releaseFiles
if ($LASTEXITCODE -ne 0) { throw 'Staging failed' }
$staged = @(git diff --cached --name-only)
if ($staged.Count -ne 29 -or (Compare-Object $releaseFiles $staged)) { throw 'Unexpected staged paths' }
git diff --cached --check
if ($LASTEXITCODE -ne 0) { throw 'Review staged issues' }
git diff --cached --stat
git diff --cached
```

ตรวจข้อความและค่าใน staged diff อีกครั้ง หากมีข้อมูลใหม่หรือเกินขอบเขตที่อนุมัติให้หยุดก่อน commit

```powershell
git commit -m "Harden MariaDB transactions, reporting and backups for MindEase release"
git show --stat --oneline HEAD
git status --short --branch
```

### ขั้นที่ 2 หลังอนุมัติให้ push commit ที่ตรวจแล้ว

ใช้เฉพาะเมื่อได้รับอนุญาตให้ติดต่อ Git remote ผ่านช่องทางที่อนุญาต หาก origin ใช้ SSH ให้หยุดตามข้อจำกัดงานนี้

```powershell
git fetch origin mariadb-backend
if ($LASTEXITCODE -ne 0) { throw 'Fetch failed' }
git log --oneline --left-right HEAD...origin/mariadb-backend
git rev-list --left-right --count HEAD...origin/mariadb-backend
```

คาดว่า ahead 1 และ behind 0 หากต่างจากนี้หรือ hash ไม่ตรงกับที่อนุมัติ ต้องทบทวนใหม่ก่อนส่ง

```powershell
git push origin HEAD:refs/heads/mariadb-backend
```
