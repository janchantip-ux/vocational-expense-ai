// ============================================================================
// ระบบประเมินอัตโนมัติสำหรับตรวจสอบและอนุมัติค่าใช้จ่ายพนักงานด้วย AI + HITL
// กรณีศึกษา: วิทยาลัยอาชีวศึกษา
// ============================================================================

const STORAGE_KEY = 'vocational_ai_expense_v1';

const CATEGORY_META = {
  workshop: { label: 'ค่าวัสดุฝึกปฏิบัติการ / ห้องแล็บ', baseline: 3500, maxNormal: 6000 },
  travel: { label: 'ค่าเดินทางนิเทศนักศึกษาฝึกงาน (ทวิภาคี)', baseline: 2000, maxNormal: 3800 },
  lecturer: { label: 'ค่าตอบแทนวิทยากรพิเศษ / อบรม', baseline: 4000, maxNormal: 6500 },
  maintenance: { label: 'ค่าซ่อมบำรุงครุภัณฑ์การศึกษา', baseline: 4500, maxNormal: 8000 },
  competition: { label: 'ค่าจัดกิจกรรม / แข่งขันทักษะวิชาชีพ', baseline: 6000, maxNormal: 10000 },
  office: { label: 'ค่าวัสดุสำนักงาน / สื่อการสอน', baseline: 1500, maxNormal: 3000 }
};

const RECEIPT_META = {
  tax_invoice: { label: 'ใบกำกับภาษีเต็มรูป (Tax ID 13 หลัก)', risk: 5 },
  official_receipt: { label: 'ใบเสร็จรับเงินราชการ / ใบสำคัญรับเงิน', risk: 12 },
  cash_bill: { label: 'บิลเงินสดทั่วไป (ไม่มี Tax ID)', risk: 55 },
  handwritten_no_stamp: { label: 'เอกสารเขียนมือไม่สมบูรณ์ / ขาดลายเซ็น', risk: 88 }
};

const DEFAULT_POLICY = {
  lowMax: 30,
  highMin: 66,
  weights: {
    amount: 30,
    document: 25,
    duplicate: 20,
    alignment: 15,
    trust: 10
  }
};

// Seed Data for Vocational College
function getInitialExpenses() {
  return [
    {
      id: 'EXP-2569-001',
      empName: 'อ.กิตติพงษ์ วัฒนากูล',
      dept: 'ช่างยนต์และเครื่องกล',
      category: 'workshop',
      amount: 2850,
      date: '2026-12-16',
      vendor: 'บจก. สยามอะไหล่ยนต์',
      receiptType: 'tax_invoice',
      orderRef: 'อว 0614/2569-041',
      desc: 'จัดซื้อหัวเทียน น้ำมันเครื่อง และไส้กรอง สำหรับฝึกปฏิบัติงานเครื่องยนต์เล็ก',
      status: 'auto_approved',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-16T09:15:00'
    },
    {
      id: 'EXP-2569-002',
      empName: 'อ.สุภาวดี ศรีสวัสดิ์',
      dept: 'คหกรรมและอาหาร',
      category: 'workshop',
      amount: 5400,
      date: '2026-12-19', // Saturday
      vendor: 'ร้านเจ๊พร วัตถุดิบเบเกอรี่',
      receiptType: 'cash_bill',
      orderRef: '',
      desc: 'ซื้อวัตถุดิบทำขนมไทยและเบเกอรี่เพื่อเตรียมสอบมาตรฐานวิชาชีพวันเสาร์',
      status: 'pending_hitl_l1',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-19T14:20:00'
    },
    {
      id: 'EXP-2569-003',
      empName: 'อ.ณัฐพล วงศ์สุวรรณ',
      dept: 'เทคโนโลยีสารสนเทศ',
      category: 'maintenance',
      amount: 14800,
      date: '2026-12-17',
      vendor: 'หจก. ไอทีโปร เซอร์วิส',
      receiptType: 'cash_bill',
      orderRef: '',
      desc: 'ซ่อมเครื่องแม่ข่ายห้องปฏิบัติการเครือข่ายและเปลี่ยนอุปกรณ์สวิตช์เร่งด่วน',
      status: 'pending_hitl_l2',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-17T16:40:00'
    },
    {
      id: 'EXP-2569-004',
      empName: 'อ.ปิยะธิดา มั่นคง',
      dept: 'การบัญชีและพาณิชยกรรม',
      category: 'travel',
      amount: 1850,
      date: '2026-12-15',
      vendor: 'ปั๊ม ปตท. สาขาบางนา / ค่าทางด่วน',
      receiptType: 'tax_invoice',
      orderRef: 'อว 0614/2569-038',
      desc: 'เดินทางนิเทศนักศึกษาระบบทวิภาคี ณ บริษัทคู่สัญญา 3 แห่ง',
      status: 'auto_approved',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-15T11:05:00'
    },
    {
      id: 'EXP-2569-005',
      empName: 'อ.ณัฐพล วงศ์สุวรรณ',
      dept: 'เทคโนโลยีสารสนเทศ',
      category: 'maintenance',
      amount: 14800,
      date: '2026-12-18',
      vendor: 'หจก. ไอทีโปร เซอร์วิส',
      receiptType: 'handwritten_no_stamp',
      orderRef: '',
      desc: 'เบิกค่าซ่อมระบบเครือข่ายห้องคอมพิวเตอร์ 2 (ยอดใกล้เคียงกับรายการก่อนหน้า)',
      status: 'pending_hitl_l2',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-18T10:30:00'
    },
    {
      id: 'EXP-2569-006',
      empName: 'อ.ธนากร แสงจันทร์',
      dept: 'ช่างยนต์และเครื่องกล',
      category: 'competition',
      amount: 7200,
      date: '2026-12-14',
      vendor: 'ศูนย์บริการเครื่องมือช่างอาชีวะ',
      receiptType: 'official_receipt',
      orderRef: 'อว 0614/2569-029',
      desc: 'ค่าวัสดุเตรียมทีมนักศึกษาแข่งขันทักษะวิชาชีพ ระดับภาคตะวันออก',
      status: 'human_approved',
      humanDecision: 'อนุมัติ',
      humanNote: 'ตรวจสอบคำสั่งแต่งตั้งคณะกรรมการแข่งขันทักษะฯ ถูกต้องครบถ้วน',
      createdAt: '2026-12-14T13:00:00'
    },
    {
      id: 'EXP-2569-007',
      empName: 'นางสาววิไลวรรณ ชูศรี',
      dept: 'งานบริหารทั่วไป',
      category: 'office',
      amount: 1290,
      date: '2026-12-17',
      vendor: 'บจก. ออฟฟิศเมท',
      receiptType: 'tax_invoice',
      orderRef: 'อว 0614/2569-045',
      desc: 'จัดซื้อกระดาษ A4 และหมึกพิมพ์สำหรับงานทะเบียนและวัดผล',
      status: 'auto_approved',
      humanDecision: null,
      humanNote: '',
      createdAt: '2026-12-17T09:50:00'
    }
  ];
}

function getInitialTrustScores() {
  return {
    'อ.กิตติพงษ์ วัฒนากูล': 94,
    'อ.สุภาวดี ศรีสวัสดิ์': 85,
    'อ.ณัฐพล วงศ์สุวรรณ': 72,
    'อ.ปิยะธิดา มั่นคง': 96,
    'อ.ธนากร แสงจันทร์': 92,
    'นางสาววิไลวรรณ ชูศรี': 95
  };
}

function getInitialAuditLogs() {
  return [
    {
      timestamp: '2026-12-18 10:30:12',
      expenseId: 'EXP-2569-005',
      actor: 'AI Risk Engine v2.4',
      action: 'ระงับและส่งผู้บริหาร (HITL L2)',
      score: 84,
      note: 'พบยอดเงินสูงกว่าเกณฑ์ปกติ เอกสารไม่สมบูรณ์ และคล้ายการเบิกซ้ำกับ EXP-2569-003'
    },
    {
      timestamp: '2026-12-17 16:40:05',
      expenseId: 'EXP-2569-003',
      actor: 'AI Risk Engine v2.4',
      action: 'ส่งผู้บริหารพิจารณา (HITL L2)',
      score: 69,
      note: 'ยอดเบิกเกินเพดานปกติของหมวดซ่อมบำรุง และใช้บิลเงินสดไม่มีเลขคำสั่งอ้างอิง'
    },
    {
      timestamp: '2026-12-17 09:50:02',
      expenseId: 'EXP-2569-007',
      actor: 'AI Risk Engine v2.4',
      action: 'อนุมัติอัตโนมัติ (Auto-Approved)',
      score: 11,
      note: 'ความเสี่ยงต่ำ เอกสารใบกำกับภาษีครบถ้วน ยอดเงินอยู่ในเกณฑ์ปกติ'
    },
    {
      timestamp: '2026-12-14 15:18:40',
      expenseId: 'EXP-2569-006',
      actor: 'เจ้าหน้าที่การเงิน (HITL L1)',
      action: 'อนุมัติโดยมนุษย์',
      score: 38,
      note: 'ตรวจสอบคำสั่งแต่งตั้งคณะกรรมการแข่งขันทักษะฯ ถูกต้องครบถ้วน'
    }
  ];
}

// Application State
let state = loadState();
let currentView = 'dashboard';
let currentFilter = 'all';
let currentRole = 'auditor';

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch (e) {
    console.warn('Cannot read localStorage', e);
  }
  return {
    expenses: getInitialExpenses(),
    policy: JSON.parse(JSON.stringify(DEFAULT_POLICY)),
    trustScores: getInitialTrustScores(),
    auditLogs: getInitialAuditLogs()
  };
}

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('Cannot save localStorage', e);
  }
}

// ============================================================================
// EXPLAINABLE AI (XAI) RISK SCORING ENGINE
// ============================================================================
function evaluateExpenseWithAI(exp, existingExpenses = state.expenses) {
  const cat = CATEGORY_META[exp.category] || CATEGORY_META.office;
  const rec = RECEIPT_META[exp.receiptType] || RECEIPT_META.cash_bill;
  const w = state.policy.weights;

  // 1. Amount Anomaly (0 - 100)
  let amountRisk = 0;
  let amountReason = '';
  const ratio = exp.amount / cat.baseline;
  if (exp.amount <= cat.baseline) {
    amountRisk = Math.round(ratio * 15);
    amountReason = `ยอด ${formatBaht(exp.amount)} อยู่ในค่าเฉลี่ยปกติของหมวดนี้ (≤ ${formatBaht(cat.baseline)})`;
  } else if (exp.amount <= cat.maxNormal) {
    amountRisk = Math.round(20 + ((exp.amount - cat.baseline) / (cat.maxNormal - cat.baseline)) * 35);
    amountReason = `ยอดสูงกว่าค่าเฉลี่ยเล็กน้อย (${ratio.toFixed(1)}x) แต่ยังไม่เกินเพดาน ${formatBaht(cat.maxNormal)}`;
  } else {
    amountRisk = Math.min(100, Math.round(60 + ((exp.amount - cat.maxNormal) / cat.maxNormal) * 40));
    amountReason = `ยอดเบิกสูงผิดปกติ (${ratio.toFixed(1)}x ของค่าเฉลี่ย) เกินเกณฑ์ปกติ ${formatBaht(cat.maxNormal)}`;
  }

  // 2. Document & OCR Integrity (0 - 100)
  const docRisk = rec.risk;
  const docReason =
    docRisk <= 15
      ? `เอกสารสมบูรณ์: ${rec.label}`
      : `ความเสี่ยงเอกสาร: ${rec.label} ควรตรวจสอบความถูกต้องของร้านค้า`;

  // 3. Duplicate & Frequency Pattern (0 - 100)
  let dupRisk = 5;
  let dupReason = 'ไม่พบประวัติการเบิกซ้ำซ้อนในช่วงเวลาใกล้เคียง';
  const potentialDup = existingExpenses.find((other) => {
    if (other.id === exp.id) return false;
    const sameVendor = other.vendor.trim().toLowerCase() === exp.vendor.trim().toLowerCase();
    const similarAmount = Math.abs(other.amount - exp.amount) <= exp.amount * 0.1;
    const dayDiff = Math.abs(new Date(other.date) - new Date(exp.date)) / (1000 * 60 * 60 * 24);
    return sameVendor && similarAmount && dayDiff <= 3;
  });

  if (potentialDup) {
    dupRisk = 92;
    dupReason = `พบรายการคล้ายกันมากกับ ${potentialDup.id} (ร้านเดียวกัน ยอดใกล้เคียงภายใน 3 วัน)`;
  } else {
    const sameEmpCount = existingExpenses.filter((o) => o.id !== exp.id && o.empName === exp.empName).length;
    if (sameEmpCount >= 2) {
      dupRisk = 35;
      dupReason = `ผู้เบิกมีรายการเบิกต่อเนื่อง ${sameEmpCount + 1} ครั้งในช่วงนี้`;
    }
  }

  // 4. Policy & Budget Alignment (0 - 100)
  let alignRisk = 5;
  const alignIssues = [];
  const d = new Date(exp.date);
  const dayOfWeek = d.getDay(); // 0 = Sun, 6 = Sat
  if (dayOfWeek === 0 || dayOfWeek === 6) {
    alignRisk += 35;
    alignIssues.push('วันที่ใบเสร็จตรงกับวันหยุดเสาร์-อาทิตย์');
  }
  if (!exp.orderRef || !exp.orderRef.trim()) {
    alignRisk += exp.amount > 3000 ? 45 : 20;
    alignIssues.push('ไม่มีเลขที่คำสั่ง/แผนงานอ้างอิง');
  }
  alignRisk = Math.min(100, alignRisk);
  const alignReason =
    alignIssues.length > 0
      ? alignIssues.join(' และ ')
      : 'สอดคล้องกับวันทำการและมีเลขที่คำสั่ง/แผนงานอ้างอิงครบถ้วน';

  // 5. Historical Trust Score (0 - 100 risk = 100 - trust)
  const trustScore = state.trustScores[exp.empName] ?? 85;
  const trustRisk = Math.max(0, Math.min(100, 100 - trustScore));
  const trustReason = `คะแนนความน่าเชื่อถือสะสมของผู้เบิก: ${trustScore}/100`;

  // Weighted Total
  const totalScore = Math.round(
    (amountRisk * w.amount +
      docRisk * w.document +
      dupRisk * w.duplicate +
      alignRisk * w.alignment +
      trustRisk * w.trust) /
      100
  );

  let riskLevel = 'low';
  let riskLabel = 'ความเสี่ยงต่ำ';
  let routing = 'AI อนุมัติอัตโนมัติ (Auto-Approve)';

  if (totalScore >= state.policy.highMin) {
    riskLevel = 'high';
    riskLabel = 'ความเสี่ยงสูง';
    routing = 'ส่งผู้อำนวยการวิทยาลัยพิจารณา (HITL L2)';
  } else if (totalScore > state.policy.lowMax) {
    riskLevel = 'medium';
    riskLabel = 'ความเสี่ยงปานกลาง';
    routing = 'ส่งเจ้าหน้าที่การเงินตรวจสอบ (HITL L1)';
  }

  return {
    score: totalScore,
    riskLevel,
    riskLabel,
    routing,
    factors: [
      { name: 'ความผิดปกติของจำนวนเงิน', weight: w.amount, score: amountRisk, reason: amountReason },
      { name: 'ความสมบูรณ์ของเอกสาร (OCR)', weight: w.document, score: docRisk, reason: docReason },
      { name: 'รูปแบบการเบิกซ้ำซ้อน / ความถี่', weight: w.duplicate, score: dupRisk, reason: dupReason },
      { name: 'ความสอดคล้องกับระเบียบและวันทำการ', weight: w.alignment, score: alignRisk, reason: alignReason },
      { name: 'ประวัติความน่าเชื่อถือผู้เบิก', weight: w.trust, score: trustRisk, reason: trustReason }
    ]
  };
}

// ============================================================================
// UI RENDERING & NAVIGATION
// ============================================================================
function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.view').forEach((el) => el.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');

  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.view === viewName);
  });

  const titles = {
    dashboard: ['แดชบอร์ดภาพรวมระบบประเมินค่าใช้จ่าย', 'ภาพรวมประสิทธิภาพ AI และรายการที่ต้องกำกับดูแลโดยมนุษย์'],
    queue: ['คิวตรวจสอบ & การกำกับดูแลโดยมนุษย์ (HITL)', 'พิจารณารายการเบิกจ่ายตามระดับความเสี่ยงพร้อมคำอธิบายจาก AI'],
    submit: ['ยื่นคำขอเบิกค่าใช้จ่าย & ทดสอบ AI', 'จำลองการประเมินความเสี่ยงแบบเรียลไทม์ก่อนส่งเข้าสู่ระบบอนุมัติ'],
    policy: ['กำหนดเกณฑ์ความเสี่ยง AI และนโยบาย', 'ปรับ Thresholds การส่งต่อระหว่าง AI กับมนุษย์ตามบริบทวิทยาลัย'],
    audit: ['บันทึกการตรวจสอบ (Audit Trail)', 'ประวัติการตัดสินใจของ AI และมนุษย์เพื่อความโปร่งใสตรวจสอบได้']
  };
  document.getElementById('pageTitle').textContent = titles[viewName][0];
  document.getElementById('pageSubtitle').textContent = titles[viewName][1];

  // Close mobile sidebar
  document.getElementById('sidebar').classList.remove('open');
  renderAll();
}

function renderAll() {
  const enriched = state.expenses.map((exp) => ({
    ...exp,
    ai: evaluateExpenseWithAI(exp)
  }));

  updateSidebarBadge(enriched);
  if (currentView === 'dashboard') renderDashboard(enriched);
  if (currentView === 'queue') renderQueue(enriched);
  if (currentView === 'submit') renderLivePreview();
  if (currentView === 'policy') renderPolicyView();
  if (currentView === 'audit') renderAuditLog();
}

function updateSidebarBadge(enriched) {
  const pendingCount = enriched.filter(
    (e) => e.status === 'pending_hitl_l1' || e.status === 'pending_hitl_l2'
  ).length;
  document.getElementById('hitlBadge').textContent = pendingCount;
}

function renderDashboard(enriched) {
  const totalCount = enriched.length;
  const autoCount = enriched.filter((e) => e.status === 'auto_approved').length;
  const pendingCount = enriched.filter((e) => e.status.startsWith('pending_hitl')).length;
  const highRiskAmount = enriched
    .filter((e) => e.ai.riskLevel === 'high')
    .reduce((sum, e) => sum + e.amount, 0);
  const autoRate = totalCount ? Math.round((autoCount / totalCount) * 100) : 0;

  document.getElementById('kpiGrid').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">คำขอเบิกจ่ายทั้งหมด</div>
      <div class="kpi-value">${totalCount} รายการ</div>
      <div class="kpi-sub">มูลค่ารวม ${formatBaht(enriched.reduce((s, e) => s + e.amount, 0))}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">อัตรา AI อนุมัติอัตโนมัติ</div>
      <div class="kpi-value">${autoRate}%</div>
      <div class="kpi-sub positive">${autoCount} รายการ (ความเสี่ยงต่ำ 0–${state.policy.lowMax} คะแนน)</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">รอคนตรวจสอบ (HITL Queue)</div>
      <div class="kpi-value">${pendingCount} รายการ</div>
      <div class="kpi-sub warn">ลดภาระงานตรวจสอบซ้ำซ้อนของเจ้าหน้าที่</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">วงเงินความเสี่ยงสูงที่ตรวจจับได้</div>
      <div class="kpi-value">${formatBaht(highRiskAmount)}</div>
      <div class="kpi-sub danger">ระงับเพื่อรอผู้อำนวยการวิทยาลัยพิจารณา</div>
    </div>
  `;

  // Risk Distribution
  const lowC = enriched.filter((e) => e.ai.riskLevel === 'low').length;
  const medC = enriched.filter((e) => e.ai.riskLevel === 'medium').length;
  const highC = enriched.filter((e) => e.ai.riskLevel === 'high').length;
  const pct = (n) => (totalCount ? Math.round((n / totalCount) * 100) : 0);

  document.getElementById('riskDistributionChart').innerHTML = `
    <div class="dist-row">
      <div class="dist-head">
        <span>ความเสี่ยงต่ำ (0–${state.policy.lowMax}) — AI อนุมัติอัตโนมัติ</span>
        <span>${lowC} รายการ (${pct(lowC)}%)</span>
      </div>
      <div class="progress-track"><div class="progress-fill fill-low" style="width:${pct(lowC)}%"></div></div>
    </div>
    <div class="dist-row">
      <div class="dist-head">
        <span>ความเสี่ยงปานกลาง (${state.policy.lowMax + 1}–${state.policy.highMin - 1}) — เจ้าหน้าที่การเงิน (HITL L1)</span>
        <span>${medC} รายการ (${pct(medC)}%)</span>
      </div>
      <div class="progress-track"><div class="progress-fill fill-med" style="width:${pct(medC)}%"></div></div>
    </div>
    <div class="dist-row">
      <div class="dist-head">
        <span>ความเสี่ยงสูง (${state.policy.highMin}–100) — ผู้บริหารวิทยาลัย (HITL L2)</span>
        <span>${highC} รายการ (${pct(highC)}%)</span>
      </div>
      <div class="progress-track"><div class="progress-fill fill-high" style="width:${pct(highC)}%"></div></div>
    </div>
  `;

  // Department Breakdown
  const deptMap = {};
  enriched.forEach((e) => {
    if (!deptMap[e.dept]) deptMap[e.dept] = { total: 0, flagged: 0 };
    deptMap[e.dept].total += e.amount;
    if (e.ai.riskLevel !== 'low') deptMap[e.dept].flagged += 1;
  });
  const maxDept = Math.max(1, ...Object.values(deptMap).map((d) => d.total));

  document.getElementById('deptBreakdownChart').innerHTML = Object.entries(deptMap)
    .sort((a, b) => b[1].total - a[1].total)
    .map(([dept, info]) => {
      const wPct = Math.round((info.total / maxDept) * 100);
      return `
        <div class="dept-row">
          <div class="dept-name" title="${dept}">${dept}</div>
          <div class="progress-track"><div class="progress-fill fill-primary" style="width:${wPct}%"></div></div>
          <div class="dept-amount">${formatBaht(info.total)}</div>
        </div>
      `;
    })
    .join('');

  // Pending HITL Table
  const pendingRows = enriched
    .filter((e) => e.status.startsWith('pending_hitl'))
    .sort((a, b) => b.ai.score - a.ai.score);

  const tbody = document.getElementById('dashboardPendingBody');
  if (pendingRows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:24px;">ไม่มีรายการค้างตรวจสอบในคิว HITL</td></tr>`;
  } else {
    tbody.innerHTML = pendingRows
      .map(
        (e) => `
      <tr>
        <td><span class="cell-main">${e.id}</span><div class="cell-sub">${e.date}</div></td>
        <td><span class="cell-main">${e.empName}</span><div class="cell-sub">${e.dept}</div></td>
        <td>${CATEGORY_META[e.category]?.label || e.category}</td>
        <td><strong>${formatBaht(e.amount)}</strong></td>
        <td>${renderRiskBadge(e.ai)}</td>
        <td>${renderStatusBadge(e.status)}</td>
        <td><button class="btn btn-primary btn-xs" onclick="openDetailModal('${e.id}')">ตรวจสอบ / อนุมัติ</button></td>
      </tr>
    `
      )
      .join('');
  }
}

function renderQueue(enriched) {
  const counts = {
    all: enriched.length,
    pending_hitl: enriched.filter((e) => e.status.startsWith('pending_hitl')).length,
    high_risk: enriched.filter((e) => e.ai.riskLevel === 'high').length,
    auto_approved: enriched.filter((e) => e.status === 'auto_approved').length,
    human_decided: enriched.filter((e) => e.status === 'human_approved' || e.status === 'human_rejected').length
  };

  document.getElementById('count-all').textContent = counts.all;
  document.getElementById('count-pending').textContent = counts.pending_hitl;
  document.getElementById('count-high').textContent = counts.high_risk;
  document.getElementById('count-auto').textContent = counts.auto_approved;
  document.getElementById('count-decided').textContent = counts.human_decided;

  const query = document.getElementById('queueSearch').value.trim().toLowerCase();
  const filtered = enriched.filter((e) => {
    if (currentFilter === 'pending_hitl' && !e.status.startsWith('pending_hitl')) return false;
    if (currentFilter === 'high_risk' && e.ai.riskLevel !== 'high') return false;
    if (currentFilter === 'auto_approved' && e.status !== 'auto_approved') return false;
    if (currentFilter === 'human_decided' && e.status !== 'human_approved' && e.status !== 'human_rejected')
      return false;

    if (query) {
      const hay = `${e.id} ${e.empName} ${e.dept} ${e.vendor} ${e.desc}`.toLowerCase();
      return hay.includes(query);
    }
    return true;
  });

  const tbody = document.getElementById('queueTableBody');
  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--text-muted);padding:28px;">ไม่พบรายการที่ตรงกับเงื่อนไข</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (e) => `
    <tr>
      <td><span class="cell-main">${e.id}</span><div class="cell-sub">${e.date}</div></td>
      <td><span class="cell-main">${e.empName}</span><div class="cell-sub">${e.dept}</div></td>
      <td>
        <span class="cell-main">${CATEGORY_META[e.category]?.label || e.category}</span>
        <div class="cell-sub">${e.vendor}</div>
      </td>
      <td><strong>${formatBaht(e.amount)}</strong></td>
      <td>${renderRiskBadge(e.ai)}</td>
      <td>${renderStatusBadge(e.status)}</td>
      <td>
        <button class="btn btn-outline btn-xs" onclick="openDetailModal('${e.id}')">
          ${e.status.startsWith('pending_hitl') ? 'พิจารณา (HITL)' : 'ดูผล XAI'}
        </button>
      </td>
    </tr>
  `
    )
    .join('');
}

// ============================================================================
// LIVE AI PREVIEW & SUBMIT FORM
// ============================================================================
function getFormDraft() {
  return {
    id: 'DRAFT',
    empName: document.getElementById('empName').value || 'ไม่ระบุชื่อ',
    dept: document.getElementById('empDept').value,
    category: document.getElementById('expCategory').value,
    amount: Number(document.getElementById('expAmount').value) || 0,
    date: document.getElementById('expDate').value || '2026-12-18',
    vendor: document.getElementById('vendorName').value || 'ไม่ระบุร้านค้า',
    receiptType: document.getElementById('receiptType').value,
    orderRef: document.getElementById('hasOrderRef').value,
    desc: document.getElementById('expDesc').value
  };
}

function renderLivePreview() {
  const draft = getFormDraft();
  const ai = evaluateExpenseWithAI(draft);
  const heroClass = ai.riskLevel === 'low' ? 'low' : ai.riskLevel === 'medium' ? 'med' : 'high';
  const badgeClass = ai.riskLevel === 'low' ? 'badge-low' : ai.riskLevel === 'medium' ? 'badge-med' : 'badge-high';

  document.getElementById('liveAiPreview').innerHTML = `
    <div class="score-hero ${heroClass}">
      <div>
        <div style="font-size:0.8rem;font-weight:600;opacity:0.85;">คะแนนความเสี่ยงรวม (AI Risk Score)</div>
        <div class="score-number">${ai.score} <span style="font-size:1rem;font-weight:500;">/ 100</span></div>
      </div>
      <div style="text-align:right;">
        <span class="badge ${badgeClass}">${ai.riskLabel}</span>
        <div style="font-size:0.78rem;font-weight:600;margin-top:6px;">${ai.routing}</div>
      </div>
    </div>

    <h3 style="font-size:0.88rem;font-weight:700;margin-bottom:10px;">คำอธิบายปัจจัยความเสี่ยง (Explainable AI Breakdown)</h3>
    <div class="xai-factors">
      ${ai.factors
        .map(
          (f) => `
        <div class="xai-factor">
          <div class="xai-factor-top">
            <span>${f.name} (น้ำหนัก ${f.weight}%)</span>
            <span>${f.score}/100</span>
          </div>
          <div class="progress-track" style="height:6px;">
            <div class="progress-fill ${f.score > 65 ? 'fill-high' : f.score > 30 ? 'fill-med' : 'fill-low'}" style="width:${f.score}%"></div>
          </div>
          <div class="xai-reason">${f.reason}</div>
        </div>
      `
        )
        .join('')}
    </div>
  `;
}

function loadPreset(level) {
  if (level === 'low') {
    document.getElementById('empName').value = 'อ.ปิยะธิดา มั่นคง';
    document.getElementById('empDept').value = 'การบัญชีและพาณิชยกรรม';
    document.getElementById('expCategory').value = 'travel';
    document.getElementById('expAmount').value = 1650;
    document.getElementById('expDate').value = '2026-12-18'; // Friday
    document.getElementById('vendorName').value = 'สถานีบริการน้ำมัน ปตท.';
    document.getElementById('receiptType').value = 'tax_invoice';
    document.getElementById('hasOrderRef').value = 'อว 0614/2569-091';
    document.getElementById('expDesc').value = 'ค่าน้ำมันเดินทางนิเทศนักศึกษาฝึกงานทวิภาคี ณ บริษัทคู่สัญญา';
  } else if (level === 'medium') {
    document.getElementById('empName').value = 'อ.สุภาวดี ศรีสวัสดิ์';
    document.getElementById('empDept').value = 'คหกรรมและอาหาร';
    document.getElementById('expCategory').value = 'workshop';
    document.getElementById('expAmount').value = 4800;
    document.getElementById('expDate').value = '2026-12-19'; // Saturday
    document.getElementById('vendorName').value = 'ตลาดสดศรีเมือง';
    document.getElementById('receiptType').value = 'cash_bill';
    document.getElementById('hasOrderRef').value = '';
    document.getElementById('expDesc').value = 'ซื้อวัตถุดิบอาหารสดสำหรับโครงการอบรมวิชาชีพระยะสั้นวันเสาร์';
  } else {
    document.getElementById('empName').value = 'อ.ณัฐพล วงศ์สุวรรณ';
    document.getElementById('empDept').value = 'เทคโนโลยีสารสนเทศ';
    document.getElementById('expCategory').value = 'maintenance';
    document.getElementById('expAmount').value = 14800;
    document.getElementById('expDate').value = '2026-12-18';
    document.getElementById('vendorName').value = 'หจก. ไอทีโปร เซอร์วิส';
    document.getElementById('receiptType').value = 'handwritten_no_stamp';
    document.getElementById('hasOrderRef').value = '';
    document.getElementById('expDesc').value = 'เบิกค่าซ่อมบำรุงอุปกรณ์เครือข่ายเร่งด่วน (ทดสอบตรวจจับยอดสูงและซ้ำซ้อน)';
  }
  renderLivePreview();
  showToast('โหลดเคสตัวอย่างเรียบร้อยแล้ว');
}

// ============================================================================
// DETAIL MODAL & HITL ACTIONS
// ============================================================================
function openDetailModal(expenseId) {
  const exp = state.expenses.find((e) => e.id === expenseId);
  if (!exp) return;
  const ai = evaluateExpenseWithAI(exp);

  document.getElementById('modalTitle').textContent = `รายละเอียดคำขอ ${exp.id}`;
  document.getElementById('modalSubtitle').textContent = `${exp.empName} • ${exp.dept}`;

  const canReviewL1 = currentRole === 'auditor' || currentRole === 'director';
  const canReviewL2 = currentRole === 'director';
  const isPendingL1 = exp.status === 'pending_hitl_l1';
  const isPendingL2 = exp.status === 'pending_hitl_l2';

  let hitlHtml = '';
  if (isPendingL1 || isPendingL2) {
    const permissionOk = (isPendingL1 && canReviewL1) || (isPendingL2 && canReviewL2);
    if (permissionOk) {
      hitlHtml = `
        <div class="hitl-action-box">
          <h3 style="font-size:0.92rem;font-weight:700;margin-bottom:6px;">
            การตัดสินใจโดยมนุษย์ (Human-in-the-Loop Decision)
          </h3>
          <p style="font-size:0.8rem;color:var(--text-muted);margin-bottom:10px;">
            บทบาทของคุณ: <strong>${getRoleLabel(currentRole)}</strong> — การตัดสินใจจะถูกบันทึกใน Audit Log และปรับปรุง Trust Score ของผู้เบิก
          </p>
          <div class="form-group">
            <label for="hitlNoteInput">ความเห็น / เหตุผลประกอบการตรวจสอบ</label>
            <textarea id="hitlNoteInput" rows="2" placeholder="ระบุเหตุผล เช่น ตรวจสอบใบเสร็จตัวจริงและคำสั่งไปราชการเรียบร้อยแล้ว..."></textarea>
          </div>
          <div class="hitl-buttons">
            <button class="btn btn-success btn-sm" onclick="decideExpense('${exp.id}', 'approve')">อนุมัติการเบิกจ่าย</button>
            ${
              isPendingL1
                ? `<button class="btn btn-warning btn-sm" onclick="decideExpense('${exp.id}', 'escalate')">ส่งต่อผู้อำนวยการ (Escalate L2)</button>`
                : ''
            }
            <button class="btn btn-danger btn-sm" onclick="decideExpense('${exp.id}', 'reject')">ไม่อนุมัติ / ตีกลับ</button>
          </div>
        </div>
      `;
    } else {
      hitlHtml = `
        <div class="hitl-action-box" style="border-color:var(--med-border);background:var(--med-bg);">
          <strong>รอการพิจารณาจาก${isPendingL2 ? 'ผู้อำนวยการวิทยาลัย (HITL L2)' : 'เจ้าหน้าที่การเงิน (HITL L1)'}</strong>
          <p style="font-size:0.82rem;margin-top:4px;">คุณกำลังใช้งานในบทบาท "${getRoleLabel(currentRole)}" สามารถสลับบทบาทได้ที่มุมขวาบนเพื่อทดสอบการอนุมัติรายการนี้</p>
        </div>
      `;
    }
  } else if (exp.humanNote) {
    hitlHtml = `
      <div class="hitl-action-box">
        <strong>ผลการพิจารณาโดยมนุษย์:</strong> ${exp.humanDecision || '-'}
        <p style="font-size:0.84rem;margin-top:4px;">เหตุผล: ${exp.humanNote}</p>
      </div>
    `;
  }

  document.getElementById('modalBody').innerHTML = `
    <div class="detail-grid">
      <div><strong>หมวดหมู่:</strong> ${CATEGORY_META[exp.category]?.label}</div>
      <div><strong>จำนวนเงิน:</strong> ${formatBaht(exp.amount)}</div>
      <div><strong>วันที่ใบเสร็จ:</strong> ${exp.date}</div>
      <div><strong>ร้านค้า / ผู้รับเงิน:</strong> ${exp.vendor}</div>
      <div><strong>ประเภทหลักฐาน:</strong> ${RECEIPT_META[exp.receiptType]?.label}</div>
      <div><strong>เลขที่คำสั่งอ้างอิง:</strong> ${exp.orderRef || '<span style="color:var(--high)">ไม่มี</span>'}</div>
      <div style="grid-column:1/-1;"><strong>รายละเอียด:</strong> ${exp.desc}</div>
    </div>

    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
      <h3 style="font-size:0.95rem;font-weight:700;">ผลวิเคราะห์ความเสี่ยงจาก AI (${ai.score}/100 คะแนน)</h3>
      ${renderRiskBadge(ai)}
    </div>

    <div class="xai-factors">
      ${ai.factors
        .map(
          (f) => `
        <div class="xai-factor">
          <div class="xai-factor-top">
            <span>${f.name} (${f.weight}%)</span>
            <span>${f.score}/100</span>
          </div>
          <div class="progress-track" style="height:6px;">
            <div class="progress-fill ${f.score > 65 ? 'fill-high' : f.score > 30 ? 'fill-med' : 'fill-low'}" style="width:${f.score}%"></div>
          </div>
          <div class="xai-reason">${f.reason}</div>
        </div>
      `
        )
        .join('')}
    </div>

    ${hitlHtml}
  `;

  document.getElementById('detailModal').classList.add('open');
}

function closeDetailModal() {
  document.getElementById('detailModal').classList.remove('open');
}

function decideExpense(id, decision) {
  const exp = state.expenses.find((e) => e.id === id);
  if (!exp) return;
  const noteInput = document.getElementById('hitlNoteInput');
  const note = (noteInput?.value || '').trim();
  const ai = evaluateExpenseWithAI(exp);

  if (decision === 'approve') {
    exp.status = 'human_approved';
    exp.humanDecision = 'อนุมัติ';
    exp.humanNote = note || 'ตรวจสอบความถูกต้องและอนุมัติโดยผู้มีอำนาจ';
    state.trustScores[exp.empName] = Math.min(100, (state.trustScores[exp.empName] ?? 85) + 3);
    addAuditLog(exp.id, getRoleLabel(currentRole), 'อนุมัติโดยมนุษย์', ai.score, exp.humanNote);
    showToast(`อนุมัติคำขอ ${exp.id} เรียบร้อยแล้ว`);
  } else if (decision === 'reject') {
    exp.status = 'human_rejected';
    exp.humanDecision = 'ไม่อนุมัติ / ตีกลับ';
    exp.humanNote = note || 'เอกสารไม่สมบูรณ์หรือไม่สอดคล้องกับระเบียบการเบิกจ่าย';
    state.trustScores[exp.empName] = Math.max(40, (state.trustScores[exp.empName] ?? 85) - 12);
    addAuditLog(exp.id, getRoleLabel(currentRole), 'ปฏิเสธ / ตีกลับโดยมนุษย์', ai.score, exp.humanNote);
    showToast(`ตีกลับคำขอ ${exp.id} เรียบร้อยแล้ว`);
  } else if (decision === 'escalate') {
    exp.status = 'pending_hitl_l2';
    exp.humanNote = note || 'เจ้าหน้าที่การเงินส่งต่อให้ผู้อำนวยการวิทยาลัยพิจารณา';
    addAuditLog(exp.id, getRoleLabel(currentRole), 'ส่งต่อผู้บริหาร (Escalate L2)', ai.score, exp.humanNote);
    showToast(`ส่งต่อคำขอ ${exp.id} ไปยังผู้อำนวยการวิทยาลัยแล้ว`);
  }

  saveState();
  closeDetailModal();
  renderAll();
}

// ============================================================================
// POLICY & AUDIT LOG
// ============================================================================
function renderPolicyView() {
  const lowEl = document.getElementById('lowThreshold');
  const highEl = document.getElementById('highThreshold');
  lowEl.value = state.policy.lowMax;
  highEl.value = state.policy.highMin;

  document.getElementById('lowThresholdVal').textContent = `${state.policy.lowMax} คะแนน`;
  document.getElementById('highThresholdVal').textContent = `${state.policy.highMin} คะแนน`;

  document.getElementById('policySummaryBox').innerHTML = `
    <strong>สรุปเส้นทางการอนุมัติปัจจุบัน:</strong>
    <ul style="margin-top:8px;padding-left:18px;display:flex;flex-direction:column;gap:4px;">
      <li><span style="color:var(--low);font-weight:600;">0 – ${state.policy.lowMax} คะแนน:</span> AI อนุมัติอัตโนมัติ (Auto-Approve)</li>
      <li><span style="color:var(--med);font-weight:600;">${state.policy.lowMax + 1} – ${state.policy.highMin - 1} คะแนน:</span> เจ้าหน้าที่การเงินตรวจสอบ (HITL Level 1)</li>
      <li><span style="color:var(--high);font-weight:600;">${state.policy.highMin} – 100 คะแนน:</span> ผู้อำนวยการวิทยาลัยพิจารณา (HITL Level 2)</li>
    </ul>
  `;

  const wLabels = {
    amount: '1. ความผิดปกติของจำนวนเงิน (Amount Anomaly)',
    document: '2. ความสมบูรณ์ของเอกสาร / OCR (Document Integrity)',
    duplicate: '3. รูปแบบการเบิกซ้ำซ้อน / ความถี่ (Duplicate Pattern)',
    alignment: '4. ความสอดคล้องกับระเบียบและวันทำการ (Policy Alignment)',
    trust: '5. ประวัติความน่าเชื่อถือของผู้เบิก (Historical Trust)'
  };

  document.getElementById('weightsList').innerHTML = Object.entries(state.policy.weights)
    .map(
      ([k, val]) => `
      <div class="weight-row">
        <span>${wLabels[k]}</span>
        <strong>${val}%</strong>
      </div>
    `
    )
    .join('');
}

function renderAuditLog() {
  const tbody = document.getElementById('auditLogBody');
  tbody.innerHTML = state.auditLogs
    .map(
      (log) => `
      <tr>
        <td style="white-space:nowrap;">${log.timestamp}</td>
        <td><strong>${log.expenseId}</strong></td>
        <td>${log.actor}</td>
        <td><span class="badge badge-info">${log.action}</span></td>
        <td><strong>${log.score}/100</strong></td>
        <td>${log.note}</td>
      </tr>
    `
    )
    .join('');
}

function exportAuditCsv() {
  const headers = ['Timestamp', 'Expense_ID', 'Actor', 'Action', 'Risk_Score', 'Note'];
  const rows = state.auditLogs.map((l) => [
    l.timestamp,
    l.expenseId,
    l.actor,
    l.action,
    l.score,
    `"${(l.note || '').replace(/"/g, '""')}"`
  ]);
  const csv = '\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vocational_ai_audit_log_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('ส่งออกไฟล์ CSV เรียบร้อยแล้ว');
}

// ============================================================================
// HELPERS
// ============================================================================
function addAuditLog(expenseId, actor, action, score, note) {
  const now = new Date();
  const ts = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
  state.auditLogs.unshift({ timestamp: ts, expenseId, actor, action, score, note });
}

function formatBaht(num) {
  return Number(num || 0).toLocaleString('th-TH') + ' บาท';
}

function getRoleLabel(role) {
  if (role === 'auditor') return 'เจ้าหน้าที่การเงิน (HITL L1)';
  if (role === 'director') return 'ผู้อำนวยการวิทยาลัย (HITL L2)';
  return 'บุคลากร / อาจารย์ผู้ขอเบิก';
}

function renderRiskBadge(ai) {
  const cls = ai.riskLevel === 'low' ? 'badge-low' : ai.riskLevel === 'medium' ? 'badge-med' : 'badge-high';
  return `<span class="badge ${cls}"><span class="score-pill">${ai.score}</span> • ${ai.riskLabel}</span>`;
}

function renderStatusBadge(status) {
  const map = {
    auto_approved: '<span class="badge badge-low">AI อนุมัติอัตโนมัติ</span>',
    pending_hitl_l1: '<span class="badge badge-med">รอเจ้าหน้าที่การเงิน (L1)</span>',
    pending_hitl_l2: '<span class="badge badge-high">รอผู้อำนวยการพิจารณา (L2)</span>',
    human_approved: '<span class="badge badge-info">อนุมัติโดยมนุษย์</span>',
    human_rejected: '<span class="badge badge-neutral">ไม่อนุมัติ / ตีกลับ</span>'
  };
  return map[status] || status;
}

function showToast(msg) {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

// ============================================================================
// EVENT LISTENERS
// ============================================================================
document.addEventListener('DOMContentLoaded', () => {
  // Navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('mobileMenuBtn').addEventListener('click', () => {
    document.getElementById('sidebar').classList.toggle('open');
  });

  // Role Switcher
  document.getElementById('roleSelect').addEventListener('change', (e) => {
    currentRole = e.target.value;
    showToast(`สลับบทบาทเป็น: ${getRoleLabel(currentRole)}`);
    renderAll();
  });

  // Reset Demo
  document.getElementById('resetDemoBtn').addEventListener('click', () => {
    localStorage.removeItem(STORAGE_KEY);
    state = loadState();
    renderAll();
    showToast('รีเซ็ตข้อมูลตัวอย่างเรียบร้อยแล้ว');
  });

  // Queue Filters & Search
  document.querySelectorAll('#queueTabs .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#queueTabs .tab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      currentFilter = btn.dataset.filter;
      renderAll();
    });
  });

  document.getElementById('queueSearch').addEventListener('input', () => renderAll());

  // Live Form Preview
  ['empName', 'empDept', 'expCategory', 'expAmount', 'expDate', 'vendorName', 'receiptType', 'hasOrderRef', 'expDesc'].forEach(
    (id) => {
      document.getElementById(id).addEventListener('input', renderLivePreview);
      document.getElementById(id).addEventListener('change', renderLivePreview);
    }
  );

  // Submit Expense Form
  document.getElementById('expenseForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const draft = getFormDraft();
    const nextNum = state.expenses.length + 1;
    const newId = `EXP-2569-${String(nextNum).padStart(3, '0')}`;
    draft.id = newId;

    const ai = evaluateExpenseWithAI(draft);
    let status = 'auto_approved';
    if (ai.riskLevel === 'high') status = 'pending_hitl_l2';
    else if (ai.riskLevel === 'medium') status = 'pending_hitl_l1';

    const newExpense = {
      ...draft,
      status,
      humanDecision: null,
      humanNote: '',
      createdAt: new Date().toISOString()
    };

    state.expenses.unshift(newExpense);
    addAuditLog(newId, 'AI Risk Engine v2.4', ai.routing, ai.score, `ประเมินอัตโนมัติ: ${ai.riskLabel}`);
    saveState();

    showToast(`บันทึกคำขอ ${newId} สำเร็จ (${ai.routing})`);
    switchView('queue');
  });

  // Policy Sliders
  document.getElementById('lowThreshold').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.policy.lowMax = Math.min(val, state.policy.highMin - 10);
    renderPolicyView();
  });

  document.getElementById('highThreshold').addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.policy.highMin = Math.max(val, state.policy.lowMax + 10);
    renderPolicyView();
  });

  document.getElementById('recalculateAllBtn').addEventListener('click', () => {
    state.expenses.forEach((exp) => {
      if (exp.status !== 'human_approved' && exp.status !== 'human_rejected') {
        const ai = evaluateExpenseWithAI(exp);
        exp.status =
          ai.riskLevel === 'low' ? 'auto_approved' : ai.riskLevel === 'medium' ? 'pending_hitl_l1' : 'pending_hitl_l2';
      }
    });
    saveState();
    renderAll();
    showToast('อัปเดตเกณฑ์และประเมินคำขอทั้งหมดใหม่เรียบร้อย');
  });

  document.getElementById('resetPolicyBtn').addEventListener('click', () => {
    state.policy = JSON.parse(JSON.stringify(DEFAULT_POLICY));
    saveState();
    renderPolicyView();
    showToast('คืนค่าเกณฑ์ความเสี่ยงเริ่มต้นแล้ว');
  });

  // Export CSV
  document.getElementById('exportCsvBtn').addEventListener('click', exportAuditCsv);

  // Modal Close
  document.getElementById('closeModalBtn').addEventListener('click', closeDetailModal);
  document.getElementById('detailModal').addEventListener('click', (e) => {
    if (e.target.id === 'detailModal') closeDetailModal();
  });

  // Initial Render
  renderAll();
});
