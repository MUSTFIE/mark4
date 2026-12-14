/* ===== app.js ===== */
/**
 * app.js — 啟動與事件綁定（最後載入）
 */
function init() {
  // iOS 加至主畫面：補上 standalone class（部分版本不支援 display-mode 媒體查詢）
  try {
    const standalone = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true
      || window.matchMedia('(display-mode: fullscreen)').matches;
    if (standalone) {
      document.body.classList.add('is-standalone');
      document.documentElement.classList.add('is-standalone');
    }
  } catch (_) {}

  if ($('#date')) $('#date').valueAsDate = new Date();
  bindCurrencyPills();
  initFirebase();
  updateAuthButton();

  $$('.nav-btn').forEach(btn => {
    if (btn.id === 'nav-btn-add' || btn.classList.contains('nav-add')) {
      bindLongPressQuickAdd(btn, openQuickAddMenu, openAddModal);
      return;
    }
    btn.addEventListener('click', () => {
      if (btn.dataset.page) switchPage(btn.dataset.page);
    });
  });
  // 存錢目標
  $('#btn-add-savings-goal')?.addEventListener('click', () => openSavingsGoalModal());
  $('#btn-close-savings-goal')?.addEventListener('click', closeSavingsGoalModal);
  $('#btn-cancel-savings-goal')?.addEventListener('click', closeSavingsGoalModal);
  $('#savings-goal-form')?.addEventListener('submit', handleSavingsGoalSubmit);
  $('#savings-goal-modal-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'savings-goal-modal-overlay') closeSavingsGoalModal();
  });
  const btnAdd = $('#btn-add');
  if (btnAdd) bindLongPressQuickAdd(btnAdd, openQuickAddMenu, openAddModal);
  $('#btn-copy-last')?.addEventListener('click', copyLastRecord);

  // 快捷選單
  $('#btn-quick-add-cancel')?.addEventListener('click', closeQuickAddMenu);
  $('#quick-add-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'quick-add-overlay') closeQuickAddMenu();
  });
  $$('#quick-add-overlay .quick-add-btn').forEach(btn => {
    btn.addEventListener('click', () => handleQuickAddAction(btn.dataset.qa));
  });
  $('#btn-close-modal').addEventListener('click', closeModal);
  $('#btn-cancel').addEventListener('click', closeModal);
  $('#btn-prev-month').addEventListener('click', () => changeMonth(-1));
  $('#btn-next-month').addEventListener('click', () => changeMonth(1));
  $('#record-form').addEventListener('submit', handleRecordSubmit);
  $('#category').addEventListener('change', onCategoryChange);
  // 記帳表單內的類型切換（不含其他彈窗的 entry-type-btn）
  $$('#record-form .type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const t = btn.dataset.type;
      if (t === 'transfer' || t === 'repay' || t === 'collect') {
        switchRecordEntryType(t);
        return;
      }
      $$('#record-form .type-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentType = t;
      if ($('#advance-toggle-row')) {
        $('#advance-toggle-row').classList.toggle('hidden', t === 'income');
        if (t === 'income') {
          if ($('#is-advance')) $('#is-advance').checked = false;
          if ($('#exclude-consumption')) $('#exclude-consumption').checked = false;
          if ($('#advance-fields')) $('#advance-fields').classList.add('hidden');
        }
      }
      if ($('#exclude-consumption-label')) {
        $('#exclude-consumption-label').classList.toggle('hidden', t === 'income');
      }
    });
  });
  $('#modal-overlay').addEventListener('click', e => { if (e.target.id === 'modal-overlay') closeModal(); });
  $('#btn-auth').addEventListener('click', handleAuthClick);
  document.body.dataset.page = 'monthly';

  // 預算頁月份切換
  $('#btn-prev-month-budget')?.addEventListener('click', () => {
    currentMonth--;
    if (currentMonth < 0) { currentMonth = 11; currentYear--; }
    renderBudgetPage();
  });
  $('#btn-next-month-budget')?.addEventListener('click', () => {
    currentMonth++;
    if (currentMonth > 11) { currentMonth = 0; currentYear++; }
    renderBudgetPage();
  });
  $('#btn-savings-budget')?.addEventListener('click', () => openSavingsModal());


  // 記帳頁設定
  const openMonthlySettings = () => {
    updateSettingsStorageInfo();
    $('#settings-monthly-overlay').classList.remove('hidden');
  };
  const closeMonthlySettings = () => $('#settings-monthly-overlay').classList.add('hidden');
  $('#btn-settings-monthly')?.addEventListener('click', openMonthlySettings);
  $('#btn-close-settings-monthly')?.addEventListener('click', closeMonthlySettings);
  $('#settings-monthly-overlay')?.addEventListener('click', e => { if (e.target.id === 'settings-monthly-overlay') closeMonthlySettings(); });
  $('#btn-settings-export')?.addEventListener('click', () => { closeMonthlySettings(); openExportModal(); });
  $('#btn-settings-rates')?.addEventListener('click', () => { closeMonthlySettings(); openRatesModal(); });
  $('#btn-settings-templates')?.addEventListener('click', () => { closeMonthlySettings(); openTemplatesModal(); });
  $('#btn-settings-categories')?.addEventListener('click', () => { closeMonthlySettings(); openCategoriesModal(); });
  $('#btn-close-categories')?.addEventListener('click', closeCategoriesModal);
  $('#categories-modal-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'categories-modal-overlay') closeCategoriesModal();
  });
  $('#btn-add-custom-cat')?.addEventListener('click', addCustomCategoryFromUI);
  $('#new-custom-cat-name')?.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); addCustomCategoryFromUI(); }
  });
  $('#btn-close-category-edit')?.addEventListener('click', closeCategoryEditModal);
  $('#btn-cancel-category-edit')?.addEventListener('click', closeCategoryEditModal);
  $('#category-edit-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'category-edit-overlay') closeCategoryEditModal();
  });
  $('#category-edit-form')?.addEventListener('submit', handleCategoryEditSubmit);
  $('#btn-toggle-theme')?.addEventListener('click', () => { toggleTheme(); });

  // 常用模板 modal
  $('#btn-close-templates')?.addEventListener('click', closeTemplatesModal);
  $('#templates-modal-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'templates-modal-overlay') closeTemplatesModal();
  });
  $('#btn-add-template')?.addEventListener('click', () => openTemplateEditModal());
  $('#btn-close-template-edit')?.addEventListener('click', closeTemplateEditModal);
  $('#btn-cancel-template-edit')?.addEventListener('click', closeTemplateEditModal);
  $('#template-edit-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'template-edit-overlay') closeTemplateEditModal();
  });
  $('#template-edit-form')?.addEventListener('submit', handleTemplateEditSubmit);
  $$('#template-edit-form .type-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      _tplEditType = btn.dataset.tplType === 'income' ? 'income' : 'expense';
      $$('#template-edit-form .type-btn').forEach(b => b.classList.toggle('active', b.dataset.tplType === _tplEditType));
    });
  });

  // 資產頁設定
  const openAssetsSettings = () => $('#settings-assets-overlay').classList.remove('hidden');
  const closeAssetsSettings = () => $('#settings-assets-overlay').classList.add('hidden');
  $('#btn-settings-assets')?.addEventListener('click', openAssetsSettings);
  $('#btn-close-settings-assets')?.addEventListener('click', closeAssetsSettings);
  $('#settings-assets-overlay')?.addEventListener('click', e => { if (e.target.id === 'settings-assets-overlay') closeAssetsSettings(); });
  $('#btn-settings-add-account')?.addEventListener('click', () => { closeAssetsSettings(); $('#btn-add-account').click(); });
  $('#btn-settings-add-mpf')?.addEventListener('click', () => { closeAssetsSettings(); $('#btn-add-mpf-account').click(); });
  $('#btn-settings-add-liability')?.addEventListener('click', () => { closeAssetsSettings(); $('#btn-add-liability').click(); });

  // 紀錄操作 modal
  $('#btn-close-record-action')?.addEventListener('click', closeRecordActionModal);
  $('#record-action-overlay')?.addEventListener('click', e => { if (e.target.id === 'record-action-overlay') closeRecordActionModal(); });
  $('#btn-record-edit')?.addEventListener('click', () => {
    const id = _pendingRecordId;
    closeRecordActionModal();
    if (!id) return;
    openRecordForEdit(id);
  });
  $('#btn-record-delete')?.addEventListener('click', () => {
    const id = _pendingRecordId;
    closeRecordActionModal();
    if (!id) return;
    if (!confirm('確定刪除此筆紀錄？')) return;
    deleteRecord(id);
  });

  $('#btn-mpf-prev-month').addEventListener('click', () => {
    mpfViewMonth--;
    if (mpfViewMonth < 0) { mpfViewMonth = 11; mpfViewYear--; }
    if (currentPage === 'assets') renderAssets(); else renderMpf();
  });
  $('#btn-mpf-next-month').addEventListener('click', () => {
    mpfViewMonth++;
    if (mpfViewMonth > 11) { mpfViewMonth = 0; mpfViewYear++; }
    if (currentPage === 'assets') renderAssets(); else renderMpf();
  });

  $('#btn-toggle-filter').addEventListener('click', () => $('#filter-panel').classList.toggle('hidden'));
  $('#btn-expand-all-days')?.addEventListener('click', () => setDayGroupsExpanded(true));
  $('#btn-collapse-all-days')?.addEventListener('click', () => setDayGroupsExpanded(false));
  $('#btn-filter-apply').addEventListener('click', () => {
    filters.type = $('#filter-type').value;
    filters.category = $('#filter-category').value;
    filters.account = $('#filter-account').value;
    filters.currency = $('#filter-currency')?.value || '';
    renderMonthRecords();
    renderFilterChips();
  });
  $('#btn-filter-reset').addEventListener('click', () => {
    filters = { type: '', category: '', account: '', currency: '' };
    $('#filter-type').value = '';
    $('#filter-category').value = '';
    $('#filter-account').value = '';
    if ($('#filter-currency')) $('#filter-currency').value = '';
    renderMonthRecords();
    renderFilterChips();
  });

  $('#btn-prev-year').addEventListener('click', () => { currentYear--; renderYearly(); });
  $('#btn-next-year').addEventListener('click', () => { currentYear++; renderYearly(); });
  $('#btn-prev-year-assets')?.addEventListener('click', () => { assetsHistoryYear--; renderAssetsHistory(); });
  $('#btn-next-year-assets')?.addEventListener('click', () => { assetsHistoryYear++; renderAssetsHistory(); });
  const btnPrevMA = $('#btn-prev-month-analysis');
  const btnNextMA = $('#btn-next-month-analysis');
  if (btnPrevMA) btnPrevMA.addEventListener('click', () => changeMonth(-1));
  if (btnNextMA) btnNextMA.addEventListener('click', () => changeMonth(1));
  $$('.sub-tab').forEach(btn => btn.addEventListener('click', () => switchAnalysisSub(btn.dataset.sub)));

  $('#btn-add-account').addEventListener('click', openAddAccountModal);
  $('#btn-close-account-modal').addEventListener('click', closeAccountModal);
  const btnCloseAccDetail = $('#btn-close-account-detail');
  const btnCloseMpfDetail = $('#btn-close-mpf-detail');
  if (btnCloseMpfDetail) btnCloseMpfDetail.addEventListener('click', closeMpfDetailModal);
  const mpfDetailOverlay = $('#mpf-detail-modal-overlay');
  if (mpfDetailOverlay) mpfDetailOverlay.addEventListener('click', e => { if (e.target.id === 'mpf-detail-modal-overlay') closeMpfDetailModal(); });

  if (btnCloseAccDetail) btnCloseAccDetail.addEventListener('click', closeAccountDetailModal);
  const accDetailOverlay = $('#account-detail-modal-overlay');
  if (accDetailOverlay) accDetailOverlay.addEventListener('click', e => { if (e.target.id === 'account-detail-modal-overlay') closeAccountDetailModal(); });

  $('#btn-cancel-account').addEventListener('click', closeAccountModal);
  $('#account-form').addEventListener('submit', handleAccountSubmit);
  $('#account-type').addEventListener('change', onAccountTypeChange);
  $('#account-modal-overlay').addEventListener('click', e => { if (e.target.id === 'account-modal-overlay') closeAccountModal(); });

  $('#btn-repay').addEventListener('click', openRepayModal);
  $('#btn-close-repay').addEventListener('click', closeRepayModal);
  $('#btn-cancel-repay').addEventListener('click', closeRepayModal);
  $('#repay-form').addEventListener('submit', handleRepaySubmit);
  $('#repay-modal-overlay').addEventListener('click', e => { if (e.target.id === 'repay-modal-overlay') closeRepayModal(); });

  $('#btn-transfer').addEventListener('click', openTransferModal);
  $('#btn-close-transfer').addEventListener('click', closeTransferModal);
  $('#btn-cancel-transfer').addEventListener('click', closeTransferModal);
  $('#transfer-form').addEventListener('submit', handleTransferSubmit);
  $('#transfer-modal-overlay').addEventListener('click', e => { if (e.target.id === 'transfer-modal-overlay') closeTransferModal(); });
  ['transfer-from-amount','transfer-from-currency','transfer-to-currency'].forEach(id => {
    const el = $('#' + id);
    if (el) el.addEventListener('input', autoFillTransferToAmount);
    if (el) el.addEventListener('change', autoFillTransferToAmount);
  });

  $('#btn-add-liability').addEventListener('click', openAddLiabilityModal);
  $('#btn-close-liability-modal').addEventListener('click', closeLiabilityModal);
  $('#btn-cancel-liability').addEventListener('click', closeLiabilityModal);
  $('#liability-form').addEventListener('submit', handleLiabilitySubmit);
  $('#liability-modal-overlay').addEventListener('click', e => { if (e.target.id === 'liability-modal-overlay') closeLiabilityModal(); });

  $('#btn-add-mpf-account').addEventListener('click', openAddMpfAccountModal);
  $('#btn-close-mpf-account').addEventListener('click', closeMpfAccountModal);
  $('#btn-cancel-mpf-account').addEventListener('click', closeMpfAccountModal);
  $('#mpf-account-form').addEventListener('submit', handleMpfAccountSubmit);
  $('#mpf-account-modal-overlay').addEventListener('click', e => { if (e.target.id === 'mpf-account-modal-overlay') closeMpfAccountModal(); });
  $('#btn-close-mpf-change').addEventListener('click', closeMpfChangeModal);
  $('#btn-cancel-mpf-change').addEventListener('click', closeMpfChangeModal);
  $('#mpf-change-form').addEventListener('submit', handleMpfChangeSubmit);
  $('#mpf-change-modal-overlay').addEventListener('click', e => { if (e.target.id === 'mpf-change-modal-overlay') closeMpfChangeModal(); });

  $('#btn-rates').addEventListener('click', openRatesModal);
  $('#btn-close-rates').addEventListener('click', closeRatesModal);
  $('#btn-reset-rates').addEventListener('click', resetRates);
  $('#rates-form').addEventListener('submit', handleRatesSubmit);
  $('#rates-modal-overlay').addEventListener('click', e => { if (e.target.id === 'rates-modal-overlay') closeRatesModal(); });

  // 預算
  const btnSaveBudget = $('#btn-save-budget');
  if (btnSaveBudget) btnSaveBudget.addEventListener('click', saveBudgetFromUI);
  const budgetAmountInput = $('#budget-amount-input');
  if (budgetAmountInput) {
    budgetAmountInput.addEventListener('change', saveBudgetFromUI);
    budgetAmountInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); saveBudgetFromUI(); }
    });
  }
  const btnToggleBudgetCats = $('#btn-toggle-budget-cats');
  if (btnToggleBudgetCats) {
    btnToggleBudgetCats.addEventListener('click', () => {
      budgetCatsExpanded = !budgetCatsExpanded;
      renderBudgetPanel();
    });
  }

  // export
  $('#btn-export').addEventListener('click', openExportModal);
  $('#btn-close-export').addEventListener('click', () => $('#export-modal-overlay').classList.add('hidden'));
  $('#export-modal-overlay').addEventListener('click', e => { if (e.target.id === 'export-modal-overlay') $('#export-modal-overlay').classList.add('hidden'); });
  // 摘要／分類明細 modal
  $('#btn-close-cat-records')?.addEventListener('click', closeCatRecordsModal);
  $('#cat-records-modal-overlay')?.addEventListener('click', e => {
    if (e.target.id === 'cat-records-modal-overlay') closeCatRecordsModal();
  });
  $('#btn-csv-records').addEventListener('click', exportRecordsCSV);
  $('#btn-csv-accounts').addEventListener('click', exportAccountsCSV);
  $('#btn-csv-mpf').addEventListener('click', exportMpfCSV);
  $('#btn-backup-export').addEventListener('click', exportBackup);
  $('#btn-backup-import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', importBackup);
  const btnClearAll = $('#btn-clear-all');
  if (btnClearAll) btnClearAll.addEventListener('click', clearAllData);

  // 存錢
  const btnSav = $('#btn-savings');
  if (btnSav) btnSav.addEventListener('click', openSavingsModal);
  const btnCloseSav = $('#btn-close-savings');
  if (btnCloseSav) btnCloseSav.addEventListener('click', closeSavingsModal);
  const btnCancelSav = $('#btn-cancel-savings');
  if (btnCancelSav) btnCancelSav.addEventListener('click', closeSavingsModal);
  const savForm = $('#savings-form');
  if (savForm) savForm.addEventListener('submit', handleSavingsSubmit);
  const savOverlay = $('#savings-modal-overlay');
  if (savOverlay) savOverlay.addEventListener('click', e => { if (e.target.id === 'savings-modal-overlay') closeSavingsModal(); });

  // 代墊勾選（併入新增紀錄）
  const isAdvCb = $('#is-advance');
  if (isAdvCb) {
    isAdvCb.addEventListener('change', () => {
      const box = $('#advance-fields');
      if (box) box.classList.toggle('hidden', !isAdvCb.checked);
      if (isAdvCb.checked) {
        const amt = Number($('#amount')?.value) || 0;
        const selfEl = $('#advance-self-amt');
        const recvEl = $('#advance-recv-amt');
        if (selfEl && recvEl) {
          const selfV = Number(selfEl.value) || 0;
          recvEl.value = Math.max(0, +(amt - selfV).toFixed(2));
        }
      }
    });
  }
  const selfAmtEl = $('#advance-self-amt');
  if (selfAmtEl) {
    selfAmtEl.addEventListener('input', () => {
      const amt = Number($('#amount')?.value) || 0;
      const selfV = Number(selfAmtEl.value) || 0;
      const recvEl = $('#advance-recv-amt');
      if (recvEl) recvEl.value = Math.max(0, +(amt - selfV).toFixed(2));
    });
  }
  const amtEl = $('#amount');
  if (amtEl) {
    amtEl.addEventListener('input', () => {
      if (!$('#is-advance')?.checked) return;
      const amt = Number(amtEl.value) || 0;
      const selfV = Number($('#advance-self-amt')?.value) || 0;
      const recvEl = $('#advance-recv-amt');
      if (recvEl) recvEl.value = Math.max(0, +(amt - selfV).toFixed(2));
    });
  }

  // 舊代墊 modal（若仍存在）
  const btnCloseAdv = $('#btn-close-advance');
  if (btnCloseAdv) btnCloseAdv.addEventListener('click', closeAdvanceModal);
  const btnCancelAdv = $('#btn-cancel-advance');
  if (btnCancelAdv) btnCancelAdv.addEventListener('click', closeAdvanceModal);
  const advForm = $('#advance-form');
  if (advForm) advForm.addEventListener('submit', handleAdvanceSubmit);
  const advOverlay = $('#advance-modal-overlay');
  if (advOverlay) advOverlay.addEventListener('click', e => { if (e.target.id === 'advance-modal-overlay') closeAdvanceModal(); });
  ['advance-total', 'advance-self'].forEach(id => {
    const el = $('#' + id);
    if (el) el.addEventListener('input', () => {
      const total = Number($('#advance-total')?.value) || 0;
      const self = Number($('#advance-self')?.value) || 0;
      if ($('#advance-recv')) $('#advance-recv').value = Math.max(0, Math.round((total - self) * 100) / 100);
    });
  });

  const btnCol = $('#btn-collect');
  if (btnCol) btnCol.addEventListener('click', openCollectModal);
  const btnCloseCol = $('#btn-close-collect');
  if (btnCloseCol) btnCloseCol.addEventListener('click', closeCollectModal);
  const btnCancelCol = $('#btn-cancel-collect');
  if (btnCancelCol) btnCancelCol.addEventListener('click', closeCollectModal);
  const colForm = $('#collect-form');
  if (colForm) colForm.addEventListener('submit', handleCollectSubmit);
  const btnDelCol = $('#btn-delete-collect');
  if (btnDelCol) btnDelCol.addEventListener('click', () => {
    const id = $('#collect-edit-id')?.value;
    if (!id) return;
    if (!confirm('確定刪除此筆收回紀錄？')) return;
    closeCollectModal();
    deleteRecord(id);
  });
  const btnDelTr = $('#btn-delete-transfer');
  if (btnDelTr) btnDelTr.addEventListener('click', () => {
    const id = $('#transfer-edit-id')?.value;
    if (!id) return;
    if (!confirm('確定刪除此筆轉帳紀錄？')) return;
    closeTransferModal();
    deleteRecord(id);
  });
  const colOverlay = $('#collect-modal-overlay');
  if (colOverlay) colOverlay.addEventListener('click', e => { if (e.target.id === 'collect-modal-overlay') closeCollectModal(); });
  ['collect-amount','collect-currency','collect-to-currency'].forEach(id => {
    const el = $('#' + id);
    if (el) {
      el.addEventListener('input', autoFillCollectToAmount);
      el.addEventListener('change', autoFillCollectToAmount);
    }
  });

  // 編輯 modal 刪除
  const btnDelRec = $('#btn-delete-record');
  if (btnDelRec) {
    btnDelRec.addEventListener('click', () => {
      const id = $('#edit-id')?.value;
      if (!id) { closeModal(); return; }
      if (!confirm('確定刪除此筆紀錄？')) return;
      closeModal();
      deleteRecord(id);
    });
  }

  // 金額欄 Enter → 提交
  const amountInput = $('#amount');
  if (amountInput) {
    amountInput.addEventListener('keydown', e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const form = $('#record-form');
        if (form) form.requestSubmit();
      }
    });
  }

  updateOfflineBanner();
  ensureGlobalRecordDelegation();
  try { templates = loadTemplates(); } catch (_) { templates = DEFAULT_TEMPLATES.map(t => ({ ...t })); }
  try {
    categoryCatalog = loadCategoryCatalog();
    refreshCategoryIcons();
    const defNames = new Set(DEFAULT_CATEGORIES.map(c => c.name));
    customCategories = categoryCatalog.filter(c => !defNames.has(c.name)).map(c => c.name);
  } catch (_) {
    categoryCatalog = defaultCatalogItems();
    refreshCategoryIcons();
    customCategories = [];
  }
  initTheme();
  accrueDailyInterest();
  startInterestAutoAccrue();
  switchPage('monthly');
}


init();

