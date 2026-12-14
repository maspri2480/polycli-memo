(() => {
  const STORAGE_KEYS = {
    memos: 'polycli_memos_v1',
    categories: 'polycli_depts_v1',
    lastCategory: 'polycli_last_dept_v1',
  };

  const PRIORITIES = [
    { id: 'high', label: '高', rank: 1 },
    { id: 'medium', label: '中', rank: 2 },
    { id: 'low', label: '低', rank: 3 },
  ];

  const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
  const DEFAULT_CATEGORIES = ['一般'];

  function sanitizeMemo(m, fallbackIdx = 0) {
    return {
      id: typeof m.id === 'string' && m.id ? m.id : Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text: typeof m.text === 'string' ? m.text : '',
      dept: typeof m.dept === 'string' && m.dept.trim() ? m.dept.trim() : '一般',
      priority: ['high', 'medium', 'low'].includes(m.priority) ? m.priority : 'medium',
      dueDate: typeof m.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(m.dueDate) ? m.dueDate : null,
      done: Boolean(m.done),
      order: typeof m.order === 'number' ? m.order : fallbackIdx,
      createdAt: typeof m.createdAt === 'number' ? m.createdAt : Date.now(),
    };
  }

  // 状態読み込み＆マイグレーション
  let memos = loadJSON(STORAGE_KEYS.memos, []).map((m, idx) => sanitizeMemo(m, idx));

  let categories = loadJSON(STORAGE_KEYS.categories, DEFAULT_CATEGORIES);
  if (!Array.isArray(categories) || categories.length === 0) {
    categories = [...DEFAULT_CATEGORIES];
  }

  let selectedInputCategory = localStorage.getItem(STORAGE_KEYS.lastCategory) || categories[0];
  if (!categories.includes(selectedInputCategory)) {
    selectedInputCategory = categories[0];
  }

  let selectedInputPriority = 'medium';
  let selectedInputDueDate = null;
  let selectedFilterCategories = new Set();

  let editingMemoId = null;
  let editingPriority = 'medium';
  let editingDueDate = null;

  // Undo用バックアップ
  let undoBackup = null;
  let toastTimer = null;

  // DOM要素
  const elCount = document.getElementById('memo-count');
  const elClearDoneBtn = document.getElementById('clear-done-btn');
  const elSyncBtn = document.getElementById('sync-btn');
  const elFilterCategory = document.getElementById('filter-category');
  const elMemoList = document.getElementById('memo-list');
  const elEmptyState = document.getElementById('empty-state');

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

  const elEditDialog = document.getElementById('edit-dialog');
  const elEditForm = document.getElementById('edit-form');
  const elEditCategory = document.getElementById('edit-category');
  const elEditPriority = document.getElementById('edit-priority');
  const elEditDueDisplay = document.getElementById('edit-due-display');
  const elEditDueDate = document.getElementById('edit-due-date');
  const elEditDueClear = document.getElementById('edit-due-clear');
  const elEditTextarea = document.getElementById('edit-textarea');
  const elEditCancelBtn = document.getElementById('edit-cancel-btn');

  // 同期モーダル要素
  const elSyncDialog = document.getElementById('sync-dialog');
  const elSyncCloseBtn = document.getElementById('sync-close-btn');
  const elSyncCancelBtn = document.getElementById('sync-cancel-btn');
  const elSyncExportBtn = document.getElementById('sync-export-btn');
  const elSyncExportStatus = document.getElementById('sync-export-status');
  const elSyncImportTextarea = document.getElementById('sync-import-textarea');
  const elSyncPasteBtn = document.getElementById('sync-paste-btn');
  const elSyncImportError = document.getElementById('sync-import-error');
  const elSyncImportBtn = document.getElementById('sync-import-btn');

  const elToast = document.getElementById('toast');
  const elToastMsg = document.getElementById('toast-message');
  const elToastUndoBtn = document.getElementById('toast-undo-btn');

  // 初期化
  renderCategoryControls();
  renderInputPriorityChips();
  updateInputDueUI();
  renderMemos();
  registerServiceWorker();

  // --- イベントリスナー ---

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

  elInputCategory.addEventListener('change', (e) => {
    selectedInputCategory = e.target.value;
    localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    updateDeleteCategoryBtn();
  });

  elAddCategoryBtn.addEventListener('click', () => {
    const name = prompt('追加するカテゴリ名を入力（例：仕事、学習、買い物）');
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!categories.includes(trimmed)) {
      categories.push(trimmed);
      saveJSON(STORAGE_KEYS.categories, categories);
    }
    selectedInputCategory = trimmed;
    localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    renderCategoryControls();
  });

  elDelCategoryBtn.addEventListener('click', () => {
    if (categories.length <= 1) return;
    const target = selectedInputCategory;
    if (!confirm(`カテゴリ「${target}」を削除しますか？\n（既存のタスクは残ります）`)) return;

    categories = categories.filter((c) => c !== target);
    saveJSON(STORAGE_KEYS.categories, categories);
    selectedFilterCategories.delete(target);
    selectedInputCategory = categories[0];
    localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);

    syncInputCategoryWithFilter();
    renderCategoryControls();
    renderMemos();
  });

  elMemoInput.addEventListener('input', () => {
    autoResize(elMemoInput);
    elSubmitBtn.disabled = elMemoInput.value.trim().length === 0;
  });

  elMemoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = elMemoInput.value.trim();
    if (!text) return;

    const minOrder = memos.reduce((min, m) => Math.min(min, m.order ?? 0), 0);

    const newMemo = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text,
      dept: selectedInputCategory,
      priority: selectedInputPriority,
      dueDate: selectedInputDueDate,
      done: false,
      order: minOrder - 1,
      createdAt: Date.now(),
    };

    memos.unshift(newMemo);
    saveMemos();

    elMemoInput.value = '';
    elMemoInput.style.height = 'auto';
    elSubmitBtn.disabled = true;

    selectedInputDueDate = null;
    updateInputDueUI();
    elDueQuickBar.hidden = true;
    elDueToggleBtn.setAttribute('aria-expanded', 'false');

    if (selectedFilterCategories.size > 0 && !selectedFilterCategories.has(newMemo.dept)) {
      selectedFilterCategories.add(newMemo.dept);
      renderFilterCategoryChips();
    }

    renderMemos();
  });

  elClearDoneBtn.addEventListener('click', () => {
    const doneCount = memos.filter((m) => m.done).length;
    if (doneCount === 0) return;

    saveUndoSnapshot();
    memos = memos.filter((m) => !m.done);
    saveMemos();
    renderMemos();
    showToast(`完了済み ${doneCount}件を消去しました`, true);
  });

  // 編集画面の締切イベント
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
    editingMemoId = null;
    elEditDialog.close();
  });

  elEditForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const updated = elEditTextarea.value.trim();
    if (editingMemoId && updated) {
      const target = memos.find((m) => m.id === editingMemoId);
      if (target) {
        target.text = updated;
        target.dept = elEditCategory.value;
        target.priority = editingPriority;
        target.dueDate = editingDueDate;
        saveMemos();
        renderMemos();
      }
    }
    editingMemoId = null;
    elEditDialog.close();
  });

  // --- 同期（書き出し・取り込み）イベント ---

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
      version: 1,
      exportedAt: Date.now(),
      categories,
      memos,
    });

    const ok = await copyTextToClipboard(payload);
    if (ok) {
      elSyncExportStatus.textContent = `✓ ${memos.length}件のタスクをコピーしました`;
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

    if (!parsed || !Array.isArray(parsed.memos)) {
      elSyncImportError.textContent = 'タスクデータが見つかりません。';
      elSyncImportError.hidden = false;
      return;
    }

    const importedMemos = parsed.memos
      .filter((m) => m && typeof m.text === 'string' && m.text.trim().length > 0)
      .map((m, idx) => sanitizeMemo(m, idx));

    const modeEl = elSyncDialog.querySelector('input[name="sync-mode"]:checked');
    const mode = modeEl ? modeEl.value : 'merge';

    saveUndoSnapshot();

    const incomingCats = Array.isArray(parsed.categories)
      ? parsed.categories.filter((c) => typeof c === 'string' && c.trim())
      : [];
    const memoCats = importedMemos.map((m) => m.dept);
    const mergedCatSet = new Set(
      mode === 'replace'
        ? [...incomingCats, ...memoCats]
        : [...categories, ...incomingCats, ...memoCats]
    );
    if (mergedCatSet.size === 0) mergedCatSet.add('一般');
    categories = Array.from(mergedCatSet);
    saveJSON(STORAGE_KEYS.categories, categories);

    if (!categories.includes(selectedInputCategory)) {
      selectedInputCategory = categories[0];
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    }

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

      const minOrder = memos.reduce((min, m) => Math.min(min, m.order ?? 0), 0);
      newlyAdded.forEach((item, idx) => {
        item.order = minOrder - newlyAdded.length + idx;
      });

      memos = [...newlyAdded, ...memos];
    }

    saveMemos();
    syncInputCategoryWithFilter();
    renderCategoryControls();
    renderMemos();
    elSyncDialog.close();

    const label = mode === 'replace' ? '上書き' : '取り込み';
    showToast(`${importedMemos.length}件を${label}しました`, true);
  });

  elToastUndoBtn.addEventListener('click', () => {
    if (!undoBackup) return;
    memos = undoBackup.memos;
    categories = undoBackup.categories;
    undoBackup = null;
    saveMemos();
    saveJSON(STORAGE_KEYS.categories, categories);
    if (!categories.includes(selectedInputCategory)) {
      selectedInputCategory = categories[0];
      localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    }
    renderCategoryControls();
    renderMemos();
    hideToast();
  });

  // --- UI更新ヘルパー ---

  function syncInputCategoryWithFilter() {
    if (selectedFilterCategories.size !== 1) return;
    const [onlyCat] = selectedFilterCategories;
    if (!categories.includes(onlyCat)) return;

    selectedInputCategory = onlyCat;
    localStorage.setItem(STORAGE_KEYS.lastCategory, selectedInputCategory);
    elInputCategory.value = selectedInputCategory;
    updateDeleteCategoryBtn();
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

  // --- 描画関数 ---

  function renderCategoryControls() {
    renderFilterCategoryChips();

    elInputCategory.innerHTML = '';
    categories.forEach((c) => {
      const opt = document.createElement('option');
      opt.value = c;
      opt.textContent = c;
      elInputCategory.appendChild(opt);
    });
    elInputCategory.value = selectedInputCategory;
    updateDeleteCategoryBtn();
  }

  function updateDeleteCategoryBtn() {
    elDelCategoryBtn.disabled = categories.length <= 1;
  }

  function renderFilterCategoryChips() {
    elFilterCategory.innerHTML = '';

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'chip' + (selectedFilterCategories.size === 0 ? ' active' : '');
    allBtn.textContent = 'すべて';
    allBtn.addEventListener('click', () => {
      selectedFilterCategories.clear();
      renderFilterCategoryChips();
      renderMemos();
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
        renderFilterCategoryChips();
        renderMemos();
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

  function getPriorityRank(id) {
    const found = PRIORITIES.find((p) => p.id === id);
    return found ? found.rank : 2;
  }

  function compareMemos(a, b) {
    if (a.done !== b.done) return a.done ? 1 : -1;
    const rankDiff = getPriorityRank(a.priority) - getPriorityRank(b.priority);
    if (rankDiff !== 0) return rankDiff;
    return (a.order ?? 0) - (b.order ?? 0);
  }

  function renderMemos() {
    memos.sort(compareMemos);

    const filtered = memos.filter((m) => {
      if (selectedFilterCategories.size === 0) return true;
      return selectedFilterCategories.has(m.dept);
    });

    const undoneTotal = memos.filter((m) => !m.done).length;
    const doneTotal = memos.length - undoneTotal;
    elCount.textContent = undoneTotal;
    elClearDoneBtn.hidden = doneTotal === 0;

    elMemoList.innerHTML = '';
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
      checkBtn.addEventListener('click', () => toggleDone(memo.id));

      const body = document.createElement('div');
      body.className = 'memo-body';
      body.addEventListener('click', () => openEdit(memo));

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
      attachDragHandler(handle, li, memo.id);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.setAttribute('aria-label', '消去');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => deleteMemo(memo.id));

      actions.append(handle, delBtn);
      li.append(checkBtn, body, actions);
      elMemoList.appendChild(li);
    });
  }

  // --- 手動並べ替え（タッチ＆マウス対応） ---

  function attachDragHandler(handle, li, memoId) {
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      li.classList.add('dragging');

      const onPointerMove = (moveEvent) => {
        const y = moveEvent.clientY;
        const cards = Array.from(elMemoList.querySelectorAll('.memo-card'));

        for (const card of cards) {
          if (card === li) continue;
          const rect = card.getBoundingClientRect();
          const midY = rect.top + rect.height / 2;

          if (y < midY && li.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_PRECEDING) {
            elMemoList.insertBefore(li, card);
            break;
          } else if (y > midY && li.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING) {
            elMemoList.insertBefore(li, card.nextSibling);
            break;
          }
        }
      };

      const onPointerUp = () => {
        handle.removeEventListener('pointermove', onPointerMove);
        handle.removeEventListener('pointerup', onPointerUp);
        handle.removeEventListener('pointercancel', onPointerUp);
        li.classList.remove('dragging');
        commitDomOrder(memoId);
      };

      handle.addEventListener('pointermove', onPointerMove);
      handle.addEventListener('pointerup', onPointerUp);
      handle.addEventListener('pointercancel', onPointerUp);
    });
  }

  function commitDomOrder(draggedId) {
    const domIds = Array.from(elMemoList.querySelectorAll('.memo-card')).map((el) => el.dataset.id);
    const draggedIndex = domIds.indexOf(draggedId);
    const draggedMemo = memos.find((m) => m.id === draggedId);

    if (draggedMemo && draggedIndex !== -1) {
      const prevMemo = draggedIndex > 0 ? memos.find((m) => m.id === domIds[draggedIndex - 1]) : null;
      const nextMemo = draggedIndex < domIds.length - 1 ? memos.find((m) => m.id === domIds[draggedIndex + 1]) : null;

      if (prevMemo && prevMemo.done === draggedMemo.done) {
        draggedMemo.priority = prevMemo.priority;
      } else if (nextMemo && nextMemo.done === draggedMemo.done) {
        draggedMemo.priority = nextMemo.priority;
      }
    }

    const visibleSet = new Set(domIds);
    const currentPositions = [];
    memos.forEach((m, idx) => {
      if (visibleSet.has(m.id)) currentPositions.push(idx);
    });

    const newMemos = [...memos];
    domIds.forEach((id, i) => {
      const target = memos.find((m) => m.id === id);
      if (target) newMemos[currentPositions[i]] = target;
    });

    newMemos.forEach((m, idx) => {
      m.order = idx;
    });

    memos = newMemos;
    saveMemos();
    renderMemos();
  }

  // --- 操作ロジック ---

  function toggleDone(id) {
    const target = memos.find((m) => m.id === id);
    if (!target) return;
    target.done = !target.done;
    saveMemos();
    renderMemos();
  }

  function deleteMemo(id) {
    saveUndoSnapshot();
    memos = memos.filter((m) => m.id !== id);
    saveMemos();
    renderCategoryControls();
    renderMemos();
    showToast('タスクを消去しました', true);
  }

  function openEdit(memo) {
    editingMemoId = memo.id;
    editingPriority = memo.priority || 'medium';
    editingDueDate = memo.dueDate || null;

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
    requestAnimationFrame(() => {
      elEditTextarea.focus();
      const len = elEditTextarea.value.length;
      elEditTextarea.setSelectionRange(len, len);
    });
  }

  function saveUndoSnapshot() {
    undoBackup = {
      memos: JSON.parse(JSON.stringify(memos)),
      categories: [...categories],
    };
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

  // --- 日付ユーティリティ ---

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

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js').catch(() => {});
      });
    }
  }
})();
