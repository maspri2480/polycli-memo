(() => {
  const STORAGE_KEYS = {
    memos: 'polycli_memos_v1',
    depts: 'polycli_depts_v1',
    lastDept: 'polycli_last_dept_v1',
    deptCleaned: 'polycli_dept_cleaned_v1',
  };

  const PURPOSES = [
    { id: 'lookup', label: '調べる' },
    { id: 'pearl', label: '学び' },
    { id: 'task', label: 'タスク' },
    { id: 'question', label: '質問' },
  ];

  const DEFAULT_DEPTS = ['共通'];
  const REMOVED_INITIAL_DEPTS = ['内科', '外科', '小児科', '産婦人科', '精神科', '救急'];

  // 状態
  let memos = loadJSON(STORAGE_KEYS.memos, []);
  let depts = loadJSON(STORAGE_KEYS.depts, DEFAULT_DEPTS);

  if (!localStorage.getItem(STORAGE_KEYS.deptCleaned)) {
    depts = depts.filter((d) => !REMOVED_INITIAL_DEPTS.includes(d));
    if (depts.length === 0) depts = ['共通'];
    saveJSON(STORAGE_KEYS.depts, depts);
    localStorage.setItem(STORAGE_KEYS.deptCleaned, '1');
  }

  let selectedInputDept = localStorage.getItem(STORAGE_KEYS.lastDept) || depts[0];
  if (!depts.includes(selectedInputDept)) selectedInputDept = depts[0];

  let selectedInputPurpose = PURPOSES[0].id;
  let filterDept = 'ALL';
  let filterPurpose = 'ALL';
  let editingMemoId = null;
  let editingPurpose = PURPOSES[0].id;

  // Undo用バックアップ
  let undoBackup = null;
  let toastTimer = null;

  // DOM要素
  const elCount = document.getElementById('memo-count');
  const elClearDoneBtn = document.getElementById('clear-done-btn');
  const elFilterDept = document.getElementById('filter-dept');
  const elFilterPurpose = document.getElementById('filter-purpose');
  const elMemoList = document.getElementById('memo-list');
  const elEmptyState = document.getElementById('empty-state');

  const elInputDept = document.getElementById('input-dept');
  const elAddDeptBtn = document.getElementById('add-dept-btn');
  const elInputPurpose = document.getElementById('input-purpose');
  const elMemoForm = document.getElementById('memo-form');
  const elMemoInput = document.getElementById('memo-input');
  const elSubmitBtn = document.getElementById('submit-btn');

  const elEditDialog = document.getElementById('edit-dialog');
  const elEditForm = document.getElementById('edit-form');
  const elEditDept = document.getElementById('edit-dept');
  const elEditPurpose = document.getElementById('edit-purpose');
  const elEditTextarea = document.getElementById('edit-textarea');
  const elEditCancelBtn = document.getElementById('edit-cancel-btn');

  const elToast = document.getElementById('toast');
  const elToastMsg = document.getElementById('toast-message');
  const elToastUndoBtn = document.getElementById('toast-undo-btn');

  // 初期化
  renderDeptSelects();
  renderFilterPurposeChips();
  renderInputPurposeChips();
  renderMemos();
  registerServiceWorker();

  // --- イベントリスナー ---

  elFilterDept.addEventListener('change', (e) => {
    filterDept = e.target.value;
    renderMemos();
  });

  elInputDept.addEventListener('change', (e) => {
    selectedInputDept = e.target.value;
    localStorage.setItem(STORAGE_KEYS.lastDept, selectedInputDept);
  });

  elAddDeptBtn.addEventListener('click', () => {
    const name = prompt('追加する診療科名を入力（例：循環器、整形外科）');
    if (!name) return;
    const trimmed = name.trim();
    if (!trimmed) return;
    if (!depts.includes(trimmed)) {
      depts.push(trimmed);
      saveJSON(STORAGE_KEYS.depts, depts);
    }
    selectedInputDept = trimmed;
    localStorage.setItem(STORAGE_KEYS.lastDept, selectedInputDept);
    renderDeptSelects();
  });

  elMemoInput.addEventListener('input', () => {
    autoResize(elMemoInput);
    elSubmitBtn.disabled = elMemoInput.value.trim().length === 0;
  });

  elMemoForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = elMemoInput.value.trim();
    if (!text) return;

    const newMemo = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      text,
      dept: selectedInputDept,
      purpose: selectedInputPurpose,
      done: false,
      createdAt: Date.now(),
    };

    memos.unshift(newMemo);
    saveMemos();

    elMemoInput.value = '';
    elMemoInput.style.height = 'auto';
    elSubmitBtn.disabled = true;

    if (filterDept !== 'ALL' && filterDept !== newMemo.dept) {
      filterDept = 'ALL';
      elFilterDept.value = 'ALL';
    }
    if (filterPurpose !== 'ALL' && filterPurpose !== newMemo.purpose) {
      filterPurpose = 'ALL';
      renderFilterPurposeChips();
    }

    renderMemos();
  });

  elClearDoneBtn.addEventListener('click', () => {
    const doneCount = memos.filter((m) => m.done).length;
    if (doneCount === 0) return;

    undoBackup = [...memos];
    memos = memos.filter((m) => !m.done);
    saveMemos();
    renderMemos();
    showToast(`確認済み ${doneCount}件を消去しました`, true);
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
        target.dept = elEditDept.value;
        target.purpose = editingPurpose;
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

  function renderDeptSelects() {
    elFilterDept.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = 'ALL';
    allOpt.textContent = '全診療科';
    elFilterDept.appendChild(allOpt);

    depts.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      elFilterDept.appendChild(opt);
    });
    elFilterDept.value = filterDept;

    elInputDept.innerHTML = '';
    depts.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      elInputDept.appendChild(opt);
    });
    elInputDept.value = selectedInputDept;
  }

  function renderFilterPurposeChips() {
    elFilterPurpose.innerHTML = '';
    const items = [{ id: 'ALL', label: 'すべて' }, ...PURPOSES];
    items.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (filterPurpose === p.id ? ' active' : '');
      btn.textContent = p.label;
      if (p.id !== 'ALL') btn.dataset.purpose = p.id;
      btn.addEventListener('click', () => {
        filterPurpose = p.id;
        renderFilterPurposeChips();
        renderMemos();
      });
      elFilterPurpose.appendChild(btn);
    });
  }

  function renderInputPurposeChips() {
    elInputPurpose.innerHTML = '';
    PURPOSES.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (selectedInputPurpose === p.id ? ' active' : '');
      btn.dataset.purpose = p.id;
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        selectedInputPurpose = p.id;
        renderInputPurposeChips();
      });
      elInputPurpose.appendChild(btn);
    });
  }

  function renderEditPurposeChips() {
    elEditPurpose.innerHTML = '';
    PURPOSES.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip' + (editingPurpose === p.id ? ' active' : '');
      btn.dataset.purpose = p.id;
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        editingPurpose = p.id;
        renderEditPurposeChips();
      });
      elEditPurpose.appendChild(btn);
    });
  }

  function renderMemos() {
    const filtered = memos.filter((m) => {
      const matchDept = filterDept === 'ALL' || m.dept === filterDept;
      const matchPurpose = filterPurpose === 'ALL' || m.purpose === filterPurpose;
      return matchDept && matchPurpose;
    });

    filtered.sort((a, b) => {
      if (a.done !== b.done) return a.done ? 1 : -1;
      return b.createdAt - a.createdAt;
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

      const checkBtn = document.createElement('button');
      checkBtn.type = 'button';
      checkBtn.className = 'check-btn';
      checkBtn.setAttribute('aria-label', memo.done ? '未確認に戻す' : '確認済みにする');
      checkBtn.textContent = memo.done ? '✓' : '';
      checkBtn.addEventListener('click', () => toggleDone(memo.id));

      const body = document.createElement('div');
      body.className = 'memo-body';
      body.addEventListener('click', () => openEdit(memo));

      const meta = document.createElement('div');
      meta.className = 'memo-meta';

      const deptBadge = document.createElement('span');
      deptBadge.className = 'badge dept';
      deptBadge.textContent = memo.dept;

      const purposeObj = PURPOSES.find((p) => p.id === memo.purpose) || PURPOSES[0];
      const purposeBadge = document.createElement('span');
      purposeBadge.className = `badge purpose-${purposeObj.id}`;
      purposeBadge.textContent = purposeObj.label;

      const time = document.createElement('span');
      time.className = 'memo-time';
      time.textContent = formatTime(memo.createdAt);

      meta.append(deptBadge, purposeBadge, time);

      const textP = document.createElement('p');
      textP.className = 'memo-text';
      textP.textContent = memo.text;

      body.append(meta, textP);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'delete-btn';
      delBtn.setAttribute('aria-label', '消去');
      delBtn.textContent = '×';
      delBtn.addEventListener('click', () => deleteMemo(memo.id));

      li.append(checkBtn, body, delBtn);
      elMemoList.appendChild(li);
    });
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
    undoBackup = [...memos];
    memos = memos.filter((m) => m.id !== id);
    saveMemos();
    renderMemos();
    showToast('メモを消去しました', true);
  }

  function openEdit(memo) {
    editingMemoId = memo.id;
    editingPurpose = memo.purpose;

    elEditDept.innerHTML = '';
    const deptOptions = depts.includes(memo.dept) ? depts : [memo.dept, ...depts];
    deptOptions.forEach((d) => {
      const opt = document.createElement('option');
      opt.value = d;
      opt.textContent = d;
      elEditDept.appendChild(opt);
    });
    elEditDept.value = memo.dept;

    renderEditPurposeChips();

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
