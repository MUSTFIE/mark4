/* ===== pages.js ===== */
/**
 * pages.js — 記帳 / 分析 / 戶口列表渲染
 */
function switchPage(page) {
  currentPage = page;
  // 舊導航相容
  if (page === 'accounts' || page === 'mpf') page = 'assets';
  currentPage = page;
  document.body.dataset.page = page;
  $$('.page').forEach(p => p.classList.remove('active'));
  const el = $(`#page-${page}`);
  if (el) el.classList.add('active');
  $$('.nav-btn').forEach(b => b.classList.toggle('active', b.dataset.page === page));
  $$('.page-only').forEach(btn => btn.classList.toggle('hidden', btn.dataset.page !== page));
  // 離開分析頁時關掉所有子面板，避免殘留顯示擋住其他頁
  if (page !== 'analysis') {
    $$('.analysis-panel').forEach(p => p.classList.remove('active'));
  }
  try {
    if (page === 'monthly') renderMonthly();
    else if (page === 'analysis') renderAnalysis();
    else if (page === 'assets') renderAssets();
    else if (page === 'budget') renderBudgetPage();
  } catch (err) {
    console.error('switchPage render error:', err);
  }
}

let analysisSub = 'month';
function switchAnalysisSub(sub) {
  if (sub === 'trend') sub = 'year';
  if (sub !== 'month' && sub !== 'year' && sub !== 'assets') sub = 'month';
  analysisSub = sub;
  $$('.sub-tab').forEach(b => b.classList.toggle('active', b.dataset.sub === sub));
  const monthPanel = $('#analysis-month');
  const yearPanel = $('#analysis-year');
  const assetsPanel = $('#analysis-assets');
  if (monthPanel) monthPanel.classList.toggle('active', sub === 'month');
  if (yearPanel) yearPanel.classList.toggle('active', sub === 'year');
  if (assetsPanel) assetsPanel.classList.toggle('active', sub === 'assets');
  try {
    if (sub === 'month') renderAnalysisMonth();
    else if (sub === 'year') renderYearly();
    else if (sub === 'assets') renderAssetsHistory();
  } catch (err) {
    console.error('switchAnalysisSub render error:', err);
  }
}

function renderAnalysis() {
  switchAnalysisSub(analysisSub);
}

function renderCcSpendSection() {
  const listEl = $('#cc-spend-list');
  const emptyEl = $('#no-cc-spend');
  const totalEl = $('#cc-spend-total');
  if (!listEl) return;
  const items = [];
  getMonthRecords().forEach(r => {
    const amt = getCcSpendAmountMop(r);
    if (amt <= 0) return;
    items.push({ r, amt });
  });
  items.sort((a, b) => String(b.r.date || '').localeCompare(String(a.r.date || '')) || String(b.r.id).localeCompare(String(a.r.id)));
  const total = items.reduce((s, x) => s + x.amt, 0);
  if (totalEl) totalEl.textContent = money('MOP', total);
  if (!items.length) {
    listEl.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';
  listEl.innerHTML = items.map(({ r }) => buildRecordItemHtml(r)).join('');
  bindRecordActions(listEl);
}

function renderAnalysisMonth() {
  const label = $('#analysis-month-label');
  if (label) label.textContent = `${currentYear}年${currentMonth + 1}月`;
  renderAnalysisMonthSummary();
  renderMonthCompare();
  renderCcSpendSection();
  // 圖表與自訂加總延後一幀，讓摘要先上屏
  const runCharts = () => {
    renderMonthBars();
    renderMonthDonut();
    renderCustomCatSum();
  };
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(runCharts, { timeout: 200 });
      } else {
        runCharts();
      }
    });
  } else {
    runCharts();
  }
}

function renderBudgetPage() {
  const label = $('#budget-month-label');
  if (label) label.textContent = `${currentYear}年${currentMonth + 1}月`;
  renderBudgetPanel();
  renderAnalysisMonthSummary(); // 更新預算進度數字
  renderBudgetSavings();
}

function renderBudgetSavings() {
  const listEl = $('#budget-savings-list');
  const emptyEl = $('#budget-no-savings');
  const yearPrefix = String(currentYear);
  const yearRecs = records.filter(r => isSavings(r) && String(r.date || '').slice(0, 4) === yearPrefix);
  let yearTotal = 0;
  yearRecs.forEach(r => { yearTotal += toMOP(r.amount, r.currency); });
  // 目標區「本月已存」仍用當月
  let monthTotal = 0;
  getMonthRecords().forEach(r => {
    if (isSavings(r)) monthTotal += toMOP(r.amount, r.currency);
  });
  const totEl = $('#budget-savings-total');
  const yearEl = $('#budget-savings-year');
  if (totEl) totEl.textContent = money('MOP', yearTotal);
  if (yearEl) yearEl.textContent = money('MOP', yearTotal);
  const savedEl = $('#savings-goal-saved');
  if (savedEl) savedEl.textContent = money('MOP', monthTotal);

  renderSavingsGoalsList();

  const dailyEl = $('#budget-daily-avg');
  if (dailyEl && $('#analysis-daily-avg')) {
    dailyEl.textContent = $('#analysis-daily-avg').textContent;
  }
  if (!listEl) return;
  if (!yearRecs.length) {
    listEl.innerHTML = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';
  const sorted = yearRecs.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  listEl.innerHTML = sorted.map(r => {
    const g = (budget.goals || []).find(x => x.id === r.goalId);
    const gLabel = g ? ` · 🎯 ${escapeHtml(g.name)}` : '';
    return `<div class="record-item compact" data-id="${r.id}">
      <div class="record-main">
        <div class="record-category">🐷 存錢${gLabel}</div>
        <div class="record-meta">${escapeHtml(r.date || '')}${r.note ? ' · ' + escapeHtml(r.note) : ''}</div>
      </div>
      <div class="record-right">
        <span class="record-amount expense">${money(r.currency, r.amount)}</span>
      </div>
    </div>`;
  }).join('');
  bindRecordActions(listEl);
}

function goalSavedTotal(goalId) {
  let t = 0;
  records.forEach(r => {
    if (!isSavings(r)) return;
    if (r.goalId !== goalId) return;
    t += toMOP(r.amount, r.currency);
  });
  return t;
}

function renderSavingsGoalsList() {
  const box = $('#savings-goals-list');
  const empty = $('#no-savings-goals');
  if (!box) return;
  const goals = budget.goals || [];
  if (!goals.length) {
    box.innerHTML = '';
    if (empty) empty.style.display = 'block';
    return;
  }
  if (empty) empty.style.display = 'none';
  const today = todayLocalStr();
  box.innerHTML = goals.map(g => {
    const saved = goalSavedTotal(g.id);
    const target = Number(g.target) || 0;
    const pct = target > 0 ? Math.min(999, (saved / target) * 100) : 0;
    const remain = Math.max(0, target - saved);
    const done = target > 0 && saved >= target;
    const overdue = g.deadline && !done && g.deadline < today;
    let meta = target > 0 ? `目標 ${money('MOP', target)}` : '';
    if (g.deadline) meta += (meta ? ' · ' : '') + `期限 ${g.deadline}`;
    if (overdue) meta += ' · 已過期';
    if (g.note) meta += (meta ? ' · ' : '') + escapeHtml(g.note);
    const fillCls = done ? 'done' : (overdue ? 'overdue' : '');
    const barPct = target > 0 ? Math.min(100, pct) : 0;
    const r = 22;
    const circ = 2 * Math.PI * r;
    const dash = circ * (1 - barPct / 100);
    const pigColor = done ? '#10B981' : (overdue ? '#F43F5E' : '#4F46E5');
    return `<div class="goal-card${done ? ' done-card' : ''}" data-id="${g.id}">
      <div class="goal-card-header">
        <div>
          <div class="goal-card-name">${escapeHtml(g.name)}</div>
          <div class="goal-card-meta">${meta}</div>
        </div>
        <div class="goal-card-actions">
          <button type="button" class="edit-goal" data-id="${g.id}">編輯</button>
          <button type="button" class="delete delete-goal" data-id="${g.id}">刪除</button>
        </div>
      </div>
      <div class="goal-visual">
        <div class="piggy-wrap${done ? ' done' : ''}" title="${barPct.toFixed(0)}%">
          <svg class="piggy-svg" viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r="${r}" fill="none" stroke="rgba(148,163,184,0.25)" stroke-width="5"/>
            <circle cx="28" cy="28" r="${r}" fill="none" stroke="${pigColor}" stroke-width="5"
              stroke-linecap="round"
              stroke-dasharray="${circ.toFixed(2)}"
              stroke-dashoffset="${dash.toFixed(2)}"
              transform="rotate(-90 28 28)"
              style="transition: stroke-dashoffset .4s ease"/>
            <text x="28" y="34" text-anchor="middle" font-size="18">🐷</text>
          </svg>
          <span class="piggy-pct">${target > 0 ? Math.min(999, pct).toFixed(0) + '%' : '—'}</span>
        </div>
        <div class="goal-bar">
          <div class="goal-progress-row" style="margin-top:0">
            <span>${money('MOP', saved)} / ${money('MOP', target)}</span>
            <span>${done ? '✓' : ''}</span>
          </div>
          <div class="goal-bar"><div class="goal-bar-fill ${fillCls}" style="width:${barPct}%"></div></div>
          <div class="goal-card-meta" style="margin-top:6px">${done ? '🎉 已達標' : (target > 0 ? `還差 ${money('MOP', remain)}` : '')}</div>
        </div>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('.edit-goal').forEach(btn => btn.addEventListener('click', () => openSavingsGoalModal(btn.dataset.id)));
  box.querySelectorAll('.delete-goal').forEach(btn => btn.addEventListener('click', () => {
    if (!confirm('確定刪除此存錢目標？已關聯的存錢紀錄仍會保留。')) return;
    budget.goals = (budget.goals || []).filter(g => g.id !== btn.dataset.id);
    saveBudgetObj(budget);
    renderSavingsGoalsList();
    toast('已刪除目標', 'ok');
  }));
}

function openSavingsGoalModal(editId) {
  const g = editId ? (budget.goals || []).find(x => x.id === editId) : null;
  $('#savings-goal-modal-title').textContent = g ? '編輯存錢目標' : '新增存錢目標';
  $('#savings-goal-edit-id').value = g ? g.id : '';
  $('#sg-name').value = g ? g.name : '';
  $('#sg-target').value = g ? g.target : '';
  $('#sg-deadline').value = g ? (g.deadline || '') : '';
  $('#sg-note').value = g ? (g.note || '') : '';
  $('#savings-goal-modal-overlay').classList.remove('hidden');
}
function closeSavingsGoalModal() { $('#savings-goal-modal-overlay')?.classList.add('hidden'); }
function handleSavingsGoalSubmit(e) {
  e.preventDefault();
  const id = $('#savings-goal-edit-id').value || genId();
  const name = ($('#sg-name').value || '').trim();
  const target = Math.max(0, Number($('#sg-target').value) || 0);
  if (!name) { alert('請輸入名稱'); return; }
  if (target <= 0) { alert('請輸入目標金額'); return; }
  const goal = {
    id, name, target,
    deadline: ($('#sg-deadline').value || '').slice(0, 10),
    note: ($('#sg-note').value || '').trim(),
    createdAt: (budget.goals || []).find(x => x.id === id)?.createdAt || new Date().toISOString()
  };
  const list = [...(budget.goals || [])];
  const idx = list.findIndex(x => x.id === id);
  if (idx >= 0) list[idx] = goal; else list.push(goal);
  budget = normalizeBudget({ ...budget, goals: list, savingsGoal: budget.savingsGoal || 0 });
  saveBudgetObj(budget);
  closeSavingsGoalModal();
  toast(idx >= 0 ? '已更新目標' : '已新增目標', 'ok');
  renderBudgetSavings();
}


/** SVG 甜甜圈圖 */
function renderDonutChart(container, items) {
  if (!container) return;
  const data = (items || []).filter(i => i.value > 0);
  if (!data.length) {
    container.innerHTML = '';
    return;
  }
  const total = data.reduce((s, i) => s + i.value, 0);
  const size = 160, cx = 80, cy = 80, r = 58, stroke = 22;
  let angle = -Math.PI / 2;
  const colors = BAR_COLORS;
  let paths = '';
  data.forEach((item, idx) => {
    const slice = (item.value / total) * Math.PI * 2;
    const a1 = angle, a2 = angle + slice;
    const x1 = cx + r * Math.cos(a1), y1 = cy + r * Math.sin(a1);
    const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
    const large = slice > Math.PI ? 1 : 0;
    const col = colors[idx % colors.length];
    if (slice >= Math.PI * 2 - 0.001) {
      paths += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${col}" stroke-width="${stroke}"/>`;
    } else {
      paths += `<path d="M ${x1} ${y1} A ${r} ${r} 0 ${large} 1 ${x2} ${y2}" fill="none" stroke="${col}" stroke-width="${stroke}" stroke-linecap="butt"/>`;
    }
    angle = a2;
  });
  const legend = data.map((item, idx) => {
    const pct = total > 0 ? ((item.value / total) * 100).toFixed(0) : 0;
    return `<div class="donut-legend-item"><span class="donut-swatch" style="background:${colors[idx % colors.length]}"></span>
      <span style="flex:1">${escapeHtml(item.label)}</span>
      <span style="font-weight:700;font-variant-numeric:tabular-nums">${pct}%</span></div>`;
  }).join('');
  container.innerHTML = `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(15,23,42,.06)" stroke-width="${stroke}"/>
      ${paths}
      <text x="${cx}" y="${cy - 6}" text-anchor="middle" font-size="11" fill="#64748B" font-weight="600">合計</text>
      <text x="${cx}" y="${cy + 12}" text-anchor="middle" font-size="13" fill="#0F172A" font-weight="700">${formatMoney(total)}</text>
    </svg>
    <div class="donut-legend">${legend}</div>`;
}

function getMonthConsumptionByCat(year, month) {
  const byCat = {};
  records.forEach(r => {
    if (!r.date || !String(r.date).startsWith(`${year}-${String(month + 1).padStart(2, '0')}`)) return;
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (isExcludeConsumption(r)) return;
    let amt = 0, cat = r.category || '其他';
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      amt = toMOP(selfAmt, r.currency);
    } else if (r.type === 'expense') {
      amt = toMOP(r.amount, r.currency);
    } else return;
    byCat[cat] = (byCat[cat] || 0) + amt;
  });
  return Object.entries(byCat).map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
}

function renderMonthDonut() {
  const el = $('#categoryDonut');
  if (!el) return;
  const items = getMonthConsumptionByCat(currentYear, currentMonth);
  if (!items.length) { el.innerHTML = ''; return; }
  renderDonutChart(el, items.slice(0, 8));
}

function getMonthTotals(year, month) {
  let income = 0, expense = 0, savings = 0;
  const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
  records.forEach(r => {
    if (!r.date || !String(r.date).startsWith(prefix)) return;
    if (isTransfer(r) || isCollectReceivable(r)) return;
    if (isInterest(r) || isPositiveAdjustment(r)) {
      income += toMOP(r.amount, r.currency);
      return;
    }
    if (isAdjustment(r)) return;
    if (isSavings(r)) { savings += toMOP(r.amount, r.currency); return; }
    if (isExcludeConsumption(r)) return;
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt > 0) expense += toMOP(selfAmt, r.currency);
      return;
    }
    const amt = toMOP(r.amount, r.currency);
    if (r.type === 'income') income += amt;
    else if (r.type === 'expense' && !isRepayment(r)) expense += amt;
  });
  return { income, expense, balance: income - expense - savings, savings };
}

let trendMonths = 6;

function renderLineChart(container, points) {
  if (!container) return;
  const w = 360, h = 200, padL = 36, padR = 12, padT = 16, padB = 28;
  const vals = [];
  points.forEach(p => { vals.push(p.income, p.expense, p.balance); });
  let minV = Math.min(0, ...vals);
  let maxV = Math.max(1, ...vals);
  const span = maxV - minV || 1;
  const n = points.length;
  const xAt = i => padL + (n <= 1 ? 0 : (i / (n - 1)) * (w - padL - padR));
  const yAt = v => padT + (1 - (v - minV) / span) * (h - padT - padB);
  const series = [
    { key: 'income', color: '#10B981' },
    { key: 'expense', color: '#F43F5E' },
    { key: 'balance', color: '#4F46E5' }
  ];
  let paths = '';
  series.forEach(s => {
    const d = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${xAt(i).toFixed(1)} ${yAt(p[s.key]).toFixed(1)}`).join(' ');
    paths += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    points.forEach((p, i) => {
      paths += `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(p[s.key]).toFixed(1)}" r="3" fill="${s.color}"/>`;
    });
  });
  const labels = points.map((p, i) =>
    `<text x="${xAt(i).toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#64748B">${p.label}</text>`
  ).join('');
  const gridY = [0, 0.5, 1].map(t => {
    const v = minV + span * (1 - t);
    const y = padT + t * (h - padT - padB);
    return `<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" stroke="rgba(15,23,42,.06)" stroke-width="1"/>
      <text x="${padL - 4}" y="${y + 3}" text-anchor="end" font-size="9" fill="#94A3B8">${formatMoney(v)}</text>`;
  }).join('');
  container.innerHTML = `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">${gridY}${paths}${labels}</svg>`;
}

function renderAnalysisMonthSummary() {
  let consumption = 0;
  let budgetUsed = 0;
  const budgetCats = new Set((budget && budget.categories) || []);
  const hasBudgetCats = budgetCats.size > 0;
  getMonthRecords().forEach(r => {
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (isExcludeConsumption(r)) return;
    let amt = 0;
    let cat = r.category || '其他';
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      amt = toMOP(selfAmt, r.currency);
    } else if (r.type === 'expense') {
      amt = toMOP(r.amount, r.currency);
    } else {
      return;
    }
    consumption += amt;
    if (!hasBudgetCats || budgetCats.has(cat)) budgetUsed += amt;
  });
  const daysInMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
  const dailyAvg = daysInMonth > 0 ? consumption / daysInMonth : 0;
  const budgetAmt = Number(budget && budget.amount) || 0;
  const remaining = budgetAmt - budgetUsed;
  const pct = budgetAmt > 0 ? Math.min(999, (budgetUsed / budgetAmt) * 100) : 0;

  const dailyEl = $('#analysis-daily-avg');
  if (dailyEl) dailyEl.textContent = money('MOP', dailyAvg);
  const budDaily = $('#budget-daily-avg');
  if (budDaily) budDaily.textContent = money('MOP', dailyAvg);
  const consEl = $('#analysis-month-consumption');
  if (consEl) consEl.textContent = money('MOP', consumption);
  const usedEl = $('#analysis-budget-used');
  if (usedEl) usedEl.textContent = money('MOP', budgetUsed);
  const remainEl = $('#analysis-budget-remain');
  if (remainEl) {
    remainEl.textContent = money('MOP', remaining);
    remainEl.classList.toggle('negative', remaining < 0);
    remainEl.classList.toggle('positive', remaining >= 0 && budgetAmt > 0);
    const remainCard = remainEl.closest('.card');
    if (remainCard) remainCard.classList.toggle('warn-negative', remaining < 0);
  }
  const pctEl = $('#analysis-budget-pct');
  if (pctEl) {
    pctEl.textContent = budgetAmt > 0 ? pct.toFixed(0) + '%' : '—';
    pctEl.classList.toggle('over-budget', budgetAmt > 0 && budgetUsed > budgetAmt);
    const pctCard = pctEl.closest('.card');
    if (pctCard) pctCard.classList.toggle('over-budget-card', budgetAmt > 0 && budgetUsed > budgetAmt);
  }
  const usedEl2 = $('#analysis-budget-used');
  if (usedEl2) {
    const usedCard = usedEl2.closest('.card');
    if (usedCard) usedCard.classList.toggle('over-budget-card', budgetAmt > 0 && budgetUsed > budgetAmt);
  }
  const barEl = $('#analysis-budget-bar-fill');
  if (barEl) {
    const w = budgetAmt > 0 ? Math.min(100, (budgetUsed / budgetAmt) * 100) : 0;
    barEl.style.width = w + '%';
    barEl.classList.toggle('over', budgetAmt > 0 && budgetUsed > budgetAmt);
  }
}

function changeMonth(delta) {
  currentMonth += delta;
  if (currentMonth > 11) { currentMonth = 0; currentYear++; }
  else if (currentMonth < 0) { currentMonth = 11; currentYear--; }
  filters = { type: '', category: '', account: '', currency: '' };
  ['filter-type','filter-category','filter-account','filter-currency'].forEach(id => { const e = $('#'+id); if (e) e.value = ''; });
  if (currentPage === 'monthly') renderMonthly();
  else if (currentPage === 'analysis') renderAnalysisMonth();
  else if (currentPage === 'budget') renderBudgetPage();
}

let _monthRecCache = { key: '', list: null };
let _recordsRevision = 0; // 資料變更時遞增，讓快取更精準
let _recordsByMonth = null; // Map "YYYY-MM" -> Record[]
let _recordsIndexRev = -1;
let _monthSummaryCache = { key: '', data: null };
/** 記帳列表預設隱藏利息（仍存在資料中，戶口明細可看） */
let hideInterestInMonthly = true;
try {
  const _hi = localStorage.getItem('pref_hide_interest_monthly');
  if (_hi === '0') hideInterestInMonthly = false;
  else if (_hi === '1') hideInterestInMonthly = true;
} catch (_) {}

function monthKeyFromDate(dateStr) {
  const d = String(dateStr || '');
  if (d.length >= 7 && d.charAt(4) === '-') return d.slice(0, 7);
  const dt = parseDateLocal(d.length >= 10 ? d.slice(0, 10) : d) || new Date(dateStr);
  if (!dt || Number.isNaN(dt.getTime())) return '';
  return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0');
}

function rebuildRecordsByMonth() {
  const map = new Map();
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const k = monthKeyFromDate(r && r.date);
    if (!k) continue;
    let arr = map.get(k);
    if (!arr) { arr = []; map.set(k, arr); }
    arr.push(r);
  }
  map.forEach(arr => {
    arr.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
  });
  _recordsByMonth = map;
  _recordsIndexRev = _recordsRevision;
}

function ensureRecordsByMonth() {
  if (!_recordsByMonth || _recordsIndexRev !== _recordsRevision) rebuildRecordsByMonth();
  return _recordsByMonth;
}

function invalidateMonthRecCache() {
  _recordsRevision++;
  _monthRecCache = { key: '', list: null };
  _monthSummaryCache = { key: '', data: null };
  // 索引在下次 ensure 時依新 revision 重建
  _recordsByMonth = null;
  _recordsIndexRev = -1;
}

function getMonthRecords() {
  const ym = currentYear + '-' + String(currentMonth + 1).padStart(2, '0');
  const key = ym + '-r' + _recordsRevision;
  if (_monthRecCache.key === key && _monthRecCache.list) return _monthRecCache.list;
  const byMonth = ensureRecordsByMonth();
  const list = (byMonth.get(ym) || []).slice();
  _monthRecCache = { key, list };
  return list;
}

function computeMonthSummary(list) {
  let income = 0, consumption = 0, ccPurchase = 0, repayment = 0, savings = 0, excludedNonCc = 0;
  const arr = list || getMonthRecords();
  for (let i = 0; i < arr.length; i++) {
    const r = arr[i];
    if (isTransfer(r) || isCollectReceivable(r)) continue;
    // 利息、戶口調整正數 → 計入收入
    if (isInterest(r) || isPositiveAdjustment(r)) {
      income += toMOP(r.amount, r.currency);
      continue;
    }
    // 戶口調整負數：不計入收入／支出
    if (isAdjustment(r)) continue;
    if (isSavings(r)) {
      savings += toMOP(r.amount, r.currency);
      continue;
    }
    if (isAdvance(r)) {
      const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
      if (selfAmt > 0) {
        const payAcc = findAccountById(r.accountId);
        const isCc = !!(payAcc && payAcc.type === '信用卡');
        if (isExcludeConsumption(r)) {
          if (!isCc) excludedNonCc += selfAmt;
        } else {
          consumption += selfAmt;
          if (isCc) ccPurchase += selfAmt;
        }
      }
      continue;
    }
    const amt = toMOP(r.amount, r.currency);
    if (r.type === 'income') income += amt;
    else if (isRepayment(r)) repayment += amt;
    else if (r.type === 'expense') {
      if (isExcludeConsumption(r)) {
        if (!isCreditCardPurchase(r)) excludedNonCc += amt;
      } else {
        consumption += amt;
        if (isCreditCardPurchase(r)) ccPurchase += amt;
      }
    }
  }
  const actual = consumption - ccPurchase + repayment + excludedNonCc;
  return { income, consumption, ccPurchase, repayment, savings, actual,
    balance: income - consumption - savings,
    cashflow: income - actual - savings };
}

function getMonthSummary() {
  const key = currentYear + '-' + currentMonth + '-r' + _recordsRevision;
  if (_monthSummaryCache.key === key && _monthSummaryCache.data) return _monthSummaryCache.data;
  const data = computeMonthSummary(getMonthRecords());
  _monthSummaryCache = { key, data };
  return data;
}

function getFilteredMonthRecords() {
  return getMonthRecords().filter(r => {
    if (filters.type && r.type !== filters.type) return false;
    if (filters.category && r.category !== filters.category) return false;
    if (filters.account && r.accountId !== filters.account && r.displayAccountId !== filters.account) return false;
    if (filters.currency && r.currency !== filters.currency) return false;
    return true;
  });
}

function populateFilterOptions() {
  const monthRecs = getMonthRecords();
  const cats = [...new Set(monthRecs.map(r => r.category).filter(Boolean))];
  const catSel = $('#filter-category');
  if (catSel) {
    catSel.innerHTML = '<option value="">全部</option>';
    cats.forEach(c => {
      const o = document.createElement('option');
      o.value = c; o.textContent = `${CATEGORY_ICONS[c] || ''} ${c}`;
      catSel.appendChild(o);
    });
    catSel.value = filters.category;
  }
  const accSel = $('#filter-account');
  if (accSel) {
    accSel.innerHTML = '<option value="">全部</option>';
    accounts.filter(a => a.type !== '電子錢包').forEach(a => {
      const o = document.createElement('option');
      o.value = a.id; o.textContent = `${ACCOUNT_TYPE_ICONS[a.type] || ''} ${a.name}`;
      accSel.appendChild(o);
    });
    accSel.value = filters.account;
  }
}

function renderMonthly() {
  $('#current-month-label').textContent = `${currentYear}年${currentMonth + 1}月`;
  const s = getMonthSummary();
  if ($('#summary-income')) $('#summary-income').textContent = formatMoney(s.income);
  $('#summary-expense').textContent = formatMoney(s.consumption);
  $('#summary-expense-all').textContent = formatMoney(s.actual);
  const balEl = $('#summary-balance');
  if (balEl) {
    balEl.textContent = formatMoney(s.balance);
    const balCard = balEl.closest('.card');
    if (balCard) balCard.classList.toggle('warn-negative', s.balance < 0);
  }
  const cashEl = $('#summary-cashflow');
  if (cashEl) {
    cashEl.textContent = formatMoney(s.cashflow);
    const cashCard = cashEl.closest('.card');
    if (cashCard) cashCard.classList.toggle('warn-negative', s.cashflow < 0);
  }
  bindSummaryDetailClicks();
  populateFilterOptions();
  renderMonthRecords();
  renderFilterChips();
  renderTemplatesBar();
}

/** 摘要卡點擊 → 明細列表 */
function bindSummaryDetailClicks() {
  const map = [
    ['card-summary-income', 'income'],
    ['card-summary-expense', 'consumption'],
    ['card-summary-expense-all', 'actual']
  ];
  map.forEach(([id, kind]) => {
    const el = $('#' + id);
    if (!el || el.dataset.boundSummary) return;
    el.dataset.boundSummary = '1';
    const go = () => openSummaryDetailModal(kind);
    el.addEventListener('click', go);
    el.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
  });
}

/**
 * kind: 'income' | 'consumption' | 'actual'
 * 列出本月對應流水
 */
function getSummaryDetailRecords(kind) {
  const list = [];
  getMonthRecords().forEach(r => {
    if (kind === 'income') {
      // 收入明細：一般收入 + 利息 + 戶口調整正數
      if (isInterest(r) || isPositiveAdjustment(r)) { list.push(r); return; }
      if (isAdjustment(r)) return;
      if (r.type === 'income' && !isTransfer(r) && !isCollectReceivable(r)) list.push(r);
      return;
    }
    if (isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (kind === 'consumption') {
      // 消費支出：不含還款、不含「不計消費」、代墊只計自費
      if (isRepayment(r)) return;
      if (isExcludeConsumption(r)) return;
      if (isAdvance(r)) {
        if ((Number(r.selfAmount) || 0) > 0) list.push(r);
        return;
      }
      if (r.type === 'expense') list.push(r);
      return;
    }
    if (kind === 'actual') {
      // 實際支出：非刷卡消費 + 還款 + 不計消費之非刷卡支出（代墊自費同理）
      if (isRepayment(r)) { list.push(r); return; }
      if (isAdvance(r)) {
        const selfAmt = Number(r.selfAmount) || 0;
        if (selfAmt <= 0) return;
        const payAcc = findAccountById(r.accountId);
        if (payAcc && payAcc.type === '信用卡') return; // 刷卡代墊待還款才計實際
        list.push(r);
        return;
      }
      if (r.type !== 'expense') return;
      if (isCreditCardPurchase(r)) return; // 刷卡消費待還款
      list.push(r);
    }
  });
  return list.sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.id).localeCompare(String(a.id))
  );
}

function openSummaryDetailModal(kind) {
  const titles = {
    income: '本月收入明細',
    consumption: '本月消費支出明細',
    actual: '本月實際支出明細'
  };
  const title = titles[kind] || '明細';
  const list = getSummaryDetailRecords(kind);
  const overlay = $('#cat-records-modal-overlay');
  const titleEl = $('#cat-records-title');
  const box = $('#cat-records-list');
  if (!overlay || !box) return;
  if (titleEl) titleEl.textContent = title;
  if (!list.length) {
    box.innerHTML = '<div class="empty-hint">本月尚無相關紀錄</div>';
  } else {
    let totalMop = 0;
    list.forEach(r => {
      if (kind === 'income') totalMop += toMOP(r.amount, r.currency);
      else if (isAdvance(r)) totalMop += toMOP(Number(r.selfAmount) || 0, r.currency);
      else totalMop += toMOP(r.amount, r.currency);
    });
    const byDate = {};
    list.forEach(r => {
      const d = String(r.date || '').slice(0, 10);
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(r);
    });
    let html = `<div class="custom-cat-records-title">合計 MOP ${formatMoney(totalMop)}（${list.length} 筆）</div>`;
    Object.keys(byDate).sort((a, b) => b.localeCompare(a)).forEach(date => {
      html += `<div class="day-group expanded">
        <div class="day-header"><span class="day-date">${date}</span></div>
        <div class="day-records">${byDate[date].map(r => buildRecordItemHtml(r)).join('')}</div>
      </div>`;
    });
    box.innerHTML = html;
    bindRecordActions(box);
  }
  overlay.classList.remove('hidden');
}
function closeCatRecordsModal() {
  $('#cat-records-modal-overlay')?.classList.add('hidden');
}

function renderMonthBars() {
  const byCat = {};
  getMonthRecords().forEach(r => {
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (isExcludeConsumption(r)) return;
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      const c = r.category || '其他';
      byCat[c] = (byCat[c] || 0) + toMOP(selfAmt, r.currency);
      return;
    }
    if (r.type !== 'expense') return;
    const c = r.category || '其他';
    byCat[c] = (byCat[c] || 0) + toMOP(r.amount, r.currency);
  });
  const sorted = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  if (!sorted.length) {
    $('#categoryBars').innerHTML = '';
    $('#no-chart-data').style.display = 'block';
    return;
  }
  $('#no-chart-data').style.display = 'none';
  renderBarList($('#categoryBars'), sorted.map(([c, v]) => ({
    label: `${CATEGORY_ICONS[c] || '🏷️'} ${c}`,
    value: v,
    category: c
  })));
}

function buildRecordItemHtml(r) {
  const icon = isTransfer(r) ? '⇄' : (isSavings(r) ? '🐷' : (CATEGORY_ICONS[r.category] || '🏷️'));
  const acc = findAccountById(r.displayAccountId || r.accountId);
  const toAcc = r.toAccountId ? findAccountById(r.toAccountId) : null;
  const wallet = r.viaWalletId ? findAccountById(r.viaWalletId) : null;
  const sign = isTransfer(r) || isCollectReceivable(r) ? '' : (r.type === 'income' ? '+' : '−');
  let amtText;
  let amtCls = '';
  if (isTransfer(r) || isCollectReceivable(r)) {
    amtText = `${formatMoney(r.amount)}→${formatMoney(r.toAmount ?? r.amount)}`;
    amtCls = '';
  } else if (isAdvance(r)) {
    const parts = [];
    if (r.selfAmount != null && Number(r.selfAmount) > 0) parts.push(`自${formatMoney(r.selfAmount)}`);
    if (r.recvAmount) parts.push(`收${formatMoney(r.recvAmount)}`);
    amtText = `−${formatMoney(r.amount)}` + (parts.length ? `(${parts.join(' ')})` : '');
    amtCls = 'expense';
  } else if (r.type === 'income' || isInterest(r)) {
    amtText = `${sign || '+'}${formatMoney(r.amount)}`;
    amtCls = 'income';
  } else {
    amtText = `${sign}${formatMoney(r.amount)}`;
    amtCls = 'expense';
  }
  const cur = r.currency || 'MOP';
  let metaParts = [];
  if (isTransfer(r) || isCollectReceivable(r)) {
    metaParts.push(`${acc ? escapeHtml(acc.name) : ''}→${toAcc ? escapeHtml(toAcc.name) : ''}`);
  } else {
    if (acc) metaParts.push(escapeHtml(acc.name));
    if (wallet) metaParts.push(escapeHtml(wallet.name));
  }
  if (r.note) {
    const n = String(r.note);
    metaParts.push(escapeHtml(n.length > 16 ? n.slice(0, 16) + '…' : n));
  }
  const meta = metaParts.filter(Boolean).join(' · ');
  const excludeBadge = isExcludeConsumption(r) ? '<span class="badge-exclude">不計消費</span>' : '';
  return `
    <div class="record-item compact" data-id="${r.id}" role="button" tabindex="0">
      <div class="record-main">
        <span class="record-category">${icon} ${escapeHtml(r.category)}${excludeBadge}</span>
        ${meta ? `<span class="record-meta">${meta}</span>` : ''}
      </div>
      <div class="record-right">
        <span class="record-amount ${amtCls}">${amtText} <span class="record-currency">${cur}</span></span>
      </div>
    </div>`;
}

let _pendingRecordId = null;

function closeAllEntryModals() {
  closeModal();
  if (typeof closeTransferModal === 'function') closeTransferModal();
  if (typeof closeRepayModal === 'function') closeRepayModal();
  if (typeof closeCollectModal === 'function') closeCollectModal();
}

/** 在新增／轉帳／還款／收回彈窗之間切換類型 */
function switchRecordEntryType(type) {
  closeAllEntryModals();
  if (type === 'transfer') {
    openTransferModal();
    return;
  }
  if (type === 'repay') {
    openRepayModal();
    return;
  }
  if (type === 'collect') {
    openCollectModal();
    return;
  }
  // 支出／收入 → 一般記帳表單
  openAddModal();
  currentType = type === 'income' ? 'income' : 'expense';
  $$('#record-form .type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.type === currentType);
  });
  if ($('#advance-toggle-row')) {
    $('#advance-toggle-row').classList.toggle('hidden', currentType === 'income');
    if (currentType === 'income') {
      if ($('#is-advance')) $('#is-advance').checked = false;
      if ($('#advance-fields')) $('#advance-fields').classList.add('hidden');
    }
  }
}

function highlightEntryTypeButtons(root, activeType) {
  if (!root) return;
  root.querySelectorAll('.entry-type-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.type === activeType);
  });
}

function bindEntryTypeButtons(root, activeType) {
  if (!root) return;
  highlightEntryTypeButtons(root, activeType);
  root.querySelectorAll('.entry-type-btn').forEach(btn => {
    if (btn.dataset.boundEntry) return;
    btn.dataset.boundEntry = '1';
    btn.addEventListener('click', e => {
      e.preventDefault();
      const t = btn.dataset.type;
      if (btn.classList.contains('active')) return;
      switchRecordEntryType(t);
    });
  });
}

function openRecordForEdit(id) {
  const rec = records.find(x => x.id === id);
  if (!rec) return;
  if (isTransfer(rec) && !isCollectReceivable(rec)) {
    openTransferModal(rec.id);
    return;
  }
  if (isCollectReceivable(rec)) {
    openCollectModal(rec.id);
    return;
  }
  openEditModal(id);
}

function openRecordActionModal(id) {
  const rec = records.find(x => x.id === id);
  if (!rec) return;
  _pendingRecordId = id;
  const body = $('#record-action-body');
  const title = $('#record-action-title');
  if (title) title.textContent = isAdvance(rec) ? '代墊紀錄' : (isCollectReceivable(rec) ? '收回紀錄' : (isTransfer(rec) ? '轉帳紀錄' : '紀錄'));
  if (body) {
    const amtCls = isTransfer(rec) || isCollectReceivable(rec) ? '' : (rec.type === 'income' ? 'income' : 'expense');
    const sign = isTransfer(rec) || isCollectReceivable(rec) ? '' : (rec.type === 'income' ? '+' : '−');
    body.innerHTML = `
      <div class="ra-amount ${amtCls}">${sign}${money(rec.currency, rec.amount)}</div>
      <div>${escapeHtml(rec.category || '')}${rec.note ? ' · ' + escapeHtml(rec.note) : ''}</div>
      <div style="margin-top:4px">${escapeHtml(rec.date || '')}</div>`;
  }
  $('#record-action-overlay')?.classList.remove('hidden');
}

function closeRecordActionModal() {
  const ov = $('#record-action-overlay');
  if (ov) ov.classList.add('hidden');
  _pendingRecordId = null;
}

/** 事件委派：只綁一次，避免每次 render 重複 addEventListener */
let _recordDelegationBound = false;
function bindRecordActions(el) {
  // 相容舊呼叫：若容器尚未掛委派，則對此容器做一次委派
  if (!el || el._recordDelegated) return;
  el._recordDelegated = true;
  el.addEventListener('click', e => {
    const dayHdr = e.target.closest('.day-group-header');
    if (dayHdr && el.contains(dayHdr)) {
      const g = dayHdr.closest('.day-group');
      if (g) {
        const willExpand = !g.classList.contains('expanded');
        g.classList.toggle('expanded', willExpand);
        dayHdr.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
        // 戶口流水（按月）已完整渲染，不可走日期懶載入，否則會清空當月流水
        if (willExpand && !g.classList.contains('ledger-month-group') && typeof ensureDayGroupBody === 'function') {
          ensureDayGroupBody(g);
        }
      }
      return;
    }
    const delBtn = e.target.closest('.delete[data-id]');
    if (delBtn && el.contains(delBtn)) {
      e.stopPropagation();
      if (!confirm('確定刪除此筆紀錄？')) return;
      deleteRecord(delBtn.dataset.id);
      return;
    }
    const editBtn = e.target.closest('.edit[data-id]');
    if (editBtn && el.contains(editBtn)) {
      e.stopPropagation();
      openRecordForEdit(editBtn.dataset.id);
      return;
    }
    const item = e.target.closest('.record-item[data-id], .ledger-item[data-id]');
    if (item && el.contains(item)) {
      e.stopPropagation();
      openRecordForEdit(item.dataset.id);
    }
  });
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const item = e.target.closest('.record-item[data-id], .ledger-item[data-id]');
    if (item && el.contains(item)) {
      e.preventDefault();
      openRecordForEdit(item.dataset.id);
    }
  });
}

function ensureGlobalRecordDelegation() {
  if (_recordDelegationBound) return;
  _recordDelegationBound = true;
  // 記帳列表、自訂分類流水、戶口明細等常見容器
  ['records-list', 'custom-cat-records', 'year-tag-detail', 'year-cat-detail', 'account-detail-ledger', 'budget-savings-list', 'cat-records-list'].forEach(id => {
    const node = document.getElementById(id);
    if (node) bindRecordActions(node);
  });
}

function setDayGroupsExpanded(expand) {
  const el = $('#records-list');
  if (!el) return;
  el.querySelectorAll('.day-group').forEach(g => {
    g.classList.toggle('expanded', !!expand);
    if (expand && typeof ensureDayGroupBody === 'function') ensureDayGroupBody(g);
  });
}

/** 懶載入：展開時才把該日流水寫入 DOM（從月份快取重建，不內嵌 JSON） */
function ensureDayGroupBody(group) {
  if (!group) return;
  // 戶口明細按月流水已預先寫入，勿用「日」懶載入覆蓋
  if (group.classList.contains('ledger-month-group')) return;
  const body = group.querySelector('.day-group-body');
  if (!body || body.dataset.filled === '1') return;
  const date = group.dataset.date;
  let dayRecs = [];
  if (date) {
    dayRecs = getFilteredMonthRecords().filter(r => {
      if (hideInterestInMonthly && isInterest(r)) return false;
      return String(r.date || '').slice(0, 10) === date;
    });
    dayRecs.sort((a, b) => {
      const ta = a.createdAt || a.date || '';
      const tb = b.createdAt || b.date || '';
      return tb.localeCompare(ta) || String(b.id).localeCompare(String(a.id));
    });
  }
  ensureAccountMap();
  body.innerHTML = dayRecs.length
    ? dayRecs.map(r => buildRecordItemHtml(r)).join('')
    : '<div class="empty-hint" style="padding:8px">無紀錄</div>';
  body.dataset.filled = '1';
  body.classList.remove('lazy-empty');
}

/** 只重繪某一天的 day-group（若尚不存在則退回全量 render） */
function refreshDayGroup(dateStr) {
  const el = $('#records-list');
  if (!el || !dateStr) { renderMonthRecords(); return; }
  const group = el.querySelector(`.day-group[data-date="${dateStr}"]`);
  if (!group) { renderMonthRecords(); return; }
  // 摘要可能變動，輕量更新本月數字
  try {
    const s = getMonthSummary();
    if ($('#summary-income')) $('#summary-income').textContent = formatMoney(s.income);
    if ($('#summary-expense')) $('#summary-expense').textContent = formatMoney(s.consumption);
    if ($('#summary-expense-all')) $('#summary-expense-all').textContent = formatMoney(s.actual);
    if ($('#summary-balance')) {
      $('#summary-balance').textContent = formatMoney(s.balance);
      const balCard = $('#summary-balance').closest('.card');
      if (balCard) balCard.classList.toggle('warn-negative', s.balance < 0);
    }
    if ($('#summary-cashflow')) {
      $('#summary-cashflow').textContent = formatMoney(s.cashflow);
      const cashCard = $('#summary-cashflow').closest('.card');
      if (cashCard) cashCard.classList.toggle('warn-negative', s.cashflow < 0);
    }
  } catch (_) {}
  // 重新算該日 stats + 清空 body 以便重新懶載
  const dayRecsAll = getFilteredMonthRecords().filter(r => String(r.date || '').slice(0, 10) === dateStr);
  const dayRecs = hideInterestInMonthly ? dayRecsAll.filter(r => !isInterest(r)) : dayRecsAll;
  let dayIncome = 0, dayExpense = 0, daySavings = 0, interestCount = 0;
  dayRecsAll.forEach(r => {
    if (isInterest(r)) {
      interestCount++;
      dayIncome += toMOP(r.amount, r.currency);
      return;
    }
    if (isTransfer(r) || isCollectReceivable(r)) return;
    if (isPositiveAdjustment(r)) {
      dayIncome += toMOP(r.amount, r.currency);
      return;
    }
    if (isAdjustment(r)) return;
    if (isSavings(r)) { daySavings += toMOP(r.amount, r.currency); return; }
    if (isAdvance(r)) {
      const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
      if (selfAmt > 0) dayExpense += selfAmt;
      return;
    }
    const amt = toMOP(r.amount, r.currency);
    if (r.type === 'income') dayIncome += amt;
    else if (r.type === 'expense' && !isRepayment(r)) dayExpense += amt;
  });
  const titleEl = group.querySelector('.day-group-title');
  const statsEl = group.querySelector('.day-group-stats');
  const weekdayNames = ['日','一','二','三','四','五','六'];
  let weekday = '';
  try { weekday = weekdayNames[new Date(dateStr + 'T00:00:00').getDay()]; } catch (_) {}
  if (titleEl) {
    const chev = titleEl.querySelector('.day-chevron');
    const chevHtml = chev ? chev.outerHTML : '<span class="day-chevron">▼</span>';
    const intHint = (hideInterestInMonthly && interestCount)
      ? `<span class="day-interest-hint">利息 ${interestCount}</span>` : '';
    titleEl.innerHTML = `${chevHtml} ${dateStr}（週${weekday}）· ${dayRecs.length} 筆 ${intHint}`;
  }
  if (statsEl) {
    statsEl.innerHTML = `
      ${dayIncome ? `<span class="inc">＋${formatMoney(dayIncome)}</span>` : ''}
      ${dayExpense ? `<span class="exp">−${formatMoney(dayExpense)}</span>` : ''}
      ${daySavings ? `<span class="sav">🐷${formatMoney(daySavings)}</span>` : ''}`;
  }
  const body = group.querySelector('.day-group-body');
  if (body) {
    body.dataset.filled = '0';
    if (group.classList.contains('expanded')) {
      ensureDayGroupBody(group);
    } else {
      body.innerHTML = '';
      body.classList.add('lazy-empty');
      body.dataset.lazyHint = '點擊展開';
    }
  }
}

function slimRecordForLazy(r) { return r; }


function renderMonthRecords() {
  const listAll = getFilteredMonthRecords().slice().sort((a, b) => {
    const ta = a.createdAt || a.date || '';
    const tb = b.createdAt || b.date || '';
    return tb.localeCompare(ta) || String(b.id).localeCompare(String(a.id));
  });
  const list = hideInterestInMonthly ? listAll.filter(r => !isInterest(r)) : listAll;
  const el = $('#records-list');
  if (!el) return;
  const expandBtn = $('#btn-expand-all-days');
  const collapseBtn = $('#btn-collapse-all-days');
  if (!list.length && !(hideInterestInMonthly && listAll.some(isInterest))) {
    el.innerHTML = '';
    const noEl = $('#no-records');
    if (noEl) {
      noEl.style.display = 'block';
      noEl.textContent = getMonthRecords().length ? '沒有符合篩選的紀錄' : '本月尚無紀錄';
    }
    if (expandBtn) expandBtn.classList.add('hidden');
    if (collapseBtn) collapseBtn.classList.add('hidden');
    return;
  }
  const noEl = $('#no-records');
  if (noEl) noEl.style.display = 'none';

  // Group by date (YYYY-MM-DD) — 顯示用 list；統計含利息計數用 listAll
  const byDate = {};
  const interestByDate = {};
  list.forEach(r => {
    const d = String(r.date || '').slice(0, 10);
    if (!byDate[d]) byDate[d] = [];
    byDate[d].push(r);
  });
  if (hideInterestInMonthly) {
    listAll.forEach(r => {
      if (!isInterest(r)) return;
      const d = String(r.date || '').slice(0, 10);
      interestByDate[d] = (interestByDate[d] || 0) + 1;
      if (!byDate[d]) byDate[d] = []; // 僅有利息的日期也顯示 header
    });
  }
  const dates = Object.keys(byDate).sort((a, b) => b.localeCompare(a));
  if (expandBtn) expandBtn.classList.toggle('hidden', dates.length < 2);
  if (collapseBtn) collapseBtn.classList.toggle('hidden', dates.length < 2);
  const frag = document.createDocumentFragment();
  const weekdayNames = ['日','一','二','三','四','五','六'];
  ensureAccountMap();

  // 資料量大時減少預設展開天數
  const defaultExpandCount = list.length > 200 ? 1 : (list.length > 80 ? 2 : 3);

  dates.forEach((date, idx) => {
    const dayRecs = byDate[date] || [];
    let dayIncome = 0, dayExpense = 0, daySavings = 0;
    // 日統計用 listAll（含被隱藏的利息），確保收入含所有 + 數
    const dayRecsForStats = listAll.filter(r => String(r.date || '').slice(0, 10) === date);
    dayRecsForStats.forEach(r => {
      if (isTransfer(r) || isCollectReceivable(r)) return;
      if (isInterest(r) || isPositiveAdjustment(r)) {
        dayIncome += toMOP(r.amount, r.currency);
        return;
      }
      if (isAdjustment(r)) return;
      if (isSavings(r)) { daySavings += toMOP(r.amount, r.currency); return; }
      if (isAdvance(r)) {
        const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
        if (selfAmt > 0) dayExpense += selfAmt;
        return;
      }
      const amt = toMOP(r.amount, r.currency);
      if (r.type === 'income') dayIncome += amt;
      else if (r.type === 'expense' && !isRepayment(r)) dayExpense += amt;
    });
    const interestCount = interestByDate[date] || 0;
    const group = document.createElement('div');
    const forceExpand = _pendingExpandDate && date === _pendingExpandDate;
    const shouldExpand = forceExpand || (!_pendingExpandDate && idx < defaultExpandCount);
    group.className = 'day-group' + (shouldExpand ? ' expanded' : '') + ' day-alt-' + (idx % 2);
    group.dataset.date = date;
    const weekday = weekdayNames[new Date(date + 'T00:00:00').getDay()];
    const intHint = interestCount
      ? `<span class="day-interest-hint">利息 ${interestCount}</span>` : '';
    // 收合：不寫入流水 DOM；展開：立即填入
    const bodyHtml = shouldExpand
      ? dayRecs.map(r => buildRecordItemHtml(r)).join('')
      : '';
    group.innerHTML = `
      <button type="button" class="day-group-header">
        <span class="day-group-title">
          <span class="day-chevron">▼</span>
          ${date}（週${weekday}）· ${dayRecs.length} 筆 ${intHint}
        </span>
        <span class="day-group-stats">
          ${dayIncome ? `<span class="inc">＋${formatMoney(dayIncome)}</span>` : ''}
          ${dayExpense ? `<span class="exp">−${formatMoney(dayExpense)}</span>` : ''}
          ${daySavings ? `<span class="sav">🐷${formatMoney(daySavings)}</span>` : ''}
        </span>
      </button>
      <div class="day-group-body${shouldExpand ? '' : ' lazy-empty'}" data-filled="${shouldExpand ? '1' : '0'}" ${shouldExpand ? '' : 'data-lazy-hint="點擊展開"'}>
        ${bodyHtml}
      </div>`;
    frag.appendChild(group);
  });

  el.innerHTML = '';
  el.appendChild(frag);
  bindRecordActions(el);
  if (_pendingExpandDate) {
    const target = el.querySelector(`.day-group[data-date="${_pendingExpandDate}"]`);
    if (target) {
      target.classList.add('expanded');
      ensureDayGroupBody(target);
      try { target.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
    }
    _pendingExpandDate = null;
  }
}

function getYearRecords() {
  const y = String(currentYear);
  const byMonth = ensureRecordsByMonth();
  const out = [];
  byMonth.forEach((arr, key) => {
    if (key.slice(0, 4) === y) {
      for (let i = 0; i < arr.length; i++) out.push(arr[i]);
    }
  });
  // 若索引異常空但 records 有資料，fallback
  if (!out.length && records.length) {
    return records.filter(r => {
      const d = String(r.date || '');
      if (d.length >= 4) return d.slice(0, 4) === y;
      const dt = new Date(r.date);
      return !Number.isNaN(dt.getTime()) && dt.getFullYear() === currentYear;
    });
  }
  return out;
}


// ========== 標籤 (Hashtags) ==========
function parseTagsFromText(text) {
  if (!text) return [];
  const tags = [];
  const re = /#([\w\u4e00-\u9fff\u3400-\u4dbf\-]+)/g;
  let m;
  while ((m = re.exec(String(text))) !== null) {
    const t = m[1].trim();
    if (t && !tags.includes(t)) tags.push(t);
  }
  return tags;
}
function normalizeTagList(arr) {
  if (!Array.isArray(arr)) return [];
  const out = [];
  arr.forEach(t => {
    const s = String(t || '').replace(/^#/, '').trim();
    if (s && !out.includes(s)) out.push(s);
  });
  return out;
}
function getRecordTags(r) {
  if (!r) return [];
  const fromField = normalizeTagList(r.tags);
  if (fromField.length) return fromField;
  // 相容：從 note 解析
  return parseTagsFromText(r.note || '');
}
function tagsToInputValue(tags) {
  return (tags || []).map(t => '#' + t).join(' ');
}
function parseTagsInput(val) {
  const raw = String(val || '').trim();
  if (!raw) return [];
  // 支援「#a #b」或「a, b」或空白分隔
  const parts = raw.split(/[\s,，]+/).map(s => s.replace(/^#/, '').trim()).filter(Boolean);
  return normalizeTagList(parts);
}

let selectedYearTag = null;
let selectedYearCategory = null;

/** 年度分類點選 → 顯示該分類全年支出流水 */
function renderYearCategoryDetail(byCat) {
  const detailEl = $('#year-cat-detail');
  if (!detailEl) return;
  if (!selectedYearCategory) {
    detailEl.innerHTML = '<p class="cat-sum-hint">點選上方分類可查看該分類全年支出流水</p>';
    return;
  }
  const cat = selectedYearCategory;
  const list = [];
  getYearRecords().forEach(r => {
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      if ((r.category || '其他') !== cat) return;
      list.push(r);
      return;
    }
    if (r.type !== 'expense') return;
    if ((r.category || '其他') !== cat) return;
    list.push(r);
  });
  list.sort((a, b) =>
    String(b.date || '').localeCompare(String(a.date || '')) ||
    String(b.id).localeCompare(String(a.id))
  );
  const total = (byCat && byCat[cat] != null) ? byCat[cat] : list.reduce((s, r) => {
    if (isAdvance(r)) return s + toMOP(Number(r.selfAmount) || 0, r.currency);
    return s + toMOP(r.amount, r.currency);
  }, 0);
  let html = `<div class="custom-cat-records-title">${CATEGORY_ICONS[cat] || '🏷️'} ${escapeHtml(cat)} · 本年合計 MOP ${formatMoney(total)}（${list.length} 筆）</div>`;
  if (!list.length) {
    html += '<div class="empty-hint">尚無流水</div>';
  } else {
    const byDate = {};
    list.forEach(r => {
      const d = String(r.date || '').slice(0, 10);
      if (!byDate[d]) byDate[d] = [];
      byDate[d].push(r);
    });
    Object.keys(byDate).sort((a, b) => b.localeCompare(a)).forEach(date => {
      html += `<div class="day-group expanded">
        <div class="day-header"><span class="day-date">${date}</span></div>
        <div class="day-records">${byDate[date].map(r => buildRecordItemHtml(r)).join('')}</div>
      </div>`;
    });
  }
  detailEl.innerHTML = html;
  bindRecordActions(detailEl);
  try { detailEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (_) {}
}

function renderYearTags() {
  const listEl = $('#year-tags-list');
  const detailEl = $('#year-tag-detail');
  const noEl = $('#no-year-tags');
  if (!listEl) return;
  const byTag = {};
  const recsByTag = {};
  getYearRecords().forEach(r => {
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    let amt = 0;
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      amt = toMOP(selfAmt, r.currency);
    } else if (r.type === 'expense') {
      amt = toMOP(r.amount, r.currency);
    } else {
      return;
    }
    const tags = getRecordTags(r);
    if (!tags.length) return;
    tags.forEach(t => {
      byTag[t] = (byTag[t] || 0) + amt;
      if (!recsByTag[t]) recsByTag[t] = [];
      recsByTag[t].push(r);
    });
  });
  const tags = Object.keys(byTag).sort((a, b) => byTag[b] - byTag[a]);
  if (!tags.length) {
    listEl.innerHTML = '';
    if (detailEl) detailEl.innerHTML = '';
    if (noEl) noEl.style.display = 'block';
    return;
  }
  if (noEl) noEl.style.display = 'none';
  if (selectedYearTag && !byTag[selectedYearTag]) selectedYearTag = null;
  listEl.innerHTML = tags.map(t => {
    const on = selectedYearTag === t;
    return `<button type="button" class="tag-chip${on ? ' active' : ''}" data-tag="${escapeHtml(t)}">
      <span>#${escapeHtml(t)}</span>
      <span class="tag-amt">${formatMoney(byTag[t])}</span>
    </button>`;
  }).join('');
  listEl.querySelectorAll('.tag-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.tag;
      selectedYearTag = selectedYearTag === t ? null : t;
      renderYearTags();
    });
  });
  if (detailEl) {
    if (!selectedYearTag) {
      detailEl.innerHTML = '<p class="cat-sum-hint">點選上方標籤可查看該專案本年合計與流水</p>';
    } else {
      const list = (recsByTag[selectedYearTag] || []).slice().sort((a, b) =>
        String(b.date || '').localeCompare(String(a.date || '')) || String(b.id).localeCompare(String(a.id)));
      const total = byTag[selectedYearTag] || 0;
      let html = `<div class="custom-cat-records-title">#${escapeHtml(selectedYearTag)} · 本年合計 MOP ${formatMoney(total)}（${list.length} 筆）</div>`;
      if (!list.length) {
        html += '<div class="empty-hint">尚無流水</div>';
      } else {
        const byDate = {};
        list.forEach(r => {
          const d = String(r.date || '').slice(0, 10);
          if (!byDate[d]) byDate[d] = [];
          byDate[d].push(r);
        });
        Object.keys(byDate).sort((a, b) => b.localeCompare(a)).forEach(date => {
          html += `<div class="day-group expanded">
            <div class="day-header"><span class="day-date">${date}</span></div>
            <div class="day-records">${byDate[date].map(r => buildRecordItemHtml(r)).join('')}</div>
          </div>`;
        });
      }
      detailEl.innerHTML = html;
      bindRecordActions(detailEl);
    }
  }
}


function renderYearly() {
  $('#current-year-label').textContent = `${currentYear}年`;
  selectedYearCategory = null;
  const yearRecs = getYearRecords();
  let income = 0, consumption = 0, savings = 0;
  const monthsInc = Array(12).fill(0);
  const monthsExp = Array(12).fill(0);
  const monthsSav = Array(12).fill(0);
  // 實際支出：一般支出（非刷卡）+ 還款；結餘用此計算
  const monthsActual = Array(12).fill(0);
  yearRecs.forEach(r => {
    if (isTransfer(r) || isCollectReceivable(r)) return;
    const m = new Date(r.date).getMonth();
    if (isInterest(r) || isPositiveAdjustment(r)) {
      const amt = toMOP(r.amount, r.currency);
      income += amt; monthsInc[m] += amt;
      return;
    }
    if (isAdjustment(r)) return;
    if (isSavings(r)) {
      const amt = toMOP(r.amount, r.currency);
      savings += amt; monthsSav[m] += amt;
      return;
    }
    if (isExcludeConsumption(r)) {
      // 不計消費：仍計入非刷卡實際支出
      if (isAdvance(r)) {
        const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
        if (selfAmt > 0) {
          const payAcc = findAccountById(r.accountId);
          if (!(payAcc && payAcc.type === '信用卡')) monthsActual[m] += selfAmt;
        }
      } else if (r.type === 'expense' && !isRepayment(r) && !isCreditCardPurchase(r)) {
        monthsActual[m] += toMOP(r.amount, r.currency);
      }
      return;
    }
    if (isAdvance(r)) {
      const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
      if (selfAmt > 0) {
        consumption += selfAmt;
        monthsExp[m] += selfAmt;
        const payAcc = accounts.find(a => a.id === r.accountId);
        // 刷卡代墊自費不計入實際支出（待還款才計）
        if (!(payAcc && payAcc.type === '信用卡')) monthsActual[m] += selfAmt;
      }
      return;
    }
    const amt = toMOP(r.amount, r.currency);
    if (r.type === 'income') { income += amt; monthsInc[m] += amt; }
    else if (isRepayment(r)) { monthsActual[m] += amt; /* 還款不計入消費支出，但計入實際支出 */ }
    else if (r.type === 'expense') {
      consumption += amt;
      monthsExp[m] += amt;
      if (!isCreditCardPurchase(r)) monthsActual[m] += amt;
    }
  });
  $('#year-income').textContent = money('MOP', income);
  $('#year-expense').textContent = money('MOP', consumption);
  // 年度現金流結餘：收入 − 實際支出 − 存錢（與各月明細一致）
  const yearActual = monthsActual.reduce((s, v) => s + v, 0);
  $('#year-balance').textContent = money('MOP', income - yearActual - savings);

  const byCat = {};
  yearRecs.forEach(r => {
    if (isRepayment(r) || isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
    if (isAdvance(r)) {
      const selfAmt = Number(r.selfAmount) || 0;
      if (selfAmt <= 0) return;
      const c = r.category || '其他';
      byCat[c] = (byCat[c] || 0) + toMOP(selfAmt, r.currency);
      return;
    }
    if (r.type !== 'expense') return;
    const c = r.category || '其他';
    byCat[c] = (byCat[c] || 0) + toMOP(r.amount, r.currency);
  });
  if (!Object.keys(byCat).length) {
    $('#yearlyCategoryBars').innerHTML = '';
    $('#no-year-cat-data').style.display = 'block';
    const ycd = $('#year-cat-detail');
    if (ycd) ycd.innerHTML = '';
    selectedYearCategory = null;
  } else {
    $('#no-year-cat-data').style.display = 'none';
    const sorted = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
    renderBarList($('#yearlyCategoryBars'), sorted.map(([c, v]) => ({
      label: `${CATEGORY_ICONS[c] || '🏷️'} ${c}`,
      value: v,
      category: c,
      onClick: () => {
        selectedYearCategory = selectedYearCategory === c ? null : c;
        renderYearCategoryDetail(byCat);
      }
    })));
    renderYearCategoryDetail(byCat);
  }

  renderYearCustomCatSum(byCat);
  selectedYearTag = null;
  renderYearTags();

  const listEl = $('#yearly-months-list');
  let rows = '';
  let sumDeposit = 0, sumPrivate = 0;
  const MONTHLY_SAVE_BASE = 10000; // 每月固定存款目標
  for (let m = 0; m < 12; m++) {
    if (!monthsInc[m] && !monthsExp[m] && !monthsSav[m] && !monthsActual[m]) continue;
    // 可用於存款的金額＝收入 − 實際支出（不含「存錢」分類）
    const available = monthsInc[m] - monthsActual[m];
    // 存款：目標 10000；不夠則以餘額為存款，超過仍只計 10000
    const deposit = Math.min(MONTHLY_SAVE_BASE, Math.max(0, available));
    // 私人存款：超出 10000 目標的部分（僅正數時顯示）
    const privateDep = available - MONTHLY_SAVE_BASE;
    const showPrivate = privateDep > 0;
    const depCls = deposit > 0 ? 'inc' : '';
    sumDeposit += deposit;
    if (showPrivate) sumPrivate += privateDep;
    const privateCell = showPrivate
      ? `<td class="inc">${formatMoney(privateDep)}</td>`
      : `<td class="account-meta">—</td>`;
    rows += `<tr>
      <td><span class="month-full">${currentYear}年${m + 1}月</span><span class="month-short">${m + 1}月</span></td>
      <td class="${depCls}">${formatMoney(deposit)}</td>
      ${privateCell}
    </tr>`;
  }
  if (!rows) {
    listEl.innerHTML = '<div class="empty-hint">本年尚無紀錄</div>';
  } else {
    const totalDepCls = sumDeposit > 0 ? 'inc' : '';
    const totalPrivateCell = sumPrivate > 0
      ? `<td class="inc">${formatMoney(sumPrivate)}</td>`
      : `<td class="account-meta">—</td>`;
    rows += `<tr class="month-table-total">
      <td>總計</td>
      <td class="${totalDepCls}">${formatMoney(sumDeposit)}</td>
      ${totalPrivateCell}
    </tr>`;
    listEl.innerHTML = `<div class="table-wrap"><table class="month-table">
      <thead><tr><th>月份</th><th>存款</th><th>私人存款</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>`;
  }
}

const YEAR_CUSTOM_CAT_SUM_KEY = 'accounting_year_custom_cat_sum_v1';
function loadYearCustomCatSum() {
  return loadJSON(YEAR_CUSTOM_CAT_SUM_KEY, []);
}
function saveYearCustomCatSum(cats) {
  saveJSON(YEAR_CUSTOM_CAT_SUM_KEY, cats);
}
function renderYearCustomCatSum(byCat) {
  const box = $('#year-custom-cat-sum');
  if (!box) return;
  // 自訂加總獨立彙總（含信用卡還款），不沿用圖表 byCat（圖表仍不含還款）
  {
    byCat = {};
    getYearRecords().forEach(r => {
      if (isCollectReceivable(r) || isInterest(r) || isTransfer(r) || isSavings(r) || isAdjustment(r)) return;
      if (isAdvance(r)) {
        const selfAmt = Number(r.selfAmount) || 0;
        if (selfAmt <= 0) return;
        const c = r.category || '其他';
        byCat[c] = (byCat[c] || 0) + toMOP(selfAmt, r.currency);
        return;
      }
      if (isRepayment(r)) {
        const c = r.category || '信用卡還款';
        byCat[c] = (byCat[c] || 0) + toMOP(r.amount, r.currency);
        return;
      }
      if (r.type !== 'expense') return;
      const c = r.category || '其他';
      byCat[c] = (byCat[c] || 0) + toMOP(r.amount, r.currency);
    });
  }
  const selected = new Set(loadYearCustomCatSum());
  const cats = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a]);
  if (!cats.length) {
    box.innerHTML = '<div class="empty-hint">本年尚無支出可加總</div>';
    return;
  }
  let total = 0;
  const chips = cats.map(c => {
    const on = selected.has(c);
    if (on) total += byCat[c];
    return `<label class="cat-sum-chip${on ? ' active' : ''}">
      <input type="checkbox" data-cat="${escapeHtml(c)}" ${on ? 'checked' : ''}>
      <span>${CATEGORY_ICONS[c] || '🏷️'} ${escapeHtml(c)}</span>
      <span class="cat-sum-amt">${formatMoney(byCat[c])}</span>
    </label>`;
  }).join('');
  box.innerHTML = `
    <div class="cat-sum-chips">${chips}</div>
    <div class="cat-sum-total">已選合計：<strong>MOP ${formatMoney(total)}</strong></div>`;
  box.querySelectorAll('input[type=checkbox]').forEach(cb => {
    cb.addEventListener('change', () => {
      const next = [...box.querySelectorAll('input[type=checkbox]:checked')].map(x => x.dataset.cat);
      saveYearCustomCatSum(next);
      renderYearCustomCatSum();
    });
  });
}

/** 計入淨額的戶口（不含電子錢包、信用卡） */
function netAssetAccounts() {
  return accounts.filter(a => a.type !== '電子錢包' && a.type !== '信用卡' && a.type !== '應收帳款');
}

/** 流水排序：先依記帳日期（新→舊），同日再依輸入時間 createdAt（新→舊） */
function sortByInputTime(a, b) {
  const da = String(a.date || '').slice(0, 10);
  const db = String(b.date || '').slice(0, 10);
  const byDate = db.localeCompare(da);
  if (byDate !== 0) return byDate;
  const ta = a.createdAt || '';
  const tb = b.createdAt || '';
  if (ta || tb) {
    const byTime = String(tb).localeCompare(String(ta));
    if (byTime !== 0) return byTime;
  }
  return String(b.id || '').localeCompare(String(a.id || ''));
}

function getAccountLedger(accountId, monthKey = '') {
  return records
    .filter(r => {
      const hit =
        r.accountId === accountId ||
        r.displayAccountId === accountId ||
        r.repayToId === accountId ||
        r.toAccountId === accountId;
      if (!hit) return false;
      if (monthKey && String(r.date || '').slice(0, 7) !== monthKey) return false;
      return true;
    })
    .sort(sortByInputTime);
}

function ledgerMonthOptions(accountId, isWallet) {
  const all = isWallet
    ? records.filter(r => r.viaWalletId === accountId)
    : records.filter(r =>
        r.accountId === accountId ||
        r.displayAccountId === accountId ||
        r.repayToId === accountId ||
        r.toAccountId === accountId
      );
  const months = [...new Set(all.map(r => String(r.date || '').slice(0, 7)).filter(Boolean))].sort().reverse();
  return months;
}

/** 在指定戶口視角下，轉帳／收支的正負與顯示金額 */
function ledgerAmountView(r, accountId) {
  if (isTransfer(r)) {
    if (r.toAccountId === accountId) {
      return { sign: '+', cls: 'income', amount: r.toAmount ?? r.amount, currency: r.toCurrency || r.currency };
    }
    // 轉出
    return { sign: '−', cls: 'expense', amount: r.amount, currency: r.currency };
  }
  // 信用卡流水：還款減少欠款 → 顯示為 +
  if (isRepayment(r) && r.repayToId === accountId) {
    return { sign: '+', cls: 'income', amount: r.amount, currency: r.currency };
  }
  if (r.type === 'income') return { sign: '+', cls: 'income', amount: r.amount, currency: r.currency };
  return { sign: '−', cls: 'expense', amount: r.amount, currency: r.currency };
}

function renderAccounts() {
  const bankNets = { MOP: 0, HKD: 0, CNY: 0 };
  const creditNets = { MOP: 0, HKD: 0, CNY: 0 };
  const investNets = { MOP: 0, HKD: 0, CNY: 0 };
  accounts.forEach(a => {
    const b = a.balances || {};
    const mop = Number(b.MOP) || 0;
    const hkd = Number(b.HKD) || 0;
    const cny = Number(b.CNY) || 0;
    if (a.type === '銀行') {
      bankNets.MOP += mop; bankNets.HKD += hkd; bankNets.CNY += cny;
    } else if (a.type === '信用卡') {
      creditNets.MOP += mop; creditNets.HKD += hkd; creditNets.CNY += cny;
    } else if (a.type === '投資' || a.type === '其他') {
      investNets.MOP += mop; investNets.HKD += hkd; investNets.CNY += cny;
    }
  });
  const set3 = (prefix, nets) => {
    const m = $('#' + prefix + '-mop');
    const h = $('#' + prefix + '-hkd');
    const c = $('#' + prefix + '-cny');
    if (m) m.textContent = formatMoney(nets.MOP);
    if (h) h.textContent = formatMoney(nets.HKD);
    if (c) c.textContent = formatMoney(nets.CNY);
  };
  set3('bank', bankNets);
  set3('credit', creditNets);
  // legacy net-* (銀行+投資+其他，不含信用卡)
  const legacy = {
    MOP: bankNets.MOP + investNets.MOP,
    HKD: bankNets.HKD + investNets.HKD,
    CNY: bankNets.CNY + investNets.CNY
  };
  set3('net', legacy);
  const bankTotalMop = toMOP(bankNets.MOP, 'MOP') + toMOP(bankNets.HKD, 'HKD') + toMOP(bankNets.CNY, 'CNY');
  const creditTotalMop = toMOP(creditNets.MOP, 'MOP') + toMOP(creditNets.HKD, 'HKD') + toMOP(creditNets.CNY, 'CNY');
  const investTotalMop = toMOP(investNets.MOP, 'MOP') + toMOP(investNets.HKD, 'HKD') + toMOP(investNets.CNY, 'CNY');
  if ($('#bank-section-total')) $('#bank-section-total').textContent = money('MOP', bankTotalMop);
  if ($('#credit-section-total')) $('#credit-section-total').textContent = money('MOP', creditTotalMop);
  if ($('#invest-section-total')) $('#invest-section-total').textContent = money('MOP', investTotalMop);
  if ($('#net-total-mop')) $('#net-total-mop').textContent = money('MOP', bankTotalMop + investTotalMop);

  function fillAccountGrid(containerSel, emptySel, list) {
    const container = $(containerSel);
    const noEl = $(emptySel);
    if (!container) return;
    container.innerHTML = '';
    container.classList.add('accounts-grid');
    if (!list.length) {
      if (noEl) noEl.style.display = 'block';
      return;
    }
    if (noEl) noEl.style.display = 'none';
    list.forEach(a => {
      const prim = accountPrimaryBalance(a);
      const pinned = isAccountPinned(a.id);
      const item = document.createElement('div');
      item.className = 'account-grid-card' + (pinned ? ' pinned' : '');
      item.dataset.id = a.id;
      item.setAttribute('role', 'button');
      item.tabIndex = 0;
      item.draggable = true;
      const negCls = prim.amount < 0 ? ' neg' : '';
      item.innerHTML = `
        ${pinned ? '<span class="pin-badge" title="已釘選">📌</span>' : ''}
        <div class="account-grid-name">${escapeHtml(a.name)}</div>
        <div class="account-grid-bal${negCls}">${money(prim.currency, prim.amount)}</div>`;
      container.appendChild(item);
    });
    container.querySelectorAll('.account-grid-card').forEach(item => {
      const open = () => openAccountDetailModal(item.dataset.id);
      item.addEventListener('click', open);
      item.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
      });
    });
    bindAccountCardDrag(container);
  }

  fillAccountGrid('#accounts-bank-list', '#no-bank-accounts',
    sortAccountsForDisplay(accounts.filter(a => a.type === '銀行')));
  fillAccountGrid('#accounts-credit-list', '#no-credit-accounts',
    sortAccountsForDisplay(accounts.filter(a => a.type === '信用卡')));
  fillAccountGrid('#accounts-invest-list', '#no-invest-accounts',
    sortAccountsForDisplay(accounts.filter(a => a.type === '投資' || a.type === '其他')));

  // 其他：電子錢包、現金、應收帳款（雙欄網格）
  const OTHER_TYPES = ['電子錢包', '現金', '應收帳款'];
  let otherAccounts = [];
  OTHER_TYPES.forEach(type => {
    accounts.filter(a => a.type === type).forEach(a => otherAccounts.push(a));
  });
  otherAccounts = sortAccountsForDisplay(otherAccounts);
  const otherEl = $('#accounts-other-list');
  const noOther = $('#no-other-accounts');
  if (otherEl) {
    otherEl.innerHTML = '';
    otherEl.classList.add('accounts-grid');
    if (!otherAccounts.length) {
      if (noOther) noOther.style.display = 'block';
    } else {
      if (noOther) noOther.style.display = 'none';
      otherAccounts.forEach(a => {
        const isWallet = a.type === '電子錢包';
        const prim = accountPrimaryBalance(a);
        const pinned = isAccountPinned(a.id);
        const item = document.createElement('div');
        item.className = 'account-grid-card' + (pinned ? ' pinned' : '');
        item.dataset.id = a.id;
        item.setAttribute('role', 'button');
        item.tabIndex = 0;
        item.draggable = true;
        const negCls = !isWallet && prim.amount < 0 ? ' neg' : '';
        item.innerHTML = `
          ${pinned ? '<span class="pin-badge" title="已釘選">📌</span>' : ''}
          <div class="account-grid-name">${escapeHtml(a.name)}</div>
          <div class="account-grid-bal${negCls}">${isWallet ? '—' : money(prim.currency, prim.amount)}</div>`;
        otherEl.appendChild(item);
      });
      otherEl.querySelectorAll('.account-grid-card').forEach(item => {
        const open = () => openAccountDetailModal(item.dataset.id);
        item.addEventListener('click', open);
        item.addEventListener('keydown', e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
      });
      bindAccountCardDrag(otherEl);
    }
  }
}

/** 戶口卡片拖曳排序（同容器內） */
function bindAccountCardDrag(container) {
  if (!container || container.dataset.dragBound === '1') {
    // 重新 render 後需重綁，清掉舊 flag 時可直接綁
  }
  container.dataset.dragBound = '1';
  let dragId = null;
  let suppressClick = false;
  container.querySelectorAll('.account-grid-card').forEach(card => {
    card.addEventListener('dragstart', e => {
      dragId = card.dataset.id;
      card.classList.add('dragging');
      try {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', dragId);
      } catch (_) {}
    });
    card.addEventListener('dragend', () => {
      card.classList.remove('dragging');
      container.querySelectorAll('.account-grid-card.drag-over').forEach(c => c.classList.remove('drag-over'));
      dragId = null;
    });
    card.addEventListener('dragover', e => {
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'move'; } catch (_) {}
      const over = e.currentTarget;
      if (over.dataset.id !== dragId) over.classList.add('drag-over');
    });
    card.addEventListener('dragleave', e => {
      e.currentTarget.classList.remove('drag-over');
    });
    card.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      const target = e.currentTarget;
      target.classList.remove('drag-over');
      const fromId = dragId || (e.dataTransfer && e.dataTransfer.getData('text/plain'));
      const toId = target.dataset.id;
      if (!fromId || !toId || fromId === toId) return;
      // 以目前 DOM 順序為基準重排
      const ids = [...container.querySelectorAll('.account-grid-card')].map(c => c.dataset.id);
      const fromIdx = ids.indexOf(fromId);
      const toIdx = ids.indexOf(toId);
      if (fromIdx < 0 || toIdx < 0) return;
      ids.splice(fromIdx, 1);
      ids.splice(toIdx, 0, fromId);
      // 合併進全域 accountOrder（保留其他不在此列表的 id）
      const prev = getPref('accountOrder', []);
      const inSet = new Set(ids);
      const merged = ids.concat((Array.isArray(prev) ? prev : []).filter(id => !inSet.has(id)));
      setAccountOrder(merged);
      suppressClick = true;
      if (typeof renderAccounts === 'function') renderAccounts();
      else if (typeof renderAssets === 'function') renderAssets();
    });
    // 防止拖曳後觸發 click 開詳情
    card.addEventListener('click', e => {
      if (suppressClick) {
        e.preventDefault();
        e.stopImmediatePropagation();
        suppressClick = false;
      }
    }, true);
  });
}

function openAccountDetailModal(accountId) {
  const a = accounts.find(x => x.id === accountId);
  if (!a) return;
  expandedAccountId = accountId;
  _accountLedgerFilterMonth = '';
  const overlay = $('#account-detail-modal-overlay');
  if (!overlay) return;
  $('#account-detail-title').textContent = `${ACCOUNT_TYPE_ICONS[a.type] || ''} ${a.name}`;
  const b = a.balances || {};
  const isWallet = a.type === '電子錢包';
  const linked = isWallet && a.linkedBankId ? accounts.find(x => x.id === a.linkedBankId) : null;
  let summary = '';
  if (isWallet) {
    summary = `<div class="account-meta">電子錢包不計入淨額</div>
      <div class="account-meta">扣帳銀行：${linked ? escapeHtml(linked.name) : '未設定'}</div>`;
  } else {
    summary = currencyChipsHtml(b);
    if (a.type === '銀行' && a.interestRate > 0) {
      summary += `<div class="account-meta" style="margin-top:8px">年利率 ${a.interestRate}% · ${a.interestPeriod === 'daily' ? '日息' : a.interestPeriod === 'monthly' ? '月息' : '年息'}</div>`;
    }
    if (a.type === '信用卡') summary += ccBillingHtml(a);
    if (a.note) summary += `<div class="account-meta">${escapeHtml(a.note)}</div>`;
  }
  $('#account-detail-summary').innerHTML = summary;

  const pinBtn = $('#btn-account-detail-pin');
  if (pinBtn) {
    const pinned = isAccountPinned(a.id);
    pinBtn.textContent = pinned ? '📌 取消釘選' : '📌 釘選';
    pinBtn.classList.toggle('pinned', pinned);
    pinBtn.onclick = () => {
      const nowPinned = toggleAccountPin(a.id);
      pinBtn.textContent = nowPinned ? '📌 取消釘選' : '📌 釘選';
      pinBtn.classList.toggle('pinned', nowPinned);
      toast(nowPinned ? '已釘選戶口' : '已取消釘選', 'ok');
      if (currentPage === 'assets') renderAssets();
      else renderAccounts();
    };
  }
  const editBtn = $('#btn-account-detail-edit');
  const delBtn = $('#btn-account-detail-delete');
  editBtn.onclick = () => {
    closeAccountDetailModal();
    openEditAccountModal(a.id);
  };
  delBtn.onclick = () => {
    if (!confirm('確定刪除此戶口？')) return;
    accounts = accounts.filter(x => x.id !== a.id);
    saveAccountsLocal();
    queueAccountRemove(a.id);
    expandedAccountId = null;
    closeAccountDetailModal();
    toast('已刪除戶口', 'ok');
    if (currentPage === 'assets') renderAssets(); else renderAccounts();
  };

  renderAccountDetailLedger(a.id);
  overlay.classList.remove('hidden');
}

function closeAccountDetailModal() {
  $('#account-detail-modal-overlay')?.classList.add('hidden');
}

function buildLedgerItemHtml(r, accountId, isWallet) {
  const view = ledgerAmountView(r, accountId);
  const via = r.viaWalletId ? accounts.find(w => w.id === r.viaWalletId) : null;
  const other = isTransfer(r)
    ? (r.toAccountId === accountId
        ? accounts.find(x => x.id === r.accountId)
        : accounts.find(x => x.id === r.toAccountId))
    : null;
  const extra = isTransfer(r) && other
    ? ` · ${r.toAccountId === accountId ? '自' : '至'} ${escapeHtml(other.name)}`
    : (via && !isWallet ? ' · ' + escapeHtml(via.name) : '');
  return `<div class="ledger-item" data-id="${r.id}" role="button" tabindex="0">
    <span class="ledger-item-left">${r.date}<br><span class="account-meta">${escapeHtml(r.category)}${extra}${r.note ? ' · ' + escapeHtml(r.note) : ''}</span></span>
    <span class="ledger-item-right">
      <span class="record-amount ${view.cls}">${view.sign}${money(view.currency, view.amount)}</span>
    </span>
  </div>`;
}

let _accountLedgerFilterMonth = '';
let _accountLedgerViewId = '';

function renderAccountDetailLedger(accountId) {
  const a = accounts.find(x => x.id === accountId);
  const box = $('#account-detail-ledger');
  if (!a || !box) return;
  _accountLedgerViewId = accountId;
  const isWallet = a.type === '電子錢包';
  let ledger;
  if (isWallet) {
    ledger = records
      .filter(r => r.viaWalletId === a.id)
      .sort(sortByInputTime);
  } else {
    ledger = getAccountLedger(a.id, '');
  }
  // 依月份分組（新→舊）
  const byMonth = {};
  ledger.forEach(r => {
    const m = String(r.date || '').slice(0, 7);
    if (!m || m.length < 7) return;
    if (!byMonth[m]) byMonth[m] = [];
    byMonth[m].push(r);
  });
  const months = Object.keys(byMonth).sort((x, y) => y.localeCompare(x));

  // 月份篩選下拉
  const monthSel = $('#account-ledger-month-filter');
  if (monthSel) {
    const prev = _accountLedgerFilterMonth;
    monthSel.innerHTML = '<option value="">全部月份</option>';
    months.forEach(m => {
      const [y, mo] = m.split('-');
      const o = document.createElement('option');
      o.value = m;
      o.textContent = `${y}年${Number(mo)}月（${byMonth[m].length}）`;
      monthSel.appendChild(o);
    });
    if (prev && months.includes(prev)) {
      monthSel.value = prev;
      _accountLedgerFilterMonth = prev;
    } else {
      monthSel.value = '';
      _accountLedgerFilterMonth = '';
    }
    if (!monthSel.dataset.bound) {
      monthSel.dataset.bound = '1';
      monthSel.addEventListener('change', () => {
        _accountLedgerFilterMonth = monthSel.value || '';
        if (_accountLedgerViewId) renderAccountDetailLedger(_accountLedgerViewId);
      });
    }
  }

  const expandAllBtn = $('#btn-ledger-expand-all');
  const collapseAllBtn = $('#btn-ledger-collapse-all');
  if (expandAllBtn && !expandAllBtn.dataset.bound) {
    expandAllBtn.dataset.bound = '1';
    expandAllBtn.addEventListener('click', () => {
      box.querySelectorAll('.ledger-month-group').forEach(g => g.classList.add('expanded'));
    });
  }
  if (collapseAllBtn && !collapseAllBtn.dataset.bound) {
    collapseAllBtn.dataset.bound = '1';
    collapseAllBtn.addEventListener('click', () => {
      box.querySelectorAll('.ledger-month-group').forEach(g => g.classList.remove('expanded'));
    });
  }

  const showMonths = _accountLedgerFilterMonth
    ? months.filter(m => m === _accountLedgerFilterMonth)
    : months;

  if (!showMonths.length) {
    box.innerHTML = '<div class="ledger-empty">尚無流水紀錄</div>';
    return;
  }

  const newest = months[0];
  // 銀行／信用卡：預設全部收合，點月份才展開該月全部流水；篩選單一月份時自動展開
  const isBankOrCc = a.type === '銀行' || a.type === '信用卡';
  let html = '';
  showMonths.forEach((m, idx) => {
    const items = byMonth[m];
    let netMop = 0;
    let inMop = 0;
    let outMop = 0;
    items.forEach(r => {
      const view = ledgerAmountView(r, a.id);
      const mop = toMOP(Number(view.amount) || 0, view.currency);
      if (view.sign === '+') {
        inMop += mop;
        netMop += mop;
      } else {
        outMop += mop;
        netMop -= mop;
      }
    });
    const [y, mo] = m.split('-');
    const label = `${y}年${Number(mo)}月`;
    let expanded;
    if (_accountLedgerFilterMonth) expanded = true;
    else if (isBankOrCc) expanded = false; // 點按月份才展開
    else expanded = (m === newest);
    const netCls = netMop > 0.009 ? 'inc' : netMop < -0.009 ? 'exp' : '';
    const netSign = netMop > 0.009 ? '+' : '';
    const statsHtml = `<span class="inc">+${formatMoney(inMop)}</span>
      <span class="exp">−${formatMoney(outMop)}</span>
      <span class="${netCls}">月結餘 ${netSign}${money('MOP', netMop)}</span>`;
    html += `<div class="day-group ledger-month-group${expanded ? ' expanded' : ''} day-alt-${idx % 2}" data-month="${m}">
      <button type="button" class="day-group-header" aria-expanded="${expanded ? 'true' : 'false'}">
        <span class="day-group-title"><span class="day-chevron">▾</span> ${label} <span class="account-meta">（${items.length}）</span></span>
        <span class="day-group-stats">${statsHtml}</span>
      </button>
      <div class="day-group-body" data-filled="1">
        ${items.map(r => buildLedgerItemHtml(r, a.id, isWallet)).join('')}
      </div>
    </div>`;
  });
  box.innerHTML = html;
  // 展開／收合由 bindRecordActions 統一處理（避免重複 toggle 互相抵消）
  bindRecordActions(box);
}


function populateAccountSelect(selectedId = '') {
  const sel = $('#record-account');
  sel.innerHTML = '<option value="">請選擇戶口</option>';
  // 排序：電子支付 → 信用卡 → 銀行 → 現金（不顯示投資／其他）
  let firstWalletId = '';
  ['電子錢包', '信用卡', '銀行', '現金'].forEach(type => {
    const group = accounts.filter(a => a.type === type);
    if (!group.length) return;
    if (type === '電子錢包' && !firstWalletId) firstWalletId = group[0].id;
    const og = document.createElement('optgroup');
    const labelMap = { '電子錢包': '電子支付', '信用卡': '信用卡', '銀行': '銀行戶口', '現金': '現金' };
    og.label = `${ACCOUNT_TYPE_ICONS[type] || ''} ${labelMap[type] || type}`;
    group.forEach(a => {
      const opt = document.createElement('option');
      opt.value = a.id; opt.textContent = a.name;
      if (a.id === selectedId) opt.selected = true;
      og.appendChild(opt);
    });
    sel.appendChild(og);
  });
  // 新增時未指定：預設第一個電子支付
  if (!selectedId && firstWalletId) sel.value = firstWalletId;
}

function populateRepayToSelect(selectedId = '') {
  const sel = $('#repay-to-account');
  sel.innerHTML = '<option value="">請選擇信用卡</option>';
  accounts.filter(a => a.type === '信用卡').forEach(a => {
    const opt = document.createElement('option');
    opt.value = a.id; opt.textContent = a.name;
    if (a.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  });
}

function populateLinkedBankSelect(selectedId = '') {
  const sel = $('#linked-bank');
  sel.innerHTML = '<option value="">請選擇銀行戶口</option>';
  accounts.filter(a => a.type === '銀行').forEach(a => {
    const opt = document.createElement('option');
    opt.value = a.id; opt.textContent = a.name;
    if (a.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  });
}


/** 信用卡帳單週期：回傳本期起迄與還款日 */
function getCardBillingPeriod(acc, refDate) {
  const statementDay = Math.min(28, Math.max(1, Number(acc.statementDay) || 0));
  const dueDay = Math.min(28, Math.max(1, Number(acc.dueDay) || 0));
  if (!statementDay) return null;
  const ref = refDate ? parseDateLocal(String(refDate).slice(0, 10)) : parseDateLocal(todayLocalStr());
  if (!ref) return null;
  const y = ref.getFullYear(), m = ref.getMonth(), d = ref.getDate();
  // 本期：上一結帳日次日 ～ 本結帳日（含）
  let endY = y, endM = m;
  if (d <= statementDay) {
    // 仍在「以本月 statementDay 為結束」的週期
    endY = y; endM = m;
  } else {
    // 已過本月結帳日 → 本期結束於下月結帳日
    endM = m + 1;
    if (endM > 11) { endM = 0; endY++; }
  }
  const end = new Date(endY, endM, Math.min(statementDay, daysInMonth(endY, endM)));
  let start = new Date(end);
  start.setMonth(start.getMonth() - 1);
  start.setDate(Math.min(statementDay, daysInMonth(start.getFullYear(), start.getMonth())));
  start.setDate(start.getDate() + 1); // 次日
  // 還款日：結帳日之後的 dueDay（通常在下一個月）
  let due = new Date(end);
  if (dueDay <= statementDay) {
    due.setMonth(due.getMonth() + 1);
  }
  due.setDate(Math.min(dueDay || statementDay, daysInMonth(due.getFullYear(), due.getMonth())));
  return {
    start: formatDateLocal(start),
    end: formatDateLocal(end),
    due: dueDay ? formatDateLocal(due) : '',
    statementDay,
    dueDay
  };
}
function daysInMonth(y, m) { return new Date(y, m + 1, 0).getDate(); }

function getCardPeriodSpend(acc) {
  const period = getCardBillingPeriod(acc);
  if (!period) return { period: null, spend: 0, debt: balancesToMOP(acc.balances) };
  let spend = 0;
  records.forEach(r => {
    if (isRepayment(r) || isTransfer(r) || isCollectReceivable(r) || isSavings(r) || isInterest(r) || isAdjustment(r)) return;
    const effectId = resolveEffectAccount(r).effectId || r.accountId;
    // 刷卡：記在此信用卡
    let onCard = false;
    if (r.accountId === acc.id || effectId === acc.id) onCard = true;
    if (isAdvance(r) && r.accountId === acc.id) onCard = true;
    if (!onCard) return;
    const d = String(r.date || '').slice(0, 10);
    if (d < period.start || d > period.end) return;
    if (isAdvance(r)) {
      spend += toMOP(Number(r.amount) || 0, r.currency); // 代墊全額增加欠款
    } else if (r.type === 'expense') {
      spend += toMOP(r.amount, r.currency);
    }
  });
  return { period, spend, debt: balancesToMOP(acc.balances) };
}

function ccBillingHtml(acc) {
  if (!acc || acc.type !== '信用卡') return '';
  const { period, spend, debt } = getCardPeriodSpend(acc);
  if (!period) {
    return `<div class="cc-billing-box">尚未設定結帳日。編輯戶口可設定帳單週期。</div>`;
  }
  const limit = Number(acc.creditLimit) || 0;
  const today = todayLocalStr();
  const dueWarn = period.due && period.due <= today && debt > 0.009;
  return `<div class="cc-billing-box">
    <div>本期 <strong>${period.start}</strong> ～ <strong>${period.end}</strong></div>
    <div>本期消費 <strong>${money('MOP', spend)}</strong>
      ${limit > 0 ? ` · 額度 ${money('MOP', limit)} · 已用 ${((debt / limit) * 100).toFixed(0)}%` : ''}</div>
    <div>目前欠款 <strong>${money('MOP', debt)}</strong>
      ${period.due ? ` · 還款日 <span class="${dueWarn ? 'cc-due-warn' : ''}">${period.due}</span>` : ''}</div>
  </div>`;
}

function onAccountTypeChange() {
  const type = $('#account-type').value;
  const isWallet = type === '電子錢包';
  const isBank = type === '銀行';
  const isCC = type === '信用卡';
  $('#linked-bank-row').classList.toggle('hidden', !isWallet);
  $('#balances-row').classList.toggle('hidden', isWallet);
  $('#interest-row').classList.toggle('hidden', !isBank);
  $('#cc-billing-row')?.classList.toggle('hidden', !isCC);
  if (isWallet) populateLinkedBankSelect();
}

function onCategoryChange() {
  const cat = $('#category').value;
  const isRepay = cat === '信用卡還款';
  $('#repay-to-row').classList.toggle('hidden', !isRepay);
  $('#repay-to-account').required = isRepay;
  if (isRepay) populateRepayToSelect();
  if (cat === '其他') {
    $('#custom-category-row').classList.remove('hidden');
    $('#custom-category').required = true;
  } else {
    $('#custom-category-row').classList.add('hidden');
    $('#custom-category').required = false;
    $('#custom-category').value = '';
  }
}

function applyBalanceDelta(accountId, currency, delta) {
  // 只改記憶體；呼叫端負責 saveAccountsLocal / 同步（避免連續寫 localStorage）
  const acc = accounts.find(a => a.id === accountId);
  if (!acc || acc.type === '電子錢包') return;
  if (!acc.balances) acc.balances = { MOP: 0, HKD: 0, CNY: 0 };
  acc.balances[currency] = Number(acc.balances[currency] || 0) + delta;
}

function resolveEffectAccount(rec) {
  const acc = accounts.find(a => a.id === rec.accountId);
  if (acc && acc.type === '電子錢包' && acc.linkedBankId) {
    return { effectId: acc.linkedBankId, viaWalletId: acc.id };
  }
  return { effectId: rec.accountId, viaWalletId: null };
}

function reverseRecordEffect(rec) {
  if (!rec) return;
  if (isSavings(rec)) return; // 存錢不影響戶口餘額
  if (isInterest(rec)) {
    // 日息：扣回已加的利息
    applyBalanceDelta(rec.accountId, rec.currency, -(Number(rec.amount) || 0));
    return;
  }
  if (isAdvance(rec)) {
    const total = Number(rec.amount) || 0;
    const recvAmt = Number(rec.recvAmount) || 0;
    const payAcc = accounts.find(a => a.id === rec.accountId);
    // 還原支付戶口：信用卡減少欠款；銀行／現金加回餘額
    if (payAcc && payAcc.type === '信用卡') {
      applyBalanceDelta(rec.accountId, rec.currency, -total);
    } else {
      applyBalanceDelta(rec.accountId, rec.currency, total);
    }
    if (rec.recvAccountId && recvAmt) applyBalanceDelta(rec.recvAccountId, rec.currency, -recvAmt);
    return;
  }
  if (isTransfer(rec) || isCollectReceivable(rec)) {
    applyBalanceDelta(rec.accountId, rec.currency, Number(rec.amount));
    applyBalanceDelta(rec.toAccountId, rec.toCurrency || rec.currency, -(Number(rec.toAmount ?? rec.amount)));
    return;
  }
  const amt = Number(rec.amount);
  if (isRepayment(rec)) {
    applyBalanceDelta(rec.accountId, rec.currency, amt);
    if (rec.repayToId) applyBalanceDelta(rec.repayToId, rec.currency, amt);
    return;
  }
  const { effectId } = resolveEffectAccount(rec);
  const acc = accounts.find(a => a.id === effectId);
  if (!acc) return;
  if (acc.type === '信用卡') applyBalanceDelta(effectId, rec.currency, rec.type === 'expense' ? -amt : amt);
  else applyBalanceDelta(effectId, rec.currency, rec.type === 'expense' ? amt : -amt);
}

function applyRecordEffect(rec) {
  if (!rec) return;
  if (isSavings(rec)) return; // 存錢不影響戶口餘額
  if (isInterest(rec)) {
    applyBalanceDelta(rec.accountId, rec.currency, Number(rec.amount) || 0);
    return;
  }
  if (isAdvance(rec)) {
    const total = Number(rec.amount) || 0;
    const recvAmt = Number(rec.recvAmount) || 0;
    const payAcc = accounts.find(a => a.id === rec.accountId);
    if (payAcc && payAcc.type === '信用卡') applyBalanceDelta(rec.accountId, rec.currency, total);
    else applyBalanceDelta(rec.accountId, rec.currency, -total);
    if (rec.recvAccountId && recvAmt) applyBalanceDelta(rec.recvAccountId, rec.currency, recvAmt);
    return;
  }
  if (isTransfer(rec) || isCollectReceivable(rec)) {
    applyBalanceDelta(rec.accountId, rec.currency, -Number(rec.amount));
    applyBalanceDelta(rec.toAccountId, rec.toCurrency || rec.currency, Number(rec.toAmount ?? rec.amount));
    return;
  }
  const amt = Number(rec.amount);
  if (isRepayment(rec)) {
    applyBalanceDelta(rec.accountId, rec.currency, -amt);
    if (rec.repayToId) applyBalanceDelta(rec.repayToId, rec.currency, -amt);
    return;
  }
  const { effectId } = resolveEffectAccount(rec);
  const acc = accounts.find(a => a.id === effectId);
  if (!acc) return;
  if (acc.type === '信用卡') applyBalanceDelta(effectId, rec.currency, rec.type === 'expense' ? amt : -amt);
  else applyBalanceDelta(effectId, rec.currency, rec.type === 'expense' ? -amt : amt);
}



