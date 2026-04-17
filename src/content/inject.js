// src/content/inject.js
// Content script: MutationObserver + checkbox injection + toolbar + filter bar
// All logic is inlined in a single IIFE for Chrome MV3 content script compatibility.

(function () {
  'use strict';

  // ── Helpers ──────────────────────────────────────────────────────────────

  function isRepoListPage() {
    return location.search.includes('tab=repositories') ||
      /github\.com\/orgs\/[^/]+\/repositories/.test(location.href) ||
      /github\.com\/[^/]+\/repositories/.test(location.href);
  }

function getSelectedRepos() {
  return Array.from(document.querySelectorAll('.grm-checkbox:checked'))
    .map(cb => cb.dataset.repo).filter(Boolean);
}

function getSelectedArchivedRepos() {
  const checkedBoxes = Array.from(document.querySelectorAll('.grm-checkbox:checked'));
  console.log('getSelectedArchivedRepos: total checked:', checkedBoxes.length);
  const archived = checkedBoxes.filter(cb => {
    const row = cb.closest('li');
    const isArch = row ? isArchived(row) : false;
    console.log('Checkbox check:', { repo: cb.dataset.repo, isArchived: isArch });
    return isArch;
  }).map(cb => cb.dataset.repo).filter(Boolean);
  console.log('getSelectedArchivedRepos: archived count:', archived.length, 'repos:', archived);
  return archived;
}

  // ── Toast ─────────────────────────────────────────────────────────────────

  let toastEl = null;
  let hideTimer = null;

  function ensureToast() {
    if (toastEl && document.body.contains(toastEl)) return toastEl;
    toastEl = document.createElement('div');
    toastEl.id = 'grm-toast';
    document.body.appendChild(toastEl);
    return toastEl;
  }

  function showToast(message, type = 'info', duration = 3000) {
    const el = ensureToast();
    el.textContent = message;
    el.className = `grm-toast-visible grm-toast-${type}`;
    clearTimeout(hideTimer);
    if (duration > 0) hideTimer = setTimeout(() => { el.className = ''; }, duration);
  }

  function updateToast(message) {
    const el = ensureToast();
    el.textContent = message;
    el.className = 'grm-toast-visible grm-toast-info';
    clearTimeout(hideTimer);
  }

  // ── Clipboard ─────────────────────────────────────────────────────────────

  function buildCloneCommands(repos, style) {
    return repos.map(repo =>
      style === 'ssh'
        ? `git clone git@github.com:${repo}.git`
        : `git clone https://github.com/${repo}.git`
    ).join('\n');
  }

  async function copyToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
      document.body.appendChild(ta);
      ta.focus(); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    }
  }

  // ── Modal ─────────────────────────────────────────────────────────────────

  function showConfirmModal({ title, message, repoList, inputPrompt, confirmText, confirmLabel, danger = true, onConfirm }) {
    const overlay = document.createElement('div');
    overlay.id = 'grm-modal-overlay';
    const modal = document.createElement('div');
    modal.id = 'grm-modal';

    const h3 = document.createElement('h3');
    h3.textContent = title;
    modal.appendChild(h3);

    const p = document.createElement('p');
    p.textContent = message;
    modal.appendChild(p);

    if (repoList && repoList.length) {
      const listDiv = document.createElement('div');
      listDiv.className = 'grm-repo-list';
      listDiv.textContent = repoList.join('\n');
      modal.appendChild(listDiv);
    }

    let inp = null;
    if (inputPrompt) {
      const ip = document.createElement('p');
      ip.textContent = inputPrompt;
      modal.appendChild(ip);
      inp = document.createElement('input');
      inp.type = 'text';
      inp.placeholder = confirmText;
      modal.appendChild(inp);
    }

    const actions = document.createElement('div');
    actions.className = 'grm-modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'grm-modal-cancel';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.onclick = () => overlay.remove();

    const confirmBtn = document.createElement('button');
    confirmBtn.className = danger
      ? 'grm-modal-confirm'
      : 'grm-modal-confirm grm-modal-confirm-safe';
    confirmBtn.textContent = confirmLabel;

    if (inputPrompt) {
      confirmBtn.disabled = true;
      inp.addEventListener('input', () => {
        confirmBtn.disabled = inp.value.trim() !== confirmText;
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !confirmBtn.disabled) { overlay.remove(); onConfirm(); }
      });
    }

    confirmBtn.onclick = () => { overlay.remove(); onConfirm(); };
    actions.appendChild(cancelBtn);
    actions.appendChild(confirmBtn);
    modal.appendChild(actions);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    overlay.addEventListener('click', e => { if (e.target === overlay) overlay.remove(); });
    if (inp) setTimeout(() => inp.focus(), 50);
  }

  // ── Topics panel ──────────────────────────────────────────────────────────

  function showTopicsPanel() {
    if (document.getElementById('grm-topics-panel')) return;
    const repos = getSelectedRepos();
    const panel = document.createElement('div');
    panel.id = 'grm-topics-panel';

    const h3 = document.createElement('h3');
    h3.textContent = 'Manage topics';
    panel.appendChild(h3);

    const infoP = document.createElement('p');
    infoP.style.cssText = 'font-size:12px;color:var(--grm-text-secondary, #57606a);margin:0 0 12px';
    infoP.textContent = `Apply to ${repos.length} selected repo${repos.length === 1 ? '' : 's'}`;
    panel.appendChild(infoP);

    const modeDiv = document.createElement('div');
    modeDiv.className = 'grm-topics-mode';
    let activeMode = 'addTopics';
    const modes = [
      { key: 'addTopics', label: 'Add topics' },
      { key: 'removeTopics', label: 'Remove topics' },
      { key: 'replaceTopics', label: 'Replace all' }
    ];
    const modeBtns = {};
    modes.forEach(m => {
      const btn = document.createElement('button');
      btn.textContent = m.label;
      btn.className = m.key === 'addTopics' ? 'grm-active' : '';
      btn.onclick = () => {
        activeMode = m.key;
        Object.keys(modeBtns).forEach(k => { modeBtns[k].className = k === m.key ? 'grm-active' : ''; });
      };
      modeBtns[m.key] = btn;
      modeDiv.appendChild(btn);
    });
    panel.appendChild(modeDiv);

    const inp = document.createElement('input');
    inp.id = 'grm-topics-input';
    inp.placeholder = 'javascript, react, typescript';
    panel.appendChild(inp);

    const hint = document.createElement('div');
    hint.className = 'grm-topics-hint';
    hint.textContent = 'Comma-separated topic names';
    panel.appendChild(hint);

    const applyBtn = document.createElement('button');
    applyBtn.id = 'grm-topics-apply';
    applyBtn.textContent = 'Apply';
    applyBtn.onclick = () => {
      const raw = inp.value.trim();
      if (!raw) { showToast('Enter at least one topic', 'warning'); return; }
      const topics = raw.split(',').map(t => t.trim().toLowerCase().replace(/\s+/g, '-')).filter(Boolean);
      showToast(`Updating topics on 0/${repos.length}…`, 'info', 0);
      chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: activeMode, repos, params: { topics } });
      panel.remove();
    };
    panel.appendChild(applyBtn);

    const closeBtn = document.createElement('button');
    closeBtn.id = 'grm-topics-close';
    closeBtn.textContent = 'Cancel';
    closeBtn.onclick = () => panel.remove();
    panel.appendChild(closeBtn);

    document.body.appendChild(panel);
  }

  // ── Checkbox injection ────────────────────────────────────────────────────

  function findRepoList() {
    // Try multiple selectors for GitHub's evolving HTML
    return document.querySelector('[data-tab-item="repositories"] ul') ||
           document.querySelector('ul[data-filterable-for]') ||
           document.querySelector('#user-repositories-list ul') ||
           document.querySelector('div[id*="repositories"] ul') ||
           document.querySelector('ul.list-style-none');
  }

  function findRepoListContainer() {
    return document.querySelector('#user-repositories-list') ||
           document.querySelector('[data-pjax-container]') ||
           document.querySelector('main') ||
           document.body;
  }

  function extractRepoName(li) {
    // Look for the main repo link
    const link = li.querySelector('a[data-hovercard-type="repository"]') ||
                 li.querySelector('h3 a') ||
                 li.querySelector('a[itemprop="name codeRepository"]') ||
                 li.querySelector('a[href*="/"][class*="Link"]');
    if (!link) return null;
    const href = link.getAttribute('href');
    if (!href) return null;
    // href is like /username/reponame
    const parts = href.replace(/^\//, '').split('/');
    if (parts.length >= 2) return `${parts[0]}/${parts[1]}`;
    return null;
  }

  function injectCheckboxes() {
    if (!isRepoListPage()) return;

    const list = findRepoList();
    if (!list) return;

    const items = list.querySelectorAll('li');
    let injectedAny = false;

    items.forEach(li => {
      if (li.dataset.grmInjected) return;
      const repoName = extractRepoName(li);
      if (!repoName) return;

      li.dataset.grmInjected = 'true';

      const wrap = document.createElement('span');
      wrap.className = 'grm-checkbox-wrap';

      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'grm-checkbox';
      cb.dataset.repo = repoName;
      cb.setAttribute('aria-label', `Select ${repoName}`);
      cb.addEventListener('change', () => {
        updateSelectAll();
        updateToolbar();
      });

      wrap.appendChild(cb);

      // Inject at start of li
      const firstChild = li.firstChild;
      if (firstChild) {
        li.insertBefore(wrap, firstChild);
      } else {
        li.appendChild(wrap);
      }

      injectedAny = true;
    });

    if (injectedAny || items.length > 0) {
      injectSelectAll(list);
      injectToolbarAndFilters();
    }
  }

  function injectSelectAll(list) {
    if (document.getElementById('grm-select-all-wrap')) return;

    // Find or create a header area
    const header = list.previousElementSibling || list.parentElement;
    if (!header) return;

    const wrap = document.createElement('div');
    wrap.id = 'grm-select-all-wrap';
    wrap.className = 'grm-select-all-wrap';
    wrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:6px 0;font-size:12px;color:var(--grm-text-secondary, #57606a)';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = 'grm-select-all';
    cb.className = 'grm-checkbox';
    cb.setAttribute('aria-label', 'Select all repositories');
    cb.addEventListener('change', () => {
      const checked = cb.checked;
      document.querySelectorAll('.grm-checkbox:not(#grm-select-all)').forEach(c => {
        if (c.closest('li') && c.closest('li').style.display !== 'none') {
          c.checked = checked;
        }
      });
      updateToolbar();
    });

    const lbl = document.createElement('label');
    lbl.htmlFor = 'grm-select-all';
    lbl.textContent = 'Select all';
    lbl.style.cursor = 'pointer';

    wrap.appendChild(cb);
    wrap.appendChild(lbl);
    list.parentElement.insertBefore(wrap, list);
  }

  function updateSelectAll() {
    const sa = document.getElementById('grm-select-all');
    if (!sa) return;
    const all = document.querySelectorAll('.grm-checkbox:not(#grm-select-all)');
    const checked = document.querySelectorAll('.grm-checkbox:not(#grm-select-all):checked');
    if (checked.length === 0) { sa.checked = false; sa.indeterminate = false; }
    else if (checked.length === all.length) { sa.checked = true; sa.indeterminate = false; }
    else { sa.checked = false; sa.indeterminate = true; }
  }

  function injectToolbarAndFilters() {
    const container = findRepoListContainer();
    if (!container) return;

    // Render toolbar (prepends to container)
    if (!document.getElementById('grm-toolbar')) {
      renderToolbar(container);
    }

    // Render filter bar (prepends after toolbar)
    if (!document.getElementById('grm-filter-bar')) {
      chrome.storage.local.get(['staleThresholdDays'], ({ staleThresholdDays }) => {
        renderFilterBar(container, staleThresholdDays || 365);
      });
    }
  }

  // ── Toolbar ───────────────────────────────────────────────────────────────

function updateToolbar() {
  const toolbar = document.getElementById('grm-toolbar');
  if (!toolbar) return;
  const count = getSelectedRepos().length;
  const archivedCount = getSelectedArchivedRepos().length;
  if (count === 0) {
    toolbar.classList.remove('grm-visible');
  } else {
    toolbar.classList.add('grm-visible');
    const countEl = toolbar.querySelector('#grm-count');
    if (countEl) countEl.textContent = `${count} repo${count === 1 ? '' : 's'} selected`;
    updateUnarchiveButton(toolbar, archivedCount);
  }
}

function updateUnarchiveButton(toolbar, archivedCount) {
  const btn = toolbar.querySelector('button[data-archived-btn="true"]');
  if (btn) {
    btn.style.display = '';
    console.log('Unarchive button found, archivedCount:', archivedCount, 'display: visible');
  } else {
    console.log('Unarchive button not found in toolbar');
  }
}

  function renderToolbar(container) {
    if (document.getElementById('grm-toolbar')) return;

    const toolbar = document.createElement('div');
    toolbar.id = 'grm-toolbar';

    const countEl = document.createElement('span');
    countEl.id = 'grm-count';
    countEl.textContent = '0 repos selected';
    toolbar.appendChild(countEl);

    const actionsEl = document.createElement('div');
    actionsEl.id = 'grm-actions';

    function makeBtn(text, cls, title, onClick) {
      const btn = document.createElement('button');
      btn.className = `grm-btn ${cls}`;
      btn.textContent = text;
      if (title) btn.title = title;
      btn.onclick = onClick;
      return btn;
    }

    actionsEl.appendChild(makeBtn('Copy clone commands', 'grm-btn-default', 'Copy git clone commands', async () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      const prefs = await new Promise(r => chrome.storage.local.get(['cloneStyle'], r));
      const style = prefs.cloneStyle || 'https';
      const cmds = buildCloneCommands(repos, style);
      const ok = await copyToClipboard(cmds);
      showToast(ok ? `Copied ${repos.length} clone command${repos.length === 1 ? '' : 's'} (${style.toUpperCase()})` : 'Failed to copy', ok ? 'success' : 'error');
    }));

actionsEl.appendChild(makeBtn('Archive selected', 'grm-btn-warning', 'Archive repos (reversible)', () => {
  const repos = getSelectedRepos();
  if (!repos.length) return;
  showConfirmModal({
    title: 'Archive repositories',
    message: `Archive ${repos.length} repo${repos.length === 1 ? '' : 's'}? This is reversible.`,
    repoList: repos,
    confirmLabel: `Archive ${repos.length} repo${repos.length === 1 ? '' : 's'}`,
    danger: false,
    onConfirm: () => {
      showToast(`Archiving 0/${repos.length}…`, 'info', 0);
      chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'archive', repos });
    }
  });
}));

const unarchiveBtn = makeBtn('Unarchive selected', 'grm-btn-warning', 'Unarchive repos', () => {
  const repos = getSelectedArchivedRepos();
  if (!repos.length) {
    showToast('No archived repos selected', 'warning');
    return;
  }
  showConfirmModal({
    title: 'Unarchive repositories',
    message: `Unarchive ${repos.length} repo${repos.length === 1 ? '' : 's'}? This will make them active again.`,
    repoList: repos,
    confirmLabel: `Unarchive ${repos.length} repo${repos.length === 1 ? '' : 's'}`,
    danger: false,
    onConfirm: () => {
      showToast(`Unarchiving 0/${repos.length}…`, 'info', 0);
      chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'unarchive', repos });
    }
  });
});
unarchiveBtn.dataset.archivedBtn = 'true';
actionsEl.appendChild(unarchiveBtn);

    actionsEl.appendChild(makeBtn('Delete selected', 'grm-btn-danger', 'Permanently delete repos', () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      const confirmText = `delete ${repos.length} repo${repos.length === 1 ? '' : 's'}`;
      showConfirmModal({
        title: 'Delete repositories',
        message: `Permanently delete ${repos.length} repo${repos.length === 1 ? '' : 's'}. This CANNOT be undone.`,
        repoList: repos,
        inputPrompt: `Type "${confirmText}" to confirm:`,
        confirmText,
        confirmLabel: `Delete ${repos.length} repo${repos.length === 1 ? '' : 's'}`,
        danger: true,
        onConfirm: () => {
          showToast(`Deleting 0/${repos.length}…`, 'info', 0);
          chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'delete', repos });
        }
      });
    }));

    actionsEl.appendChild(makeBtn('Make private', 'grm-btn-default', 'Make selected repos private', () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      showConfirmModal({
        title: 'Change visibility to private',
        message: `Make ${repos.length} repo${repos.length === 1 ? '' : 's'} private?`,
        repoList: repos,
        confirmLabel: 'Make private',
        danger: false,
        onConfirm: () => {
          showToast(`Making private 0/${repos.length}…`, 'info', 0);
          chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'makePrivate', repos });
        }
      });
    }));

    actionsEl.appendChild(makeBtn('Make public', 'grm-btn-default', 'Make selected repos public', () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      showConfirmModal({
        title: 'Change visibility to public',
        message: `Make ${repos.length} repo${repos.length === 1 ? '' : 's'} public? Code will be publicly visible.`,
        repoList: repos,
        confirmLabel: 'Make public',
        danger: true,
        onConfirm: () => {
          showToast(`Making public 0/${repos.length}…`, 'info', 0);
          chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'makePublic', repos });
        }
      });
    }));

    actionsEl.appendChild(makeBtn('Manage topics', 'grm-btn-default', 'Add/remove topics', () => showTopicsPanel()));

    actionsEl.appendChild(makeBtn('Star all', 'grm-btn-default', 'Star selected repos', () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      showToast(`Starring 0/${repos.length}…`, 'info', 0);
      chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'star', repos });
    }));

    actionsEl.appendChild(makeBtn('Unstar all', 'grm-btn-default', 'Unstar selected repos', () => {
      const repos = getSelectedRepos();
      if (!repos.length) return;
      showToast(`Unstarring 0/${repos.length}…`, 'info', 0);
      chrome.runtime.sendMessage({ type: 'BULK_ACTION', action: 'unstar', repos });
    }));

    toolbar.appendChild(actionsEl);

    const deselectBtn = document.createElement('button');
    deselectBtn.id = 'grm-deselect';
    deselectBtn.textContent = '✕ Deselect all';
    deselectBtn.onclick = () => {
      document.querySelectorAll('.grm-checkbox').forEach(cb => { cb.checked = false; });
      const sa = document.getElementById('grm-select-all');
      if (sa) { sa.checked = false; sa.indeterminate = false; }
      updateToolbar();
    };
    toolbar.appendChild(deselectBtn);

    container.insertBefore(toolbar, container.firstChild);
  }

  // ── Filter bar ────────────────────────────────────────────────────────────

  let activeFilters = new Set();
  let activeLanguage = '';

  function getRepoRows() {
    return Array.from(document.querySelectorAll('li')).filter(li => li.querySelector('.grm-checkbox'));
  }

  function getRowLanguage(row) {
    const el = row.querySelector('[itemprop="programmingLanguage"]') ||
               row.querySelector('span[class*="language-color"] + span') ||
               row.querySelector('span[class*="language"]');
    return el ? el.textContent.trim() : '';
  }

  function isForked(row) {
    return row.textContent.includes('Forked from') || row.textContent.includes('forked from');
  }

function isArchived(row) {
  const allText = row.textContent || '';
  
  const archiveBadges = row.querySelectorAll('.Label');
  let hasArchiveBadge = false;
  archiveBadges.forEach(badge => {
    const badgeText = badge.textContent.toLowerCase().trim();
    if (badgeText.includes('archive') || badgeText.includes('archived')) {
      hasArchiveBadge = true;
    }
  });
  
  const hasArchiveIcon = row.querySelector('svg[aria-label="Archive"]') !== null;
  
  const allSpans = Array.from(row.querySelectorAll('span')).map(s => s.textContent.toLowerCase().trim());
  const hasArchiveInSpan = allSpans.some(s => s.includes('archive') || s.includes('archived'));
  
  const hasArchivedText = allText.toLowerCase().includes('archive');
  
  console.log('isArchived check:', { 
    repo: row.querySelector('a')?.href, 
    hasArchiveBadge, 
    hasArchiveIcon,
    hasArchiveInSpan,
    hasArchivedText,
    allBadges: allSpans.filter(s => s.includes('archive') || s.includes('public')),
  });
  
  return hasArchiveBadge || hasArchiveIcon || hasArchiveInSpan || hasArchivedText;
}

  function isStale(row, days) {
    const timeEl = row.querySelector('relative-time, time[datetime]');
    if (!timeEl) return false;
    const dt = timeEl.getAttribute('datetime');
    if (!dt) return false;
    return (Date.now() - new Date(dt).getTime()) / 86400000 > days;
  }

  function updateFilterBadge() {
    const badge = document.getElementById('grm-filter-badge');
    if (!badge) return;
    const count = activeFilters.size + (activeLanguage ? 1 : 0);
    badge.textContent = count;
    badge.style.display = count > 0 ? '' : 'none';
  }

  function applyFilters(thresholdDays) {
    getRepoRows().forEach(row => {
      let visible = true;
      if (activeFilters.has('forked') && !isForked(row)) visible = false;
      if (activeFilters.has('archived') && !isArchived(row)) visible = false;
      if (activeFilters.has('stale') && !isStale(row, thresholdDays)) visible = false;
      if (activeLanguage && getRowLanguage(row) !== activeLanguage) visible = false;
      row.style.display = visible ? '' : 'none';
    });
    const sfBtn = document.getElementById('grm-select-all-filtered');
    if (sfBtn) {
      const vis = getRepoRows().filter(r => r.style.display !== 'none').length;
      sfBtn.textContent = `Select all filtered (${vis})`;
    }
    updateFilterBadge();
  }

  function renderFilterBar(container, thresholdDays) {
    if (document.getElementById('grm-filter-bar')) return;

    const bar = document.createElement('div');
    bar.id = 'grm-filter-bar';

    const lbl = document.createElement('span');
    lbl.className = 'grm-filter-label';
    lbl.textContent = 'Filter:';
    const badge = document.createElement('span');
    badge.id = 'grm-filter-badge';
    badge.style.display = 'none';
    badge.textContent = '0';
    lbl.appendChild(badge);
    bar.appendChild(lbl);

    [
      { key: 'forked', label: 'Forked' },
      { key: 'archived', label: 'Archived' },
      { key: 'stale', label: `Stale (${thresholdDays}d+)` }
    ].forEach(({ key, label }) => {
      const pill = document.createElement('button');
      pill.className = 'grm-filter-pill';
      pill.textContent = label;
      pill.onclick = () => {
        activeFilters.has(key) ? activeFilters.delete(key) : activeFilters.add(key);
        pill.classList.toggle('grm-active');
        applyFilters(thresholdDays);
      };
      bar.appendChild(pill);
    });

    const div1 = document.createElement('div');
    div1.className = 'grm-filter-divider';
    bar.appendChild(div1);

    const langs = new Set();
    getRepoRows().forEach(r => { const l = getRowLanguage(r); if (l) langs.add(l); });

    const sel = document.createElement('select');
    sel.className = 'grm-filter-select';
    const defOpt = document.createElement('option');
    defOpt.value = ''; defOpt.textContent = 'All languages';
    sel.appendChild(defOpt);
    [...langs].sort().forEach(lang => {
      const opt = document.createElement('option');
      opt.value = lang; opt.textContent = lang;
      sel.appendChild(opt);
    });
    sel.onchange = () => { activeLanguage = sel.value; applyFilters(thresholdDays); };
    bar.appendChild(sel);

    const div2 = document.createElement('div');
    div2.className = 'grm-filter-divider';
    bar.appendChild(div2);

    const sfBtn = document.createElement('button');
    sfBtn.id = 'grm-select-all-filtered';
    sfBtn.className = 'grm-filter-pill';
    sfBtn.textContent = `Select all filtered (${getRepoRows().length})`;
    sfBtn.onclick = () => {
      getRepoRows().filter(r => r.style.display !== 'none').forEach(r => {
        const cb = r.querySelector('.grm-checkbox');
        if (cb) cb.checked = true;
      });
      updateToolbar();
    };
    bar.appendChild(sfBtn);

    const clearBtn = document.createElement('button');
    clearBtn.className = 'grm-filter-pill';
    clearBtn.textContent = 'Clear filters';
    clearBtn.onclick = () => {
      activeFilters.clear();
      activeLanguage = '';
      sel.value = '';
      bar.querySelectorAll('.grm-filter-pill.grm-active').forEach(p => p.classList.remove('grm-active'));
      getRepoRows().forEach(r => r.style.display = '');
      sfBtn.textContent = `Select all filtered (${getRepoRows().length})`;
      updateFilterBadge();
    };
    bar.appendChild(clearBtn);

    container.insertBefore(bar, container.firstChild);
  }

  // ── Message listener ──────────────────────────────────────────────────────

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'RESET_UI') {
      document.querySelectorAll('.grm-checkbox').forEach(cb => { cb.checked = false; });
      const toolbar = document.getElementById('grm-toolbar');
      if (toolbar) toolbar.classList.remove('grm-visible');
    }

if (msg.type === 'PROGRESS') {
  const labels = {
    archive: 'Archiving', unarchive: 'Unarchiving', delete: 'Deleting',
    makePrivate: 'Making private', makePublic: 'Making public',
    addTopics: 'Adding topics to', removeTopics: 'Removing topics from',
    replaceTopics: 'Replacing topics on', star: 'Starring', unstar: 'Unstarring'
  };
  updateToast(`${labels[msg.action] || 'Processing'} ${msg.done + 1}/${msg.total}: ${msg.current}…`);
}

    if (msg.type === 'PROGRESS_MSG') {
      updateToast(msg.message);
    }

if (msg.type === 'BULK_COMPLETE') {
  const { action, success, failed } = msg;
  const past = {
    archive: 'archived', unarchive: 'unarchived', delete: 'deleted',
    makePrivate: 'made private', makePublic: 'made public',
    addTopics: 'topics updated', removeTopics: 'topics updated',
    replaceTopics: 'topics replaced', star: 'starred', unstar: 'unstarred'
  };
  const label = past[action] || 'processed';
  if (failed.length === 0) {
    showToast(`✓ ${success.length} repo${success.length === 1 ? '' : 's'} ${label}`, 'success');
    setTimeout(() => location.reload(), 1800);
  } else {
    const failNames = failed.map(f => f.repo || f).slice(0, 3).join(', ');
    const more = failed.length > 3 ? ` +${failed.length - 3} more` : '';
    showToast(`${success.length} ${label}, ${failed.length} failed: ${failNames}${more}`, 'error', 7000);
    if (success.length > 0) setTimeout(() => location.reload(), 4000);
  }
}

    if (msg.type === 'BULK_ERROR') {
      showToast(msg.message, 'error');
    }
  });

  // ── MutationObserver + init ───────────────────────────────────────────────

  let injectDebounce = null;

  const observer = new MutationObserver(() => {
    if (!isRepoListPage()) return;
    clearTimeout(injectDebounce);
    injectDebounce = setTimeout(injectCheckboxes, 300);
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // Run immediately
  if (isRepoListPage()) {
    // Small delay to let GitHub's React render finish
    setTimeout(injectCheckboxes, 500);
  }

})();
