(() => {
  // 既存データをそのまま引き継ぐためストレージキーは維持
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

  const DEFAULT_CATEGORIES = ['一般'];

  // 状態読み込み＆マイグレーション
  let memos = loadJSON(STORAGE_KEYS.memos, []).map((m, idx) => ({
    ...m,
    priority: ['high', 'medium', 'low'].includes(m.priority) ? m.priority : 'medium',
    order: typeof m.order === 'number' ? m.order : idx,
  }));

  let categories = loadJSON(STORAGE_KEYS.categories, DEFAULT_CATEGORIES);
  if (!Array.isArray(categories) || categories.length === 0) {
    categories = [...DEFAULT_CATEGORIES];
  }
  // 初期値のまま「共通」だけが残っている場合は「一般」に置き換え
  if (categories.length === 1 && categories[0] === '共通') {
    categories = ['一般'];
    saveJSON(STORAGE_KEYS.categories, categories);
    memos.forEach((m) => {
      if (m.dept === '共通') m.dept = '一般';
    });
    saveMemos();
  }

  let selectedInputCategory = localStorage.getItem(STORAGE_KEYS.lastCategory) || categories[0];
  if (!categories.includes(selectedInputCategory)) {
    selectedInputCategory = categories[0];
  }

  let selectedInputPriority = 'medium';
  let selectedFilterCategories = new Set(); // 空のときは「すべて」
  let editingMemoId = null;
  let editingPriority = 'medium';

  // Undo用バックアップ
  let undoBackup = null;
  let toastTimer = null;

  // DOM要素
  const elCount = document.getElementById('memo-count');
  const elClearDoneBtn = document.getElementById('clear-done-btn');
  const elFilterCategory = document.getElementById('filter-category');
  const elMemoList = document.getElementById('memo-list');
  const elEmptyState = document.getElementById('empty-state');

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
  const elEditTextarea = document.getElementById('edit-textarea');
  const elEditCancelBtn = document.getElementById('edit-cancel-btn');

  const elToast = document.getElementById('toast');
  const elToastMsg = document.getElementById('toast-message');
  const elToastUndoBtn = document.getElementById('toast-undo-btn');

  // 初期化
  renderCategoryControls();
  renderInputPriorityChips();
  renderMemos();
  registerServiceWorker();

  // --- イベントリスナー ---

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
      done: false,
      order: minOrder - 1,
      createdAt: Date.now(),
    };

    memos.unshift(newMemo);
    saveMemos();

    elMemoInput.value = '';
    elMemoInput.style.height = 'auto';
    elSubmitBtn.disabled = true;

    // 複数選択フィルター中で新規タスクのカテゴリが含まれていない場合は、そのカテゴリも選択に追加して見えるようにする
    if (selectedFilterCategories.size > 0 && !selectedFilterCategories.has(newMemo.dept)) {
      selectedFilterCategories.add(newMemo.dept);
      renderFilterCategoryChips();
    }

    renderMemos();
  });

  elClearDoneBtn.addEventListener('click', () => {
    const doneCount = memos.filter((m) => m.done).length;
    if (doneCount === 0) return;

    undoBackup = JSON.parse(JSON.stringify(memos));
    memos = memos.filter((m) => !m.done);
    saveMemos();
    renderMemos();
    showToast(`完了済み ${doneCount}件を消去しました`, true);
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
        saveMemos();
        renderMemos();
      }
    }
    editingMemoId = null;
    elEditDialog.close();
  });

  elToastUndoBtn.addEventListener('click', () => {
    if (!undoBackup) return;
    memos = undoBackup;
    undoBackup = null;
    saveMemos();
    renderMemos();
    hideToast();
  });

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

    // 「すべて」チップ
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

    // メモ側にだけ残っている削除済みカテゴリも選択肢に出せるよう統合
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
    // 全体を表示順で整列させておく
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

      const time = document.createElement('span');
      time.className = 'memo-time';
      time.textContent = formatTime(memo.createdAt);

      meta.append(catBadge, prioBadge, time);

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
      // 移動先の隣り合うカードの優先順位に合わせて整合性を保つ
      const prevMemo = draggedIndex > 0 ? memos.find((m) => m.id === domIds[draggedIndex - 1]) : null;
      const nextMemo = draggedIndex < domIds.length - 1 ? memos.find((m) => m.id === domIds[draggedIndex + 1]) : null;

      if (prevMemo && prevMemo.done === draggedMemo.done) {
        draggedMemo.priority = prevMemo.priority;
      } else if (nextMemo && nextMemo.done === draggedMemo.done) {
        draggedMemo.priority = nextMemo.priority;
      }
    }

    // 表示されているカードの相対順序を全体のorderに反映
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
    undoBackup = JSON.parse(JSON.stringify(memos));
    memos = memos.filter((m) => m.id !== id);
    saveMemos();
    renderCategoryControls();
    renderMemos();
    showToast('タスクを消去しました', true);
  }

  function openEdit(memo) {
    editingMemoId = memo.id;
    editingPriority = memo.priority || 'medium';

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

    elEditTextarea.value = memo.text;
    elEditDialog.showModal();
    requestAnimationFrame(() => {
      elEditTextarea.focus();
      const len = elEditTextarea.value.length;
      elEditTextarea.setSelectionRange(len, len);
    });
  }

  // --- ユーティリティ ---

  function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }

  function formatTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const isToday =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isToday) return `${hh}:${mm}`;
    return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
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
