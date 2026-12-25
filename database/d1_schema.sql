-- ============================================================================
-- Cloudflare D1 (SQLite) Schema for Vocational Expense AI + HITL System
-- ============================================================================

CREATE TABLE IF NOT EXISTS members (
    member_id INTEGER PRIMARY KEY AUTOINCREMENT,
    first_name TEXT NOT NULL,
    last_name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    phone_number TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    is_verified INTEGER NOT NULL DEFAULT 0,
    role TEXT NOT NULL DEFAULT 'STAFF',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS otp_verifications (
    otp_id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL,
    phone_number TEXT NOT NULL,
    otp_code TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    is_used INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (member_id) REFERENCES members(member_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS expense_claims (
    claim_id INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id INTEGER NOT NULL,
    claim_title TEXT NOT NULL,
    total_amount REAL NOT NULL DEFAULT 0,
    ref_order TEXT DEFAULT '',
    travel_date TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'WAITING_HUMAN',
    ai_risk_level TEXT,
    ai_risk_score REAL,
    hitl_route TEXT,
    ai_summary TEXT,
    ai_factors_json TEXT,
    reviewed_by INTEGER,
    submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
    reviewed_at TEXT,
    FOREIGN KEY (member_id) REFERENCES members(member_id),
    FOREIGN KEY (reviewed_by) REFERENCES members(member_id)
);

CREATE TABLE IF NOT EXISTS expense_documents (
    document_id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL,
    member_id INTEGER NOT NULL,
    doc_category TEXT NOT NULL,
    label TEXT NOT NULL,
    original_file_name TEXT NOT NULL,
    file_size_bytes INTEGER NOT NULL,
    mime_type TEXT NOT NULL DEFAULT 'application/pdf',
    file_base64 TEXT,
    uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (claim_id) REFERENCES expense_claims(claim_id) ON DELETE CASCADE,
    FOREIGN KEY (member_id) REFERENCES members(member_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    log_id INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id INTEGER NOT NULL,
    actor_type TEXT NOT NULL,
    actor_id INTEGER,
    action TEXT NOT NULL,
    comment TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (claim_id) REFERENCES expense_claims(claim_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS policy_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    low_max INTEGER NOT NULL DEFAULT 30,
    high_min INTEGER NOT NULL DEFAULT 66
);

INSERT OR IGNORE INTO policy_settings (id, low_max, high_min) VALUES (1, 30, 66);

-- Seed default Finance Auditor (password: admin1234)
INSERT OR IGNORE INTO members (member_id, first_name, last_name, email, phone_number, password_hash, is_verified, role)
VALUES (1, 'ผู้ดูแล', 'ระบบการเงิน', 'auditor@college.ac.th', '0800000000', 'ac9689e2272427085e35b9d3e3e8bed88cb3434828b43b86fc0596cad4c6e270', 1, 'FINANCE_AUDITOR');
