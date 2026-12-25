// Session stored in localStorage; all members, OTPs, claims, PDFs, and audit logs live in the backend DB.
const SESSION_KEY = 'vea_current_user';

let pendingOtpMemberId = null;
let currentFilter = 'ALL';

const $ = (id) => document.getElementById(id);

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function getCurrentUser() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach((el) => el.classList.remove('active'));
  $(screenId).classList.add('active');
}

function showError(elId, msg) {
  const el = $(elId);
  if (!msg) {
    el.classList.add('hidden');
    el.textContent = '';
    return;
  }
  el.textContent = msg;
  el.classList.remove('hidden');
}

function updateTopbarUser() {
  const user = getCurrentUser();
  const badge = $('userBadge');
  if (user) {
    badge.textContent = `${user.firstName} ${user.lastName}`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx !== -1 ? result.slice(idx + 1) : result);
    };
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์ PDF ได้'));
    reader.readAsDataURL(file);
  });
}

// Navigation
$('btnGoLogin').addEventListener('click', () => {
  showError('loginError', '');
  showScreen('screen-login');
});

$('btnGoRegister').addEventListener('click', () => {
  showError('regError', '');
  showScreen('screen-register');
});

document.querySelectorAll('[data-nav]').forEach((btn) => {
  btn.addEventListener('click', () => showScreen(btn.dataset.nav));
});

// 1. Login
$('formLogin').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('loginEmail').value.trim().toLowerCase();
  const password = $('loginPassword').value;

  if (!email || !password) {
    return showError('loginError', 'กรุณากรอกอีเมลและรหัสผ่าน');
  }

  try {
    const user = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    localStorage.setItem(SESSION_KEY, JSON.stringify(user));
    updateTopbarUser();
    $('formLogin').reset();
    showError('loginError', '');
    await renderMyClaims();
    showScreen('screen-expense');
  } catch (err) {
    showError('loginError', err.message);
  }
});

// 2. Register + OTP
$('formRegister').addEventListener('submit', async (e) => {
  e.preventDefault();
  const firstName = $('regFirstName').value.trim();
  const lastName = $('regLastName').value.trim();
  const email = $('regEmail').value.trim().toLowerCase();
  const phone = $('regPhone').value.trim();
  const password = $('regPassword').value;
  const passwordConfirm = $('regPasswordConfirm').value;

  if (!firstName || !lastName || !email || !phone || !password || !passwordConfirm) {
    return showError('regError', 'กรุณากรอกข้อมูลให้ครบทุกช่อง');
  }
  if (!/^\d{9,10}$/.test(phone)) {
    return showError('regError', 'กรุณากรอกหมายเลขโทรศัพท์ให้ถูกต้อง (9-10 หลัก)');
  }
  if (password !== passwordConfirm) {
    return showError('regError', 'รหัสผ่านทั้ง 2 ครั้งไม่ตรงกัน กรุณาตรวจสอบอีกครั้ง');
  }

  try {
    const res = await apiFetch('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ firstName, lastName, email, phone, password }),
    });
    pendingOtpMemberId = res.memberId;
    $('otpPhoneDisplay').textContent = res.phone;
    $('otpSimCode').textContent = res.otpSimCode;
    $('otpInput').value = '';
    $('formRegister').reset();
    showError('regError', '');
    showError('otpError', '');
    showScreen('screen-otp');
  } catch (err) {
    showError('regError', err.message);
  }
});

// 2b. Verify OTP
$('formOtp').addEventListener('submit', async (e) => {
  e.preventDefault();
  const code = $('otpInput').value.trim();
  if (!pendingOtpMemberId) return;

  try {
    await apiFetch('/api/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ memberId: pendingOtpMemberId, code }),
    });
    pendingOtpMemberId = null;
    showError('otpError', '');
    alert('ยืนยันตัวตนสำเร็จ! กรุณาเข้าสู่ระบบด้วยอีเมลและรหัสผ่านของท่าน');
    showScreen('screen-login');
  } catch (err) {
    showError('otpError', err.message);
  }
});

$('btnResendOtp').addEventListener('click', async () => {
  if (!pendingOtpMemberId) return;
  try {
    const res = await apiFetch('/api/auth/resend-otp', {
      method: 'POST',
      body: JSON.stringify({ memberId: pendingOtpMemberId }),
    });
    $('otpSimCode').textContent = res.otpSimCode;
    $('otpInput').value = '';
    showError('otpError', '');
  } catch (err) {
    showError('otpError', err.message);
  }
});

// 3. Expense Upload & Validation (PDF only)
const fileInputs = [
  { id: 'fileBk111', category: 'BK111_TRANSPORT', label: 'ใบสำคัญรับเงินค่าพาหนะ (บก.111)' },
  { id: 'fileAccommodation', category: 'ACCOMMODATION', label: 'ใบเสร็จ/ใบสำคัญค่าที่พัก' },
  { id: 'fileRegistration', category: 'REGISTRATION', label: 'ใบสำคัญ/ใบเสร็จค่าลงทะเบียน' },
  { id: 'fileOther', category: 'OTHER', label: 'ใบสำคัญอื่นๆ' },
];

fileInputs.forEach(({ id }) => {
  $(id).addEventListener('change', (e) => {
    const file = e.target.files[0];
    const metaEl = $(`meta-${id}`);
    if (!file) {
      metaEl.textContent = 'ยังไม่ได้เลือกไฟล์';
      return;
    }
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      metaEl.textContent = '❌ อนุญาตเฉพาะไฟล์ .pdf เท่านั้น';
      e.target.value = '';
      return;
    }
    metaEl.textContent = `✅ ${file.name} (${(file.size / 1024).toFixed(1)} KB)`;
  });
});

$('formExpense').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = getCurrentUser();
  if (!user) return showScreen('screen-login');

  const title = $('claimTitle').value.trim();
  const amount = parseFloat($('claimAmount').value);
  const refOrder = $('claimRefOrder').value.trim();
  const travelDate = $('claimTravelDate').value;

  if (!title || isNaN(amount) || amount <= 0) {
    return showError('expenseError', 'กรุณากรอกหัวข้อการเบิกและยอดเงินให้ถูกต้อง');
  }

  const uploadedDocs = [];
  try {
    for (const { id, category, label } of fileInputs) {
      const file = $(id).files[0];
      if (file) {
        const base64 = await readFileAsBase64(file);
        uploadedDocs.push({
          category,
          label,
          fileName: file.name,
          fileSize: file.size,
          base64,
        });
      }
    }

    if (uploadedDocs.length === 0) {
      return showError('expenseError', 'กรุณาอัปโหลดไฟล์ PDF อย่างน้อย 1 รายการ');
    }

    await apiFetch('/api/claims', {
      method: 'POST',
      body: JSON.stringify({
        memberId: user.memberId,
        title,
        amount,
        refOrder,
        travelDate,
        docs: uploadedDocs,
      }),
    });

    $('formExpense').reset();
    fileInputs.forEach(({ id }) => {
      $(`meta-${id}`).textContent = 'ยังไม่ได้เลือกไฟล์';
    });
    showError('expenseError', '');
    await renderMyClaims();
    showScreen('screen-confirm');
  } catch (err) {
    showError('expenseError', err.message);
  }
});

// 4. Confirmation OK -> back to Landing screen
$('btnConfirmOk').addEventListener('click', () => {
  showScreen('screen-landing');
});

$('btnLogout').addEventListener('click', () => {
  localStorage.removeItem(SESSION_KEY);
  updateTopbarUser();
  showScreen('screen-landing');
});

function formatRouteLabel(route) {
  if (route === 'AI_AUTO_APPROVE') return 'AI อนุมัติอัตโนมัติ';
  if (route === 'HITL_L2_DIRECTOR') return 'HITL L2: ผู้อำนวยการ';
  return 'HITL L1: การเงิน';
}

function formatStatusLabel(status) {
  if (status === 'APPROVED') return 'อนุมัติแล้ว';
  if (status === 'REJECTED') return 'ตีกลับแก้ไข';
  return 'รอการตรวจสอบ';
}

function formatActorLabel(actorType) {
  return actorType === 'AI' ? 'ระบบ AI' : 'ผู้ตรวจสอบ';
}

function formatAuditAction(action) {
  const map = {
    AI_SCORED_AI_AUTO_APPROVE: 'ประเมินความเสี่ยง (อนุมัติอัตโนมัติ)',
    AI_SCORED_HITL_L1_FINANCE: 'ประเมินความเสี่ยง (ส่งเจ้าหน้าที่การเงินตรวจ L1)',
    AI_SCORED_HITL_L2_DIRECTOR: 'ประเมินความเสี่ยง (ส่งผู้อำนวยการตรวจ L2)',
    HUMAN_APPROVED: 'อนุมัติคำขอ',
    HUMAN_REJECTED: 'ตีกลับเพื่อแก้ไข',
  };
  return map[action] || action;
}

function formatThaiDate(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString('th-TH');
  } catch {
    return iso;
  }
}

async function renderMyClaims() {
  const user = getCurrentUser();
  const container = $('myClaimsList');
  if (!user || !container) return;

  try {
    const { claims } = await apiFetch(`/api/claims?memberId=${encodeURIComponent(user.memberId)}`);
    if (!claims || claims.length === 0) {
      container.innerHTML = '<p class="hint">ยังไม่มีประวัติการยื่นเบิกค่าใช้จ่าย</p>';
      return;
    }
    container.innerHTML = claims
      .map((c) => {
        const riskClass =
          c.aiRiskLevel === 'HIGH' ? 'badge-high' : c.aiRiskLevel === 'MEDIUM' ? 'badge-med' : 'badge-low';
        return `
          <div class="claim-card">
            <div class="claim-top">
              <strong>${escapeHtml(c.title)}</strong>
              <div>
                <span class="badge ${riskClass}">AI: ${c.aiRiskScore} คะแนน (${formatRouteLabel(c.hitlRoute)})</span>
                <span class="badge badge-status">${formatStatusLabel(c.status)}</span>
              </div>
            </div>
            <div class="claim-meta">
              ยอดเงิน: ${Number(c.amount).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท | ยื่นเมื่อ: ${formatThaiDate(c.submittedAt)}
            </div>
            <div><strong>ผลวิเคราะห์ AI:</strong> ${escapeHtml(c.aiSummary)}</div>
          </div>
        `;
      })
      .join('');
  } catch {
    container.innerHTML = '<p class="hint">ไม่สามารถโหลดประวัติคำขอได้</p>';
  }
}

// 5. Admin / AI + Human Oversight Dashboard
async function renderAdminClaims() {
  const container = $('adminClaimsList');
  const kpiEl = $('adminKpis');

  try {
    const { claims, policy } = await apiFetch('/api/claims');
    if (policy) {
      $('policyLowMax').value = policy.lowMax;
      $('policyHighMin').value = policy.highMin;
    }

    const totalClaims = claims.length;
    const autoApproved = claims.filter((c) => c.hitlRoute === 'AI_AUTO_APPROVE').length;
    const waitingHuman = claims.filter((c) => c.status === 'WAITING_HUMAN').length;
    const totalAmount = claims.reduce((sum, c) => sum + Number(c.amount || 0), 0);

    kpiEl.innerHTML = `
      <div class="kpi-card"><div class="kpi-label">คำขอทั้งหมด</div><div class="kpi-value">${totalClaims}</div></div>
      <div class="kpi-card"><div class="kpi-label">AI อนุมัติอัตโนมัติ</div><div class="kpi-value">${autoApproved}</div></div>
      <div class="kpi-card"><div class="kpi-label">รอคนตรวจ (HITL)</div><div class="kpi-value">${waitingHuman}</div></div>
      <div class="kpi-card"><div class="kpi-label">ยอดขอเบิกรวม (บาท)</div><div class="kpi-value">${totalAmount.toLocaleString('th-TH', { maximumFractionDigits: 0 })}</div></div>
    `;

    const filtered = claims.filter((c) => {
      if (currentFilter === 'ALL') return true;
      if (currentFilter === 'APPROVED' || currentFilter === 'REJECTED') return c.status === currentFilter;
      return c.status === 'WAITING_HUMAN' && c.hitlRoute === currentFilter;
    });

    if (filtered.length === 0) {
      container.innerHTML = '<p class="hint">ไม่พบรายการคำขอในหมวดที่เลือก</p>';
      return;
    }

    container.innerHTML = filtered
      .map((c) => {
        const riskClass =
          c.aiRiskLevel === 'HIGH' ? 'badge-high' : c.aiRiskLevel === 'MEDIUM' ? 'badge-med' : 'badge-low';
        const riskText =
          c.aiRiskLevel === 'HIGH' ? 'ความเสี่ยงสูง' : c.aiRiskLevel === 'MEDIUM' ? 'ความเสี่ยงปานกลาง' : 'ความเสี่ยงต่ำ';
        const f = c.aiFactors || {};

        const factorsHtml = `
          <div class="xai-factors">
            <div class="xai-row"><span>1. ยอดเงินเทียบเกณฑ์ (30%)</span><div class="xai-bar-bg"><div class="xai-bar-fill" style="width:${f.amountAnomaly || 0}%"></div></div><span>${f.amountAnomaly ?? 0}</span></div>
            <div class="xai-row"><span>2. ความสมบูรณ์เอกสาร (25%)</span><div class="xai-bar-bg"><div class="xai-bar-fill" style="width:${f.docCompleteness || 0}%"></div></div><span>${f.docCompleteness ?? 0}</span></div>
            <div class="xai-row"><span>3. ความถี่/เบิกซ้ำ (20%)</span><div class="xai-bar-bg"><div class="xai-bar-fill" style="width:${f.duplicatePattern || 0}%"></div></div><span>${f.duplicatePattern ?? 0}</span></div>
            <div class="xai-row"><span>4. วันทำการ/เลขคำสั่ง (15%)</span><div class="xai-bar-bg"><div class="xai-bar-fill" style="width:${f.scheduleReference || 0}%"></div></div><span>${f.scheduleReference ?? 0}</span></div>
            <div class="xai-row"><span>5. ประวัติผู้เบิก (10%)</span><div class="xai-bar-bg"><div class="xai-bar-fill" style="width:${f.claimantTrust || 0}%"></div></div><span>${f.claimantTrust ?? 0}</span></div>
          </div>
        `;

        const docsHtml = (c.docs || [])
          .map(
            (d) =>
              `<li>${escapeHtml(d.label || d.doc_category)}: <a class="doc-link" href="/api/documents/${d.document_id}" target="_blank" rel="noopener">${escapeHtml(d.original_file_name)}</a></li>`
          )
          .join('');

        const logsHtml = (c.auditLogs || [])
          .map(
            (l) =>
              `<li><strong>[${formatActorLabel(l.actor_type)}]</strong> ${escapeHtml(formatAuditAction(l.action))} — ${escapeHtml(l.comment)} (${formatThaiDate(l.created_at)})</li>`
          )
          .join('');

        return `
          <div class="claim-card">
            <div class="claim-top">
              <strong>#${c.claimId} ${escapeHtml(c.title)}</strong>
              <div>
                <span class="badge ${riskClass}">AI: ${riskText} (${c.aiRiskScore} คะแนน)</span>
                <span class="badge badge-status">${formatRouteLabel(c.hitlRoute)}</span>
                <span class="badge badge-status">${formatStatusLabel(c.status)}</span>
              </div>
            </div>
            <div class="claim-meta">
              ผู้เบิก: ${escapeHtml(c.memberName)} | ยอดเงิน: ${Number(c.amount).toLocaleString('th-TH', { minimumFractionDigits: 2 })} บาท
              ${c.refOrder ? ` | คำสั่งอ้างอิง: ${escapeHtml(c.refOrder)}` : ''}
              ${c.travelDate ? ` | วันที่: ${escapeHtml(c.travelDate)}` : ''}
              | ยื่นเมื่อ: ${formatThaiDate(c.submittedAt)}
            </div>
            <div><strong>ผลวิเคราะห์ AI:</strong> ${escapeHtml(c.aiSummary)}</div>
            ${factorsHtml}
            <ul class="claim-docs">${docsHtml}</ul>
            ${
              c.status === 'WAITING_HUMAN'
                ? `<div class="review-box">
                    <input id="comment-${c.claimId}" class="review-comment-input" type="text" placeholder="ความเห็นผู้ตรวจสอบ (ถ้ามี)" />
                    <button class="btn btn-primary btn-sm" onclick="updateClaimStatus(${c.claimId}, 'APPROVED')">อนุมัติ (Human)</button>
                    <button class="btn btn-outline btn-sm" onclick="updateClaimStatus(${c.claimId}, 'REJECTED')">ตีกลับแก้ไข</button>
                  </div>`
                : ''
            }
            ${logsHtml ? `<div class="audit-trail"><strong>Audit Trail:</strong><ul>${logsHtml}</ul></div>` : ''}
          </div>
        `;
      })
      .join('');
  } catch (err) {
    container.innerHTML = `<p class="alert alert-error">${escapeHtml(err.message)}</p>`;
  }
}

window.updateClaimStatus = async function (claimId, newStatus) {
  const commentEl = $(`comment-${claimId}`);
  const comment = commentEl ? commentEl.value.trim() : '';
  const user = getCurrentUser();
  try {
    await apiFetch(`/api/claims/${claimId}/review`, {
      method: 'POST',
      body: JSON.stringify({
        status: newStatus,
        comment,
        reviewerId: user ? user.memberId : 1,
      }),
    });
    await renderAdminClaims();
  } catch (err) {
    alert(err.message);
  }
};

document.querySelectorAll('.filter-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentFilter = btn.dataset.filter;
    document.querySelectorAll('.filter-btn').forEach((b) => {
      b.classList.toggle('btn-primary', b === btn);
      b.classList.toggle('btn-outline', b !== btn);
    });
    renderAdminClaims();
  });
});

$('btnSavePolicy').addEventListener('click', async () => {
  const lowMax = parseInt($('policyLowMax').value, 10);
  const highMin = parseInt($('policyHighMin').value, 10);
  try {
    const res = await apiFetch('/api/policy', {
      method: 'PUT',
      body: JSON.stringify({ lowMax, highMin }),
    });
    $('policyStatus').textContent = `✅ บันทึกเกณฑ์แล้ว (ประเมินใหม่ ${res.reevaluated} รายการ)`;
    await renderAdminClaims();
  } catch (err) {
    $('policyStatus').textContent = `❌ ${err.message}`;
  }
});

$('btnExportCsv').addEventListener('click', () => {
  window.location.href = '/api/claims/export';
});

$('btnAdminView').addEventListener('click', async () => {
  await renderAdminClaims();
  $('btnAdminView').classList.add('hidden');
  $('btnBackToSystem').classList.remove('hidden');
  showScreen('screen-admin');
});

$('btnBackToSystem').addEventListener('click', async () => {
  $('btnBackToSystem').classList.add('hidden');
  $('btnAdminView').classList.remove('hidden');
  const user = getCurrentUser();
  if (user) await renderMyClaims();
  showScreen(user ? 'screen-expense' : 'screen-landing');
});

updateTopbarUser();
