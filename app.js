(() => {
  const STORAGE_KEYS = {
    memos: 'polycli_memos_v1',
    categories: 'polycli_depts_v1',
    lastCategory: 'polycli_last_dept_v1',
    routines: 'taskmemo_routines_v1',
    routineCategories: 'taskmemo_routine_cats_v1',
    lastRoutineCategory: 'taskmemo_last_routine_cat_v1',
  };

  const RESET_HOUR = 4; // 午前4時リセット

  const PRIORITIES = [
    { id: 'high', label: '高', rank: 1 },
    { id: 'medium', label: '中', rank: 2 },
    { id: 'low', label: '低', rank: 3 },
  ];

  const ROUTINE_STATUS_OPTIONS = [
    { id: 'ALL', label: 'すべて' },
    { id: 'undone', label: '未実施' },
    { id: 'done', label: '実施済み' },
  ];

  const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
  const DEFAULT_CATEGORIES = ['一般'];
  const DEFAULT_ROUTINE_CATEGORIES = ['毎日'];

  // --- データ正規化 ---

  function sanitizeMemo(m, fallbackIdx = 0) {
    return {
      id: typeof m.id === 'string' && m.id ? m.id : generateId(),
      text: typeof m.text === 'string' ? m.text : '',
      dept: typeof m.dept === 'string' && m.dept.trim() ? m.dept.trim() : '一般',
      priority: ['high', 'medium', 'low'].includes(m.priority) ? m.priority : 'medium',
      dueDate: typeof m.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.dueDate) ? m.dueDate : null,
      done: Boolean(m.done),
      order: typeof m.order === 'number' ? m.order : fallbackIdx,
      createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
    };
  }

  function sanitizeRoutine(r, fallbackIdx = 0) {
    const freq = r && typeof r.frequency === 'object' && r.frequency !== null
      ? { type: r.frequency.type || 'daily', ...r.frequency }
      : { type: 'daily' };
    return {
      id: typeof r.id === 'string' && r.id ? r.id : generateId(),
      text: typeof r.text === 'string' ? r.text : '',
      category: typeof r.category === 'string' && r.category.trim() ? r.category.trim() : '毎日',
      frequency: freq,
      lastCompletedLogicalDate:
        typeof r.lastCompletedLogicalDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.lastCompletedLogicalDate)
          ? r.lastCompletedLogicalDate
          : null,
      order: typeof r.order === 'number' ? r.order : fallbackIdx,
      createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    };
  }

  // --- 状態読み込み ---

  let memos = loadJSON(STORAGE_KEYS.memos, []).map((m, idx) => sanitizeMemo(m, idx));
  let categories = loadJSON(STORAGE_KEYS.categories, DEFAULT_CATEGORIES);
  if (!Array.isArray(categories) || categories.length === 0) {
    categories = [...DEFAULT_CATEGORIES];
  }

  let routines = loadJSON(STORAGE_KEYS.routines, []).map((r, idx) => sanitizeRoutine(r, idx));
  let routineCategories = loadJSON(STORAGE_KEYS.routineCategories, DEFAULT_ROUTINE_CATEGORIES);
  if (!Array.isArray(routineCategories) || routineCategories.length === 0) {
    routineCategories = [...DEFAULT_ROUTINE_CATEGORIES];
  }

  let activeTab = 'tasks'; // 'tasks' | 'routines'

  // タスク側入力・フィルター状態
  let selectedInputCategory = localStorage.getItem(STORAGE_KEYS.lastCategory) || categories[0];
  if (!categories.includes(selectedInputCategory)) selectedInputCategory = categories[0];
  let selectedInputPriority = 'medium';
  let selectedInputDueDate = null;
  let selectedFilterCategories = new Set();

  // 日課側入力・フィルター状態
  let selectedInputRoutineCategory = localStorage.getItem(STORAGE_KEYS.lastRoutineCategory) || routineCategories[0];
  if (!routineCategories.includes(selectedInputRoutineCategory)) selectedInputRoutineCategory = routineCategories[0];
  let selectedRoutineStatus = 'ALL'; // 'ALL' | 'undone' | 'done'
  let selectedFilterRoutineCategories = new Set();

  // 編集状態
  let editingTargetType = 'task'; // 'task' | 'routine'
  let editingItemId = null;
  let editingPriority = 'medium';
  let editingDueDate = null;

  // Undo用バックアップ
  let undoBackup = null;
  let toastTimer = null;

  // --- DOM要素 ---
  const elCount = document.getElementById('memo-count');
  const elClearDoneBtn = document.getElementById('clear-done-btn');
  const elSyncBtn = document.getElementById('sync-btn');

  const elTabTasks = document.getElementById('tab-tasks');
  const elTabRoutines = document.getElementById('tab-routines');
  const elTabTasksCount = document.getElementById('tab-tasks-count');
  const elTabRoutinesCount = document.getElementById('tab-routines-count');

  const elTaskFilters = document.getElementById('task-filters');
  const elFilterCategory = document.getElementById('filter-category');

  const elRoutineFilters = document.getElementById('routine-filters');
  const elFilterRoutineStatus = document.getElementById('filter-routine-status');
  const elFilterRoutineCategory = document.getElementById('filter-routine-category');

  const elMainArea = document.getElementById('main-area');
  const elMemoList = document.getElementById('memo-list');
  const elEmptyState = document.getElementById('empty-state');
  const elEmptyTitle = document.getElementById('empty-title');
  const elEmptySub = document.getElementById('empty-sub');

  const elDueQuickBar = document.getElementById('due-quick-bar');
  const elDueToggleBtn = document.getElementById('due-toggle-btn');
  const elInputDueDate = document.getElementById('input-due-date');
  const elInputDueClear = document.getElementById('input-due-clear');

  const elInputCategory = document.getElementById('input-category');
  const elAddCategoryBtn = document.getElementById('add-category-btn');
  const elDelCategoryBtn = document.getElementById('del-category-btn');
  const elInputPriority = document.getElementById('input-priority');
  const elMemoForm = document.getElementById('memo-form');
  const elMemoInput = document.getElementById('memo-input');
  const elSubmitBtn = document.getElementById('submit-btn');

  // 編集モーダル
  const elEditDialog = document.getElementById('edit-dialog');
  const elEditDialogTitle = document.getElementById('edit-dialog-title');
  const elEditForm = document.getElementById('edit-form');
  const elEditCategory = document.getElementById('edit-category');
  const elEditPriority = document.getElementById('edit-priority');
  const elEditDueRow = document.getElementById('edit-due-row');
  const elEditDueDisplay = document.getElementById('edit-due-display');
  const elEditDueDate = document.getElementById('edit-due-date');
  const elEditDueClear = document.getElementById('edit-due-clear');
  const elEditTextarea = document.getElementById('edit-textarea');
  const elEditCancelBtn = document.getElementById('edit-cancel-btn');

  // 同期モーダル
  const elSyncDialog = document.getElementById('sync-dialog');
  const elSyncCloseBtn = document.getElementById('sync-close-btn');
  const elSyncCancelBtn = document.getElementById('sync-cancel-btn');
  const elSyncExportBtn = document.getElementById('sync-export-btn');
  const elSyncExportStatus = document.getElementById('sync-export-status');
  const elSyncImportTextarea = document.getElementById('sync-import-textarea');
  const elSyncPasteBtn = document.getElementById('sync-paste-btn');
  const elSyncImportError = document.getElementById('sync-import-error');
  const elSyncImportBtn = document.getElementById('sync-import-btn');

  // トースト
  const elToast = document.getElementById('toast');
  const elToastMsg = document.getElementById('toast-message');
  const elToastUndoBtn = document.getElementById('toast-undo-btn');

  // --- 初期化 ---
  normalizeAllOrders();
  renderAll();
  registerServiceWorker();

  // 日付またぎ（午前4時）復帰時に自動再描画
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) renderAll();
  });
  window.addEventListener('focus', () => renderAll());

  // --- タブ切替 ---

  elTabTasks.addEventListener('click', () => switchTab('tasks'));
  elTabRoutines.addEventListener('click', () => switchTab('routines'));

  function switchTab(tab) {
    if (activeTab === tab) return;
    activeTab = tab;
    elDueQuickBar.hidden = true;
    elDueToggleBtn.setAttribute('aria-expanded', 'false');
    renderAll();
  }

  // --- 締切入力イベント ---

  elDueToggleBtn.addEventListener('click', () => {
    const isHidden = elDueQuickBar.hidden;
    elDueQuickBar.hidden = !isHidden;
    elDueToggleBtn.setAttribute('aria-expanded', String(isHidden));
  });

  elDueQuickBar.querySelectorAll('[data-offset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offset = Number(btn.dataset.offset);
      selectedInputDueDate = getOffsetDateStr(offset);
      updateInputDueUI();
      elDueQuickBar.hidden = true;
      elDueToggleBtn.setAttribute('aria-expanded', 'false');
    });
  });

  elInputDueDate.addEventListener('change', (e) => {
    if (e.target.value) {
      selectedInputDueDate = e.target.value;
      updateInputDueUI();
      elDueQuickBar.hidden = true;
      elDueToggleBtn.setAttribute('aria-expanded', 'false');
    }
  });

  elInputDueClear.addEventListener('click', () => {
    selectedInputDueDate = null;
    updateInputDueUI();
    elDueQuickBar.hidden = true;
    elDueToggleBtn.setAttribute('aria-expanded', 'false');
  });

  // --- カテゴリ追加・削除・変更 ---

  elInputCategory.addEventListener('change', (e) => {
    if (activeTab === 'tasks') {
      selectedInputCategory = e.target.value;
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    } else {
      selectedInputRoutineCategory = e.target.value;
      localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
    }
    updateDeleteCategoryBtn();
  });

  elAddCategoryBtn.addEventListener('click', () => {
    const isTask = activeTab === 'tasks';
    const example = isTask ? '例：仕事、学習、買い物' : '例：朝、夜、勉強';
    const name = prompt(`追加するカテゴリ名を入力（${example}）`);
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;

    if (isTask) {
      if (!categories.includes(trimmed)) {
        categories.push(trimmed);
        saveJSON(STORAGE_KEYS.categories, categories);
      }
      selectedInputCategory = trimmed;
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    } else {
      if (!routineCategories.includes(trimmed)) {
        routineCategories.push(trimmed);
        saveJSON(STORAGE_KEYS.routineCategories, routineCategories);
      }
      selectedInputRoutineCategory = trimmed;
      localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
    }
    renderAll();
  });

  elDelCategoryBtn.addEventListener('click', () => {
    const isTask = activeTab === 'tasks';
    const catList = isTask ? categories : routineCategories;
    if (catList.length <= 1) return;

    const target = isTask ? selectedInputCategory : selectedInputRoutineCategory;
    const itemWord = isTask ? 'タスク' : '日課';
    if (!confirm(`カテゴリ「${target}」を削除しますか？\n（既存の${itemWord}は残ります）`)) return;

    if (isTask) {
      categories = categories.filter((c) => c !== target);
      saveJSON(STORAGE_KEYS.categories, categories);
      selectedFilterCategories.delete(target);
      selectedInputCategory = categories[0];
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
      syncInputCategoryWithFilter();
    } else {
      routineCategories = routineCategories.filter((c) => c !== target);
      saveJSON(STORAGE_KEYS.routineCategories, routineCategories);
      selectedFilterRoutineCategories.delete(target);
      selectedInputRoutineCategory = routineCategories[0];
      localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
      syncInputRoutineCategoryWithFilter();
    }
    renderAll();
  });

  // --- 新規追加フォーム ---

  elMemoInput.addEventListener('input', () => {
    autoResize(elMemoInput);
    elSubmitBtn.disabled = elMemoInput.value.trim().length === 0;
  });

  elMemoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = elMemoInput.value.trim();
    if (!text) return;

    if (activeTab === 'tasks') {
      addNewTask(text);
    } else {
      addNewRoutine(text);
    }

    elMemoInput.value = '';
    elMemoInput.style.height = 'auto';
    elSubmitBtn.disabled = true;
  });

  function addNewTask(text) {
    const newMemo = {
      id: generateId(),
      text,
      dept: selectedInputCategory,
      priority: selectedInputPriority,
      dueDate: selectedInputDueDate,
      done: false,
      order: 0,
      createdAt: Date.now(),
    };

    // 手動並び順を尊重しつつ、新規追加時のみ同じ優先順位のグループ先頭付近へ差し込む
    insertTaskByPriorityPosition(newMemo);
    saveMemos();

    selectedInputDueDate = null;
    updateInputDueUI();
    elDueQuickBar.hidden = true;
    elDueToggleBtn.setAttribute('aria-expanded', 'false');

    if (selectedFilterCategories.size > 0 && !selectedFilterCategories.has(newMemo.dept)) {
      selectedFilterCategories.add(newMemo.dept);
    }

    renderAll();
  }

  function addNewRoutine(text) {
    const newRoutine = {
      id: generateId(),
      text,
      category: selectedInputRoutineCategory,
      frequency: { type: 'daily' },
      lastCompletedLogicalDate: null,
      order: -1,
      createdAt: Date.now(),
    };

    routines.unshift(newRoutine);
    normalizeRoutineOrders();
    saveRoutines();

    if (selectedFilterRoutineCategories.size > 0 && !selectedFilterRoutineCategories.has(newRoutine.category)) {
      selectedFilterRoutineCategories.add(newRoutine.category);
    }
    if (selectedRoutineStatus === 'done') {
      selectedRoutineStatus = 'ALL';
    }

    renderAll();
  }

  // --- 一括消去 ---

  elClearDoneBtn.addEventListener('click', () => {
    if (activeTab !== 'tasks') return;
    const doneCount = memos.filter((m) => m.done).length;
    if (doneCount === 0) return;

    saveUndoSnapshot();
    memos = memos.filter((m) => !m.done);
    normalizeMemoOrders();
    saveMemos();
    renderAll();
    showToast(`完了済み ${doneCount}件を消去しました`, true);
  });

  // --- 編集ダイアログ ---

  elEditDialog.querySelectorAll('[data-edit-offset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offset = Number(btn.dataset.editOffset);
      editingDueDate = getOffsetDateStr(offset);
      updateEditDueUI();
    });
  });

  elEditDueDate.addEventListener('change', (e) => {
    if (e.target.value) {
      editingDueDate = e.target.value;
      updateEditDueUI();
    }
  });

  elEditDueClear.addEventListener('click', () => {
    editingDueDate = null;
    updateEditDueUI();
  });

  elEditCancelBtn.addEventListener('click', () => {
    editingItemId = null;
    elEditDialog.close();
  });

  elEditForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const updated = elEditTextarea.value.trim();
    if (editingItemId && updated) {
      if (editingTargetType === 'task') {
        const target = memos.find((m) => m.id === editingItemId);
        if (target) {
          target.text = updated;
          target.dept = elEditCategory.value;
          target.priority = editingPriority;
          target.dueDate = editingDueDate;
          saveMemos();
          renderAll();
        }
      } else {
        const target = routines.find((r) => r.id === editingItemId);
        if (target) {
          target.text = updated;
          target.category = elEditCategory.value;
          saveRoutines();
          renderAll();
        }
      }
    }
    editingItemId = null;
    elEditDialog.close();
  });

  // --- 同期モーダル ---

  elSyncBtn.addEventListener('click', () => {
    elSyncExportStatus.hidden = true;
    elSyncImportError.hidden = true;
    elSyncImportTextarea.value = '';
    elSyncImportBtn.disabled = true;
    elSyncDialog.showModal();
  });

  elSyncCloseBtn.addEventListener('click', () => elSyncDialog.close());
  elSyncCancelBtn.addEventListener('click', () => elSyncDialog.close());

  elSyncExportBtn.addEventListener('click', async () => {
    const payload = JSON.stringify({
      app: 'task-memo',
      version: 2,
      exportedAt: Date.now(),
      categories,
      memos,
      routineCategories,
      routines,
    });

    const ok = await copyTextToClipboard(payload);
    if (ok) {
      elSyncExportStatus.textContent = `✓ タスク${memos.length}件・日課${routines.length}件をコピーしました`;
      elSyncExportStatus.hidden = false;
    } else {
      elSyncExportStatus.textContent = 'コピーに失敗しました。ブラウザの権限を確認してください。';
      elSyncExportStatus.hidden = false;
    }
  });

  elSyncImportTextarea.addEventListener('input', () => {
    elSyncImportError.hidden = true;
    elSyncImportBtn.disabled = elSyncImportTextarea.value.trim().length === 0;
  });

  elSyncPasteBtn.addEventListener('click', async () => {
    elSyncImportError.hidden = true;
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      elSyncImportError.textContent = '上の入力欄を長押しして「ペースト」してください。';
      elSyncImportError.hidden = false;
      elSyncImportTextarea.focus();
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        elSyncImportTextarea.value = text;
        elSyncImportBtn.disabled = text.trim().length === 0;
      } else {
        elSyncImportError.textContent = 'クリップボードが空です。';
        elSyncImportError.hidden = false;
      }
    } catch {
      elSyncImportError.textContent = '上の入力欄を長押しして「ペースト」してください。';
      elSyncImportError.hidden = false;
      elSyncImportTextarea.focus();
    }
  });

  elSyncImportBtn.addEventListener('click', () => {
    const raw = elSyncImportTextarea.value.trim();
    if (!raw) return;

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      elSyncImportError.textContent = 'データ形式が正しくありません。書き出した全文を貼り付けてください。';
      elSyncImportError.hidden = false;
      return;
    }

    if (!parsed || (!Array.isArray(parsed.memos) && !Array.isArray(parsed.routines))) {
      elSyncImportError.textContent = '有効なデータが見つかりません。';
      elSyncImportError.hidden = false;
      return;
    }

    const importedMemos = Array.isArray(parsed.memos)
      ? parsed.memos.filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0).map((m, idx) => sanitizeMemo(m, idx))
      : [];

    const importedRoutines = Array.isArray(parsed.routines)
      ? parsed.routines.filter((r) => r && typeof r.text === 'string' && r.text.trim().length > 0).map((r, idx) => sanitizeRoutine(r, idx))
      : [];

    const modeEl = elSyncDialog.querySelector('input[name="sync-mode"]:checked');
    const mode = modeEl ? modeEl.value : 'merge';

    saveUndoSnapshot();

    // 1. タスクカテゴリの統合
    const incomingCats = Array.isArray(parsed.categories)
      ? parsed.categories.filter((c) => typeof c === 'string' && c.trim())
      : [];
    const memoCats = importedMemos.map((m) => m.dept);
    const mergedCatSet = new Set(
      mode === 'replace' ? [...incomingCats, ...memoCats] : [...categories, ...incomingCats, ...memoCats]
    );
    if (mergedCatSet.size === 0) mergedCatSet.add('一般');
    categories = Array.from(mergedCatSet);
    saveJSON(STORAGE_KEYS.categories, categories);

    if (!categories.includes(selectedInputCategory)) {
      selectedInputCategory = categories[0];
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    }

    // 2. 日課カテゴリの統合
    const incomingRoutineCats = Array.isArray(parsed.routineCategories)
      ? parsed.routineCategories.filter((c) => typeof c === 'string' && c.trim())
      : [];
    const routineCats = importedRoutines.map((r) => r.category);
    const mergedRoutineCatSet = new Set(
      mode === 'replace'
        ? [...incomingRoutineCats, ...routineCats]
        : [...routineCategories, ...incomingRoutineCats, ...routineCats]
    );
    if (mergedRoutineCatSet.size === 0) mergedRoutineCatSet.add('毎日');
    routineCategories = Array.from(mergedRoutineCatSet);
    saveJSON(STORAGE_KEYS.routineCategories, routineCategories);

    if (!routineCategories.includes(selectedInputRoutineCategory)) {
      selectedInputRoutineCategory = routineCategories[0];
      localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
    }

    // 3. タスクの統合
    if (mode === 'replace') {
      memos = importedMemos;
    } else {
      const map = new Map(memos.map((m) => [m.id, m]));
      const newlyAdded = [];
      importedMemos.forEach((item) => {
        if (map.has(item.id)) {
          const existing = map.get(item.id);
          existing.text = item.text;
          existing.dept = item.dept;
          existing.priority = item.priority;
          existing.dueDate = item.dueDate;
          existing.done = item.done;
        } else {
          newlyAdded.push(item);
        }
      });
      memos = [...newlyAdded, ...memos];
    }

    // 4. 日課の統合（同じ論理日付なら実施済みを優先）
    if (mode === 'replace') {
      routines = importedRoutines;
    } else if (importedRoutines.length > 0) {
      const todayLogical = getLogicalDateStr();
      const map = new Map(routines.map((r) => [r.id, r]));
      const newlyAdded = [];

      importedRoutines.forEach((item) => {
        if (map.has(item.id)) {
          const existing = map.get(item.id);
          existing.text = item.text;
          existing.category = item.category;
          existing.frequency = item.frequency;
          if (
            existing.lastCompletedLogicalDate === todayLogical ||
            item.lastCompletedLogicalDate === todayLogical
          ) {
            existing.lastCompletedLogicalDate = todayLogical;
          } else {
            existing.lastCompletedLogicalDate = item.lastCompletedLogicalDate || existing.lastCompletedLogicalDate;
          }
        } else {
          newlyAdded.push(item);
        }
      });
      routines = [...newlyAdded, ...routines];
    }

    normalizeAllOrders();
    saveMemos();
    saveRoutines();
    syncInputCategoryWithFilter();
    syncInputRoutineCategoryWithFilter();
    renderAll();
    elSyncDialog.close();

    const label = mode === 'replace' ? '上書き' : '取り込み';
    showToast(`タスク${importedMemos.length}件・日課${importedRoutines.length}件を${label}しました`, true);
  });

  // --- Undoトースト ---

  elToastUndoBtn.addEventListener('click', () => {
    if (!undoBackup) return;
    memos = undoBackup.memos;
    categories = undoBackup.categories;
    routines = undoBackup.routines;
    routineCategories = undoBackup.routineCategories;
    undoBackup = null;

    saveMemos();
    saveJSON(STORAGE_KEYS.categories, categories);
    saveRoutines();
    saveJSON(STORAGE_KEYS.routineCategories, routineCategories);

    if (!categories.includes(selectedInputCategory)) {
      selectedInputCategory = categories[0];
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    }
    if (!routineCategories.includes(selectedInputRoutineCategory)) {
      selectedInputRoutineCategory = routineCategories[0];
      localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
    }

    renderAll();
    hideToast();
  });

  // --- 順序管理（手動の並び順を最優先） ---

  function getPriorityRank(id) {
    const found = PRIORITIES.find((p) => p.id === id);
    return found ? found.rank : 2;
  }

  function compareMemos(a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    return (a.order ?? 0) - (b.order ?? 0);
  }

  function compareRoutines(a, b) {
    const logicalToday = getLogicalDateStr();
    const aDone = isRoutineDoneOnDate(a, logicalToday);
    const bDone = isRoutineDoneOnDate(b, logicalToday);
    if (aDone !== bDone) return aDone ? 1 : -1;
    return (a.order ?? 0) - (b.order ?? 0);
  }

  function normalizeMemoOrders() {
    memos.sort(compareMemos);
    memos.forEach((m, idx) => {
      m.order = idx;
    });
  }

  function normalizeRoutineOrders() {
    routines.sort(compareRoutines);
    routines.forEach((r, idx) => {
      r.order = idx;
    });
  }

  function normalizeAllOrders() {
    normalizeMemoOrders();
    normalizeRoutineOrders();
  }

  function insertTaskByPriorityPosition(newMemo) {
    normalizeMemoOrders();
    const targetRank = getPriorityRank(newMemo.priority);

    // 同じ優先順位があればそのグループの先頭に、なければ自分より低い優先順位の最初のタスクの直前に挿入
    let insertIdx = memos.findIndex((m) => !m.done && getPriorityRank(m.priority) === targetRank);
    if (insertIdx === -1) {
      insertIdx = memos.findIndex((m) => !m.done && getPriorityRank(m.priority) > targetRank);
    }
    if (insertIdx === -1) {
      insertIdx = memos.findIndex((m) => m.done);
    }
    if (insertIdx === -1) {
      insertIdx = memos.length;
    }

    memos.splice(insertIdx, 0, newMemo);
    memos.forEach((m, idx) => {
      m.order = idx;
    });
  }

  // --- 全体描画 ---

  function renderAll() {
    const isTask = activeTab === 'tasks';
    const logicalToday = getLogicalDateStr();

    // タブ状態とバッジ更新
    elTabTasks.classList.toggle('active', isTask);
    elTabTasks.setAttribute('aria-selected', String(isTask));
    elTabRoutines.classList.toggle('active', !isTask);
    elTabRoutines.setAttribute('aria-selected', String(!isTask));

    const undoneTasks = memos.filter((m) => !m.done).length;
    const activeRoutines = routines.filter((r) => isRoutineActiveOnDate(r, logicalToday));
    const undoneRoutines = activeRoutines.filter((r) => !isRoutineDoneOnDate(r, logicalToday)).length;

    elTabTasksCount.textContent = undoneTasks;
    elTabRoutinesCount.textContent = undoneRoutines;
    elCount.textContent = isTask ? undoneTasks : undoneRoutines;

    // フィルター領域切替
    elTaskFilters.hidden = !isTask;
    elRoutineFilters.hidden = isTask;

    // 下部入力エリア切替
    elDueToggleBtn.hidden = !isTask;
    elInputPriority.hidden = !isTask;
    elMemoInput.placeholder = isTask ? 'タスクを入力' : '毎日の日課を入力';

    if (isTask) {
      renderTaskCategoryFilterChips();
      renderComposerCategorySelect(categories, selectedInputCategory);
      renderInputPriorityChips();
      updateInputDueUI();
      renderTaskList();
    } else {
      elClearDoneBtn.hidden = true;
      renderRoutineStatusChips();
      renderRoutineCategoryFilterChips();
      renderComposerCategorySelect(routineCategories, selectedInputRoutineCategory);
      renderRoutineList(logicalToday);
    }
  }

  function renderComposerCategorySelect(catList, selectedVal) {
    elInputCategory.innerHTML = '';
    catList.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      elInputCategory.appendChild(opt);
    });
    elInputCategory.value = selectedVal;
    updateDeleteCategoryBtn();
  }

  function updateDeleteCategoryBtn() {
    const catList = activeTab === 'tasks' ? categories : routineCategories;
    elDelCategoryBtn.disabled = catList.length <= 1;
  }

  function syncInputCategoryWithFilter() {
    if (selectedFilterCategories.size !== 1) return;
    const [onlyCat] = selectedFilterCategories;
    if (!categories.includes(onlyCat)) return;
    selectedInputCategory = onlyCat;
    localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
  }

  function syncInputRoutineCategoryWithFilter() {
    if (selectedFilterRoutineCategories.size !== 1) return;
    const [onlyCat] = selectedFilterRoutineCategories;
    if (!routineCategories.includes(onlyCat)) return;
    selectedInputRoutineCategory = onlyCat;
    localStorage.setItem(STORAGE_KEYS.lastRoutineCategory, selectedInputRoutineCategory);
  }

  function updateInputDueUI() {
    if (selectedInputDueDate) {
      elDueToggleBtn.classList.add('has-date');
      elDueToggleBtn.textContent = `📅 ${formatShortDate(selectedInputDueDate)}`;
      elInputDueDate.value = selectedInputDueDate;
      elInputDueClear.hidden = false;
    } else {
      elDueToggleBtn.classList.remove('has-date');
      elDueToggleBtn.textContent = '📅';
      elInputDueDate.value = '';
      elInputDueClear.hidden = true;
    }
  }

  function updateEditDueUI() {
    if (editingDueDate) {
      elEditDueDisplay.textContent = formatFullDueLabel(editingDueDate);
      elEditDueDate.value = editingDueDate;
      elEditDueClear.hidden = false;
    } else {
      elEditDueDisplay.textContent = 'なし';
      elEditDueDate.value = '';
      elEditDueClear.hidden = true;
    }
  }

  // --- タスク描画 ---

  function renderTaskCategoryFilterChips() {
    elFilterCategory.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'chip' + (selectedFilterCategories.size === 0 ? ' active' : '');
    allBtn.textContent = 'すべて';
    allBtn.addEventListener('click', () => {
      selectedFilterCategories.clear();
      renderAll();
    });
    elFilterCategory.appendChild(allBtn);

    const memoCategories = Array.from(new Set(memos.map((m) => m.dept).filter(Boolean)));
    const allCategories = [...categories, ...memoCategories.filter((c) => !categories.includes(c))];

    allCategories.forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = selectedFilterCategories.has(cat);
      btn.className = 'chip' + (isSelected ? ' active' : '');
      btn.textContent = cat;
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.addEventListener('click', () => {
        if (selectedFilterCategories.has(cat)) {
          selectedFilterCategories.delete(cat);
        } else {
          selectedFilterCategories.add(cat);
        }
        syncInputCategoryWithFilter();
        renderAll();
      });
      elFilterCategory.appendChild(btn);
    });
  }

  function renderInputPriorityChips() {
    elInputPriority.innerHTML = '';
    PRIORITIES.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prio-chip' + (selectedInputPriority === p.id ? ' active' : '');
      btn.dataset.priority = p.id;
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        selectedInputPriority = p.id;
        renderInputPriorityChips();
      });
      elInputPriority.appendChild(btn);
    });
  }

  function renderEditPriorityChips() {
    elEditPriority.innerHTML = '';
    PRIORITIES.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prio-chip' + (editingPriority === p.id ? ' active' : '');
      btn.dataset.priority = p.id;
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        editingPriority = p.id;
        renderEditPriorityChips();
      });
      elEditPriority.appendChild(btn);
    });
  }

  function renderTaskList() {
    memos.sort(compareMemos);

    const filtered = memos.filter((m) => {
      if (selectedFilterCategories.size === 0) return true;
      return selectedFilterCategories.has(m.dept);
    });

    const doneTotal = memos.filter((m) => m.done).length;
    elClearDoneBtn.hidden = doneTotal === 0;

    elMemoList.innerHTML = '';
    elEmptyTitle.textContent = 'タスクはありません';
    elEmptySub.textContent = '下の入力欄から素早く追加できます';
    elEmptyState.hidden = filtered.length > 0;

    filtered.forEach((memo) => {
      const li = document.createElement('li');
      li.className = 'memo-card' + (memo.done ? ' done' : '');
      li.dataset.id = memo.id;

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn';
      checkBtn.setAttribute('aria-label', memo.done ? '未完了に戻す' : '完了にする');
      checkBtn.textContent = memo.done ? '✓' : '';
      checkBtn.addEventListener('click', () => toggleTaskDone(memo.id));

      const body = document.createElement('div');
      body.className = 'memo-body';
      body.addEventListener('click', () => openEditTask(memo));

      const meta = document.createElement('div');
      meta.className = 'memo-meta';

      const catBadge = document.createElement('span');
      catBadge.className = 'badge cat';
      catBadge.textContent = memo.dept;

      const prioObj = PRIORITIES.find((p) => p.id === memo.priority) || PRIORITIES[1];
      const prioBadge = document.createElement('span');
      prioBadge.className = `badge prio-${prioObj.id}`;
      prioBadge.textContent = `優先:${prioObj.label}`;

      meta.append(catBadge, prioBadge);

      if (memo.dueDate) {
        const dueInfo = getDueBadgeInfo(memo.dueDate);
        const dueBadge = document.createElement('span');
        dueBadge.className = `due-badge ${dueInfo.status}`;
        dueBadge.textContent = dueInfo.label;
        meta.appendChild(dueBadge);
      }

      const textP = document.createElement('p');
      textP.className = 'memo-text';
      textP.textContent = memo.text;

      body.append(meta, textP);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'drag-handle';
      handle.setAttribute('aria-label', 'ドラッグして並べ替え');
      handle.textContent = '⋮⋮';
      attachDragHandler(handle, li);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.setAttribute('aria-label', '消去');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => deleteTask(memo.id));

      actions.append(handle, delBtn);
      li.append(checkBtn, body, actions);
      elMemoList.appendChild(li);
    });
  }

  // --- 日課描画 ---

  function renderRoutineStatusChips() {
    elFilterRoutineStatus.innerHTML = '';
    ROUTINE_STATUS_OPTIONS.forEach((st) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip status-chip' + (selectedRoutineStatus === st.id ? ' active' : '');
      btn.dataset.status = st.id;
      btn.textContent = st.label;
      btn.addEventListener('click', () => {
        selectedRoutineStatus = st.id;
        renderAll();
      });
      elFilterRoutineStatus.appendChild(btn);
    });
  }

  function renderRoutineCategoryFilterChips() {
    elFilterRoutineCategory.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'chip' + (selectedFilterRoutineCategories.size === 0 ? ' active' : '');
    allBtn.textContent = 'すべて';
    allBtn.addEventListener('click', () => {
      selectedFilterRoutineCategories.clear();
      renderAll();
    });
    elFilterRoutineCategory.appendChild(allBtn);

    const itemCats = Array.from(new Set(routines.map((r) => r.category).filter(Boolean)));
    const allCats = [...routineCategories, ...itemCats.filter((c) => !routineCategories.includes(c))];

    allCats.forEach((cat) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = selectedFilterRoutineCategories.has(cat);
      btn.className = 'chip' + (isSelected ? ' active' : '');
      btn.textContent = cat;
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.addEventListener('click', () => {
        if (selectedFilterRoutineCategories.has(cat)) {
          selectedFilterRoutineCategories.delete(cat);
        } else {
          selectedFilterRoutineCategories.add(cat);
        }
        syncInputRoutineCategoryWithFilter();
        renderAll();
      });
      elFilterRoutineCategory.appendChild(btn);
    });
  }

  function renderRoutineList(logicalToday) {
    routines.sort(compareRoutines);

    const filtered = routines.filter((r) => {
      if (!isRoutineActiveOnDate(r, logicalToday)) return false;
      const isDone = isRoutineDoneOnDate(r, logicalToday);
      if (selectedRoutineStatus === 'undone' && isDone) return false;
      if (selectedRoutineStatus === 'done' && !isDone) return false;
      if (selectedFilterRoutineCategories.size > 0 && !selectedFilterRoutineCategories.has(r.category)) {
        return false;
      }
      return true;
    });

    elMemoList.innerHTML = '';
    elEmptyTitle.textContent = '日課はありません';
    elEmptySub.textContent = '毎日やることを下の入力欄から登録できます（午前4時リセット）';
    elEmptyState.hidden = filtered.length > 0;

    filtered.forEach((routine) => {
      const isDone = isRoutineDoneOnDate(routine, logicalToday);
      const li = document.createElement('li');
      li.className = 'memo-card routine-card' + (isDone ? ' done' : '');
      li.dataset.id = routine.id;

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn';
      checkBtn.setAttribute('aria-label', isDone ? '未実施に戻す' : '実施済みにする');
      checkBtn.textContent = isDone ? '✓' : '';
      checkBtn.addEventListener('click', () => toggleRoutineDone(routine.id));

      const body = document.createElement('div');
      body.className = 'memo-body';
      body.addEventListener('click', () => openEditRoutine(routine));

      const meta = document.createElement('div');
      meta.className = 'memo-meta';

      const catBadge = document.createElement('span');
      catBadge.className = 'badge cat';
      catBadge.textContent = routine.category;

      const statusBadge = document.createElement('span');
      statusBadge.className = isDone ? 'badge routine-done' : 'badge routine-undone';
      statusBadge.textContent = isDone ? '実施済み' : '未実施';

      meta.append(catBadge, statusBadge);

      const textP = document.createElement('p');
      textP.className = 'memo-text';
      textP.textContent = routine.text;

      body.append(meta, textP);

      const actions = document.createElement('div');
      actions.className = 'card-actions';

      const handle = document.createElement('button');
      handle.type = 'button';
      handle.className = 'drag-handle';
      handle.setAttribute('aria-label', 'ドラッグして並べ替え');
      handle.textContent = '⋮⋮';
      attachDragHandler(handle, li);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.setAttribute('aria-label', '消去');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => deleteRoutine(routine.id));

      actions.append(handle, delBtn);
      li.append(checkBtn, body, actions);
      elMemoList.appendChild(li);
    });
  }

  // --- 手動並べ替え（iOS Safari対応・優先順位は変更しない） ---

  function attachDragHandler(handle, li) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      try {
        handle.setPointerCapture(e.pointerId);
      } catch {
        // 一部ブラウザ対策
      }

      li.classList.add('dragging');
      elMainArea.classList.add('drag-locking');

      const updatePosition = (clientY) => {
        const cards = Array.from(elMemoList.querySelectorAll('.memo-card'));
        for (const card of cards) {
          if (card === li) continue;
          const rect = card.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;

          if (clientY < midY && li.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_PRECEDING) {
            elMemoList.insertBefore(li, card);
            break;
          } else if (clientY > midY && li.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) {
            elMemoList.insertBefore(li, card.nextSibling);
            break;
          }
        }
      };

      const onPointerMove = (moveEvent) => {
        moveEvent.preventDefault();
        updatePosition(moveEvent.clientY);
      };

      const onPointerUp = () => {
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
        li.classList.remove('dragging');
        elMainArea.classList.remove('drag-locking');
        commitDomOrder();
      };

      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    });
  }

  function commitDomOrder() {
    const domIds = Array.from(elMemoList.querySelectorAll('.memo-card')).map((el) => el.dataset.id);
    if (domIds.length === 0) return;

    if (activeTab === 'tasks') {
      // 表示中スロットの位置にドラッグ後のDOM順序をそのまま当てはめる（priorityは一切変更しない）
      const visibleSet = new Set(domIds);
      const slotIndices = [];
      memos.forEach((m, idx) => {
        if (visibleSet.has(m.id)) slotIndices.push(idx);
      });

      const updatedList = [...memos];
      domIds.forEach((id, i) => {
        const found = memos.find((m) => m.id === id);
        if (found && slotIndices[i] !== undefined) {
          updatedList[slotIndices[i]] = found;
        }
      });

      updatedList.forEach((m, idx) => {
        m.order = idx;
      });
      memos = updatedList;
      saveMemos();
      renderAll();
    } else {
      const visibleSet = new Set(domIds);
      const slotIndices = [];
      routines.forEach((r, idx) => {
        if (visibleSet.has(r.id)) slotIndices.push(idx);
      });

      const updatedList = [...routines];
      domIds.forEach((id, i) => {
        const found = routines.find((r) => r.id === id);
        if (found && slotIndices[i] !== undefined) {
          updatedList[slotIndices[i]] = found;
        }
      });

      updatedList.forEach((r, idx) => {
        r.order = idx;
      });
      routines = updatedList;
      saveRoutines();
      renderAll();
    }
  }

  // --- 個別操作ロジック ---

  function toggleTaskDone(id) {
    const target = memos.find((m) => m.id === id);
    if (!target) return;
    target.done = !target.done;
    normalizeMemoOrders();
    saveMemos();
    renderAll();
  }

  function deleteTask(id) {
    saveUndoSnapshot();
    memos = memos.filter((m) => m.id !== id);
    normalizeMemoOrders();
    saveMemos();
    renderAll();
    showToast('タスクを消去しました', true);
  }

  function toggleRoutineDone(id) {
    const target = routines.find((r) => r.id === id);
    if (!target) return;
    const logicalToday = getLogicalDateStr();
    const currentlyDone = isRoutineDoneOnDate(target, logicalToday);
    target.lastCompletedLogicalDate = currentlyDone ? null : logicalToday;
    normalizeRoutineOrders();
    saveRoutines();
    renderAll();
  }

  function deleteRoutine(id) {
    saveUndoSnapshot();
    routines = routines.filter((r) => r.id !== id);
    normalizeRoutineOrders();
    saveRoutines();
    renderAll();
    showToast('日課を消去しました', true);
  }

  function openEditTask(memo) {
    editingTargetType = 'task';
    editingItemId = memo.id;
    editingPriority = memo.priority || 'medium';
    editingDueDate = memo.dueDate || null;

    elEditDialogTitle.textContent = 'タスクを編集';
    elEditPriority.hidden = false;
    elEditDueRow.hidden = false;

    elEditCategory.innerHTML = '';
    const catOptions = categories.includes(memo.dept) ? categories : [memo.dept, ...categories];
    catOptions.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      elEditCategory.appendChild(opt);
    });
    elEditCategory.value = memo.dept;

    renderEditPriorityChips();
    updateEditDueUI();

    elEditTextarea.value = memo.text;
    elEditDialog.showModal();
    focusTextareaEnd(elEditTextarea);
  }

  function openEditRoutine(routine) {
    editingTargetType = 'routine';
    editingItemId = routine.id;

    elEditDialogTitle.textContent = '日課を編集';
    elEditPriority.hidden = true;
    elEditDueRow.hidden = true;

    elEditCategory.innerHTML = '';
    const catOptions = routineCategories.includes(routine.category)
      ? routineCategories
      : [routine.category, ...routineCategories];
    catOptions.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      elEditCategory.appendChild(opt);
    });
    elEditCategory.value = routine.category;

    elEditTextarea.value = routine.text;
    elEditDialog.showModal();
    focusTextareaEnd(elEditTextarea);
  }

  function focusTextareaEnd(textarea) {
    requestAnimationFrame(() => {
      textarea.focus();
      const len = textarea.value.length;
      textarea.setSelectionRange(len, len);
    });
  }

  function saveUndoSnapshot() {
    undoBackup = {
      memos: JSON.parse(JSON.stringify(memos)),
      categories: [...categories],
      routines: JSON.parse(JSON.stringify(routines)),
      routineCategories: [...routineCategories],
    };
  }

  // --- 日付・論理日付ユーティリティ ---

  function toLocalDateStr(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function parseLocalDate(dateStr) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  }

  // 午前4時を1日の切り替わりとした論理日付を返す
  function getLogicalDateStr(date = new Date()) {
    const shifted = new Date(date.getTime() - RESET_HOUR * 60 * 60 * 1000);
    return toLocalDateStr(shifted);
  }

  function isRoutineActiveOnDate(routine, logicalDate = getLogicalDateStr()) {
    const freq = routine.frequency || { type: 'daily' };
    if (freq.type === 'daily') return true;
    // 将来的に曜日指定や間隔指定を追加する際の拡張ポイント
    return true;
  }

  function isRoutineDoneOnDate(routine, logicalDate = getLogicalDateStr()) {
    return routine.lastCompletedLogicalDate === logicalDate;
  }

  function getOffsetDateStr(offsetDays) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + offsetDays);
    return toLocalDateStr(d);
  }

  function formatShortDate(dateStr) {
    const d = parseLocalDate(dateStr);
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  function formatFullDueLabel(dateStr) {
    const d = parseLocalDate(dateStr);
    const w = WEEKDAYS[d.getDay()];
    return `${d.getMonth() + 1}/${d.getDate()}(${w})`;
  }

  function getDueBadgeInfo(dateStr) {
    const target = parseLocalDate(dateStr);
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const diffDays = Math.round((target - today) / (1000 * 60 * 60 * 24));
    const shortStr = formatShortDate(dateStr);

    if (diffDays < 0) {
      return { status: 'overdue', label: `期限切れ (${shortStr})` };
    }
    if (diffDays === 0) {
      return { status: 'soon', label: '今日まで' };
    }
    if (diffDays === 1) {
      return { status: 'soon', label: '明日まで' };
    }
    const w = WEEKDAYS[target.getDay()];
    return { status: 'normal', label: `〜${shortStr}(${w})` };
  }

  // --- 汎用ユーティリティ ---

  function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  async function copyTextToClipboard(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        await navigator.clipboard.writeText(text);
        return true;
      } catch {
        // フォールバックへ
      }
    }
    try {
      const temp = document.createElement('textarea');
      temp.value = text;
      temp.style.position = 'fixed';
      temp.style.opacity = '0';
      document.body.appendChild(temp);
      temp.focus();
      temp.select();
      const succeeded = document.execCommand('copy');
      document.body.removeChild(temp);
      return succeeded;
    } catch {
      return false;
    }
  }

  function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }

  function showToast(msg, canUndo = false) {
    clearTimeout(toastTimer);
    elToastMsg.textContent = msg;
    elToastUndoBtn.hidden = !canUndo;
    elToast.hidden = false;
    toastTimer = setTimeout(hideToast, 4000);
  }

  function hideToast() {
    elToast.hidden = true;
    clearTimeout(toastTimer);
  }

  function loadJSON(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJSON(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function saveMemos() {
    saveJSON(STORAGE_KEYS.memos, memos);
  }

  function saveRoutines() {
    saveJSON(STORAGE_KEYS.routines, routines);
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }
})();
