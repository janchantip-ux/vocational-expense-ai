-- ============================================================================
-- ระบบตรวจสอบและอนุมัติค่าใช้จ่ายพนักงานด้วย AI ร่วมกับการกำกับดูแลของมนุษย์ตามระดับความเสี่ยง
-- กรณีศึกษา: วิทยาลัยอาชีวศึกษา
-- Database Schema (MySQL 8.0+ / MariaDB Compatible)
-- ============================================================================

CREATE DATABASE IF NOT EXISTS vocational_expense_ai
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE vocational_expense_ai;

-- 1. ตารางข้อมูลสมาชิก (Members)
CREATE TABLE IF NOT EXISTS members (
    member_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    first_name VARCHAR(100) NOT NULL COMMENT 'ชื่อจริง',
    last_name VARCHAR(100) NOT NULL COMMENT 'นามสกุล',
    email VARCHAR(150) NOT NULL UNIQUE COMMENT 'อีเมล (ใช้เป็นชื่อผู้ใช้เข้าสู่ระบบ)',
    phone_number VARCHAR(20) NOT NULL COMMENT 'หมายเลขโทรศัพท์สำหรับรับ OTP',
    password_hash VARCHAR(255) NOT NULL COMMENT 'รหัสผ่านที่เข้ารหัสแล้ว',
    is_verified BOOLEAN NOT NULL DEFAULT FALSE COMMENT 'สถานะยืนยันตัวตนผ่าน OTP',
    role ENUM('STAFF', 'FINANCE_AUDITOR', 'APPROVER') NOT NULL DEFAULT 'STAFF' COMMENT 'สิทธิ์การใช้งาน',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

-- 2. ตารางยืนยันรหัส OTP (OTP Verifications)
CREATE TABLE IF NOT EXISTS otp_verifications (
    otp_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id BIGINT NOT NULL,
    phone_number VARCHAR(20) NOT NULL,
    otp_code VARCHAR(10) NOT NULL,
    expires_at TIMESTAMP NOT NULL,
    is_used BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (member_id) REFERENCES members(member_id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 3. ตารางคำขอเบิกค่าใช้จ่าย (Expense Claims)
CREATE TABLE IF NOT EXISTS expense_claims (
    claim_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    member_id BIGINT NOT NULL,
    claim_title VARCHAR(255) NOT NULL COMMENT 'หัวข้อการเบิกค่าใช้จ่าย',
    total_amount DECIMAL(12, 2) NOT NULL DEFAULT 0.00 COMMENT 'ยอดเงินรวมที่ขอเบิก',
    status ENUM('PENDING_AI', 'WAITING_HUMAN', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'PENDING_AI',
    ai_risk_level ENUM('LOW', 'MEDIUM', 'HIGH') NULL COMMENT 'ระดับความเสี่ยงที่ AI ประเมิน',
    ai_risk_score DECIMAL(5, 2) NULL COMMENT 'คะแนนความเสี่ยง (0-100)',
    ai_summary TEXT NULL COMMENT 'สรุปผลการตรวจสอบเบื้องต้นโดย AI',
    reviewed_by BIGINT NULL COMMENT 'รหัสเจ้าหน้าที่/ผู้อนุมัติที่ตรวจสอบ',
    submitted_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    reviewed_at TIMESTAMP NULL,
    FOREIGN KEY (member_id) REFERENCES members(member_id),
    FOREIGN KEY (reviewed_by) REFERENCES members(member_id)
) ENGINE=InnoDB;

-- 4. ตารางเก็บไฟล์แนบเอกสาร (Expense Documents - PDF เท่านั้น)
CREATE TABLE IF NOT EXISTS expense_documents (
    document_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    claim_id BIGINT NOT NULL,
    member_id BIGINT NOT NULL,
    doc_category ENUM('BK111_TRANSPORT', 'ACCOMMODATION', 'REGISTRATION', 'OTHER') NOT NULL
        COMMENT 'BK111_TRANSPORT=ค่าพาหนะ บก.111, ACCOMMODATION=ค่าที่พัก, REGISTRATION=ค่าลงทะเบียน/อบรม/อุปกรณ์, OTHER=ใบสำคัญอื่นๆ',
    original_file_name VARCHAR(255) NOT NULL,
    storage_path VARCHAR(500) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    mime_type VARCHAR(50) NOT NULL DEFAULT 'application/pdf',
    ai_extracted_json JSON NULL COMMENT 'ข้อมูลที่ AI สกัดจากไฟล์ PDF',
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (claim_id) REFERENCES expense_claims(claim_id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(member_id)
) ENGINE=InnoDB;

-- 5. ตารางบันทึกประวัติการตรวจสอบของ AI และมนุษย์ (Audit Logs)
CREATE TABLE IF NOT EXISTS audit_logs (
    log_id BIGINT AUTO_INCREMENT PRIMARY KEY,
    claim_id BIGINT NOT NULL,
    actor_type ENUM('AI', 'HUMAN') NOT NULL,
    actor_id BIGINT NULL,
    action VARCHAR(100) NOT NULL,
    comment TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (claim_id) REFERENCES expense_claims(claim_id) ON DELETE CASCADE
) ENGINE=InnoDB;
