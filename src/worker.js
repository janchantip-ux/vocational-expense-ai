async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function randomOtp() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

async function getPolicy(db) {
  const row = await db.prepare('SELECT low_max, high_min FROM policy_settings WHERE id = 1').first();
  return row ? { lowMax: row.low_max, highMin: row.high_min } : { lowMax: 30, highMin: 66 };
}

async function evaluateXaiRisk(db, memberId, amount, docs, refOrder, travelDate) {
  const policy = await getPolicy(db);

  // 1. Amount Anomaly vs Baseline (30%)
  const f1 = amount <= 4000 ? 10 : amount <= 8000 ? 45 : amount <= 15000 ? 75 : 95;

  // 2. Document Completeness (25%)
  const docCount = docs.length;
  const hasBk111 = docs.some((d) => d.category === 'BK111_TRANSPORT');
  const f2 = docCount >= 2 && hasBk111 ? 10 : docCount >= 2 ? 25 : docCount === 1 && amount <= 2500 ? 35 : 70;

  // 3. Duplicate / Frequency Pattern (20%)
  const { results: userClaims } = await db
    .prepare('SELECT total_amount, status FROM expense_claims WHERE member_id = ?')
    .bind(memberId)
    .all();
  const sameAmountCount = userClaims.filter((c) => Math.abs(Number(c.total_amount) - amount) < 0.01).length;
  const f3 = sameAmountCount > 0 ? 80 : userClaims.length >= 4 ? 60 : userClaims.length >= 2 ? 30 : 10;

  // 4. Working Day & Reference Order Consistency (15%)
  const hasRef = Boolean(refOrder && refOrder.trim());
  let isWeekend = false;
  if (travelDate) {
    const day = new Date(travelDate).getDay();
    if (day === 0 || day === 6) isWeekend = true;
  }
  const f4 = hasRef && !isWeekend ? 10 : hasRef || !isWeekend ? 40 : 80;

  // 5. Claimant Trust History (10%)
  const rejectedCount = userClaims.filter((c) => c.status === 'REJECTED').length;
  const approvedCount = userClaims.filter((c) => c.status === 'APPROVED').length;
  const f5 = rejectedCount > 0 ? Math.min(100, 50 + rejectedCount * 20) : approvedCount >= 2 ? 5 : 20;

  const score = Math.round((f1 * 0.3 + f2 * 0.25 + f3 * 0.2 + f4 * 0.15 + f5 * 0.1) * 10) / 10;

  let level = 'LOW';
  let hitlRoute = 'AI_AUTO_APPROVE';
  let status = 'APPROVED';
  if (score >= policy.highMin) {
    level = 'HIGH';
    hitlRoute = 'HITL_L2_DIRECTOR';
    status = 'WAITING_HUMAN';
  } else if (score > policy.lowMax) {
    level = 'MEDIUM';
    hitlRoute = 'HITL_L1_FINANCE';
    status = 'WAITING_HUMAN';
  }

  const reasons = [];
  if (f1 >= 45) reasons.push(`ยอดเบิกสูงกว่าค่าเฉลี่ยหมวดค่าใช้จ่าย (${amount} บาท)`);
  if (f2 >= 35) {
    reasons.push(
      hasBk111
        ? `มีเอกสารแนบเพียง ${docCount} หมวด`
        : `มีเอกสารแนบเพียง ${docCount} หมวด และยังไม่มีใบสำคัญรับเงิน บก.111`
    );
  }
  if (f3 >= 60) reasons.push('พบประวัติยอดเบิกซ้ำหรือความถี่การเบิกสูง');
  if (f4 >= 40) reasons.push('ไม่มีเลขที่คำสั่งอ้างอิงหรือเดินทางในวันหยุด');
  if (f5 >= 50) reasons.push('มีประวัติคำขอถูกตีกลับในระบบ');

  const summary =
    reasons.length > 0
      ? reasons.join(' | ')
      : 'ผ่านเกณฑ์ AI ทุกปัจจัย (เอกสารครบถ้วนและยอดเบิกอยู่ในเกณฑ์ปกติ)';

  return {
    score,
    level,
    hitlRoute,
    status,
    summary,
    factors: {
      amountAnomaly: f1,
      docCompleteness: f2,
      duplicatePattern: f3,
      scheduleReference: f4,
      claimantTrust: f5,
    },
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    try {
      if (path === '/api/health' && method === 'GET') {
        const m = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM members').first();
        const c = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM expense_claims').first();
        const policy = await getPolicy(env.DB);
        return jsonResponse({ ok: true, members: m.cnt, claims: c.cnt, policy });
      }

      if (path === '/api/auth/register' && method === 'POST') {
        const body = await request.json();
        const firstName = String(body.firstName || '').trim();
        const lastName = String(body.lastName || '').trim();
        const email = String(body.email || '').trim().toLowerCase();
        const phone = String(body.phone || '').trim();
        const password = String(body.password || '');

        if (!firstName || !lastName || !email || !phone || !password) {
          return jsonResponse({ error: 'กรุณากรอกข้อมูลให้ครบทุกช่อง' }, 400);
        }

        const existing = await env.DB.prepare('SELECT member_id, is_verified FROM members WHERE email = ?')
          .bind(email)
          .first();
        if (existing && existing.is_verified === 1) {
          return jsonResponse({ error: 'อีเมลนี้เป็นสมาชิกในระบบแล้ว' }, 409);
        }
        if (existing) {
          await env.DB.prepare('DELETE FROM members WHERE member_id = ?').bind(existing.member_id).run();
        }

        const hash = await sha256(password);
        const ins = await env.DB.prepare(
          'INSERT INTO members (first_name, last_name, email, phone_number, password_hash, is_verified, role) VALUES (?, ?, ?, ?, ?, 0, ?)'
        )
          .bind(firstName, lastName, email, phone, hash, 'STAFF')
          .run();

        const memberId = ins.meta.last_row_id;
        const otpCode = randomOtp();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        await env.DB.prepare(
          'INSERT INTO otp_verifications (member_id, phone_number, otp_code, expires_at, is_used) VALUES (?, ?, ?, ?, 0)'
        )
          .bind(memberId, phone, otpCode, expiresAt)
          .run();

        return jsonResponse({ memberId, phone, otpSimCode: otpCode }, 201);
      }

      if (path === '/api/auth/resend-otp' && method === 'POST') {
        const { memberId } = await request.json();
        const member = await env.DB.prepare('SELECT phone_number FROM members WHERE member_id = ?')
          .bind(memberId)
          .first();
        if (!member) return jsonResponse({ error: 'ไม่พบข้อมูลสมาชิก' }, 404);

        const otpCode = randomOtp();
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        await env.DB.prepare(
          'INSERT INTO otp_verifications (member_id, phone_number, otp_code, expires_at, is_used) VALUES (?, ?, ?, ?, 0)'
        )
          .bind(memberId, member.phone_number, otpCode, expiresAt)
          .run();

        return jsonResponse({ otpSimCode: otpCode, phone: member.phone_number });
      }

      if (path === '/api/auth/verify-otp' && method === 'POST') {
        const { memberId, code } = await request.json();
        const otp = await env.DB.prepare(
          'SELECT otp_id, otp_code FROM otp_verifications WHERE member_id = ? AND is_used = 0 ORDER BY otp_id DESC LIMIT 1'
        )
          .bind(memberId)
          .first();

        if (!otp || otp.otp_code !== String(code || '').trim()) {
          return jsonResponse({ error: 'รหัส OTP ไม่ตรงกัน กรุณาลองใหม่อีกครั้ง' }, 400);
        }

        await env.DB.batch([
          env.DB.prepare('UPDATE otp_verifications SET is_used = 1 WHERE otp_id = ?').bind(otp.otp_id),
          env.DB.prepare('UPDATE members SET is_verified = 1 WHERE member_id = ?').bind(memberId),
        ]);
        return jsonResponse({ ok: true });
      }

      if (path === '/api/auth/login' && method === 'POST') {
        const body = await request.json();
        const email = String(body.email || '').trim().toLowerCase();
        const password = String(body.password || '');

        const member = await env.DB.prepare('SELECT * FROM members WHERE email = ?').bind(email).first();
        if (!member) {
          return jsonResponse({ error: 'ไม่พบบัญชีสมาชิกนี้ กรุณากด "สมัครสมาชิกใหม่" ก่อนเข้าใช้งาน' }, 404);
        }
        if (member.is_verified !== 1) {
          return jsonResponse({ error: 'บัญชีนี้ยังไม่ได้ยืนยันตัวตนด้วย OTP' }, 403);
        }
        if (member.password_hash !== (await sha256(password))) {
          return jsonResponse({ error: 'รหัสผ่านไม่ถูกต้อง' }, 401);
        }

        return jsonResponse({
          memberId: member.member_id,
          firstName: member.first_name,
          lastName: member.last_name,
          email: member.email,
          role: member.role,
        });
      }

      if (path === '/api/policy' && method === 'GET') {
        return jsonResponse(await getPolicy(env.DB));
      }

      if (path === '/api/policy' && method === 'PUT') {
        const { lowMax, highMin } = await request.json();
        if (lowMax < 5 || highMin <= lowMax || highMin > 95) {
          return jsonResponse({ error: 'เกณฑ์คะแนนไม่ถูกต้อง (lowMax < highMin)' }, 400);
        }
        await env.DB.prepare('UPDATE policy_settings SET low_max = ?, high_min = ? WHERE id = 1')
          .bind(lowMax, highMin)
          .run();

        const { results: waiting } = await env.DB.prepare(
          "SELECT claim_id, ai_risk_score FROM expense_claims WHERE status = 'WAITING_HUMAN'"
        ).all();

        const stmts = [];
        for (const c of waiting) {
          const s = Number(c.ai_risk_score);
          if (s >= highMin) {
            stmts.push(
              env.DB.prepare("UPDATE expense_claims SET ai_risk_level = 'HIGH', hitl_route = 'HITL_L2_DIRECTOR' WHERE claim_id = ?").bind(c.claim_id)
            );
          } else if (s > lowMax) {
            stmts.push(
              env.DB.prepare("UPDATE expense_claims SET ai_risk_level = 'MEDIUM', hitl_route = 'HITL_L1_FINANCE' WHERE claim_id = ?").bind(c.claim_id)
            );
          } else {
            stmts.push(
              env.DB.prepare("UPDATE expense_claims SET ai_risk_level = 'LOW', hitl_route = 'AI_AUTO_APPROVE', status = 'APPROVED', reviewed_at = datetime('now') WHERE claim_id = ?").bind(c.claim_id)
            );
          }
        }
        if (stmts.length) await env.DB.batch(stmts);
        return jsonResponse({ ok: true, policy: { lowMax, highMin }, reevaluated: waiting.length });
      }

      if (path === '/api/claims' && method === 'GET') {
        const memberId = url.searchParams.get('memberId');
        const query = memberId
          ? env.DB.prepare(
              'SELECT c.*, m.first_name, m.last_name FROM expense_claims c LEFT JOIN members m ON c.member_id = m.member_id WHERE c.member_id = ? ORDER BY c.claim_id DESC'
            ).bind(memberId)
          : env.DB.prepare(
              'SELECT c.*, m.first_name, m.last_name FROM expense_claims c LEFT JOIN members m ON c.member_id = m.member_id ORDER BY c.claim_id DESC'
            );

        const { results: claimsRows } = await query.all();
        const { results: docsRows } = await env.DB.prepare(
          'SELECT document_id, claim_id, doc_category, label, original_file_name, file_size_bytes, mime_type, uploaded_at FROM expense_documents'
        ).all();
        const { results: logsRows } = await env.DB.prepare('SELECT * FROM audit_logs ORDER BY log_id ASC').all();

        const claims = claimsRows.map((c) => ({
          claimId: c.claim_id,
          memberId: c.member_id,
          memberName: c.first_name ? `${c.first_name} ${c.last_name}` : 'ไม่ระบุ',
          title: c.claim_title,
          amount: Number(c.total_amount),
          refOrder: c.ref_order,
          travelDate: c.travel_date,
          status: c.status,
          aiRiskLevel: c.ai_risk_level,
          aiRiskScore: Number(c.ai_risk_score),
          hitlRoute: c.hitl_route,
          aiSummary: c.ai_summary,
          aiFactors: c.ai_factors_json ? JSON.parse(c.ai_factors_json) : {},
          submittedAt: c.submitted_at,
          reviewedAt: c.reviewed_at,
          docs: docsRows.filter((d) => d.claim_id === c.claim_id),
          auditLogs: logsRows.filter((l) => l.claim_id === c.claim_id),
        }));

        return jsonResponse({ claims, policy: await getPolicy(env.DB) });
      }

      if (path === '/api/claims' && method === 'POST') {
        const body = await request.json();
        const memberId = Number(body.memberId);
        const title = String(body.title || '').trim();
        const amount = Number(body.amount);
        const refOrder = String(body.refOrder || '').trim();
        const travelDate = String(body.travelDate || '').trim();
        const docs = Array.isArray(body.docs) ? body.docs : [];

        if (!memberId || !title || !amount || amount <= 0 || docs.length === 0) {
          return jsonResponse({ error: 'ข้อมูลไม่ครบถ้วน กรุณาระบุหัวข้อ ยอดเงิน และแนบไฟล์ PDF อย่างน้อย 1 รายการ' }, 400);
        }

        const xai = await evaluateXaiRisk(env.DB, memberId, amount, docs, refOrder, travelDate);
        const nowIso = new Date().toISOString();
        const ins = await env.DB.prepare(
          'INSERT INTO expense_claims (member_id, claim_title, total_amount, ref_order, travel_date, status, ai_risk_level, ai_risk_score, hitl_route, ai_summary, ai_factors_json, submitted_at, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
        )
          .bind(
            memberId,
            title,
            amount,
            refOrder,
            travelDate,
            xai.status,
            xai.level,
            xai.score,
            xai.hitlRoute,
            xai.summary,
            JSON.stringify(xai.factors),
            nowIso,
            xai.status === 'APPROVED' ? nowIso : null
          )
          .run();

        const claimId = ins.meta.last_row_id;
        const stmts = [];
        for (const d of docs) {
          stmts.push(
            env.DB.prepare(
              'INSERT INTO expense_documents (claim_id, member_id, doc_category, label, original_file_name, file_size_bytes, mime_type, file_base64, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
            ).bind(claimId, memberId, d.category, d.label, d.fileName, d.fileSize || 0, 'application/pdf', d.base64 || '', nowIso)
          );
        }

        const levelTh =
          xai.level === 'HIGH' ? 'ความเสี่ยงสูง' : xai.level === 'MEDIUM' ? 'ความเสี่ยงปานกลาง' : 'ความเสี่ยงต่ำ';
        stmts.push(
          env.DB.prepare(
            'INSERT INTO audit_logs (claim_id, actor_type, actor_id, action, comment, created_at) VALUES (?, ?, NULL, ?, ?, ?)'
          ).bind(claimId, 'AI', `AI_SCORED_${xai.hitlRoute}`, `คะแนนความเสี่ยง ${xai.score} (${levelTh}): ${xai.summary}`, nowIso)
        );
        await env.DB.batch(stmts);

        console.log(JSON.stringify({ event: 'claim_created', claimId, score: xai.score, hitlRoute: xai.hitlRoute }));
        return jsonResponse({ ok: true, claimId, xai }, 201);
      }

      const reviewMatch = path.match(/^\/api\/claims\/(\d+)\/review$/);
      if (reviewMatch && method === 'POST') {
        const claimId = Number(reviewMatch[1]);
        const body = await request.json();
        const newStatus = String(body.status || '');
        const comment = String(body.comment || '').trim();
        const reviewerId = Number(body.reviewerId || 1);

        if (newStatus !== 'APPROVED' && newStatus !== 'REJECTED') {
          return jsonResponse({ error: 'สถานะไม่ถูกต้อง' }, 400);
        }

        const nowIso = new Date().toISOString();
        const finalComment =
          comment || (newStatus === 'APPROVED' ? 'อนุมัติโดยผู้ตรวจสอบ' : 'ตีกลับเพื่อแก้ไขเอกสาร');

        await env.DB.batch([
          env.DB.prepare('UPDATE expense_claims SET status = ?, reviewed_by = ?, reviewed_at = ? WHERE claim_id = ?').bind(
            newStatus,
            reviewerId,
            nowIso,
            claimId
          ),
          env.DB.prepare(
            'INSERT INTO audit_logs (claim_id, actor_type, actor_id, action, comment, created_at) VALUES (?, ?, ?, ?, ?, ?)'
          ).bind(claimId, 'HUMAN', reviewerId, `HUMAN_${newStatus}`, finalComment, nowIso),
        ]);

        return jsonResponse({ ok: true });
      }

      const docMatch = path.match(/^\/api\/documents\/(\d+)$/);
      if (docMatch && method === 'GET') {
        const docId = Number(docMatch[1]);
        const doc = await env.DB.prepare(
          'SELECT original_file_name, file_base64 FROM expense_documents WHERE document_id = ?'
        )
          .bind(docId)
          .first();
        if (!doc || !doc.file_base64) return jsonResponse({ error: 'Document not found' }, 404);

        const bin = atob(doc.file_base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return new Response(bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/pdf',
            'Content-Disposition': `inline; filename="${doc.original_file_name}"`,
          },
        });
      }

      if (path === '/api/claims/export' && method === 'GET') {
        const { results } = await env.DB.prepare(
          'SELECT c.*, m.first_name, m.last_name FROM expense_claims c LEFT JOIN members m ON c.member_id = m.member_id ORDER BY c.claim_id DESC'
        ).all();
        const lines = ['ClaimID,Title,Member,Amount,RiskLevel,RiskScore,HITLRoute,Status,SubmittedAt,AISummary'];
        for (const c of results) {
          const mName = c.first_name ? `${c.first_name} ${c.last_name}` : '-';
          const t = String(c.claim_title || '').replace(/"/g, '""');
          const s = String(c.ai_summary || '').replace(/"/g, '""');
          lines.push(
            `${c.claim_id},"${t}","${mName}",${c.total_amount},${c.ai_risk_level},${c.ai_risk_score},${c.hitl_route},${c.status},${c.submitted_at},"${s}"`
          );
        }
        return new Response('\uFEFF' + lines.join('\n'), {
          status: 200,
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="vocational-expense-audit.csv"',
          },
        });
      }

      return env.ASSETS.fetch(request);
    } catch (err) {
      console.error(JSON.stringify({ event: 'worker_error', message: err.message }));
      return jsonResponse({ error: err.message || 'Internal Server Error' }, 500);
    }
  },
};
