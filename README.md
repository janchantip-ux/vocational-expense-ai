# ระบบประเมินอัตโนมัติสำหรับตรวจสอบและอนุมัติค่าใช้จ่ายพนักงานด้วยปัญญาประดิษฐ์ ร่วมกับการกำกับดูแลของมนุษย์ตามระดับความเสี่ยง : กรณีวิทยาลัยอาชีวศึกษา

เว็บแอปพลิเคชันต้นแบบสำหรับสาธิตแนวคิด **AI-Assisted Expense Auditing + Risk-Based Human-in-the-Loop (HITL)** ในบริบทของสถานศึกษาสังกัดอาชีวศึกษา

## ฟีเจอร์หลัก
- **Explainable AI Risk Scoring (0–100 คะแนน):** ประเมินความเสี่ยงจาก 5 ปัจจัยหลัก พร้อมคำอธิบายเหตุผลประกอบการตัดสินใจ
  1. ความผิดปกติของจำนวนเงินเทียบค่าเฉลี่ยหมวดค่าใช้จ่าย (30%)
  2. ความสมบูรณ์ของเอกสารหลักฐาน / ใบกำกับภาษี / บิลเงินสด (25%)
  3. รูปแบบการเบิกซ้ำซ้อนและความถี่ (20%)
  4. ความสอดคล้องกับวันทำการและเลขที่คำสั่งอ้างอิง (15%)
  5. ประวัติความน่าเชื่อถือของผู้เบิก (10%)
- **Risk-Based HITL Routing:**
  - `0–30 คะแนน` (ความเสี่ยงต่ำ): AI อนุมัติอัตโนมัติ
  - `31–65 คะแนน` (ความเสี่ยงปานกลาง): ส่งเจ้าหน้าที่การเงินตรวจสอบ (HITL L1)
  - `66–100 คะแนน` (ความเสี่ยงสูง): ระงับและส่งผู้อำนวยการวิทยาลัยพิจารณา (HITL L2)
- **Live XAI Simulator & Presets:** ทดสอบกรอกคำขอหรือโหลดเคสตัวอย่าง 3 ระดับความเสี่ยงเพื่อดูการคำนวณแบบเรียลไทม์
- **Policy & Thresholds Configuration:** ปรับเกณฑ์คะแนนความเสี่ยงและประเมินคำขอค้างใหม่ได้ทันที
- **Audit Trail & CSV Export:** บันทึกทุกการกระทำของ AI และมนุษย์ พร้อมส่งออกไฟล์ CSV (UTF-8)

## การใช้งาน

### 1. รันบนเครื่อง (Local Windows PowerShell Server)
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\server.ps1
```
จากนั้นเปิด `http://localhost:8080/` (ข้อมูลและไฟล์ PDF จะถูกบันทึกใน `database/db.json` และ `uploads/`)

### 2. Deploy ขึ้น Cloudflare Workers + D1
1. สร้าง D1 database:
   ```bash
   npx wrangler d1 create vocational-expense-ai-db
   ```
   นำ `database_id` ที่ได้ไปใส่แทน `REPLACE_WITH_D1_DATABASE_ID` ใน `wrangler.jsonc`
2. รันสคีมาลง D1:
   ```bash
   npx wrangler d1 execute vocational-expense-ai-db --remote --file=./database/d1_schema.sql
   ```
3. Deploy Worker:
   ```bash
   npx wrangler deploy
   ```

## โครงสร้างไฟล์
- `index.html` — โครงสร้าง UI หลัก
- `styles.css` — สไตล์และเลย์เอาต์แบบ Responsive
- `app.js` — Frontend เชื่อมต่อ REST API, การจัดการไฟล์ PDF และ Dashboard
- `server.ps1` — Local Backend API + Static Server (Windows PowerShell)
- `src/worker.js` — Cloudflare Worker Backend API + Static Assets
- `wrangler.jsonc` — การตั้งค่า Cloudflare Workers, Static Assets, Observability และ D1
- `database/schema.sql` — สคีมาฐานข้อมูล MySQL/MariaDB
- `database/d1_schema.sql` — สคีมาฐานข้อมูล Cloudflare D1 (SQLite)
