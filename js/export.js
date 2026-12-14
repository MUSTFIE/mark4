/* ===== export.js ===== */
/**
 * export.js — 匯出 / 匯入 / 清空 / 匯率設定
 */
// ========== Export / Import ==========
function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvEscape(v) {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function recordTypeLabelForExport(r) {
  if (!r) return '';
  if (isAdvance(r)) return '代墊';
  if (isTransfer(r) && isCollectReceivable(r)) return '收回應收';
  if (isTransfer(r)) return '轉帳';
  if (isCollectReceivable(r)) return '收回應收';
  if (isInterest(r)) return '利息';
  if (isSavings(r)) return '存錢';
  if (isAdjustment(r)) return '戶口調整';
  if (isRepayment(r)) return '信用卡還款';
  if (r.type === 'income') return '收入';
  if (r.type === 'expense') return '支出';
  return r.type || '';
}

/**
 * 匯出用：是否計入「消費支出／實際支出」
 * 規則與本月摘要 computeMonthSummary 一致
 * 回傳 { consumption: '是'|'否', actual: '是'|'否', note: 補充說明 }
 */
function recordExpenseFlagsForExport(r) {
  if (!r) return { consumption: '否', actual: '否', note: '' };
  // 收入、轉帳、收回、利息、存錢、戶口調整：皆不計支出
  if (r.type === 'income' || isInterest(r)) return { consumption: '否', actual: '否', note: '收入／利息計入收入、不計支出' };
  if (isTransfer(r) && !isCollectReceivable(r)) return { consumption: '否', actual: '否', note: '內部轉帳不計支出' };
  if (isCollectReceivable(r)) return { consumption: '否', actual: '否', note: '收回應收不計支出' };
  if (isSavings(r)) return { consumption: '否', actual: '否', note: '存錢不計消費／實際支出（只影響結餘）' };
  if (isAdjustment(r)) {
    return isPositiveAdjustment(r)
      ? { consumption: '否', actual: '否', note: '戶口調整正數計入收入、不計支出' }
      : { consumption: '否', actual: '否', note: '戶口調整負數不計收入／支出' };
  }

  // 信用卡還款：不計消費支出，計入實際支出
  if (isRepayment(r)) {
    return { consumption: '否', actual: '是', note: '還款計實際支出、不計消費支出' };
  }

  // 代墊：只看自費部分
  if (isAdvance(r)) {
    const selfAmt = Number(r.selfAmount) || 0;
    if (selfAmt <= 0) {
      return { consumption: '否', actual: '否', note: '代墊無自費（全額應收）' };
    }
    const payAcc = findAccountById(r.accountId);
    const isCc = !!(payAcc && payAcc.type === '信用卡');
    if (isExcludeConsumption(r)) {
      // 不計消費：非刷卡仍計實際
      return {
        consumption: '否',
        actual: isCc ? '否' : '是',
        note: isCc
          ? '代墊自費＋不計消費＋刷卡（待還款才計實際）'
          : '代墊自費＋不計消費（非刷卡仍計實際）'
      };
    }
    return {
      consumption: '是',
      actual: isCc ? '否' : '是',
      note: isCc
        ? '代墊自費＋刷卡（計消費、待還款才計實際）'
        : '代墊自費（計消費與實際）'
    };
  }

  if (r.type !== 'expense') {
    return { consumption: '否', actual: '否', note: '' };
  }

  const isCc = isCreditCardPurchase(r);
  if (isExcludeConsumption(r)) {
    return {
      consumption: '否',
      actual: isCc ? '否' : '是',
      note: isCc
        ? '不計消費＋刷卡（待還款才計實際）'
        : '不計消費（非刷卡仍計實際支出）'
    };
  }
  // 一般支出
  return {
    consumption: '是',
    actual: isCc ? '否' : '是',
    note: isCc
      ? '刷卡消費（計消費支出、待還款才計實際支出）'
      : '一般支出（計消費與實際）'
  };
}

/** 填入匯出月份選單（有資料的 YYYY-MM） */
function populateExportMonthSelect() {
  const sel = $('#export-month');
  if (!sel) return;
  const months = new Set();
  (records || []).forEach(r => {
    const d = String(r.date || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(d)) months.add(d);
  });
  const sorted = [...months].sort((a, b) => b.localeCompare(a));
  const prev = sel.value;
  sel.innerHTML = '<option value="">全部月份</option>';
  sorted.forEach(ym => {
    const [y, m] = ym.split('-');
    const o = document.createElement('option');
    o.value = ym;
    o.textContent = `${y}年${Number(m)}月`;
    sel.appendChild(o);
  });
  // 預設目前瀏覽月份（若有資料）
  const curYm = `${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`;
  if (sorted.includes(curYm)) sel.value = curYm;
  else if (prev && sorted.includes(prev)) sel.value = prev;
  else sel.value = '';
}

function openExportModal() {
  populateExportMonthSelect();
  $('#export-modal-overlay').classList.remove('hidden');
}

function exportRecordsCSV() {
  const monthFilter = ($('#export-month')?.value || '').trim(); // '' or YYYY-MM
  const expenseFilter = ($('#export-expense-filter')?.value || '').trim(); // '' | consumption | actual | either

  const headers = [
    '日期', '類型', '分類', '金額', '貨幣', '折合MOP', '戶口', '備註',
    '計入消費支出', '計入實際支出', '計入說明', '特殊標記'
  ];
  let list = records.slice();
  if (monthFilter) {
    list = list.filter(r => String(r.date || '').slice(0, 7) === monthFilter);
  }
  if (expenseFilter) {
    list = list.filter(r => {
      const flags = recordExpenseFlagsForExport(r);
      if (expenseFilter === 'consumption') return flags.consumption === '是';
      if (expenseFilter === 'actual') return flags.actual === '是';
      if (expenseFilter === 'either') return flags.consumption === '是' || flags.actual === '是';
      return true;
    });
  }
  // 依日期新到舊、同日再依 id
  list.sort((a, b) => {
    const da = String(b.date || '').localeCompare(String(a.date || ''));
    if (da !== 0) return da;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });

  const rows = list.map(r => {
    const acc = accounts.find(a => a.id === (r.displayAccountId || r.accountId));
    const typeLabel = recordTypeLabelForExport(r);
    const expFlags = recordExpenseFlagsForExport(r);
    const mopAmt = Math.round(toMOP(r.amount, r.currency) * 100) / 100;
    const flags = [];
    if (isAdvance(r)) {
      flags.push('代墊');
      if (r.selfAmount != null) flags.push('自費:' + r.selfAmount);
      if (r.recvAmount != null) flags.push('應收:' + r.recvAmount);
    }
    if (isTransfer(r) && !isCollectReceivable(r)) flags.push('內部轉帳');
    if (isCollectReceivable(r)) flags.push('收回應收');
    if (isInterest(r)) flags.push('利息(計入收入)');
    if (isSavings(r)) flags.push('存錢(不計消費)');
    if (isExcludeConsumption(r)) flags.push('不計消費');
    if (isAdjustment(r)) flags.push(isPositiveAdjustment(r) ? '戶口調整(計入收入)' : '戶口調整(不計支出)');
    if (isRepayment(r)) flags.push('信用卡還款');
    if (isCreditCardPurchase(r)) flags.push('刷卡消費');
    if (r.tags && r.tags.length) flags.push('標籤:' + r.tags.join('/'));
    return [
      r.date,
      typeLabel,
      r.category,
      r.amount,
      r.currency,
      mopAmt,
      acc?.name || '',
      r.note || '',
      expFlags.consumption,
      expFlags.actual,
      expFlags.note,
      flags.join('；')
    ];
  });
  const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(csvEscape).join(',')).join('\n');
  const monthTag = monthFilter ? `_${monthFilter}` : '';
  const filterTag = expenseFilter ? `_${expenseFilter}` : '';
  downloadFile(`記帳紀錄${monthTag}${filterTag}_${new Date().toISOString().slice(0,10)}.csv`, csv, 'text/csv;charset=utf-8');
  $('#export-modal-overlay').classList.add('hidden');
  toast(`已匯出 ${rows.length} 筆紀錄`, 'ok');
}

function exportAccountsCSV() {
  const headers = ['名稱','類型','MOP','HKD','CNY','備註'];
  const rows = accounts.filter(a => a.type !== '電子錢包').map(a => [
    a.name, a.type, a.balances?.MOP || 0, a.balances?.HKD || 0, a.balances?.CNY || 0, a.note || ''
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(csvEscape).join(',')).join('\n');
  downloadFile(`戶口_${new Date().toISOString().slice(0,10)}.csv`, csv, 'text/csv;charset=utf-8');
  $('#export-modal-overlay').classList.add('hidden');
}

function exportMpfCSV() {
  const headers = ['戶口','目前結餘(HKD)','月份','該月結餘(HKD)','備註'];
  const rows = [];
  (mpfData.accounts || []).forEach(acc => {
    const snaps = acc.snapshots || [];
    if (!snaps.length) {
      rows.push([acc.name, acc.balance, '', '', acc.note || '']);
    } else {
      snaps.forEach(s => rows.push([acc.name, acc.balance, s.month, s.balance, s.note || '']));
    }
  });
  const csv = '\uFEFF' + [headers, ...rows].map(row => row.map(csvEscape).join(',')).join('\n');
  downloadFile(`強積金_${new Date().toISOString().slice(0,10)}.csv`, csv, 'text/csv;charset=utf-8');
  $('#export-modal-overlay').classList.add('hidden');
}

async function clearAllData() {
  const ok1 = confirm('確定要清空所有資料？\n\n包含：記帳紀錄、戶口、強積金、扣減項、匯率設定。\n此操作無法復原，建議先導出備份。');
  if (!ok1) return;
  const typed = prompt('此操作無法復原。\n請輸入「確認」兩字以繼續清空全部資料：');
  if (typed == null) return;
  if (String(typed).trim() !== '確認') {
    alert('未輸入正確的確認文字，已取消清空。');
    return;
  }

  records = [];
  accounts = [];
  liabilities = [];
  mpfData = { accounts: [] };
  rates = { ...DEFAULT_RATES };
  budget = { amount: 0, categories: [], savingsGoal: 0, goals: [] };
  categoryCatalog = defaultCatalogItems();
  customCategories = [];
  refreshCategoryIcons();
  filters = { type: '', category: '', account: '', currency: '' };
  expandedAccountId = null;
  expandedAccountTypes = new Set();
  expandedMpfId = null;
  expandedAssetGroup = null;
  sectionCollapseState = { dist: false, accounts: false, bank: false, credit: false, mpf: false, liabilities: false, otherAccounts: false };

  try {
    // 取消尚未寫入的佇列，避免清空後又被 flush 寫回舊資料
    const keysToClear = [
      STORAGE_KEY, ACCOUNTS_KEY, LIABILITIES_KEY, MPF_KEY, RATES_KEY, BUDGET_KEY,
      CUSTOM_CAT_SUM_KEY, YEAR_CUSTOM_CAT_SUM_KEY, CUSTOM_CATEGORIES_KEY, CATEGORIES_CATALOG_KEY
    ].map(k => scopedKey(k));
    _cancelScheduledLocalFlush();
    keysToClear.forEach(k => _localWriteQueue.delete(k));
    keysToClear.forEach(k => localStorage.removeItem(k));
  } catch (_) {}

  // 雲端同步清空（若已登入）
  if (firebaseReady && currentUser && db) {
    try {
      await db.ref('users/' + currentUser.uid).set({
        records: null,
        accounts: null,
        liabilities: null,
        mpfData: null,
        recordMap: {},
        accountMap: {},
        liabilityMap: {},
        mpfMap: {},
        rates: { HKD: rates.HKD, CNY: rates.CNY, HKD_CNY: rates.HKD_CNY },
        budget: { amount: 0, categories: [] },
        updatedAt: Date.now()
      });
      pendingRecordOps.clear();
      pendingAccountOps.clear();
      pendingLiabilityOps.clear();
      pendingMpfOps.clear();
      Object.keys(DIRTY).forEach(k => { DIRTY[k] = false; });
    } catch (err) {
      console.error(err);
      alert('本機已清空，但雲端同步失敗：' + (err.message || err));
    }
  }

  $('#export-modal-overlay').classList.add('hidden');
  toast('已清空所有資料', 'ok');
  switchPage(currentPage);
}

function exportBackup() {
  const data = {
    version: 3,
    exportedAt: new Date().toISOString(),
    records, accounts, liabilities, mpfData, rates, budget
  };
  downloadFile(`記帳備份_${new Date().toISOString().slice(0,10)}.json`, JSON.stringify(data, null, 2), 'application/json');
  $('#export-modal-overlay').classList.add('hidden');
}

function importBackup(e) {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = JSON.parse(reader.result);
      if (!data.records && !data.accounts) throw new Error('格式不正確');
      const nRec = (data.records || []).length;
      const nAcc = (data.accounts || []).length;
      const nLiab = (data.liabilities || []).length;
      const nMpf = (data.mpfData && data.mpfData.accounts) ? data.mpfData.accounts.length : 0;
      const summary = `即將覆蓋目前資料：\n\n紀錄 ${nRec} 筆\n戶口 ${nAcc} 個\n扣減 ${nLiab} 項\n強積金 ${nMpf} 個\n\n建議先導出備份。確定導入？`;
      if (!confirm(summary)) { e.target.value = ''; return; }
      records = data.records || [];
      accounts = data.accounts || [];
      liabilities = data.liabilities || [];
      mpfData = data.mpfData || { accounts: [] };
      rates = data.rates ? { ...DEFAULT_RATES, ...data.rates, MOP: 1 } : rates;
      budget = normalizeBudget(data.budget || { amount: 0, categories: [] });
      saveJSON(STORAGE_KEY, records);
      saveJSON(ACCOUNTS_KEY, accounts);
      saveJSON(LIABILITIES_KEY, liabilities);
      saveJSON(MPF_KEY, mpfData);
      saveRatesObj(rates);
      saveBudgetObj(budget);
      toast('備份已導入', 'ok');
      $('#export-modal-overlay').classList.add('hidden');
      switchPage(currentPage);
    } catch (err) {
      toast('導入失敗：' + (err.message || '檔案無效'), 'err');
    }
    e.target.value = '';
  };
  reader.readAsText(file);
}

function openRatesModal() {
  $('#rate-hkd').value = rates.HKD;
  $('#rate-cny').value = rates.CNY;
  $('#rate-hkd-cny').value = rates.HKD_CNY;
  $('#rates-modal-overlay').classList.remove('hidden');
}
function closeRatesModal() { $('#rates-modal-overlay').classList.add('hidden'); }
function handleRatesSubmit(e) {
  e.preventDefault();
  const hkd = Number($('#rate-hkd').value);
  const cny = Number($('#rate-cny').value);
  const hkdCny = Number($('#rate-hkd-cny').value);
  if (hkd <= 0 || cny <= 0 || hkdCny <= 0) { alert('匯率必須大於 0'); return; }
  rates = { MOP: 1, HKD: hkd, CNY: cny, HKD_CNY: hkdCny };
  saveRatesObj(rates);
  closeRatesModal();
  switchPage(currentPage);
}
function resetRates() {
  rates = { ...DEFAULT_RATES };
  saveRatesObj(rates);
  $('#rate-hkd').value = rates.HKD;
  $('#rate-cny').value = rates.CNY;
  $('#rate-hkd-cny').value = rates.HKD_CNY;
}



