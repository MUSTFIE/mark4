/* ===== core.js ===== */
/**
 * core.js — 狀態、本機儲存、分路徑同步、領域邏輯
 */
let auth = null;
let db = null;
let currentUser = null;
let syncing = false;
let cloudConnected = true;
/** 雲端即時監聽 */
let _userDataRef = null;
let _connectedRef = null;
let _cloudListenerReady = false; // 首次 value 事件是否已處理
let _suppressCloudApply = false; // 本機推送期間略過回寫覆蓋
let _lastCloudUpdatedAt = 0;

// 增量同步：只上傳變更過的模組
const DIRTY = { records: false, accounts: false, liabilities: false, mpfData: false, rates: false, budget: false };
const KEY_TO_MODULE = {
  [STORAGE_KEY]: 'records',
  [ACCOUNTS_KEY]: 'accounts',
  [LIABILITIES_KEY]: 'liabilities',
  [MPF_KEY]: 'mpfData',
  [RATES_KEY]: 'rates',
  [BUDGET_KEY]: 'budget'
};
/** 單筆雲端操作佇列 id -> { type:'upsert'|'remove', data? } */
const pendingRecordOps = new Map();
const pendingAccountOps = new Map();
const pendingLiabilityOps = new Map();
const pendingMpfOps = new Map();

function listToMap(list) {
  const map = {};
  (list || []).forEach(item => {
    if (item && item.id != null) map[String(item.id)] = item;
  });
  return map;
}
function mapToList(mapOrArr) {
  if (!mapOrArr) return [];
  if (Array.isArray(mapOrArr)) return mapOrArr.filter(Boolean);
  return Object.keys(mapOrArr).map(k => mapOrArr[k]).filter(Boolean);
}
const recordsToMap = listToMap;
const mapToRecords = mapToList;

function queueOp(map, id, type, data) {
  if (id == null) return;
  map.set(String(id), type === 'remove' ? { type: 'remove' } : { type: 'upsert', data: stripUndefined(data) });
  if (currentUser) scheduleCloudSync(false);
}
function queueRecordUpsert(rec) { queueOp(pendingRecordOps, rec && rec.id, 'upsert', rec); }
function queueRecordRemove(id) { queueOp(pendingRecordOps, id, 'remove'); }
function queueAccountUpsert(acc) { queueOp(pendingAccountOps, acc && acc.id, 'upsert', acc); }
function queueAccountRemove(id) { queueOp(pendingAccountOps, id, 'remove'); }
function queueLiabilityUpsert(l) { queueOp(pendingLiabilityOps, l && l.id, 'upsert', l); }
function queueLiabilityRemove(id) { queueOp(pendingLiabilityOps, id, 'remove'); }

function queueRecordsFullSync() {
  DIRTY.records = true;
  pendingRecordOps.clear();
  if (currentUser) scheduleCloudSync(false);
}
function queueAccountsFullSync() {
  DIRTY.accounts = true;
  pendingAccountOps.clear();
  if (currentUser) scheduleCloudSync(false);
}
function queueLiabilitiesFullSync() {
  DIRTY.liabilities = true;
  pendingLiabilityOps.clear();
  if (currentUser) scheduleCloudSync(false);
}
function queueMpfFullSync() {
  DIRTY.mpfData = true;
  pendingMpfOps.clear();
  if (currentUser) scheduleCloudSync(false);
}
function queueMpfUpsert(acc) { queueOp(pendingMpfOps, acc && acc.id, 'upsert', acc); }
function queueMpfRemove(id) { queueOp(pendingMpfOps, id, 'remove'); }
function saveRecordsLocal() { writeLocalOnly(STORAGE_KEY, records); }
function saveAccountsLocal() { invalidateAccountMap(); writeLocalOnly(ACCOUNTS_KEY, accounts); }
function saveLiabilitiesLocal() { writeLocalOnly(LIABILITIES_KEY, liabilities); }
function saveMpfLocal() { writeLocalOnly(MPF_KEY, mpfData); }

/** 只同步指定 id 的戶口（轉帳／還款等多戶口變動時用） */
function queueAccountsUpsertByIds(ids) {
  const set = new Set((ids || []).filter(Boolean).map(String));
  set.forEach(id => {
    const acc = accounts.find(a => String(a.id) === id);
    if (acc) queueAccountUpsert(acc);
  });
}

/** 依紀錄推斷需同步的戶口 id */
function accountIdsTouchedByRecord(rec) {
  if (!rec) return [];
  const ids = [rec.accountId, rec.toAccountId, rec.repayToId, rec.recvAccountId, rec.displayAccountId, rec.viaWalletId];
  return [...new Set(ids.filter(Boolean).map(String))];
}


/**
 * 分路徑寫：組出相對於 users/{uid} 的 update payload
 * 單筆：recordMap/{id}、accountMap/{id}…
 * 整包：recordMap = {…} 並清掉舊陣列欄位 records
 */
function flushPendingOpsToUpdates(updates, opsMap, cloudPath, fullDirty, fullList) {
  if (fullDirty) {
    updates[cloudPath] = stripUndefined(listToMap(fullList));
    const legacy = ({ recordMap: 'records', accountMap: 'accounts', liabilityMap: 'liabilities' })[cloudPath];
    if (legacy) updates[legacy] = null;
    opsMap.clear();
    return;
  }
  opsMap.forEach((op, id) => {
    const p = cloudPath + '/' + id;
    if (op.type === 'remove') updates[p] = null;
    else updates[p] = op.data;
  });
}
const PREFS_KEY = 'accounting_prefs_v1';
const SYNC_DEBOUNCE_MS = 600;

function genId() {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  } catch (_) {}
  return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

function loadPrefs() {
  try {
    const d = localStorage.getItem(PREFS_KEY);
    return d ? JSON.parse(d) : {};
  } catch { return {}; }
}
function savePrefs(p) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {}
}
function getPref(k, fallback) {
  const p = loadPrefs();
  return p[k] != null ? p[k] : fallback;
}
function setPref(k, v) {
  const p = loadPrefs();
  p[k] = v;
  savePrefs(p);
}

/* ===== 深色模式 ===== */
function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  try {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'dark' ? '#0B1220' : '#4F46E5';
  } catch (_) {}
  const btn = document.getElementById('btn-toggle-theme');
  if (btn) btn.textContent = t === 'dark' ? '☀️　淺色模式' : '🌙　深色模式';
}
function initTheme() {
  let theme = getPref('theme', '');
  if (!theme && window.matchMedia) {
    theme = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  applyTheme(theme || 'light');
}
function toggleTheme() {
  const cur = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
  const next = cur === 'dark' ? 'light' : 'dark';
  setPref('theme', next);
  applyTheme(next);
  toast(next === 'dark' ? '已切換深色模式' : '已切換淺色模式', 'ok');
}

/* ===== 常用模板 ===== */
const TEMPLATES_KEY = 'accounting_templates_v1';
const DEFAULT_TEMPLATES = [
  { id: 'tpl_rent', name: '租金', type: 'expense', amount: 0, currency: 'MOP', category: '居住', note: '月租' },
  { id: 'tpl_sub', name: '訂閱', type: 'expense', amount: 0, currency: 'MOP', category: '娛樂', note: '訂閱服務' },
  { id: 'tpl_salary', name: '薪資', type: 'income', amount: 0, currency: 'MOP', category: '薪資', note: '月薪' }
];
function loadTemplates() {
  const list = loadJSON(TEMPLATES_KEY, null);
  if (Array.isArray(list) && list.length) return list;
  return DEFAULT_TEMPLATES.map(t => ({ ...t }));
}
function saveTemplates(list) {
  // 本機偏好，不推雲端全量同步
  writeLocalOnly(TEMPLATES_KEY, list);
}
let templates = []; // init() 時再 loadTemplates()

function renderTemplatesBar() {
  const bar = document.getElementById('templates-bar');
  if (!bar) return;
  if (!templates.length) {
    bar.innerHTML = `<span class="tpl-label">常用</span>
      <button type="button" class="tpl-chip tpl-manage" id="btn-tpl-manage-inline">＋ 管理模板</button>`;
  } else {
    bar.innerHTML = `<span class="tpl-label">常用</span>` +
      templates.slice(0, 8).map(t => {
        const amt = Number(t.amount) || 0;
        const amtStr = amt > 0 ? `<span class="tpl-amt">${t.currency || 'MOP'} ${formatMoney(amt)}</span>` : '';
        return `<button type="button" class="tpl-chip" data-tpl-id="${escapeHtml(t.id)}">${escapeHtml(t.name)}${amtStr}</button>`;
      }).join('') +
      `<button type="button" class="tpl-chip tpl-manage" id="btn-tpl-manage-inline">管理</button>`;
  }
  bar.querySelectorAll('.tpl-chip[data-tpl-id]').forEach(btn => {
    btn.addEventListener('click', () => applyTemplate(btn.dataset.tplId));
  });
  bar.querySelector('#btn-tpl-manage-inline')?.addEventListener('click', openTemplatesModal);
}

function applyTemplate(id) {
  const t = templates.find(x => x.id === id);
  if (!t) return;
  if (!accounts.length) {
    toast('請先到資產頁新增戶口', 'err');
    switchPage('assets');
    return;
  }
  openAddModal();
  currentType = t.type === 'income' ? 'income' : 'expense';
  $$('#record-form .type-btn').forEach(b => b.classList.toggle('active', b.dataset.type === currentType));
  if (t.amount > 0) $('#amount').value = t.amount;
  if (t.currency) setCurrencyValue(t.currency);
  if (t.category && getSelectableCategories().some(c => c.name === t.category)) {
    populateCategorySelect(t.category);
  } else if (t.category) {
    populateCategorySelect('其他');
    setCategoryValue('其他');
    $('#custom-category-row')?.classList.remove('hidden');
    if ($('#custom-category')) {
      $('#custom-category').value = t.category;
      $('#custom-category').required = true;
    }
  } else {
    populateCategorySelect('餐飲');
  }
  if (t.accountId) populateAccountSelect(t.accountId);
  if (t.note && $('#note')) $('#note').value = t.note;
  if ($('#advance-toggle-row')) $('#advance-toggle-row').classList.toggle('hidden', currentType === 'income');
  setTimeout(() => { const a = $('#amount'); if (a) a.focus(); }, 120);
  toast(`已套用「${t.name}」`, 'ok');
}

function openTemplatesModal() {
  renderTemplatesManageList();
  $('#templates-modal-overlay')?.classList.remove('hidden');
}
function closeTemplatesModal() {
  $('#templates-modal-overlay')?.classList.add('hidden');
}

function openCategoriesModal() {
  renderCategoriesManageList();
  $('#categories-modal-overlay')?.classList.remove('hidden');
}
function closeCategoriesModal() {
  $('#categories-modal-overlay')?.classList.add('hidden');
  const inp = $('#new-custom-cat-name');
  if (inp) inp.value = '';
  const ic = $('#new-custom-cat-icon');
  if (ic) ic.value = '';
}
function closeCategoryEditModal() {
  $('#category-edit-overlay')?.classList.add('hidden');
}
function openCategoryEditModal(id) {
  const item = categoryCatalog.find(c => c.id === id);
  if (!item) return;
  $('#cat-edit-id').value = item.id;
  $('#cat-edit-old-name').value = item.name;
  $('#cat-edit-icon').value = item.icon || '🏷️';
  $('#cat-edit-name').value = item.name;
  $('#category-edit-title').textContent = '編輯分類';
  $('#category-edit-overlay')?.classList.remove('hidden');
}
function handleCategoryEditSubmit(e) {
  e.preventDefault();
  const id = $('#cat-edit-id').value;
  const oldName = $('#cat-edit-old-name').value;
  let icon = ($('#cat-edit-icon').value || '🏷️').trim() || '🏷️';
  try {
    const chars = [...icon];
    if (chars.length > 4) icon = chars.slice(0, 2).join('');
  } catch (_) {}
  const name = ($('#cat-edit-name').value || '').trim();
  if (!name) { alert('請輸入分類名稱'); return; }
  if (name.length > 20) { alert('名稱請勿超過 20 字'); return; }
  const idx = categoryCatalog.findIndex(c => c.id === id);
  if (idx < 0) { alert('找不到此分類'); return; }
  const dup = categoryCatalog.find(c => c.name === name && c.id !== id);
  if (dup) { alert('已有相同名稱的分類'); return; }
  let renamed = 0;
  if (name !== oldName) {
    if (!confirm(`確定將「${oldName}」更名為「${name}」？\n既有記帳紀錄的分類名稱會一併更新。`)) return;
    renamed = renameCategoryEverywhere(oldName, name);
  }
  categoryCatalog[idx] = { ...categoryCatalog[idx], name, icon };
  saveCategoryCatalog();
  closeCategoryEditModal();
  renderCategoriesManageList();
  toast(renamed > 0 ? `已儲存，並更新 ${renamed} 筆紀錄` : '已儲存分類', 'ok');
  if (currentPage === 'monthly') renderMonthly();
  else if (currentPage === 'analysis') renderAnalysis();
  else if (currentPage === 'budget') renderBudgetPage();
}
function deleteCategoryById(id) {
  const item = categoryCatalog.find(c => c.id === id);
  if (!item) return;
  const used = records.filter(r => r && r.category === item.name).length;
  let msg = `確定刪除分類「${item.icon || ''} ${item.name}」？\n（選單中移除；既有紀錄不會刪除）`;
  if (SYSTEM_CATEGORY_NAMES.has(item.name)) {
    msg = `「${item.name}」為系統常用分類，刪除後部分功能可能需手動輸入此名稱。\n\n` + msg;
  }
  if (used > 0) msg += `\n目前有 ${used} 筆紀錄使用此分類。`;
  if (!confirm(msg)) return;
  categoryCatalog = categoryCatalog.filter(c => c.id !== id);
  saveCategoryCatalog();
  renderCategoriesManageList();
  toast('已刪除分類', 'ok');
}
function renderCategoriesManageList() {
  const listEl = $('#custom-categories-list');
  const emptyEl = $('#no-custom-categories');
  if (!listEl) return;
  if (!categoryCatalog.length) {
    listEl.innerHTML = '';
    if (emptyEl) { emptyEl.classList.remove('hidden'); emptyEl.style.display = 'block'; }
    return;
  }
  if (emptyEl) { emptyEl.classList.add('hidden'); emptyEl.style.display = 'none'; }
  const defNames = new Set(DEFAULT_CATEGORIES.map(c => c.name));
  // 排序：非系統在前，系統在後；同組依名稱
  const sorted = [...categoryCatalog].sort((a, b) => {
    const as = SYSTEM_CATEGORY_NAMES.has(a.name) ? 1 : 0;
    const bs = SYSTEM_CATEGORY_NAMES.has(b.name) ? 1 : 0;
    if (as !== bs) return as - bs;
    return String(a.name).localeCompare(String(b.name), 'zh-Hant');
  });
  listEl.innerHTML = sorted.map(item => {
    const isDef = defNames.has(item.name);
    const isSys = SYSTEM_CATEGORY_NAMES.has(item.name);
    const tag = isSys ? '系統' : (isDef ? '預設' : '自訂');
    return `<div class="goal-card">
      <div class="goal-card-header">
        <div>
          <div class="goal-card-name">${escapeHtml(item.icon || '🏷️')} ${escapeHtml(item.name)}</div>
          <div class="goal-card-meta">${tag}</div>
        </div>
        <div class="goal-card-actions">
          <button type="button" class="edit" data-id="${escapeHtml(item.id)}">編輯</button>
          <button type="button" class="delete" data-id="${escapeHtml(item.id)}">刪除</button>
        </div>
      </div>
    </div>`;
  }).join('');
  listEl.querySelectorAll('.edit').forEach(btn => {
    btn.addEventListener('click', () => openCategoryEditModal(btn.dataset.id));
  });
  listEl.querySelectorAll('.delete').forEach(btn => {
    btn.addEventListener('click', () => deleteCategoryById(btn.dataset.id));
  });
}
function addCustomCategoryFromUI() {
  const inp = $('#new-custom-cat-name');
  const iconInp = $('#new-custom-cat-icon');
  const raw = (inp?.value || '').trim();
  let icon = (iconInp?.value || '🏷️').trim() || '🏷️';
  try {
    const chars = [...icon];
    if (chars.length > 4) icon = chars.slice(0, 2).join('');
  } catch (_) {}
  if (!raw) { alert('請輸入分類名稱'); return; }
  if (raw.length > 20) { alert('名稱請勿超過 20 字'); return; }
  if (categoryCatalog.some(c => c.name === raw)) { alert('此分類已存在'); return; }
  categoryCatalog.push({
    id: 'c_' + genId(),
    name: raw,
    icon
  });
  categoryCatalog.sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hant'));
  saveCategoryCatalog();
  if (inp) inp.value = '';
  if (iconInp) iconInp.value = '';
  renderCategoriesManageList();
  toast('已新增分類', 'ok');
}

function renderTemplatesManageList() {
  const box = $('#templates-manage-list');
  const empty = $('#no-templates');
  if (!box) return;
  if (!templates.length) {
    box.innerHTML = '';
    if (empty) empty.style.display = 'block';
    return;
  }
  if (empty) empty.style.display = 'none';
  box.innerHTML = templates.map(t => {
    const icon = t.type === 'income' ? '💰' : '🧾';
    const amt = Number(t.amount) || 0;
    return `<div class="goal-card">
      <div class="goal-card-header">
        <div>
          <div class="goal-card-name">${icon} ${escapeHtml(t.name)}</div>
          <div class="goal-card-meta">${t.type === 'income' ? '收入' : '支出'} · ${escapeHtml(t.category || '')}${amt ? ' · ' + money(t.currency || 'MOP', amt) : ''}${t.note ? ' · ' + escapeHtml(t.note) : ''}</div>
        </div>
        <div class="goal-card-actions">
          <button type="button" class="edit-tpl" data-id="${t.id}">編輯</button>
          <button type="button" class="delete delete-tpl" data-id="${t.id}">刪除</button>
        </div>
      </div>
    </div>`;
  }).join('');
  box.querySelectorAll('.edit-tpl').forEach(btn => btn.addEventListener('click', () => openTemplateEditModal(btn.dataset.id)));
  box.querySelectorAll('.delete-tpl').forEach(btn => btn.addEventListener('click', () => {
    if (!confirm('確定刪除此模板？')) return;
    templates = templates.filter(t => t.id !== btn.dataset.id);
    saveTemplates(templates);
    renderTemplatesManageList();
    renderTemplatesBar();
    toast('已刪除模板', 'ok');
  }));
}

let _tplEditType = 'expense';
function openTemplateEditModal(editId) {
  const t = editId ? templates.find(x => x.id === editId) : null;
  _tplEditType = t?.type === 'income' ? 'income' : 'expense';
  $('#template-edit-title').textContent = t ? '編輯模板' : '新增模板';
  $('#tpl-edit-id').value = t ? t.id : '';
  $('#tpl-name').value = t ? t.name : '';
  $('#tpl-amount').value = t && t.amount ? t.amount : '';
  $('#tpl-currency').value = t?.currency || 'MOP';
  $('#tpl-note').value = t?.note || '';
  $$('#template-edit-form .type-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tplType === _tplEditType);
  });
  const catSel = $('#tpl-category');
  if (catSel) {
    catSel.innerHTML = getSelectableCategories().map(c =>
      `<option value="${escapeHtml(c.name)}">${c.icon || '🏷️'} ${escapeHtml(c.name)}</option>`
    ).join('');
    if (t?.category) catSel.value = t.category;
  }
  const accSel = $('#tpl-account');
  if (accSel) {
    accSel.innerHTML = '<option value="">不指定</option>';
    accounts.filter(a => a.type !== '電子錢包' && a.type !== '應收帳款').forEach(a => {
      const o = document.createElement('option');
      o.value = a.id;
      o.textContent = `${ACCOUNT_TYPE_ICONS[a.type] || ''} ${a.name}`;
      accSel.appendChild(o);
    });
    if (t?.accountId) accSel.value = t.accountId;
  }
  $('#template-edit-overlay')?.classList.remove('hidden');
}
function closeTemplateEditModal() {
  $('#template-edit-overlay')?.classList.add('hidden');
}
function handleTemplateEditSubmit(e) {
  e.preventDefault();
  const id = $('#tpl-edit-id').value || genId();
  const name = ($('#tpl-name').value || '').trim();
  if (!name) { alert('請輸入名稱'); return; }
  const amount = Math.max(0, Number($('#tpl-amount').value) || 0);
  const item = {
    id, name,
    type: _tplEditType,
    amount,
    currency: $('#tpl-currency').value || 'MOP',
    category: $('#tpl-category').value || '其他',
    accountId: $('#tpl-account').value || '',
    note: ($('#tpl-note').value || '').trim()
  };
  const idx = templates.findIndex(x => x.id === id);
  if (idx >= 0) templates[idx] = item; else templates.push(item);
  saveTemplates(templates);
  closeTemplateEditModal();
  renderTemplatesManageList();
  renderTemplatesBar();
  toast(idx >= 0 ? '已更新模板' : '已新增模板', 'ok');
}

/* ===== 本月 vs 上月 ===== */
function calcMonthStats(year, month) {
  let income = 0, consumption = 0, savings = 0;
  records.forEach(r => {
    const d = String(r.date || '');
    let y, m;
    if (d.length >= 7) {
      y = Number(d.slice(0, 4));
      m = Number(d.slice(5, 7)) - 1;
    } else {
      const dt = new Date(r.date);
      if (Number.isNaN(dt.getTime())) return;
      y = dt.getFullYear(); m = dt.getMonth();
    }
    if (y !== year || m !== month) return;
    if (isTransfer(r) || isCollectReceivable(r)) return;
    if (isInterest(r) || isPositiveAdjustment(r)) {
      income += toMOP(r.amount, r.currency);
      return;
    }
    if (isAdjustment(r)) return;
    if (isSavings(r)) { savings += toMOP(r.amount, r.currency); return; }
    if (isExcludeConsumption(r)) return;
    if (isAdvance(r)) {
      const selfAmt = toMOP(r.selfAmount != null ? r.selfAmount : 0, r.currency);
      if (selfAmt > 0) consumption += selfAmt;
      return;
    }
    const amt = toMOP(r.amount, r.currency);
    if (r.type === 'income') income += amt;
    else if (r.type === 'expense' && !isRepayment(r)) consumption += amt;
  });
  return { income, consumption, savings, balance: income - consumption - savings };
}
function formatMomDelta(cur, prev, invertGood) {
  const diff = cur - prev;
  if (Math.abs(diff) < 0.005) return { text: '與上月持平', cls: 'flat' };
  const pct = prev !== 0 ? (diff / Math.abs(prev)) * 100 : (cur > 0 ? 100 : 0);
  const arrow = diff > 0 ? '↑' : '↓';
  const sign = diff > 0 ? '+' : '';
  // invertGood: 支出上升是壞（up=紅），收入上升是好
  let cls;
  if (invertGood) cls = diff > 0 ? 'up' : 'down';
  else cls = diff > 0 ? 'up' : 'down';
  return {
    text: `${arrow} ${sign}${formatMoney(diff)}（${sign}${pct.toFixed(0)}%）`,
    cls
  };
}
function renderMonthCompare() {
  const el = document.getElementById('mom-compare');
  if (!el) return;
  let py = currentYear, pm = currentMonth - 1;
  if (pm < 0) { pm = 11; py--; }
  const cur = calcMonthStats(currentYear, currentMonth);
  const prev = calcMonthStats(py, pm);
  const expD = formatMomDelta(cur.consumption, prev.consumption, true);
  const incD = formatMomDelta(cur.income, prev.income, false);
  const balD = formatMomDelta(cur.balance, prev.balance, false);
  el.innerHTML = `
    <div class="mom-card">
      <div class="mom-label">消費 vs 上月</div>
      <div class="mom-val">${formatMoney(cur.consumption)}</div>
      <div class="mom-delta ${expD.cls}">${expD.text}</div>
    </div>
    <div class="mom-card mom-income">
      <div class="mom-label">收入 vs 上月</div>
      <div class="mom-val">${formatMoney(cur.income)}</div>
      <div class="mom-delta ${incD.cls}">${incD.text}</div>
    </div>
    <div class="mom-card mom-income">
      <div class="mom-label">結餘 vs 上月</div>
      <div class="mom-val">${formatMoney(cur.balance)}</div>
      <div class="mom-delta ${balD.cls}">${balD.text}</div>
    </div>`;
}

/** 輕量提示（取代部分 alert） */
function toast(msg, type = 'info') {
  let el = document.getElementById('app-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'app-toast';
    el.className = 'app-toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.className = 'app-toast show ' + type;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.classList.remove('show'); }, 2600);
}

function setSyncStatus(state, detail = '') {
  // state: idle | syncing | ok | err | offline
  const el = document.getElementById('sync-status');
  if (!el) return;
  const map = {
    idle: { t: '', cls: '' },
    syncing: { t: '同步中…', cls: 'syncing' },
    ok: { t: '已同步', cls: 'ok' },
    err: { t: detail || '同步失敗', cls: 'err' },
    offline: { t: '離線', cls: 'offline' }
  };
  const m = map[state] || map.idle;
  el.textContent = m.t;
  el.className = 'sync-status ' + m.cls;
  el.title = detail || m.t;
  if (state === 'ok') {
    try { setPref('lastSyncAt', Date.now()); } catch (_) {}
    if (typeof updateSettingsStorageInfo === 'function') updateSettingsStorageInfo();
  }
}

/** 估算本機 localStorage 使用量（本 App 相關 key） */
function estimateAppStorageBytes() {
  let total = 0;
  try {
    const prefixes = ['accounting_', 'firebase:'];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k) continue;
      if (!prefixes.some(p => k.startsWith(p)) && k !== PREFS_KEY) continue;
      const v = localStorage.getItem(k) || '';
      total += (k.length + v.length) * 2; // UTF-16
    }
  } catch (_) {}
  return total;
}

function formatBytes(n) {
  if (!n || n < 1024) return (n || 0) + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(2) + ' MB';
}

function formatLastSyncTime(ts) {
  if (!ts) return '尚未同步';
  const d = new Date(Number(ts));
  if (Number.isNaN(d.getTime())) return '尚未同步';
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function updateSettingsStorageInfo() {
  const sizeEl = document.getElementById('settings-storage-size');
  const countsEl = document.getElementById('settings-storage-counts');
  const syncEl = document.getElementById('settings-last-sync');
  if (sizeEl) sizeEl.textContent = formatBytes(estimateAppStorageBytes());
  if (countsEl) {
    const nRec = (typeof records !== 'undefined' && Array.isArray(records)) ? records.length : 0;
    const nAcc = (typeof accounts !== 'undefined' && Array.isArray(accounts)) ? accounts.length : 0;
    countsEl.textContent = `${nRec} 筆 / ${nAcc} 個`;
  }
  if (syncEl) syncEl.textContent = formatLastSyncTime(getPref('lastSyncAt', 0));
}

/** 釘選戶口偏好 */
function getPinnedAccountIds() {
  const v = getPref('pinnedAccountIds', []);
  return Array.isArray(v) ? v.filter(Boolean) : [];
}
function setPinnedAccountIds(ids) {
  setPref('pinnedAccountIds', Array.isArray(ids) ? ids : []);
}
function isAccountPinned(id) {
  return getPinnedAccountIds().includes(id);
}
function toggleAccountPin(id) {
  if (!id) return false;
  const list = getPinnedAccountIds();
  const i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1);
  else list.unshift(id);
  setPinnedAccountIds(list);
  return list.includes(id);
}
/** 自訂排序：pinned 優先，再依 accountOrder，最後類型／名稱 */
function getAccountOrderMap() {
  const order = getPref('accountOrder', []);
  const map = new Map();
  if (Array.isArray(order)) order.forEach((id, i) => map.set(id, i));
  return map;
}
function setAccountOrder(ids) {
  setPref('accountOrder', Array.isArray(ids) ? ids : []);
}
function sortAccountsForDisplay(list) {
  const pinned = new Set(getPinnedAccountIds());
  const orderMap = getAccountOrderMap();
  const typeRank = (t) => {
    const i = (typeof TYPE_ORDER !== 'undefined' ? TYPE_ORDER : []).indexOf(t);
    return i >= 0 ? i : 999;
  };
  return list.slice().sort((a, b) => {
    const pa = pinned.has(a.id) ? 0 : 1;
    const pb = pinned.has(b.id) ? 0 : 1;
    if (pa !== pb) return pa - pb;
    const oa = orderMap.has(a.id) ? orderMap.get(a.id) : 9999;
    const ob = orderMap.has(b.id) ? orderMap.get(b.id) : 9999;
    if (oa !== ob) return oa - ob;
    return typeRank(a.type) - typeRank(b.type) || String(a.name).localeCompare(String(b.name), 'zh');
  });
}

let _pendingExpandDate = null; // YYYY-MM-DD after add record


function updateOfflineBanner() {
  const banner = document.getElementById('offline-banner');
  if (!banner) return;
  const offline = !navigator.onLine || (firebaseReady && currentUser && !cloudConnected);
  banner.classList.toggle('hidden', !offline);
  if (offline) setSyncStatus('offline');
}

const $ = s => document.querySelector(s);
const $$ = s => document.querySelectorAll(s);

function formatMoney(n) {
  return Number(n).toLocaleString('zh-TW', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

/** 本地曆日期 YYYY-MM-DD（避免 toISOString 時區偏移） */
function formatDateLocal(d) {
  const x = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
/** 解析 YYYY-MM-DD 為本地 00:00 */
function parseDateLocal(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setHours(0, 0, 0, 0);
  return dt;
}
/** 今天本地日期字串 */
function todayLocalStr() {
  const t = new Date();
  t.setHours(0, 0, 0, 0);
  return formatDateLocal(t);
}

function money(currency, n) {
  return `${currency} ${formatMoney(n)}`;
}
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
function scopedKey(key) {
  // 已登入：本機快取依 uid 分開；未登入：使用訪客鍵
  return (currentUser && currentUser.uid) ? `${key}__${currentUser.uid}` : key;
}
function loadJSON(key, fallback) {
  try {
    // 若有尚未寫入的佇列，優先用記憶體快照（避免讀到舊值）
    const sk = scopedKey(key);
    if (_localWriteQueue.has(sk)) return _cloneForStorage(_localWriteQueue.get(sk));
    const d = localStorage.getItem(sk);
    return d ? JSON.parse(d) : fallback;
  } catch { return fallback; }
}
function loadJSONRaw(key, fallback) {
  // 強制讀取未加 uid 的訪客鍵
  try {
    if (_localWriteQueue.has(key)) return _cloneForStorage(_localWriteQueue.get(key));
    const d = localStorage.getItem(key);
    return d ? JSON.parse(d) : fallback;
  } catch { return fallback; }
}

/* ===== 非同步本機寫入（防抖 + idle，避免大量 JSON.stringify / setItem 卡住 UI） ===== */
const LOCAL_WRITE_DEBOUNCE_MS = 280;
const _localWriteQueue = new Map(); // storageKey -> 資料快照
let _localWriteTimer = null;
let _localWriteIdleId = null;

function _cloneForStorage(val) {
  if (val == null || typeof val !== 'object') return val;
  try {
    if (typeof structuredClone === 'function') return structuredClone(val);
  } catch (_) {}
  try { return JSON.parse(JSON.stringify(val)); } catch (_) { return val; }
}

function _cancelScheduledLocalFlush() {
  if (_localWriteTimer != null) {
    clearTimeout(_localWriteTimer);
    _localWriteTimer = null;
  }
  if (_localWriteIdleId != null && typeof cancelIdleCallback === 'function') {
    try { cancelIdleCallback(_localWriteIdleId); } catch (_) {}
    _localWriteIdleId = null;
  }
}

/** 實際寫入 localStorage（可在 idle 或同步路徑呼叫） */
function _flushLocalWriteQueue(sync) {
  _cancelScheduledLocalFlush();
  if (!_localWriteQueue.size) return;
  const entries = Array.from(_localWriteQueue.entries());
  _localWriteQueue.clear();

  const doWrite = () => {
    for (let i = 0; i < entries.length; i++) {
      const k = entries[i][0];
      const v = entries[i][1];
      try {
        localStorage.setItem(k, JSON.stringify(v));
      } catch (err) {
        console.warn('[storage] localStorage 寫入失敗', k, err);
        // 配額滿時回報一次
        if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
          try { toast('本機儲存空間不足，部分變更可能未保存', 'err'); } catch (_) {}
        }
      }
    }
  };

  if (sync) {
    doWrite();
    return;
  }
  if (typeof requestIdleCallback === 'function') {
    _localWriteIdleId = requestIdleCallback(() => {
      _localWriteIdleId = null;
      doWrite();
    }, { timeout: 600 });
  } else {
    _localWriteTimer = setTimeout(() => {
      _localWriteTimer = null;
      doWrite();
    }, 0);
  }
}

/** 排程寫入：合併同 key 的多次變更，延後 stringify + setItem */
function scheduleLocalWrite(storageKey, val) {
  _localWriteQueue.set(storageKey, _cloneForStorage(val));
  if (_localWriteTimer != null) clearTimeout(_localWriteTimer);
  if (_localWriteIdleId != null && typeof cancelIdleCallback === 'function') {
    try { cancelIdleCallback(_localWriteIdleId); } catch (_) {}
    _localWriteIdleId = null;
  }
  _localWriteTimer = setTimeout(() => {
    _localWriteTimer = null;
    _flushLocalWriteQueue(false);
  }, LOCAL_WRITE_DEBOUNCE_MS);
}

/** 立即寫入所有待存資料（離開頁面／清空／匯入前呼叫） */
function flushLocalStorageSync() {
  _flushLocalWriteQueue(true);
}

function writeLocalOnly(key, val) {
  scheduleLocalWrite(scopedKey(key), val);
}
function saveJSON(key, val) {
  scheduleLocalWrite(scopedKey(key), val);
  // 只有已登入才同步到該帳戶雲端；訪客資料絕不寫入任何帳戶
  if (currentUser) {
    const mod = KEY_TO_MODULE[key];
    if (mod) markDirty(mod);
    else scheduleCloudSync(true);
  }
}
function saveJSONRaw(key, val) {
  scheduleLocalWrite(key, val);
}

// 離開頁面／背景前強制落盤，避免防抖中的資料遺失
if (typeof window !== 'undefined') {
  const _forceFlushLocal = () => { try { flushLocalStorageSync(); } catch (_) {} };
  window.addEventListener('pagehide', _forceFlushLocal);
  window.addEventListener('beforeunload', _forceFlushLocal);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') _forceFlushLocal();
  });
}
function markDirty(mod) {
  if (!DIRTY.hasOwnProperty(mod)) return;
  DIRTY[mod] = true;
  scheduleCloudSync(false);
}
function markAllDirty() {
  Object.keys(DIRTY).forEach(k => { DIRTY[k] = true; });
}

function loadRates() {
  const p = loadJSON(RATES_KEY, null);
  return p ? { ...DEFAULT_RATES, ...p, MOP: 1 } : { ...DEFAULT_RATES };
}
function saveRatesObj(r) {
  saveJSON(RATES_KEY, { HKD: r.HKD, CNY: r.CNY, HKD_CNY: r.HKD_CNY });
}
let rates = loadRates();

/** 月預算：amount 為 MOP；categories 為納入預算的分類名稱 */
function normalizeBudget(b) {
  if (!b || typeof b !== 'object') return { amount: 0, categories: [], savingsGoal: 0, goals: [] };
  const amount = Math.max(0, Number(b.amount) || 0);
  const categories = Array.isArray(b.categories)
    ? b.categories.map(c => String(c)).filter(Boolean)
    : [];
  const savingsGoal = Math.max(0, Number(b.savingsGoal) || 0);
  let goals = Array.isArray(b.goals) ? b.goals.filter(g => g && g.id && g.name).map(g => ({
    id: String(g.id),
    name: String(g.name),
    target: Math.max(0, Number(g.target) || 0),
    deadline: g.deadline ? String(g.deadline).slice(0, 10) : '',
    note: g.note ? String(g.note) : '',
    createdAt: g.createdAt || ''
  })) : [];
  // 相容舊版單一 savingsGoal
  if (!goals.length && savingsGoal > 0) {
    goals = [{ id: 'legacy_goal', name: '本月存錢目標', target: savingsGoal, deadline: '', note: '', createdAt: '' }];
  }
  return { amount, categories, savingsGoal, goals };
}
function loadBudget() {
  return normalizeBudget(loadJSON(BUDGET_KEY, { amount: 0, categories: [] }));
}
function saveBudgetObj(b) {
  budget = normalizeBudget(b);
  saveJSON(BUDGET_KEY, budget);
}
let budget = loadBudget();

function toMOP(amount, currency) {
  if (currency === 'HKD') return (Number(amount) || 0) * rates.HKD;
  if (currency === 'CNY') return (Number(amount) || 0) * rates.CNY;
  return Number(amount) || 0;
}
function balancesToMOP(b) {
  if (!b) return 0;
  return toMOP(b.MOP || 0, 'MOP') + toMOP(b.HKD || 0, 'HKD') + toMOP(b.CNY || 0, 'CNY');
}
/**
 * 戶口主要貨幣顯示：
 * 1) 若帳戶有 primaryCurrency 且該幣有餘額（或皆為 0）則用它
 * 2) 否則取 |餘額| 最大的幣別；平手順序 MOP > HKD > CNY
 * 回傳 { currency, amount }
 */
function accountPrimaryBalance(a) {
  const b = (a && a.balances) || {};
  const order = ['MOP', 'HKD', 'CNY'];
  const pref = a && a.primaryCurrency && order.includes(a.primaryCurrency) ? a.primaryCurrency : null;
  if (pref) {
    const v = Number(b[pref]) || 0;
    const anyNonZero = order.some(c => (Number(b[c]) || 0) !== 0);
    if (!anyNonZero || v !== 0) return { currency: pref, amount: v };
  }
  let best = 'MOP';
  let bestAbs = -1;
  order.forEach(c => {
    const v = Number(b[c]) || 0;
    const abs = Math.abs(v);
    if (abs > bestAbs) {
      bestAbs = abs;
      best = c;
    }
  });
  return { currency: best, amount: Number(b[best]) || 0 };
}
function accountPrimaryMoney(a) {
  const { currency, amount } = accountPrimaryBalance(a);
  return money(currency, amount);
}
/** 以 id 找戶口（線性；資料量小足夠） */
/* ===== Performance: Account Map ===== */
let _accountById = null;
let _accountMapRev = -1;
let _accountsRevision = 0;
function invalidateAccountMap() {
  _accountsRevision++;
  _accountById = null;
}
function ensureAccountMap() {
  if (_accountById && _accountMapRev === _accountsRevision) return _accountById;
  const m = new Map();
  for (let i = 0; i < accounts.length; i++) {
    const a = accounts[i];
    if (a && a.id != null) m.set(a.id, a);
  }
  _accountById = m;
  _accountMapRev = _accountsRevision;
  return m;
}
function findAccountById(id) {
  if (id == null || id === '') return null;
  return ensureAccountMap().get(id) || null;
}
function getAccountById(id) { return findAccountById(id); }
function isRepayment(r) {
  return r.category === '信用卡還款' || !!r.repayToId;
}
function isTransfer(r) {
  return r && (r.type === 'transfer' || r.category === '內部轉帳');
}
/** 信用卡消費（非還款）：記在信用卡戶口的支出 */
function isCreditCardPurchase(r) {
  if (!r || r.type !== 'expense' || isRepayment(r) || isTransfer(r)) return false;
  if (isAdvance(r) || isCollectReceivable(r)) return false;
  const acc = findAccountById(r.accountId);
  return !!(acc && acc.type === '信用卡');
}
/** 不計入消費：不計消費支出／結餘／預算／分類圖，仍異動戶口與（非刷卡）實際支出 */
function isExcludeConsumption(r) {
  return !!(r && r.excludeConsumption);
}
/** 刷卡消費金額（含代墊自費以信用卡支付的部分） */
function getCcSpendAmountMop(r) {
  if (!r) return 0;
  if (isAdvance(r)) {
    const selfAmt = Number(r.selfAmount) || 0;
    if (selfAmt <= 0) return 0;
    const payAcc = findAccountById(r.accountId);
    if (payAcc && payAcc.type === '信用卡') return toMOP(selfAmt, r.currency);
    return 0;
  }
  if (isCreditCardPurchase(r)) return toMOP(r.amount, r.currency);
  return 0;
}
/** 代墊紀錄（含自費與應收拆分） */
function isAdvance(r) {
  return !!(r && (r.isAdvance || r.category === '代墊'));
}
/** 存錢：不計消費支出，但扣結餘與戶口 */
function isSavings(r) {
  return !!(r && (r.isSavings || r.category === '存錢'));
}
/** 收回應收 */
function isCollectReceivable(r) {
  return !!(r && (r.isCollectReceivable || r.category === '收回應收'));
}
/** 日息／利息：進戶口流水，並計入月／年「收入」（所有 + 數） */
function isInterest(r) {
  return !!(r && (r.isInterest || r.category === '利息收入'));
}
/** 戶口餘額調整：正數（增加）計入收入；負數僅影響戶口、不計支出 */
function isAdjustment(r) {
  return !!(r && (r.isAdjustment || r.category === '戶口調整'));
}
/** 戶口調整正數（增加餘額）→ 計入收入 */
function isPositiveAdjustment(r) {
  return isAdjustment(r) && r.type === 'income' && (Number(r.amount) || 0) > 0;
}
/** 不計入消費支出／收入的特殊紀錄 */
function isNonOperating(r) {
  return isTransfer(r) || isAdvance(r) || isCollectReceivable(r) || isInterest(r) || isAdjustment(r);
}
function getReceivableAccount() {
  return accounts.find(a => a.type === '應收帳款') || null;
}
/** 各幣互轉（經 MOP） */
function convertAmount(amount, fromCur, toCur) {
  const mop = toMOP(amount, fromCur);
  if (toCur === 'MOP') return mop;
  if (toCur === 'HKD') return rates.HKD ? mop / rates.HKD : mop;
  if (toCur === 'CNY') return rates.CNY ? mop / rates.CNY : mop;
  return mop;
}
function currencyChipsHtml(balances) {
  const b = balances || {};
  const parts = [];
  ['MOP', 'HKD', 'CNY'].forEach(c => {
    const v = Number(b[c]) || 0;
    if (v === 0) return;
    parts.push(`<div class="currency-chip"><span class="cc-code">${c}</span><span class="cc-val">${formatMoney(v)}</span></div>`);
  });
  if (!parts.length) {
    parts.push(`<div class="currency-chip"><span class="cc-code">—</span><span class="cc-val">0</span></div>`);
  }
  return `<div class="currency-chips">${parts.join('')}</div>`;
}

let records = loadJSON(STORAGE_KEY, []);
// 去掉舊資料中的 undefined（JSON 再 parse 會自動去掉）
try { records = JSON.parse(JSON.stringify(records)); } catch (_) {}
let accounts = loadJSON(ACCOUNTS_KEY, []);
accounts = accounts.map(a => {
  if (a.balances) {
    return {
      ...a,
      linkedBankId: a.linkedBankId || '',
      interestRate: a.interestRate || 0,
      interestPeriod: a.interestPeriod || 'yearly',
      lastInterestDate: a.lastInterestDate || ''
    };
  }
  const bal = { MOP: 0, HKD: 0, CNY: 0 };
  if (a.currency && a.balance != null) bal[a.currency] = Number(a.balance);
  return {
    id: a.id, name: a.name, type: a.type, balances: bal, note: a.note || '',
    linkedBankId: '', interestRate: 0, interestPeriod: 'yearly', lastInterestDate: ''
  };
});
saveJSON(ACCOUNTS_KEY, accounts);
if (typeof invalidateAccountMap === 'function') invalidateAccountMap();
let liabilities = loadJSON(LIABILITIES_KEY, []);
let mpfData = loadJSON(MPF_KEY, { accounts: [] });
if (!mpfData.accounts) mpfData = { accounts: [] };

let currentYear = new Date().getFullYear();
let currentMonth = new Date().getMonth();
let currentType = 'expense';
let currentPage = 'monthly';
let filters = { type: '', category: '', account: '', currency: '' };
let expandedAccountId = null;
let expandedAccountTypes = new Set(); // 空 = 各類型預設收合
let sectionCollapseState = { dist: false, accounts: false, bank: false, credit: false, mpf: false, liabilities: false, otherAccounts: false };
let ledgerFilterMonth = ''; // '' = 全部, 'YYYY-MM'
let expandedMpfId = null;
let expandedAssetGroup = null; // e.g. '銀行'
let mpfViewYear = new Date().getFullYear();
let mpfViewMonth = new Date().getMonth(); // 0-11

function renderBarList(container, items) {
  container.innerHTML = '';
  if (!items.length) return;
  const max = Math.max(...items.map(i => Math.abs(i.value)), 1);
  const sum = items.reduce((s, i) => s + Math.abs(i.value), 0) || 1;
  items.forEach((item, idx) => {
    const pct = (Math.abs(item.value) / max) * 100;
    const share = ((Math.abs(item.value) / sum) * 100).toFixed(1);
    const color = item.color || BAR_COLORS[idx % BAR_COLORS.length];
    const row = document.createElement('div');
    const clickable = !!(item.category || item.onClick);
    row.className = 'bar-row' + (clickable ? ' clickable' : '');
    if (item.category) row.dataset.category = item.category;
    row.innerHTML = `
      <div class="bar-row-top">
        <span class="bar-label">${item.label}</span>
        <span class="bar-val">MOP ${formatMoney(item.value)}（${share}%）</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${color}"></div></div>`;
    if (clickable) {
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      const go = () => {
        if (typeof item.onClick === 'function') item.onClick();
        else if (item.category) jumpToCategoryRecords(item.category);
      };
      row.addEventListener('click', go);
      row.addEventListener('keydown', e => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
      });
    }
    container.appendChild(row);
  });
}

/** 點分類 bar → 記帳頁並套用該分類篩選 */
function jumpToCategoryRecords(category) {
  if (!category) return;
  filters = { type: '', category: String(category), account: '', currency: '' };
  // 同步進階篩選面板
  const ft = $('#filter-type'); if (ft) ft.value = '';
  const fc = $('#filter-category'); if (fc) fc.value = category;
  const fa = $('#filter-account'); if (fa) fa.value = '';
  const fcur = $('#filter-currency'); if (fcur) fcur.value = '';
  switchPage('monthly');
  toast(`已篩選：${category}`, 'ok');
  // 捲到紀錄區
  setTimeout(() => {
    const sec = document.querySelector('#page-monthly .records-section');
    if (sec) try { sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
  }, 80);
}

function initFirebase() {
  try {
    if (!FIREBASE_CONFIG || !FIREBASE_CONFIG.apiKey) {
      firebaseReady = false;
      auth = null;
      db = null;
      console.info('Firebase 未設定 apiKey，使用本機模式');
      updateAuthButton();
      return;
    }
    if (!firebase.apps.length) {
      firebase.initializeApp(FIREBASE_CONFIG);
    }
    auth = firebase.auth();
    db = firebase.database();
    firebaseReady = true;
    auth.onAuthStateChanged(async (user) => {
      currentUser = user || null;
      updateAuthButton();
      if (user) {
        try {
          if (typeof onUserSignedIn === 'function') await onUserSignedIn(user);
        } catch (err) {
          console.error(err);
          toast('雲端同步失敗：' + (err.message || err), 'err');
        }
      } else {
        detachCloudListeners();
        updateOfflineBanner();
      }
    });
    // 瀏覽器 online/offline
    window.addEventListener('online', () => {
      updateOfflineBanner();
      if (currentUser && cloudConnected) scheduleCloudSync(false);
    });
    window.addEventListener('offline', () => {
      updateOfflineBanner();
      setSyncStatus('offline');
    });
    console.info('Firebase 已啟用');
  } catch (err) {
    console.error('Firebase 初始化失敗', err);
    firebaseReady = false;
    auth = null;
    db = null;
    toast('Firebase 初始化失敗，改用本機模式', 'err');
  }
  updateAuthButton();
}


function updateAuthButton() {
  const btn = $('#btn-auth');
  if (!btn) return;
  if (!firebaseReady) {
    btn.title = '未設定 Firebase';
    btn.textContent = '👤';
    btn.classList.remove('logged-in');
    return;
  }
  if (currentUser) {
    btn.title = currentUser.email || '已登入';
    btn.textContent = '☁️';
    btn.classList.add('logged-in');
  } else {
    btn.title = 'Google 登入';
    btn.textContent = '👤';
    btn.classList.remove('logged-in');
  }
}

function applyDataPayload(data) {
  if (data.recordMap && typeof data.recordMap === 'object' && !Array.isArray(data.recordMap)) {
    records = mapToList(data.recordMap);
  } else if (Array.isArray(data.records)) {
    records = data.records;
  } else if (data.records && typeof data.records === 'object') {
    records = mapToList(data.records);
  } else {
    records = [];
  }
  if (data.accountMap && typeof data.accountMap === 'object' && !Array.isArray(data.accountMap)) {
    accounts = mapToList(data.accountMap);
  } else if (Array.isArray(data.accounts)) {
    accounts = data.accounts;
  } else if (data.accounts && typeof data.accounts === 'object') {
    accounts = mapToList(data.accounts);
  } else {
    accounts = [];
  }
  if (data.liabilityMap && typeof data.liabilityMap === 'object' && !Array.isArray(data.liabilityMap)) {
    liabilities = mapToList(data.liabilityMap);
  } else if (Array.isArray(data.liabilities)) {
    liabilities = data.liabilities;
  } else if (data.liabilities && typeof data.liabilities === 'object') {
    liabilities = mapToList(data.liabilities);
  } else {
    liabilities = [];
  }
  if (data.mpfMap && typeof data.mpfMap === 'object' && !Array.isArray(data.mpfMap)) {
    mpfData = { accounts: mapToList(data.mpfMap) };
  } else if (data.mpfData && Array.isArray(data.mpfData.accounts)) {
    mpfData = data.mpfData;
  } else {
    mpfData = { accounts: [] };
  }
  rates = data.rates
    ? { ...DEFAULT_RATES, ...data.rates, MOP: 1 }
    : { ...DEFAULT_RATES };
  budget = normalizeBudget(data.budget);
  // 雲端／匯入套用後必須清月份快取，否則畫面仍顯示舊列表
  if (typeof invalidateMonthRecCache === 'function') {
    try { invalidateMonthRecCache(); } catch (_) {}
  }
}

function loadGuestDataIntoMemory() {
  // 讀取訪客鍵（不加 uid）
  records = loadJSONRaw(STORAGE_KEY, []);
  try { records = JSON.parse(JSON.stringify(records)); } catch (_) {}
  accounts = loadJSONRaw(ACCOUNTS_KEY, []);
  accounts = (accounts || []).map(a => {
    if (a.balances) {
      return {
        ...a,
        linkedBankId: a.linkedBankId || '',
        interestRate: a.interestRate || 0,
        interestPeriod: a.interestPeriod || 'yearly',
        lastInterestDate: a.lastInterestDate || ''
      };
    }
    const bal = { MOP: 0, HKD: 0, CNY: 0 };
    if (a.currency && a.balance != null) bal[a.currency] = Number(a.balance);
    return {
      id: a.id, name: a.name, type: a.type, balances: bal, note: a.note || '',
      linkedBankId: '', interestRate: 0, interestPeriod: 'yearly', lastInterestDate: ''
    };
  });
  liabilities = loadJSONRaw(LIABILITIES_KEY, []);
  mpfData = loadJSONRaw(MPF_KEY, { accounts: [] });
  if (!mpfData || !mpfData.accounts) mpfData = { accounts: [] };
  const p = loadJSONRaw(RATES_KEY, null);
  rates = p ? { ...DEFAULT_RATES, ...p, MOP: 1 } : { ...DEFAULT_RATES };
  budget = normalizeBudget(loadJSONRaw(BUDGET_KEY, { amount: 0, categories: [] }));
  if (typeof invalidateMonthRecCache === 'function') {
    try { invalidateMonthRecCache(); } catch (_) {}
  }
}

function persistLocal(sync = true) {
  // sync=false：只寫本機快取（登入載入雲端後用，避免整包回寫）
  if (sync) {
    saveJSON(STORAGE_KEY, records);
    saveJSON(ACCOUNTS_KEY, accounts);
    saveJSON(LIABILITIES_KEY, liabilities);
    saveJSON(MPF_KEY, mpfData);
    saveRatesObj(rates);
    saveJSON(BUDGET_KEY, normalizeBudget(budget));
  } else {
    writeLocalOnly(STORAGE_KEY, records);
    writeLocalOnly(ACCOUNTS_KEY, accounts);
    writeLocalOnly(LIABILITIES_KEY, liabilities);
    writeLocalOnly(MPF_KEY, mpfData);
    writeLocalOnly(RATES_KEY, { HKD: rates.HKD, CNY: rates.CNY, HKD_CNY: rates.HKD_CNY });
    writeLocalOnly(BUDGET_KEY, normalizeBudget(budget));
  }
}

function persistGuestSnapshotFromMemory() {
  // 登入前把目前記憶體（訪客）寫回訪客鍵，避免被帳戶資料覆蓋
  saveJSONRaw(STORAGE_KEY, records);
  saveJSONRaw(ACCOUNTS_KEY, accounts);
  saveJSONRaw(LIABILITIES_KEY, liabilities);
  saveJSONRaw(MPF_KEY, mpfData);
  saveJSONRaw(RATES_KEY, { HKD: rates.HKD, CNY: rates.CNY, HKD_CNY: rates.HKD_CNY });
  saveJSONRaw(BUDGET_KEY, normalizeBudget(budget));
}


function hasPendingCloudOps() {
  return !!(
    pendingRecordOps.size || pendingAccountOps.size ||
    pendingLiabilityOps.size || pendingMpfOps.size ||
    Object.values(DIRTY).some(Boolean)
  );
}

function detachCloudListeners() {
  try {
    if (_userDataRef) {
      _userDataRef.off();
      _userDataRef = null;
    }
  } catch (_) {}
  try {
    if (_connectedRef) {
      _connectedRef.off();
      _connectedRef = null;
    }
  } catch (_) {}
  _cloudListenerReady = false;
}

/** 監聽 Firebase 連線狀態 + 使用者資料即時同步 */
function attachCloudListeners(uid) {
  if (!db || !uid) return;
  detachCloudListeners();

  // .info/connected：即時知道是否連上 RTDB
  _connectedRef = db.ref('.info/connected');
  _connectedRef.on('value', (snap) => {
    const was = cloudConnected;
    cloudConnected = !!snap.val();
    updateOfflineBanner();
    if (cloudConnected) {
      if (!was) {
        // 剛重連：推送本機待同步，並讓 value 監聽拉最新
        setSyncStatus('syncing');
        if (currentUser) scheduleCloudSync(false);
      }
    } else {
      setSyncStatus('offline');
    }
  });

  // 使用者資料即時監聽（取代只 once 一次）
  _userDataRef = db.ref('users/' + uid);
  _userDataRef.on('value', (snap) => {
    const cloud = snap.val();
    const isFirst = !_cloudListenerReady;
    _cloudListenerReady = true;

    // 本機正在推送、或有未送完佇列時，不要用雲端整包蓋掉本機
    if (_suppressCloudApply || syncing || hasPendingCloudOps()) {
      if (isFirst) {
        // 首次仍盡量套用（登入當下佇列已清），避免空白畫面
        // 但若真有 pending 則跳過
        if (hasPendingCloudOps() || syncing || _suppressCloudApply) {
          setSyncStatus(cloudConnected ? 'ok' : 'offline');
          return;
        }
      } else {
        setSyncStatus(cloudConnected ? 'ok' : 'offline');
        return;
      }
    }

    // 避免自己寫入後 updatedAt 相同時重複重繪（仍允許首次）
    const remoteUpdated = cloud && cloud.updatedAt ? Number(cloud.updatedAt) : 0;
    if (!isFirst && remoteUpdated && remoteUpdated === _lastCloudUpdatedAt) {
      setSyncStatus(cloudConnected ? 'ok' : 'offline');
      return;
    }
    if (remoteUpdated) _lastCloudUpdatedAt = remoteUpdated;

    if (cloud && (cloud.records || cloud.recordMap || cloud.accounts || cloud.accountMap || cloud.mpfData || cloud.mpfMap || cloud.liabilities || cloud.liabilityMap || cloud.rates || cloud.budget)) {
      applyDataPayload(cloud);
    } else if (isFirst) {
      applyDataPayload({
        records: [],
        accounts: [],
        liabilities: [],
        mpfData: { accounts: [] },
        rates: { ...DEFAULT_RATES },
        budget: { amount: 0, categories: [] }
      });
    } else {
      setSyncStatus(cloudConnected ? 'ok' : 'offline');
      return;
    }

    persistLocal(false);
    if (typeof invalidateMonthRecCache === 'function') {
      try { invalidateMonthRecCache(); } catch (_) {}
    }
    if (isFirst && typeof accrueDailyInterest === 'function') {
      try { accrueDailyInterest(); } catch (e) { console.error(e); }
    }
    setSyncStatus(cloudConnected ? 'ok' : 'offline');
    if (isFirst) {
      toast('已載入帳戶資料（即時同步已啟用）', 'ok');
    }
    // 強制重繪目前頁面（勿依賴舊月份快取）
    try {
      const page = (typeof currentPage === 'string' && currentPage) ? currentPage : 'monthly';
      if (typeof switchPage === 'function') switchPage(page);
      else if (page === 'monthly' && typeof renderMonthly === 'function') renderMonthly();
    } catch (e) { console.error('重繪失敗', e); }
  }, (err) => {
    console.error('雲端監聽錯誤', err);
    setSyncStatus('err', err.message || String(err));
    toast('雲端即時同步失敗：' + (err.message || err), 'err');
  });
}

async function onUserSignedIn(user) {
  // 先保存訪客資料到訪客鍵，稍後登出可還原；絕不把訪客資料自動寫入此帳戶
  if (!onUserSignedIn._guestSaved) {
    persistGuestSnapshotFromMemory();
    onUserSignedIn._guestSaved = true;
  }

  // 清除任何待同步佇列，避免訪客期間的記憶體狀態被誤推上此帳戶
  pendingRecordOps.clear();
  pendingAccountOps.clear();
  pendingLiabilityOps.clear();
  pendingMpfOps.clear();
  Object.keys(DIRTY).forEach(k => { DIRTY[k] = false; });
  clearTimeout(scheduleCloudSync._t);
  _lastCloudUpdatedAt = 0;
  _suppressCloudApply = false;

  // currentUser 已設定 → scopedKey 會用 uid；先載入本機帳號快取，畫面立刻有資料
  try {
    const localRec = loadJSON(STORAGE_KEY, null);
    const localAcc = loadJSON(ACCOUNTS_KEY, null);
    const localLiab = loadJSON(LIABILITIES_KEY, null);
    const localMpf = loadJSON(MPF_KEY, null);
    const localRates = loadJSON(RATES_KEY, null);
    const localBudget = loadJSON(BUDGET_KEY, null);
    if (localRec || localAcc || localMpf || localLiab) {
      applyDataPayload({
        records: localRec || [],
        accounts: localAcc || [],
        liabilities: localLiab || [],
        mpfData: localMpf || { accounts: [] },
        rates: localRates ? { ...DEFAULT_RATES, ...localRates, MOP: 1 } : { ...DEFAULT_RATES },
        budget: localBudget || { amount: 0, categories: [] }
      });
      if (typeof switchPage === 'function') switchPage(currentPage || 'monthly');
    }
  } catch (e) { console.error('載入本機帳號快取失敗', e); }

  setSyncStatus('syncing');
  // 即時監聽：首次 value 會以雲端資料覆寫並啟用持續同步
  try {
    attachCloudListeners(user.uid);
  } catch (err) {
    console.error(err);
    toast('讀取雲端資料失敗：' + (err.message || err), 'err');
    setSyncStatus('err', err.message || String(err));
  }
}

/** Firebase RTDB 不接受 undefined，用 JSON 去掉後再寫入 */
function stripUndefined(obj) {
  return JSON.parse(JSON.stringify(obj));
}

async function pushAllToCloud(forceAll = false) {
  if (!firebaseReady || !currentUser || !db) return;
  if (forceAll) {
    markAllDirty();
    pendingRecordOps.clear();
    pendingAccountOps.clear();
    pendingLiabilityOps.clear();
    pendingMpfOps.clear();
  }
  const mods = Object.keys(DIRTY).filter(k => DIRTY[k]);
  const hasOps = pendingRecordOps.size + pendingAccountOps.size + pendingLiabilityOps.size + pendingMpfOps.size;
  if (!mods.length && !hasOps) return;

  // 快照佇列，送出期間仍可繼續累積新操作
  const snapRec = new Map(pendingRecordOps);
  const snapAcc = new Map(pendingAccountOps);
  const snapLiab = new Map(pendingLiabilityOps);
  const snapMpf = new Map(pendingMpfOps);
  if (!DIRTY.records) pendingRecordOps.clear();
  if (!DIRTY.accounts) pendingAccountOps.clear();
  if (!DIRTY.liabilities) pendingLiabilityOps.clear();
  if (!DIRTY.mpfData) pendingMpfOps.clear();

  syncing = true;
  _suppressCloudApply = true;
  setSyncStatus('syncing');
  try {
    // 分路徑 update：相對於 users/{uid}
    // 例：{ 'recordMap/abc': {...}, 'accountMap/xyz': {...}, updatedAt: n }
    const updates = { updatedAt: Date.now() };
    flushPendingOpsToUpdates(updates, snapRec, 'recordMap', DIRTY.records, records);
    flushPendingOpsToUpdates(updates, snapAcc, 'accountMap', DIRTY.accounts, accounts);
    flushPendingOpsToUpdates(updates, snapLiab, 'liabilityMap', DIRTY.liabilities, liabilities);
    if (DIRTY.mpfData) {
      updates.mpfMap = stripUndefined(listToMap(mpfData.accounts || []));
      updates.mpfData = null; // 清舊結構
      snapMpf.clear();
    } else if (snapMpf.size) {
      snapMpf.forEach((op, id) => {
        const p = 'mpfMap/' + id;
        if (op.type === 'remove') updates[p] = null;
        else updates[p] = op.data;
      });
    }
    if (DIRTY.rates) {
      updates['rates/HKD'] = rates.HKD;
      updates['rates/CNY'] = rates.CNY;
      updates['rates/HKD_CNY'] = rates.HKD_CNY;
    }
    if (DIRTY.budget) {
      updates.budget = stripUndefined(normalizeBudget(budget));
    }
    const payload = stripUndefined(updates);
    await db.ref('users/' + currentUser.uid).update(payload);
    if (payload.updatedAt) _lastCloudUpdatedAt = Number(payload.updatedAt);
    mods.forEach(k => { DIRTY[k] = false; });
    setSyncStatus('ok');
  } catch (err) {
    console.error(err);
    const requeue = (snap, live, fullKey) => {
      if (DIRTY[fullKey]) return;
      snap.forEach((op, id) => { if (!live.has(id)) live.set(id, op); });
    };
    requeue(snapRec, pendingRecordOps, 'records');
    requeue(snapAcc, pendingAccountOps, 'accounts');
    requeue(snapLiab, pendingLiabilityOps, 'liabilities');
    requeue(snapMpf, pendingMpfOps, 'mpfData');
    setSyncStatus('err', err.message || String(err));
    toast('同步失敗：' + (err.message || err), 'err');
  }
  syncing = false;
  // 稍後再允許套用雲端，避免剛寫入的 echo 蓋掉本機未完成佇列
  setTimeout(() => { _suppressCloudApply = false; }, 400);
  if (Object.values(DIRTY).some(Boolean) || pendingRecordOps.size || pendingAccountOps.size || pendingLiabilityOps.size || pendingMpfOps.size) {
    scheduleCloudSync(false);
  }
}

function scheduleCloudSync(forceAll = false) {
  if (!firebaseReady || !currentUser) return;
  if (forceAll) markAllDirty();
  clearTimeout(scheduleCloudSync._t);
  scheduleCloudSync._t = setTimeout(() => pushAllToCloud(false), SYNC_DEBOUNCE_MS);
}

async function handleAuthClick() {
  if (!firebaseReady) {
    alert('請先在 js/config.js 填入 FIREBASE_CONFIG（Firebase 專案設定）');
    return;
  }
  if (currentUser) {
    if (confirm('確定要登出？')) {
      // 登出前先把目前帳戶資料推上雲端
      try { await pushAllToCloud(true); } catch (_) {}
      onUserSignedIn._guestSaved = false;
      detachCloudListeners();
      await auth.signOut();
      currentUser = null;
      // 還原訪客本機資料（與帳戶資料分離）
      pendingRecordOps.clear();
      pendingAccountOps.clear();
      pendingLiabilityOps.clear();
      pendingMpfOps.clear();
      Object.keys(DIRTY).forEach(k => { DIRTY[k] = false; });
      loadGuestDataIntoMemory();
      updateAuthButton();
      updateOfflineBanner();
      toast('已登出，已還原訪客本機資料', 'ok');
      switchPage(currentPage);
    }
  } else {
    // 登入前先把訪客資料存好（僅寫訪客鍵，不會寫入帳戶）
    persistGuestSnapshotFromMemory();
    onUserSignedIn._guestSaved = true;
    const provider = new firebase.auth.GoogleAuthProvider();
    try {
      await auth.signInWithPopup(provider);
    } catch (err) {
      toast('登入失敗：' + err.message, 'err');
    }
  }
}



