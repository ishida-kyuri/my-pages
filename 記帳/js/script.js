(() => {
  const STORAGE_KEY = 'inshoku_cal_bookkeeping_v1';

  const DEFAULT_CATEGORIES = {
    s: [
      { name: '店内売上', tax: 10 },
      { name: 'テイクアウト', tax: 8 },
      { name: 'デリバリー', tax: 8 },
      { name: 'その他売上', tax: 10 }
    ],
    e: [
      { name: '食材仕入', tax: 8 },
      { name: '酒類・飲料仕入', tax: 10 },
      { name: '消耗品・割り箸等', tax: 10 },
      { name: '水道光熱費', tax: 10 },
      { name: '家賃・駐車場', tax: 0 },
      { name: '人件費・アルバイト', tax: 0 },
      { name: '通信・広告・雑費', tax: 10 }
    ]
  };

  const cloneDefaultCategories = () => ({
    s: DEFAULT_CATEGORIES.s.map(c => ({ ...c })),
    e: DEFAULT_CATEGORIES.e.map(c => ({ ...c }))
  });

  const pad2 = (n) => String(n).padStart(2, '0');
  const formatDateStr = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;
  const formatExcelDate = (str) => String(str || '').replace(/-/g, '/');
  const parseDateStr = (str) => {
    const [y, m, d] = str.split('-').map(Number);
    return { y, m, d };
  };
  const formatYen = (num) => {
    const n = Math.round(Number(num) || 0);
    return '¥' + n.toLocaleString('ja-JP');
  };
  const formatShortK = (num) => {
    const n = Math.round(Number(num) || 0);
    if (n === 0) return '';
    if (Math.abs(n) >= 100000) {
      return Math.round(n / 1000) + 'k';
    }
    return n.toLocaleString('ja-JP');
  };

  const todayObj = new Date();
  const todayStr = formatDateStr(todayObj.getFullYear(), todayObj.getMonth() + 1, todayObj.getDate());

  let state = {
    entries: [],
    categories: cloneDefaultCategories(),
    currentYear: todayObj.getFullYear(),
    currentMonth: todayObj.getMonth() + 1,
    selectedDate: todayStr,
    activeTab: 'calendar',
    formType: 's',
    sheetSelectedCat: { s: '店内売上', e: '食材仕入' },
    sheetSelectedTax: { s: 10, e: 8 },
    inlineEditingCatName: null,
    editingId: null,
    justAdded: false
  };

  let confirmCallback = null;
  let toastTimer = null;

  function getCurrentCategory() {
    return state.sheetSelectedCat[state.formType] || '';
  }

  function setCurrentCategory(name) {
    state.sheetSelectedCat[state.formType] = name;
  }

  function getCurrentTax() {
    return state.sheetSelectedTax[state.formType] ?? 10;
  }

  function setCurrentTax(tax) {
    state.sheetSelectedTax[state.formType] = tax;
  }

  function showToast(msg) {
    const el = document.getElementById('toastBanner');
    el.textContent = msg;
    el.classList.remove('opacity-0');
    el.classList.add('opacity-100');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.classList.remove('opacity-100');
      el.classList.add('opacity-0');
    }, 1600);
  }

  function openConfirm(msg, onOk) {
    document.getElementById('confirmMessage').textContent = msg;
    confirmCallback = onOk;
    document.getElementById('confirmModal').classList.remove('hidden');
  }

  function closeConfirm() {
    confirmCallback = null;
    document.getElementById('confirmModal').classList.add('hidden');
  }

  function sanitizeCategories(rawCats) {
    const base = cloneDefaultCategories();
    if (!rawCats || typeof rawCats !== 'object') return base;
    ['s', 'e'].forEach(typeKey => {
      if (Array.isArray(rawCats[typeKey]) && rawCats[typeKey].length > 0) {
        const seen = new Set();
        const cleaned = [];
        rawCats[typeKey].forEach(c => {
          const name = String(c?.name || '').trim();
          if (!name || seen.has(name)) return;
          seen.add(name);
          const tax = [10, 8, 0].includes(Number(c.tax)) ? Number(c.tax) : 10;
          cleaned.push({ name, tax, custom: Boolean(c.custom) });
        });
        if (cleaned.length > 0) base[typeKey] = cleaned;
      }
    });
    return base;
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed.categories) {
        state.categories = sanitizeCategories(parsed.categories);
      }
      if (Array.isArray(parsed.entries)) {
        state.entries = parsed.entries.map((item, idx) => ({
          id: item.id || `e_${Date.now()}_${idx}`,
          d: item.d || todayStr,
          t: item.t === 'e' || item.type === 'expense' ? 'e' : 's',
          c: item.c || item.category || 'その他売上',
          a: Math.max(0, Math.round(Number(item.a ?? item.amount ?? 0))),
          tx: [10, 8, 0].includes(Number(item.tx ?? item.tax)) ? Number(item.tx ?? item.tax) : 10,
          p: item.p || item.partner || '',
          m: item.m || item.memo || ''
        })).filter(x => x.a > 0);
      }
    } catch (err) {
      console.error(err);
    }
    ['s', 'e'].forEach(t => {
      const list = state.categories[t] || [];
      if (list.length > 0 && !list.some(c => c.name === state.sheetSelectedCat[t])) {
        state.sheetSelectedCat[t] = list[0].name;
        state.sheetSelectedTax[t] = list[0].tax;
      }
    });
  }

  function saveToStorage() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        v: 2,
        categories: state.categories,
        entries: state.entries
      }));
    } catch (err) {
      showToast('保存容量の上限に達しました');
    }
  }

  function deleteEntryById(targetId) {
    state.entries = state.entries.filter(e => e.id !== targetId);
    saveToStorage();
    renderCalendar();
    renderTotalsBar();
    renderSheetSubTotal();
    if (!document.getElementById('listSheetBackdrop').classList.contains('hidden')) {
      renderDayListSheet();
    }
    if (state.activeTab === 'summary') {
      renderSummary();
    }
    renderBackupInfo();
    showToast('削除しました');
  }

  function addCategoryItem(typeKey, rawName, rawTax) {
    const name = String(rawName || '').trim();
    if (!name) {
      showToast('科目名を入力してください');
      return false;
    }
    const list = state.categories[typeKey];
    const existing = list.find(c => c.name === name);
    if (existing) {
      showToast(`「${name}」は既に登録されています`);
      return existing;
    }
    const tax = [10, 8, 0].includes(Number(rawTax)) ? Number(rawTax) : 10;
    const newItem = { name, tax, custom: true };
    list.push(newItem);
    saveToStorage();
    showToast(`科目「${name}」を追加しました`);
    return newItem;
  }

  function renameAndUpdateCategory(typeKey, oldName, rawNewName, rawNewTax) {
    const newName = String(rawNewName || '').trim();
    const newTax = [10, 8, 0].includes(Number(rawNewTax)) ? Number(rawNewTax) : 10;

    if (!newName) {
      showToast('科目名を入力してください');
      return false;
    }

    const list = state.categories[typeKey];
    const duplicate = list.find(c => c.name === newName && c.name !== oldName);
    if (duplicate) {
      showToast(`「${newName}」は既に存在します`);
      return false;
    }

    const target = list.find(c => c.name === oldName);
    if (!target) return false;
    target.name = newName;
    target.tax = newTax;

    state.entries.forEach(e => {
      if (e.t === typeKey && e.c === oldName) {
        e.c = newName;
      }
    });

    if (state.sheetSelectedCat[typeKey] === oldName) {
      state.sheetSelectedCat[typeKey] = newName;
      state.sheetSelectedTax[typeKey] = newTax;
    }

    saveToStorage();
    renderDirectEntryBar();
    renderCategoryChips();
    renderTaxButtons();
    renderCalendar();
    renderTotalsBar();
    if (state.activeTab === 'summary') renderSummary();
    showToast(`「${newName}」に変更しました`);
    return true;
  }

  function deleteCategoryItem(typeKey, name) {
    const list = state.categories[typeKey];
    if (!name) {
      showToast('削除する科目を選択してください');
      return;
    }
    if (list.length <= 1) {
      showToast('最低1つの科目が必要です');
      return;
    }
    state.categories[typeKey] = list.filter(c => c.name !== name);
    if (state.inlineEditingCatName === name) {
      state.inlineEditingCatName = null;
      document.getElementById('inlineCatEditForm').classList.add('hidden');
    }
    if (state.sheetSelectedCat[typeKey] === name) {
      state.sheetSelectedCat[typeKey] = state.categories[typeKey][0]?.name || '';
      state.sheetSelectedTax[typeKey] = state.categories[typeKey][0]?.tax ?? 10;
    }
    saveToStorage();
    renderDirectEntryBar();
    renderCategoryChips();
    renderTaxButtons();
    showToast(`「${name}」を削除しました`);
  }

  function getSampleEntries(year, month) {
    const ym = `${year}-${pad2(month)}`;
    const d1 = `${ym}-01`;
    const d2 = `${ym}-02`;
    const d3 = `${ym}-03`;
    const d5 = `${ym}-05`;
    return [
      { id: 'smp_1', d: d1, t: 's', c: '店内売上', a: 68500, tx: 10, p: '', m: 'ランチ・ディナー' },
      { id: 'smp_2', d: d1, t: 's', c: 'テイクアウト', a: 12400, tx: 8, p: '', m: 'お弁当' },
      { id: 'smp_3', d: d1, t: 'e', c: '食材仕入', a: 24800, tx: 8, p: '中央市場', m: '鮮魚・野菜' },
      { id: 'smp_4', d: d2, t: 's', c: '店内売上', a: 74200, tx: 10, p: '', m: '' },
      { id: 'smp_5', d: d2, t: 'e', c: '酒類・飲料仕入', a: 15600, tx: 10, p: '酒販店', m: 'ビール・焼酎' },
      { id: 'smp_6', d: d3, t: 's', c: '店内売上', a: 53000, tx: 10, p: '', m: '' },
      { id: 'smp_7', d: d3, t: 'e', c: '消耗品・割り箸等', a: 4200, tx: 10, p: '包装資材店', m: 'おしぼり・袋' },
      { id: 'smp_8', d: d5, t: 'e', c: '水道光熱費', a: 38900, tx: 10, p: '電力・ガス', m: '月次請求' }
    ];
  }

  function calcTotals(filterFn) {
    let sales = 0;
    let expense = 0;
    let count = 0;
    const byCategory = {};
    const byTax = {
      10: { sales: 0, expense: 0 },
      8: { sales: 0, expense: 0 },
      0: { sales: 0, expense: 0 }
    };

    for (const e of state.entries) {
      if (!filterFn(e)) continue;
      count++;
      if (e.t === 's') {
        sales += e.a;
      } else {
        expense += e.a;
      }
      if (!byCategory[e.c]) {
        byCategory[e.c] = { name: e.c, t: e.t, total: 0, count: 0 };
      }
      byCategory[e.c].total += e.a;
      byCategory[e.c].count++;

      const taxKey = [10, 8, 0].includes(Number(e.tx)) ? Number(e.tx) : 10;
      if (e.t === 's') byTax[taxKey].sales += e.a;
      else byTax[taxKey].expense += e.a;
    }

    return {
      sales,
      expense,
      profit: sales - expense,
      count,
      byCategory,
      byTax
    };
  }

  function shiftMonth(delta, slideDir = null) {
    const d = new Date(state.currentYear, state.currentMonth - 1 + delta, 1);
    state.currentYear = d.getFullYear();
    state.currentMonth = d.getMonth() + 1;

    const todayParsed = parseDateStr(todayStr);
    if (state.currentYear === todayParsed.y && state.currentMonth === todayParsed.m) {
      state.selectedDate = todayStr;
    } else {
      state.selectedDate = formatDateStr(state.currentYear, state.currentMonth, 1);
    }

    renderCalendar(slideDir);
    renderTotalsBar();
    renderDirectEntryBar();
    if (state.activeTab === 'summary') renderSummary();
  }

  function renderDirectEntryBar() {
    const isSales = state.formType === 's';
    const sBtn = document.getElementById('directTypeSalesBtn');
    const eBtn = document.getElementById('directTypeExpenseBtn');
    const amtInp = document.getElementById('directAmountInput');
    const addBtn = document.getElementById('directAddBtn');
    const catRow = document.getElementById('directCategoryRow');

    if (isSales) {
      sBtn.className = 'px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-emerald-600 text-white';
      eBtn.className = 'px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-slate-100 text-slate-600';
      amtInp.className = 'w-full pl-7 pr-2 py-1.5 rounded-xl border-2 border-emerald-200 focus:border-emerald-500 focus:outline-none text-sm font-extrabold text-slate-900 tabular-nums bg-slate-50 focus:bg-white';
      addBtn.className = 'shrink-0 h-9 px-3.5 rounded-xl bg-emerald-600 active:bg-emerald-700 text-white text-xs font-extrabold shadow-xs flex items-center justify-center';
    } else {
      eBtn.className = 'px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-rose-600 text-white';
      sBtn.className = 'px-2 py-0.5 rounded-md text-[10.5px] font-extrabold bg-slate-100 text-slate-600';
      amtInp.className = 'w-full pl-7 pr-2 py-1.5 rounded-xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none text-sm font-extrabold text-slate-900 tabular-nums bg-slate-50 focus:bg-white';
      addBtn.className = 'shrink-0 h-9 px-3.5 rounded-xl bg-rose-600 active:bg-rose-700 text-white text-xs font-extrabold shadow-xs flex items-center justify-center';
    }

    const list = state.categories[state.formType] || [];
    if (list.length > 0 && !list.some(item => item.name === getCurrentCategory())) {
      setCurrentCategory(list[0].name);
      setCurrentTax(list[0].tax);
    }

    const activeCat = getCurrentCategory();
    catRow.innerHTML = '';
    list.forEach(item => {
      const active = item.name === activeCat;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.name;
      btn.className = `shrink-0 h-6 px-2 rounded-lg text-[10.5px] font-bold transition flex items-center justify-center ${
        active
          ? (isSales ? 'bg-emerald-600 text-white' : 'bg-rose-600 text-white')
          : 'bg-slate-100 text-slate-700 active:bg-slate-200'
      }`;
      btn.addEventListener('click', () => {
        setCurrentCategory(item.name);
        setCurrentTax(item.tax);
        renderDirectEntryBar();
      });
      catRow.appendChild(btn);
    });
  }

  function addDirectAmount() {
    const amtInp = document.getElementById('directAmountInput');
    const rawAmt = Number(amtInp.value);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
      showToast('1円以上の金額を入力してください');
      amtInp.focus();
      return false;
    }

    const amount = Math.round(rawAmt);
    const list = state.categories[state.formType] || [];
    const catName = getCurrentCategory() || (list[0]?.name || (state.formType === 's' ? 'その他売上' : '通信・広告・雑費'));
    const taxVal = getCurrentTax();

    const parsed = parseDateStr(state.selectedDate);
    state.currentYear = parsed.y;
    state.currentMonth = parsed.m;

    state.entries.push({
      id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      d: state.selectedDate,
      t: state.formType,
      c: catName,
      a: amount,
      tx: taxVal,
      p: '',
      m: ''
    });

    state.justAdded = true;
    saveToStorage();
    amtInp.value = '';
    renderCalendar();
    renderTotalsBar();
    renderDirectEntryBar();
    renderSheetSubTotal();
    renderBackupInfo();
    if (!document.getElementById('listSheetBackdrop').classList.contains('hidden')) {
      renderDayListSheet();
    }
    showToast(`${state.formType === 's' ? '+' : '-'}${formatYen(amount)} 加算しました`);
    return true;
  }

  function syncCalendarViewportLayout() {
    const viewCal = document.getElementById('viewCalendar');
    if (!viewCal || viewCal.classList.contains('hidden')) return;
    const vv = window.visualViewport;
    if (!vv) {
      viewCal.style.paddingBottom = '';
      return;
    }
    const kbInset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
    viewCal.style.paddingBottom = kbInset > 0 ? `${Math.max(8, kbInset - 28)}px` : '';
  }

  function renderSheetSubTotal() {
    const dStr = document.getElementById('entryDateInput').value || state.selectedDate;
    const dayTot = calcTotals(e => e.d === dStr);
    const subEl = document.getElementById('sheetDaySubTotal');
    if (state.formType === 's') {
      subEl.textContent = `当日売上計: ${formatYen(dayTot.sales)}`;
      subEl.className = 'text-[11px] font-extrabold text-emerald-700 tabular-nums';
    } else {
      subEl.textContent = `当日経費計: ${formatYen(dayTot.expense)}`;
      subEl.className = 'text-[11px] font-extrabold text-rose-700 tabular-nums';
    }
  }

  function renderTotalsBar() {
    const sel = parseDateStr(state.selectedDate);
    const dayEntries = state.entries.filter(e => e.d === state.selectedDate);
    const dayTot = calcTotals(e => e.d === state.selectedDate);
    const monthPrefix = `${state.currentYear}-${pad2(state.currentMonth)}`;
    const monthTot = calcTotals(e => e.d.startsWith(monthPrefix));
    const yearPrefix = `${state.currentYear}-`;
    const yearTot = calcTotals(e => e.d.startsWith(yearPrefix));

    const wdays = ['日', '月', '火', '水', '木', '金', '土'];
    const selDateObj = new Date(sel.y, sel.m - 1, sel.d);
    const wdayStr = wdays[selDateObj.getDay()];

    document.getElementById('barDayLabel').textContent = `${sel.m}/${sel.d}(${wdayStr})`;
    document.getElementById('barDayCount').textContent = `${dayTot.count}件`;
    document.getElementById('barDaySales').textContent = dayTot.sales.toLocaleString('ja-JP');
    document.getElementById('barDayExp').textContent = dayTot.expense.toLocaleString('ja-JP');

    document.getElementById('barMonthLabel').textContent = `${state.currentMonth}月計`;
    const mProfEl = document.getElementById('barMonthProfit');
    mProfEl.textContent = (monthTot.profit >= 0 ? '+' : '') + formatShortK(monthTot.profit);
    mProfEl.className = `text-[10px] font-extrabold tabular-nums ${monthTot.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`;
    document.getElementById('barMonthSales').textContent = formatShortK(monthTot.sales) || '0';
    document.getElementById('barMonthExp').textContent = formatShortK(monthTot.expense) || '0';

    document.getElementById('barYearLabel').textContent = `${state.currentYear}年計`;
    const yProfEl = document.getElementById('barYearProfit');
    yProfEl.textContent = (yearTot.profit >= 0 ? '+' : '') + formatShortK(yearTot.profit);
    yProfEl.className = `text-[10px] font-extrabold tabular-nums ${yearTot.profit >= 0 ? 'text-emerald-700' : 'text-rose-700'}`;
    document.getElementById('barYearSales').textContent = formatShortK(yearTot.sales) || '0';
    document.getElementById('barYearExp').textContent = formatShortK(yearTot.expense) || '0';

    const dockDateObj = new Date(sel.y, sel.m - 1, sel.d);
    document.getElementById('dockDateTitle').textContent = `${sel.y}年${sel.m}月${sel.d}日(${wdays[dockDateObj.getDay()]})`;
    document.getElementById('dockSales').textContent = formatYen(dayTot.sales);
    document.getElementById('dockExp').textContent = formatYen(dayTot.expense);
    document.getElementById('dockCount').textContent = dayTot.count;

    const delBtn = document.getElementById('dockDeleteLastBtn');
    delBtn.disabled = dayEntries.length === 0;
    delBtn.className = dayEntries.length > 0
      ? 'px-2 py-1 rounded-lg bg-rose-50 active:bg-rose-100 text-rose-700 border border-rose-200 text-[10.5px] font-bold'
      : 'px-2 py-1 rounded-lg bg-slate-50 text-slate-300 border border-slate-100 text-[10.5px] font-bold cursor-not-allowed';

    const netEl = document.getElementById('dockNetBadge');
    const sign = dayTot.profit > 0 ? '+' : '';
    netEl.textContent = `差引 ${sign}${formatYen(dayTot.profit)}`;
    if (dayTot.profit > 0) {
      netEl.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 tabular-nums shrink-0';
    } else if (dayTot.profit < 0) {
      netEl.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-800 tabular-nums shrink-0';
    } else {
      netEl.className = 'text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 text-slate-600 tabular-nums shrink-0';
    }

    if (state.justAdded) {
      const bar = document.getElementById('totalsBar');
      bar.classList.remove('anim-add');
      void bar.offsetWidth;
      bar.classList.add('anim-add');
      state.justAdded = false;
    }
  }

  function renderCalendar(slideDir = null) {
    document.getElementById('headerMonthLabel').textContent = `${state.currentYear}年${state.currentMonth}月`;

    const dayMap = {};
    const monthPrefix = `${state.currentYear}-${pad2(state.currentMonth)}`;
    for (const e of state.entries) {
      if (!e.d.startsWith(monthPrefix)) continue;
      if (!dayMap[e.d]) dayMap[e.d] = { s: 0, e: 0 };
      if (e.t === 's') dayMap[e.d].s += e.a;
      else dayMap[e.d].e += e.a;
    }

    const firstDay = new Date(state.currentYear, state.currentMonth - 1, 1);
    const startDow = firstDay.getDay();
    const gridStart = new Date(state.currentYear, state.currentMonth - 1, 1 - startDow);

    const gridEl = document.getElementById('calendarGrid');
    gridEl.innerHTML = '';

    for (let i = 0; i < 42; i++) {
      const dObj = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + i);
      const y = dObj.getFullYear();
      const m = dObj.getMonth() + 1;
      const d = dObj.getDate();
      const dateStr = formatDateStr(y, m, d);
      const isCurrentMonth = (y === state.currentYear && m === state.currentMonth);
      const isSelected = (dateStr === state.selectedDate);
      const isToday = (dateStr === todayStr);
      const dow = dObj.getDay();

      const totals = dayMap[dateStr] || { s: 0, e: 0 };
      const sText = formatShortK(totals.s);
      const eText = formatShortK(totals.e);

      const cell = document.createElement('button');
      cell.type = 'button';
      let cls = 'rounded-lg px-0.5 py-0.5 flex flex-col justify-between items-stretch text-left transition overflow-hidden border ';
      if (isSelected) {
        cls += 'bg-emerald-50/90 border-emerald-500 ring-1 ring-emerald-500 ';
      } else if (isToday) {
        cls += 'bg-amber-50/70 border-amber-300 ';
      } else {
        cls += 'bg-white border-slate-100 active:bg-slate-100 ';
      }
      if (!isCurrentMonth) {
        cls += 'opacity-35 ';
      }
      cell.className = cls;

      let numColor = 'text-slate-700';
      if (dow === 0) numColor = 'text-rose-500';
      else if (dow === 6) numColor = 'text-blue-600';

      cell.innerHTML = `
        <div class="flex items-center justify-between px-0.5 h-[12px] leading-[12px]">
          <span class="text-[10.5px] font-extrabold tabular-nums ${numColor}">${d}</span>
          ${isToday ? '<span class="w-1.5 h-1.5 rounded-full bg-amber-500"></span>' : ''}
        </div>
        <div class="cal-slot tabular-nums">
          ${sText ? `<span class="text-[9px] font-extrabold text-emerald-600 truncate max-w-full">+${sText}</span>` : ''}
        </div>
        <div class="cal-slot tabular-nums">
          ${eText ? `<span class="text-[9px] font-extrabold text-rose-600 truncate max-w-full">-${eText}</span>` : ''}
        </div>
      `;

      cell.addEventListener('click', () => {
        state.selectedDate = dateStr;
        if (!isCurrentMonth) {
          const dir = (y > state.currentYear || (y === state.currentYear && m > state.currentMonth)) ? 'next' : 'prev';
          state.currentYear = y;
          state.currentMonth = m;
          renderCalendar(dir);
        } else {
          renderCalendar();
        }
        renderTotalsBar();
      });

      gridEl.appendChild(cell);
    }

    if (slideDir === 'next' || slideDir === 'prev') {
      gridEl.classList.remove('anim-slide-next', 'anim-slide-prev');
      void gridEl.offsetWidth;
      gridEl.classList.add(slideDir === 'next' ? 'anim-slide-next' : 'anim-slide-prev');
    }
  }

  function renderSummary() {
    const y = state.currentYear;
    const m = state.currentMonth;
    const ym = `${y}-${pad2(m)}`;

    const prevDate = new Date(y, m - 2, 1);
    const prevYm = `${prevDate.getFullYear()}-${pad2(prevDate.getMonth() + 1)}`;

    const monthTot = calcTotals(e => e.d.startsWith(ym));
    const prevMonthTot = calcTotals(e => e.d.startsWith(prevYm));
    const yearTot = calcTotals(e => e.d.startsWith(`${y}-`));

    document.getElementById('sumMonthTitle').textContent = `${y}年${m}月 月次集計`;
    document.getElementById('sumMonthSales').textContent = formatYen(monthTot.sales);
    document.getElementById('sumMonthExp').textContent = formatYen(monthTot.expense);
    document.getElementById('sumMonthProfit').textContent = formatYen(monthTot.profit);

    const diff = monthTot.profit - prevMonthTot.profit;
    const diffEl = document.getElementById('sumMonthDiffPrev');
    diffEl.textContent = `前月差引比 ${diff >= 0 ? '+' : ''}${formatYen(diff)}`;

    const taxBox = document.getElementById('sumTaxBreakdown');
    taxBox.innerHTML = [
      { rate: 10, label: '10%対象' },
      { rate: 8, label: '8%軽減' },
      { rate: 0, label: '非課税' }
    ].map(({ rate, label }) => {
      const t = monthTot.byTax[rate];
      return `
        <div class="bg-slate-50 rounded-xl p-2 border border-slate-100 flex flex-col justify-between min-h-[54px]">
          <div class="font-bold text-slate-600 leading-none">${label}</div>
          <div class="space-y-0.5 mt-1">
            <div class="text-emerald-700 font-bold truncate leading-tight">売 ${formatYen(t.sales)}</div>
            <div class="text-rose-700 font-bold truncate leading-tight">経 ${formatYen(t.expense)}</div>
          </div>
        </div>
      `;
    }).join('');

    const mCatEl = document.getElementById('sumMonthCategories');
    const mCats = Object.values(monthTot.byCategory).sort((a, b) => b.total - a.total);
    if (mCats.length === 0) {
      mCatEl.innerHTML = '<div class="text-slate-400 text-center py-2">当月の記帳データはまだありません</div>';
    } else {
      mCatEl.innerHTML = mCats.map(c => `
        <div class="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-slate-50 tabular-nums">
          <span class="font-bold text-slate-700">${escapeHtml(c.name)} <span class="text-[10px] text-slate-400">(${c.count})</span></span>
          <span class="font-extrabold ${c.t === 's' ? 'text-emerald-600' : 'text-rose-600'}">${c.t === 's' ? '+' : '-'}${formatYen(c.total)}</span>
        </div>
      `).join('');
    }

    document.getElementById('sumYearTitle').textContent = `${y}年 年間集計`;
    document.getElementById('sumYearSales').textContent = formatYen(yearTot.sales);
    document.getElementById('sumYearExp').textContent = formatYen(yearTot.expense);
    document.getElementById('sumYearProfit').textContent = formatYen(yearTot.profit);

    const tbody = document.getElementById('annualTableBody');
    tbody.innerHTML = '';
    for (let mo = 1; mo <= 12; mo++) {
      const prefix = `${y}-${pad2(mo)}`;
      const mt = calcTotals(e => e.d.startsWith(prefix));
      const tr = document.createElement('tr');
      tr.className = `cursor-pointer ${mo === m ? 'bg-emerald-50/70 font-bold' : 'active:bg-slate-50'}`;
      tr.innerHTML = `
        <td class="py-1.5 px-2 text-slate-800">${mo}月</td>
        <td class="py-1.5 px-1.5 text-right text-emerald-700">${mt.sales ? formatYen(mt.sales) : '-'}</td>
        <td class="py-1.5 px-1.5 text-right text-rose-700">${mt.expense ? formatYen(mt.expense) : '-'}</td>
        <td class="py-1.5 px-2 text-right font-bold ${mt.profit >= 0 ? 'text-slate-800' : 'text-rose-700'}">${(mt.sales || mt.expense) ? formatYen(mt.profit) : '-'}</td>
      `;
      tr.addEventListener('click', () => {
        state.currentMonth = mo;
        state.selectedDate = formatDateStr(y, mo, 1);
        switchTab('calendar');
      });
      tbody.appendChild(tr);
    }

    const yCatEl = document.getElementById('sumYearCategories');
    const yCats = Object.values(yearTot.byCategory).sort((a, b) => b.total - a.total);
    if (yCats.length === 0) {
      yCatEl.innerHTML = '<div class="text-slate-400 text-center py-2">年間の記帳データはまだありません</div>';
    } else {
      yCatEl.innerHTML = yCats.map(c => `
        <div class="flex items-center justify-between py-1.5 px-2.5 rounded-lg bg-slate-50 tabular-nums">
          <span class="font-bold text-slate-700">${escapeHtml(c.name)} <span class="text-[10px] text-slate-400">(${c.count})</span></span>
          <span class="font-extrabold ${c.t === 's' ? 'text-emerald-600' : 'text-rose-600'}">${c.t === 's' ? '+' : '-'}${formatYen(c.total)}</span>
        </div>
      `).join('');
    }
  }

  function renderBackupInfo() {
    document.getElementById('totalRecordBadge').textContent = `登録 ${state.entries.length}件`;
  }

  function switchTab(tabName) {
    state.activeTab = tabName;
    document.getElementById('viewCalendar').classList.toggle('hidden', tabName !== 'calendar');
    document.getElementById('viewSummary').classList.toggle('hidden', tabName !== 'summary');
    document.getElementById('viewBackup').classList.toggle('hidden', tabName !== 'backup');
    document.getElementById('calendarHeaderActions').classList.toggle('hidden', tabName !== 'calendar');

    document.querySelectorAll('.tab-btn').forEach(btn => {
      const isAct = btn.dataset.tab === tabName;
      btn.className = `tab-btn py-2 flex flex-col items-center justify-center gap-0.5 ${isAct ? 'text-emerald-700 font-extrabold' : 'text-slate-500 font-bold'}`;
    });

    if (tabName === 'calendar') {
      renderCalendar();
      renderTotalsBar();
      renderDirectEntryBar();
      syncCalendarViewportLayout();
    } else if (tabName === 'summary') {
      renderSummary();
    } else if (tabName === 'backup') {
      renderBackupInfo();
    }
  }

  function renderCategoryChips() {
    const list = state.categories[state.formType] || [];
    const container = document.getElementById('categoryChips');
    container.innerHTML = '';

    const currentCat = getCurrentCategory();
    if (list.length > 0 && !list.some(item => item.name === currentCat)) {
      setCurrentCategory(list[0].name);
      setCurrentTax(list[0].tax);
    }

    const activeCat = getCurrentCategory();
    list.forEach(item => {
      const active = item.name === activeCat;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = item.name;
      btn.className = `h-8 px-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center ${
        active
          ? (state.formType === 's' ? 'bg-emerald-600 text-white shadow-2xs' : 'bg-rose-600 text-white shadow-2xs')
          : 'bg-white text-slate-700 border border-slate-200 active:bg-slate-100'
      }`;
      btn.addEventListener('click', () => {
        setCurrentCategory(item.name);
        setCurrentTax(item.tax);
        renderDirectEntryBar();
        renderCategoryChips();
        renderTaxButtons();
      });
      container.appendChild(btn);
    });
  }

  function renderTaxButtons() {
    const currentTax = getCurrentTax();
    document.querySelectorAll('.tax-btn').forEach(btn => {
      const r = Number(btn.dataset.tax);
      const active = r === currentTax;
      btn.className = `tax-btn px-2 py-0.5 rounded-md text-[11px] font-bold ${
        active ? 'bg-slate-800 text-white' : 'bg-white text-slate-600 border border-slate-200'
      }`;
    });
  }

  function setFormType(t) {
    state.formType = t;
    const isSales = t === 's';
    const sBtn = document.getElementById('typeSalesBtn');
    const eBtn = document.getElementById('typeExpenseBtn');
    const panel = document.getElementById('ledgerSheetPanel');
    const badge = document.getElementById('sheetBadgeLabel');
    const title = document.getElementById('formSheetTitle');
    const catTitle = document.getElementById('sheetCatTitle');
    const amtLabel = document.getElementById('amountFieldLabel');
    const amtInput = document.getElementById('amountInput');

    if (isSales) {
      sBtn.className = 'h-9 rounded-lg text-xs font-extrabold bg-emerald-600 text-white shadow-2xs transition flex items-center justify-center';
      eBtn.className = 'h-9 rounded-lg text-xs font-extrabold text-slate-600 transition flex items-center justify-center';
      panel.className = 'rounded-2xl border border-emerald-200 bg-emerald-50/40 p-3 space-y-3 transition-colors';
      badge.textContent = '売上シート（収入加算）';
      badge.className = 'text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800';
      if (!state.editingId) title.textContent = '売上シート';
      catTitle.textContent = '売上 勘定科目';
      amtLabel.textContent = '売上金額（円）';
      amtInput.className = 'w-full pl-9 pr-3 py-2.5 rounded-2xl border-2 border-emerald-200 focus:border-emerald-500 focus:outline-none text-xl font-extrabold text-slate-900 tabular-nums bg-white';
    } else {
      eBtn.className = 'h-9 rounded-lg text-xs font-extrabold bg-rose-600 text-white shadow-2xs transition flex items-center justify-center';
      sBtn.className = 'h-9 rounded-lg text-xs font-extrabold text-slate-600 transition flex items-center justify-center';
      panel.className = 'rounded-2xl border border-rose-200 bg-rose-50/40 p-3 space-y-3 transition-colors';
      badge.textContent = '経費シート（支出加算）';
      badge.className = 'text-[11px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800';
      if (!state.editingId) title.textContent = '経費シート';
      catTitle.textContent = '経費・仕入 勘定科目';
      amtLabel.textContent = '経費・仕入金額（円）';
      amtInput.className = 'w-full pl-9 pr-3 py-2.5 rounded-2xl border-2 border-rose-200 focus:border-rose-500 focus:outline-none text-xl font-extrabold text-slate-900 tabular-nums bg-white';
    }

    const list = state.categories[t] || [];
    if (list.length > 0 && !list.some(item => item.name === state.sheetSelectedCat[t])) {
      state.sheetSelectedCat[t] = list[0].name;
      state.sheetSelectedTax[t] = list[0].tax;
    }

    document.getElementById('inlineCatAddBox').classList.add('hidden');
    document.getElementById('inlineCatEditForm').classList.add('hidden');
    state.inlineEditingCatName = null;
    renderDirectEntryBar();
    renderSheetSubTotal();
    renderCategoryChips();
    renderTaxButtons();
  }

  function openAddSheet(targetDate = null, editEntry = null) {
    const dStr = editEntry ? editEntry.d : (targetDate || state.selectedDate);
    state.selectedDate = dStr;
    const parsed = parseDateStr(dStr);
    state.currentYear = parsed.y;
    state.currentMonth = parsed.m;

    document.getElementById('entryDateInput').value = dStr;
    document.getElementById('inlineCatAddBox').classList.add('hidden');
    document.getElementById('inlineCatEditForm').classList.add('hidden');
    state.inlineEditingCatName = null;
    document.getElementById('inlineCatNameInput').value = '';

    if (editEntry) {
      state.editingId = editEntry.id;
      document.getElementById('formSheetTitle').textContent = editEntry.t === 's' ? '売上シート（修正）' : '経費シート（修正）';
      state.sheetSelectedCat[editEntry.t] = editEntry.c;
      state.sheetSelectedTax[editEntry.t] = editEntry.tx;
      setFormType(editEntry.t);
      document.getElementById('amountInput').value = String(editEntry.a);
      document.getElementById('partnerInput').value = editEntry.p || '';
      document.getElementById('memoInput').value = editEntry.m || '';
      document.getElementById('addModeButtons').classList.add('hidden');
      document.getElementById('editModeButtons').classList.remove('hidden');
    } else {
      state.editingId = null;
      setFormType(state.formType || 's');
      document.getElementById('amountInput').value = '';
      document.getElementById('partnerInput').value = '';
      document.getElementById('memoInput').value = '';
      document.getElementById('addModeButtons').classList.remove('hidden');
      document.getElementById('editModeButtons').classList.add('hidden');
    }

    document.getElementById('addSheetBackdrop').classList.remove('hidden');
  }

  function closeAddSheet() {
    document.getElementById('addSheetBackdrop').classList.add('hidden');
    state.editingId = null;
  }

  function saveEntry(keepOpen = false) {
    const dateVal = document.getElementById('entryDateInput').value || state.selectedDate;
    const rawAmt = Number(document.getElementById('amountInput').value);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
      showToast('1円以上の金額を入力してください');
      document.getElementById('amountInput').focus();
      return false;
    }
    const amount = Math.round(rawAmt);
    const partner = document.getElementById('partnerInput').value.trim();
    const memo = document.getElementById('memoInput').value.trim();
    const selectedCat = getCurrentCategory();
    const selectedTax = getCurrentTax();

    const parsed = parseDateStr(dateVal);
    state.selectedDate = dateVal;
    state.currentYear = parsed.y;
    state.currentMonth = parsed.m;

    if (state.editingId) {
      const idx = state.entries.findIndex(e => e.id === state.editingId);
      if (idx !== -1) {
        state.entries[idx] = {
          ...state.entries[idx],
          d: dateVal,
          t: state.formType,
          c: selectedCat,
          a: amount,
          tx: selectedTax,
          p: partner,
          m: memo
        };
      }
      state.editingId = null;
      showToast('更新しました');
      closeAddSheet();
    } else {
      state.entries.push({
        id: `e_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        d: dateVal,
        t: state.formType,
        c: selectedCat,
        a: amount,
        tx: selectedTax,
        p: partner,
        m: memo
      });
      state.justAdded = true;
      showToast(`${state.formType === 's' ? '+' : '-'}${formatYen(amount)} 加算しました`);
    }

    saveToStorage();
    renderCalendar();
    renderTotalsBar();
    renderDirectEntryBar();
    renderSheetSubTotal();
    renderBackupInfo();

    if (!document.getElementById('listSheetBackdrop').classList.contains('hidden')) {
      renderDayListSheet();
    }

    if (keepOpen) {
      document.getElementById('amountInput').value = '';
      document.getElementById('memoInput').value = '';
      document.getElementById('amountInput').focus();
    } else if (state.editingId === null && !document.getElementById('addSheetBackdrop').classList.contains('hidden')) {
      closeAddSheet();
    }
    return true;
  }

  function renderDayListSheet() {
    const dStr = state.selectedDate;
    const parsed = parseDateStr(dStr);
    const dayEntries = state.entries.filter(e => e.d === dStr);
    const dayTot = calcTotals(e => e.d === dStr);

    document.getElementById('listSheetTitle').textContent = `${parsed.y}年${parsed.m}月${parsed.d}日の明細 (${dayEntries.length}件)`;
    document.getElementById('listSheetSummary').textContent = `売上 ${formatYen(dayTot.sales)} ／ 経費 ${formatYen(dayTot.expense)} ／ 差引 ${formatYen(dayTot.profit)}`;

    const container = document.getElementById('dayEntriesContainer');
    if (dayEntries.length === 0) {
      container.innerHTML = '<div class="py-8 text-center text-xs text-slate-400">この日の記帳はまだありません</div>';
      return;
    }

    container.innerHTML = '';
    dayEntries.forEach(item => {
      const row = document.createElement('div');
      row.className = 'py-2.5 px-1 flex items-center justify-between gap-2';
      const subParts = [];
      if (item.tx) subParts.push(`${item.tx}%`);
      if (item.p) subParts.push(item.p);
      if (item.m) subParts.push(item.m);

      row.innerHTML = `
        <button type="button" class="edit-item-btn min-w-0 flex-1 text-left active:opacity-75">
          <div class="flex items-center gap-1.5">
            <span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded ${item.t === 's' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}">${item.t === 's' ? '売上' : '経費'}</span>
            <span class="text-xs font-extrabold text-slate-800 truncate">${escapeHtml(item.c)}</span>
          </div>
          ${subParts.length ? `<div class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHtml(subParts.join(' / '))}</div>` : ''}
        </button>
        <div class="shrink-0 flex items-center gap-2 tabular-nums">
          <div class="text-right">
            <div class="text-sm font-extrabold ${item.t === 's' ? 'text-emerald-600' : 'text-rose-600'}">${item.t === 's' ? '+' : '-'}${formatYen(item.a)}</div>
            <div class="text-[10px] text-slate-400">タップで編集</div>
          </div>
          <button type="button" class="del-item-btn px-2.5 py-1.5 rounded-lg bg-rose-50 active:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold">削除</button>
        </div>
      `;

      row.querySelector('.edit-item-btn').addEventListener('click', () => {
        document.getElementById('listSheetBackdrop').classList.add('hidden');
        openAddSheet(dStr, item);
      });

      row.querySelector('.del-item-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openConfirm(`「${item.c}（${formatYen(item.a)}）」を削除しますか？`, () => {
          deleteEntryById(item.id);
        });
      });

      container.appendChild(row);
    });
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function mapEntryToExcelRow(e, isSales) {
    return [
      formatExcelDate(e.d),
      isSales ? '売上' : '経費',
      e.c,
      isSales ? e.a : -e.a,
      e.tx === 0 ? '非課税' : `${e.tx}%`,
      e.p || '',
      e.m || ''
    ];
  }

  function buildGroupedSheetRows(list, isSales) {
    const headers = ['日付', '区分', '勘定科目', '金額', '税率区分', '取引先', 'メモ'];
    if (list.length === 0) return [headers];

    const monthGroups = new Map();
    for (const e of list) {
      const ym = String(e.d || '').slice(0, 7);
      if (!monthGroups.has(ym)) monthGroups.set(ym, []);
      monthGroups.get(ym).push(e);
    }

    const sortedMonths = Array.from(monthGroups.keys()).sort();
    const rows = [];

    for (let i = 0; i < sortedMonths.length; i++) {
      const ym = sortedMonths[i];
      const groupItems = monthGroups.get(ym);
      for (const e of groupItems) {
        rows.push(mapEntryToExcelRow(e, isSales));
      }

      if (i < sortedMonths.length - 1) {
        rows.push([]);
      }
    }

    return [headers, ...rows];
  }

  function exportExcelWorkbook(mode) {
    if (typeof XLSX === 'undefined') {
      showToast('Excel出力ライブラリの読み込みに失敗しました');
      return;
    }

    let filtered = state.entries;
    let label = '全期間';
    if (mode === 'month') {
      const ym = `${state.currentYear}-${pad2(state.currentMonth)}`;
      filtered = state.entries.filter(e => e.d.startsWith(ym));
      label = `${state.currentYear}年${state.currentMonth}月`;
    } else if (mode === 'year') {
      const yPrefix = `${state.currentYear}-`;
      filtered = state.entries.filter(e => e.d.startsWith(yPrefix));
      label = `${state.currentYear}年`;
    }

    const sorted = [...filtered].sort((a, b) => a.d.localeCompare(b.d));
    const salesRows = buildGroupedSheetRows(sorted.filter(e => e.t === 's'), true);
    const expenseRows = buildGroupedSheetRows(sorted.filter(e => e.t !== 's'), false);

    const wb = XLSX.utils.book_new();
    const colWidths = [
      { wch: 13 },
      { wch: 8 },
      { wch: 22 },
      { wch: 12 },
      { wch: 11 },
      { wch: 18 },
      { wch: 24 }
    ];

    const wsSales = XLSX.utils.aoa_to_sheet(salesRows);
    wsSales['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(wb, wsSales, '売り上げ');

    const wsExpense = XLSX.utils.aoa_to_sheet(expenseRows);
    wsExpense['!cols'] = colWidths;
    XLSX.utils.book_append_sheet(wb, wsExpense, '経費');

    XLSX.writeFile(wb, `記帳_${label}.xlsx`, { compression: true });
    showToast(`${label}のExcel（「売り上げ」「経費」別シート）を出力しました`);
  }

  function getBackupJsonString() {
    return JSON.stringify({
      app: 'inshoku_cal_bookkeeping',
      v: 2,
      exportedAt: new Date().toISOString(),
      categories: state.categories,
      entries: state.entries
    });
  }

  function setupSwipeNavigation() {
    const swipeTarget = document.getElementById('calendarCard');
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;

    swipeTarget.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
      touchStartTime = Date.now();
    }, { passive: true });

    swipeTarget.addEventListener('touchend', (e) => {
      if (!e.changedTouches || e.changedTouches.length !== 1) return;
      const dx = e.changedTouches[0].clientX - touchStartX;
      const dy = e.changedTouches[0].clientY - touchStartY;
      const dt = Date.now() - touchStartTime;

      if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.25 && dt < 800) {
        if (dx < 0) {
          shiftMonth(1, 'next');
        } else {
          shiftMonth(-1, 'prev');
        }
      }
    }, { passive: true });
  }

  function bindEvents() {
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', syncCalendarViewportLayout);
      window.visualViewport.addEventListener('scroll', syncCalendarViewportLayout);
    }

    document.getElementById('directTypeSalesBtn').addEventListener('click', () => {
      state.formType = 's';
      renderDirectEntryBar();
    });

    document.getElementById('directTypeExpenseBtn').addEventListener('click', () => {
      state.formType = 'e';
      renderDirectEntryBar();
    });

    document.getElementById('directAddBtn').addEventListener('click', () => {
      addDirectAmount();
    });

    document.getElementById('directAmountInput').addEventListener('focus', () => {
      setTimeout(() => {
        syncCalendarViewportLayout();
        document.getElementById('inlineDirectEntryCard')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 120);
    });

    document.getElementById('directAmountInput').addEventListener('blur', () => {
      setTimeout(syncCalendarViewportLayout, 100);
    });

    document.getElementById('directAmountInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        addDirectAmount();
      }
    });

    document.getElementById('prevMonthBtn').addEventListener('click', () => {
      shiftMonth(-1, 'prev');
    });

    document.getElementById('nextMonthBtn').addEventListener('click', () => {
      shiftMonth(1, 'next');
    });

    document.getElementById('todayBtn').addEventListener('click', () => {
      const p = parseDateStr(todayStr);
      state.currentYear = p.y;
      state.currentMonth = p.m;
      state.selectedDate = todayStr;
      switchTab('calendar');
    });

    document.getElementById('quickAddHeaderBtn').addEventListener('click', () => {
      openAddSheet(state.selectedDate);
    });

    document.getElementById('entryDateInput').addEventListener('change', () => {
      renderSheetSubTotal();
    });

    document.getElementById('dockDeleteLastBtn').addEventListener('click', () => {
      const dayEntries = state.entries.filter(e => e.d === state.selectedDate);
      if (dayEntries.length === 0) return;
      if (dayEntries.length === 1) {
        const target = dayEntries[0];
        openConfirm(`「${target.c}（${formatYen(target.a)}）」を削除しますか？`, () => {
          deleteEntryById(target.id);
        });
      } else {
        renderDayListSheet();
        document.getElementById('listSheetBackdrop').classList.remove('hidden');
        showToast('削除する明細を選んでください');
      }
    });

    document.getElementById('closeAddSheetBtn').addEventListener('click', closeAddSheet);
    document.getElementById('addSheetBackdrop').addEventListener('click', (e) => {
      if (e.target === document.getElementById('addSheetBackdrop')) closeAddSheet();
    });

    document.getElementById('toggleInlineCatAddBtn').addEventListener('click', () => {
      document.getElementById('inlineCatEditForm').classList.add('hidden');
      state.inlineEditingCatName = null;
      const box = document.getElementById('inlineCatAddBox');
      box.classList.toggle('hidden');
      if (!box.classList.contains('hidden')) {
        document.getElementById('inlineCatTaxSelect').value = state.formType === 's' ? '10' : '8';
        document.getElementById('inlineCatNameInput').focus();
      }
    });

    document.getElementById('inlineEditSelectedCatBtn').addEventListener('click', () => {
      document.getElementById('inlineCatAddBox').classList.add('hidden');
      const list = state.categories[state.formType] || [];
      const target = list.find(c => c.name === getCurrentCategory()) || list[0];
      if (!target) return;
      state.inlineEditingCatName = target.name;
      document.getElementById('inlineEditingCatNameLabel').textContent = target.name;
      document.getElementById('inlineCatEditNameInput').value = target.name;
      document.getElementById('inlineCatEditTaxSelect').value = String(target.tax);
      document.getElementById('inlineCatEditForm').classList.remove('hidden');
      document.getElementById('inlineCatEditNameInput').focus();
    });

    document.getElementById('inlineDeleteSelectedCatBtn').addEventListener('click', () => {
      const list = state.categories[state.formType] || [];
      const target = list.find(c => c.name === getCurrentCategory());
      if (!target) {
        showToast('削除する科目を選択してください');
        return;
      }
      openConfirm(`選択中の科目「${target.name}」を削除しますか？`, () => {
        deleteCategoryItem(state.formType, target.name);
      });
    });

    document.getElementById('inlineCatEditSaveBtn').addEventListener('click', () => {
      if (!state.inlineEditingCatName) return;
      const ok = renameAndUpdateCategory(
        state.formType,
        state.inlineEditingCatName,
        document.getElementById('inlineCatEditNameInput').value,
        document.getElementById('inlineCatEditTaxSelect').value
      );
      if (ok) {
        state.inlineEditingCatName = null;
        document.getElementById('inlineCatEditForm').classList.add('hidden');
      }
    });

    const handleInlineCatSave = () => {
      const nameInput = document.getElementById('inlineCatNameInput');
      const taxVal = Number(document.getElementById('inlineCatTaxSelect').value);
      const added = addCategoryItem(state.formType, nameInput.value, taxVal);
      if (added) {
        setCurrentCategory(added.name);
        setCurrentTax(added.tax);
        nameInput.value = '';
        document.getElementById('inlineCatAddBox').classList.add('hidden');
        renderDirectEntryBar();
        renderCategoryChips();
        renderTaxButtons();
        document.getElementById('amountInput').focus();
      }
    };

    document.getElementById('inlineCatSaveBtn').addEventListener('click', handleInlineCatSave);
    document.getElementById('inlineCatNameInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleInlineCatSave();
      }
    });

    document.getElementById('openListSheetBtn').addEventListener('click', () => {
      renderDayListSheet();
      document.getElementById('listSheetBackdrop').classList.remove('hidden');
    });

    document.getElementById('closeListSheetBtn').addEventListener('click', () => {
      document.getElementById('listSheetBackdrop').classList.add('hidden');
    });
    document.getElementById('listSheetBackdrop').addEventListener('click', (e) => {
      if (e.target === document.getElementById('listSheetBackdrop')) {
        document.getElementById('listSheetBackdrop').classList.add('hidden');
      }
    });

    document.getElementById('listAddMoreBtn').addEventListener('click', () => {
      document.getElementById('listSheetBackdrop').classList.add('hidden');
      openAddSheet(state.selectedDate);
    });

    document.getElementById('typeSalesBtn').addEventListener('click', () => setFormType('s'));
    document.getElementById('typeExpenseBtn').addEventListener('click', () => setFormType('e'));

    document.querySelectorAll('.tax-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        setCurrentTax(Number(btn.dataset.tax));
        renderTaxButtons();
      });
    });

    document.getElementById('saveAndNextBtn').addEventListener('click', () => saveEntry(true));
    document.getElementById('saveAndCloseBtn').addEventListener('click', () => saveEntry(false));
    document.getElementById('updateEntryBtn').addEventListener('click', () => saveEntry(false));

    document.getElementById('amountInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (state.editingId) saveEntry(false);
        else saveEntry(true);
      }
    });

    document.getElementById('deleteEntryBtn').addEventListener('click', () => {
      if (!state.editingId) return;
      const targetId = state.editingId;
      openConfirm('この明細を削除しますか？', () => {
        closeAddSheet();
        deleteEntryById(targetId);
      });
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('exportMonthCsvBtn').addEventListener('click', () => exportExcelWorkbook('month'));
    document.getElementById('exportYearCsvBtn').addEventListener('click', () => exportExcelWorkbook('year'));
    document.getElementById('exportAllCsvBtn').addEventListener('click', () => exportExcelWorkbook('all'));

    document.getElementById('copyJsonBtn').addEventListener('click', async () => {
      const jsonStr = getBackupJsonString();
      document.getElementById('jsonIoArea').value = jsonStr;
      try {
        await navigator.clipboard.writeText(jsonStr);
        showToast('バックアップをクリップボードにコピーしました');
      } catch {
        showToast('テキスト欄に表示しました（手動でコピーしてください）');
      }
    });

    document.getElementById('downloadJsonBtn').addEventListener('click', () => {
      const jsonStr = getBackupJsonString();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `記帳バックアップ_${todayStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('JSONファイルを保存しました');
    });

    document.getElementById('importJsonBtn').addEventListener('click', () => {
      const raw = document.getElementById('jsonIoArea').value.trim();
      if (!raw) {
        showToast('JSONデータを貼り付けてください');
        return;
      }
      openConfirm('現在のデータを上書きして復元しますか？', () => {
        try {
          const parsed = JSON.parse(raw);
          const list = Array.isArray(parsed) ? parsed : parsed.entries;
          if (!Array.isArray(list)) throw new Error('invalid');
          if (parsed.categories) {
            state.categories = sanitizeCategories(parsed.categories);
          }
          state.entries = list.map((item, idx) => ({
            id: item.id || `imp_${Date.now()}_${idx}`,
            d: item.d || todayStr,
            t: item.t === 'e' ? 'e' : 's',
            c: item.c || 'その他売上',
            a: Math.max(0, Math.round(Number(item.a || 0))),
            tx: [10, 8, 0].includes(Number(item.tx)) ? Number(item.tx) : 10,
            p: item.p || '',
            m: item.m || ''
          })).filter(x => x.a > 0);
          saveToStorage();
          renderBackupInfo();
          renderCalendar();
          renderTotalsBar();
          renderDirectEntryBar();
          showToast(`${state.entries.length}件を復元しました`);
        } catch {
          showToast('JSONの形式が正しくありません');
        }
      });
    });

    document.getElementById('loadSampleBtn').addEventListener('click', () => {
      openConfirm('表示中の月に飲食店サンプルデータを追加しますか？', () => {
        const samples = getSampleEntries(state.currentYear, state.currentMonth);
        const existingIds = new Set(state.entries.map(e => e.id));
        samples.forEach(s => {
          if (!existingIds.has(s.id)) state.entries.push(s);
        });
        saveToStorage();
        renderBackupInfo();
        renderCalendar();
        renderTotalsBar();
        showToast('サンプルデータを追加しました');
      });
    });

    document.getElementById('clearAllBtn').addEventListener('click', () => {
      openConfirm('すべての記帳データを完全に削除しますか？（元に戻せません）', () => {
        state.entries = [];
        saveToStorage();
        renderBackupInfo();
        renderCalendar();
        renderTotalsBar();
        showToast('全データを削除しました');
      });
    });

    document.getElementById('confirmCancelBtn').addEventListener('click', closeConfirm);
    document.getElementById('confirmOkBtn').addEventListener('click', () => {
      const fn = confirmCallback;
      closeConfirm();
      if (typeof fn === 'function') fn();
    });

    setupSwipeNavigation();
  }

  loadFromStorage();
  bindEvents();
  renderCalendar();
  renderTotalsBar();
  renderDirectEntryBar();
  renderBackupInfo();
})();