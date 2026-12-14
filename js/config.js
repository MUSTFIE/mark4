/* ===== config.js ===== */
/**
 * config.js — 常數與 Firebase 設定
 * 修改分類、預設匯率、Firebase 專案時只動這個檔
 */
const STORAGE_KEY = 'accounting_records_v2';
const RATES_KEY = 'accounting_rates_v2';
const ACCOUNTS_KEY = 'accounting_accounts_v2';
const LIABILITIES_KEY = 'accounting_liabilities_v1';
const MPF_KEY = 'accounting_mpf_v3';
const CUSTOM_CAT_SUM_KEY = 'accounting_custom_cat_sum_v1';
const CUSTOM_CATEGORIES_KEY = 'accounting_custom_categories_v1'; // legacy string list
const CATEGORIES_CATALOG_KEY = 'accounting_categories_catalog_v2';
const BUDGET_KEY = 'accounting_budget_v1';
const INTEREST_FLOOR = '2026-08-08';

const DEFAULT_RATES = { MOP: 1, HKD: 1.03, CNY: 1.196, HKD_CNY: 0.86 };
/** 預設分類（首次使用或重置時） */
const DEFAULT_CATEGORIES = [
  { name: '餐飲', icon: '🍔' }, { name: '交通', icon: '🚗' }, { name: '購物', icon: '🛍️' },
  { name: '娛樂', icon: '🎮' }, { name: '居住', icon: '🏠' }, { name: '母嬰', icon: '👶' },
  { name: '保險費', icon: '🛡️' }, { name: '學貸', icon: '🎓' }, { name: '生活費', icon: '💵' },
  { name: '薪資', icon: '💼' }, { name: '電話費', icon: '📞' }, { name: '電費', icon: '⚡' },
  { name: '淘寶', icon: '🛒' }, { name: '上網費', icon: '🌐' }, { name: '醫療', icon: '🏥' },
  { name: '信用卡還款', icon: '💳' }, { name: '戶口調整', icon: '⚖️' }, { name: '其他', icon: '🏷️' },
  { name: '代墊', icon: '🧾' }, { name: '存錢', icon: '🐷' }, { name: '收回應收', icon: '📥' }, { name: '利息收入', icon: '💹' }
];
/** 相容舊常數名稱 */
const CATEGORIES = DEFAULT_CATEGORIES;
/** 系統邏輯常用分類（刪除時特別提示） */
const SYSTEM_CATEGORY_NAMES = new Set(['代墊','存錢','收回應收','利息收入','信用卡還款','戶口調整','其他']);
/** 目前使用中的分類目錄：[{ id, name, icon }] */
let categoryCatalog = [];
/** @deprecated 相容舊版字串陣列 */
let customCategories = [];

function defaultCatalogItems() {
  return DEFAULT_CATEGORIES.map(c => ({
    id: 'def_' + c.name,
    name: c.name,
    icon: c.icon || '🏷️'
  }));
}
function normalizeCatalogItem(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    const name = raw.trim();
    if (!name) return null;
    return { id: 'c_' + name, name, icon: '🏷️' };
  }
  const name = String(raw.name || '').trim();
  if (!name) return null;
  let icon = String(raw.icon || '🏷️').trim() || '🏷️';
  try {
    const chars = [...icon];
    if (chars.length > 4) icon = chars.slice(0, 2).join('');
  } catch (_) {}
  return {
    id: String(raw.id || ('c_' + name)),
    name,
    icon
  };
}
function loadCategoryCatalog() {
  const stored = loadJSON(CATEGORIES_CATALOG_KEY, null);
  if (Array.isArray(stored) && stored.length) {
    const items = stored.map(normalizeCatalogItem).filter(Boolean);
    const seen = new Set();
    const out = [];
    items.forEach(it => {
      if (seen.has(it.name)) return;
      seen.add(it.name);
      out.push(it);
    });
    if (out.length) return out;
  }
  const legacy = loadJSON(CUSTOM_CATEGORIES_KEY, []);
  const base = defaultCatalogItems();
  const names = new Set(base.map(c => c.name));
  if (Array.isArray(legacy)) {
    legacy.forEach(n => {
      const item = normalizeCatalogItem(n);
      if (item && !names.has(item.name)) {
        base.push(item);
        names.add(item.name);
      }
    });
  }
  return base;
}
function saveCategoryCatalog() {
  saveJSON(CATEGORIES_CATALOG_KEY, categoryCatalog);
  const defNames = new Set(DEFAULT_CATEGORIES.map(c => c.name));
  customCategories = categoryCatalog.filter(c => !defNames.has(c.name)).map(c => c.name);
  try { saveJSON(CUSTOM_CATEGORIES_KEY, customCategories); } catch (_) {}
  refreshCategoryIcons();
}
function rebuildCategoryIconMap() {
  const map = Object.fromEntries(DEFAULT_CATEGORIES.map(c => [c.name, c.icon]));
  categoryCatalog.forEach(c => { map[c.name] = c.icon || '🏷️'; });
  return map;
}
let CATEGORY_ICONS = Object.fromEntries(DEFAULT_CATEGORIES.map(c => [c.name, c.icon]));
function refreshCategoryIcons() {
  CATEGORY_ICONS = rebuildCategoryIconMap();
}
function catIcon(name) {
  return (CATEGORY_ICONS && CATEGORY_ICONS[name]) || '🏷️';
}
function ensureCatalogHasUsedCategories() {
  // 把歷史紀錄中出現過、但目錄沒有的分類自動納入，讓任何時間都可選
  if (!Array.isArray(records) || !records.length) return;
  const hide = new Set(['代墊','存錢','收回應收','利息收入','內部轉帳']);
  const known = new Set(categoryCatalog.map(c => c.name));
  let added = false;
  records.forEach(r => {
    const name = (r && r.category) ? String(r.category).trim() : '';
    if (!name || hide.has(name) || known.has(name)) return;
    known.add(name);
    categoryCatalog.push({ id: 'c_' + genId(), name, icon: '🏷️' });
    added = true;
  });
  if (added) {
    try { saveCategoryCatalog(); } catch (_) {}
    try { refreshCategoryIcons(); } catch (_) {}
  }
}

/** 各分類使用次數（一般收支，排除系統／轉帳等） */
function getCategoryUsageCounts() {
  const counts = {};
  const skip = new Set(['代墊','存錢','收回應收','利息收入','內部轉帳','戶口調整']);
  (records || []).forEach(r => {
    if (!r || !r.category) return;
    if (isTransfer(r) || isInterest(r) || isAdjustment(r) || isSavings(r) || isCollectReceivable(r)) return;
    const name = String(r.category).trim();
    if (!name || skip.has(name)) return;
    counts[name] = (counts[name] || 0) + 1;
  });
  return counts;
}

function getSelectableCategories() {
  ensureCatalogHasUsedCategories();
  const hide = new Set(['代墊','存錢','收回應收','利息收入','內部轉帳']);
  const list = categoryCatalog.filter(c => !hide.has(c.name)).map(c => ({
    name: c.name,
    icon: c.icon || CATEGORY_ICONS[c.name] || '🏷️'
  }));
  // 去重（保序）
  const seen = new Set();
  const uniq = [];
  list.forEach(c => {
    if (seen.has(c.name)) return;
    seen.add(c.name);
    uniq.push(c);
  });
  // 依使用頻率排序（常用在前），「其他」固定最後
  const usage = getCategoryUsageCounts();
  const other = uniq.filter(c => c.name === '其他');
  const rest = uniq.filter(c => c.name !== '其他');
  rest.sort((a, b) => {
    const ca = usage[a.name] || 0;
    const cb = usage[b.name] || 0;
    if (cb !== ca) return cb - ca;
    return a.name.localeCompare(b.name, 'zh-Hant');
  });
  const sorted = rest.concat(other.length ? other : [{ name: '其他', icon: '🏷️' }]);
  if (!sorted.some(c => c.name === '其他')) {
    sorted.push({ name: '其他', icon: '🏷️' });
  }
  return sorted;
}
function getAllCategoryNames() {
  return categoryCatalog.map(c => c.name);
}
function setCategoryValue(name, skipChange) {
  const sel = $('#category');
  if (!sel) return;
  if (name && [...sel.options].some(o => o.value === name)) {
    sel.value = name;
  } else if ([...sel.options].some(o => o.value === '其他')) {
    sel.value = '其他';
  } else if (sel.options.length) {
    sel.selectedIndex = 0;
  }
  // 同步圓形圖選中狀態
  const tiles = $('#category-tiles');
  if (tiles) {
    tiles.querySelectorAll('.cat-tile').forEach(t => {
      t.classList.toggle('active', t.dataset.cat === sel.value);
      t.setAttribute('aria-selected', t.dataset.cat === sel.value ? 'true' : 'false');
    });
  }
  if (!skipChange) onCategoryChange();
}
function setCurrencyValue(cur) {
  const code = (cur === 'HKD' || cur === 'CNY') ? cur : 'MOP';
  const sel = $('#currency');
  if (sel) sel.value = code;
  const pills = $('#currency-pills');
  if (pills) {
    pills.querySelectorAll('.currency-pill').forEach(p => {
      p.classList.toggle('active', p.dataset.currency === code);
    });
  }
}
function bindCurrencyPills() {
  const pills = $('#currency-pills');
  if (!pills || pills.dataset.bound) return;
  pills.dataset.bound = '1';
  pills.querySelectorAll('.currency-pill').forEach(btn => {
    btn.addEventListener('click', () => setCurrencyValue(btn.dataset.currency));
  });
}

function renderCategoryTiles(selected) {
  const box = $('#category-tiles');
  const sel = $('#category');
  if (!box || !sel) return;
  const list = getSelectableCategories();
  const cur = selected != null ? selected : (sel.value || '餐飲');
  // 同步 hidden select 的 options（供既有程式讀取）
  sel.innerHTML = list.map(c =>
    `<option value="${escapeHtml(c.name)}">${c.icon || '🏷️'} ${escapeHtml(c.name)}</option>`
  ).join('');
  let pick = cur;
  if (!list.some(c => c.name === pick)) {
    pick = list.some(c => c.name === '餐飲') ? '餐飲' : (list[0] && list[0].name) || '其他';
  }
  sel.value = pick;
  box.innerHTML = list.map(c => {
    const on = c.name === pick;
    return `<button type="button" class="cat-tile${on ? ' active' : ''}" role="option" data-cat="${escapeHtml(c.name)}" aria-selected="${on ? 'true' : 'false'}" title="${escapeHtml(c.name)}">
      <span class="cat-icon">${c.icon || '🏷️'}</span>
      <span class="cat-name">${escapeHtml(c.name)}</span>
    </button>`;
  }).join('');
  box.querySelectorAll('.cat-tile').forEach(btn => {
    btn.addEventListener('click', () => {
      setCategoryValue(btn.dataset.cat);
    });
  });
  onCategoryChange();
}
function populateCategorySelect(selected) {
  // 以圓形圖為主；hidden select 一併更新
  renderCategoryTiles(selected);
}

/** 將分類更名同步到紀錄、預算、模板、加總偏好 */
function renameCategoryEverywhere(oldName, newName) {
  if (!oldName || !newName || oldName === newName) return 0;
  let n = 0;
  records.forEach(r => {
    if (r && r.category === oldName) {
      r.category = newName;
      n++;
    }
  });
  if (n) {
    if (typeof invalidateMonthRecCache === 'function') invalidateMonthRecCache();
    saveRecordsLocal();
    if (typeof queueRecordsFullSync === 'function') queueRecordsFullSync();
  }
  if (budget && Array.isArray(budget.categories)) {
    let changed = false;
    budget.categories = budget.categories.map(c => {
      if (c === oldName) { changed = true; return newName; }
      return c;
    });
    budget.categories = [...new Set(budget.categories)];
    if (changed) saveBudgetObj(budget);
  }
  try {
    const ms = loadCustomCatSum();
    if (Array.isArray(ms) && ms.includes(oldName)) {
      saveCustomCatSum([...new Set(ms.map(c => c === oldName ? newName : c))]);
    }
  } catch (_) {}
  try {
    if (typeof loadYearCustomCatSum === 'function') {
      const ys = loadYearCustomCatSum();
      if (Array.isArray(ys) && ys.includes(oldName)) {
        saveYearCustomCatSum([...new Set(ys.map(c => c === oldName ? newName : c))]);
      }
    }
  } catch (_) {}
  try {
    if (Array.isArray(templates)) {
      let tChanged = false;
      templates.forEach(t => {
        if (t && t.category === oldName) { t.category = newName; tChanged = true; }
      });
      if (tChanged && typeof saveTemplates === 'function') saveTemplates();
    }
  } catch (_) {}
  return n;
}

const ACCOUNT_TYPE_ICONS = {
  '現金':'💵','銀行':'🏦','信用卡':'💳','電子錢包':'📱','投資':'📈','其他':'🏷️','應收帳款':'🧾'
};
const TYPE_ORDER = ['銀行','信用卡','電子錢包','現金','投資','應收帳款','其他'];
const BAR_COLORS = ['#ef4444','#f97316','#eab308','#22c55e','#14b8a6','#3b82f6','#8b5cf6','#ec4899','#64748b','#0ea5e9'];

// ========== Firebase 設定（請填入你的專案） ==========
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDHfgYOG9bhCsw2MGbrXHIlgq-0urQ7O4o',
  authDomain: 'real-time-accounting-app.firebaseapp.com',
  databaseURL: 'https://real-time-accounting-app-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'real-time-accounting-app',
  storageBucket: 'real-time-accounting-app.firebasestorage.app',
  messagingSenderId: '303614705630',
  appId: '1:303614705630:web:c99c269cd161f6e9f1674f'
};
let firebaseReady = false;


