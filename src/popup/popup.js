// src/popup/popup.js
// Popup logic — PAT management, preferences
// Uses grmCrypto (loaded via crypto.js) for encrypted PAT storage

const BASE = 'https://api.github.com';

// DOM refs
const patInput = document.getElementById('pat-input');
const patToggle = document.getElementById('pat-toggle');
const saveBtn = document.getElementById('save-btn');
const clearBtn = document.getElementById('clear-btn');
const statusDot = document.getElementById('status-dot');
const statusUser = document.getElementById('status-user');
const statusMsg = document.getElementById('status-msg');
const scopeSection = document.getElementById('scope-section');
const scopeWarnings = document.getElementById('scope-warnings');
const rateSection = document.getElementById('rate-section');
const rateRemaining = document.getElementById('rate-remaining');
const rateLimit = document.getElementById('rate-limit');
const rateBar = document.getElementById('rate-bar');
const rateReset = document.getElementById('rate-reset');
const cloneHttps = document.getElementById('clone-https');
const cloneSsh = document.getElementById('clone-ssh');
const staleDays = document.getElementById('stale-days');

// ── Helpers ──────────────────────────────────────────────────────────────────

function setStatus(msg, type = '') {
  statusMsg.textContent = msg;
  statusMsg.className = type;
}

function setConnected(user) {
  statusDot.className = 'status-dot green';
  statusUser.textContent = `Connected as ${user}`;
  patInput.type = 'password';
  patInput.placeholder = '••••••••••••••••••••';
  patInput.value = '';
  saveBtn.textContent = 'Update';
  clearBtn.style.display = '';
}

function setDisconnected() {
  statusDot.className = 'status-dot gray';
  statusUser.textContent = 'Not connected';
  patInput.type = 'password';
  patInput.placeholder = 'ghp_xxxxxxxxxxxxxxxxxxxx';
  patInput.value = '';
  saveBtn.textContent = 'Save';
  clearBtn.style.display = 'none';
  scopeSection.style.display = 'none';
  rateSection.style.display = 'none';
}

function renderScopes(scopes) {
  scopeWarnings.innerHTML = '';
  const needed = [
    { scope: 'repo', label: 'repo — required for archive, visibility changes' },
    { scope: 'delete_repo', label: 'delete_repo — required for bulk delete' }
  ];

  needed.forEach(({ scope, label }) => {
    const has = scopes.includes(scope);
    const el = document.createElement('div');
    if (has) {
      el.className = 'scope-ok';
      el.textContent = `✓ ${label}`;
    } else {
      el.className = 'scope-warn';
      el.textContent = `⚠ Missing: ${label}`;
    }
    scopeWarnings.appendChild(el);
  });

  scopeSection.style.display = '';
}

function renderRateLimit(remaining, limit, resetEpoch) {
  rateRemaining.textContent = `${remaining.toLocaleString()} remaining`;
  rateLimit.textContent = `/ ${limit.toLocaleString()} requests/hr`;
  const pct = Math.max(0, Math.min(100, (remaining / limit) * 100));
  rateBar.style.width = `${pct}%`;
  rateBar.style.background = pct < 20 ? '#f85149' : pct < 50 ? '#d29922' : '#388bfd';
  rateSection.style.display = '';

  // Reset countdown
  if (resetEpoch && rateReset) {
    function updateResetText() {
      const now = Math.floor(Date.now() / 1000);
      const diff = resetEpoch - now;
      if (diff <= 0) {
        rateReset.textContent = 'Resets now';
        return;
      }
      const mins = Math.ceil(diff / 60);
      rateReset.textContent = `Resets in ${mins} min`;
    }
    updateResetText();
    // Update every 30s while popup is open
    setInterval(updateResetText, 30000);
  }
}

// ── Validate & save (encrypted) ──────────────────────────────────────────────

async function validateAndSave(pat) {
  setStatus('Validating token…');
  saveBtn.disabled = true;

  try {
    const res = await fetch(`${BASE}/user`, {
      headers: {
        'Authorization': `Bearer ${pat}`,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    if (res.status === 401) {
      setStatus('Invalid token — check your PAT and try again', 'error');
      statusDot.className = 'status-dot red';
      statusUser.textContent = 'Authentication failed';
      saveBtn.disabled = false;
      return;
    }

    if (!res.ok) {
      setStatus(`GitHub API error: ${res.status}`, 'error');
      saveBtn.disabled = false;
      return;
    }

    const data = await res.json();
    const scopeHeader = res.headers.get('X-OAuth-Scopes') || '';
    const scopes = scopeHeader ? scopeHeader.split(', ').filter(Boolean) : [];
      const rateLimitRemaining = parseInt(res.headers.get('X-RateLimit-Remaining') || '5000');
      const rateLimitMax = parseInt(res.headers.get('X-RateLimit-Limit') || '5000');
      const rateLimitReset = parseInt(res.headers.get('X-RateLimit-Reset') || '0');

    // Encrypt the PAT before storing
    setStatus('Encrypting token…');
    const encryptedPat = await grmCrypto.encryptPAT(pat);

    // Save encrypted PAT + metadata to storage
    chrome.storage.local.set({
      pat: encryptedPat,
      lastKnownUser: data.login,
      lastKnownScopes: scopes
    }, () => {
      setConnected(data.login);
      renderScopes(scopes);
      renderRateLimit(rateLimitRemaining, rateLimitMax, rateLimitReset);
      setStatus('Token saved & encrypted ✓', 'success');
      saveBtn.disabled = false;
    });

  } catch (err) {
    setStatus('Could not reach GitHub API — check your connection', 'error');
    saveBtn.disabled = false;
  }
}

// ── Load stored state ─────────────────────────────────────────────────────────

chrome.storage.local.get(
  ['pat', 'lastKnownUser', 'lastKnownScopes', 'cloneStyle', 'staleThresholdDays'],
  async ({ pat, lastKnownUser, lastKnownScopes, cloneStyle, staleThresholdDays }) => {
    if (pat && lastKnownUser) {
      // Auto-migrate legacy plaintext PATs to encrypted form
      if (grmCrypto.isLegacyPAT(pat)) {
        await grmCrypto.migratePAT(pat);
      }

      setConnected(lastKnownUser);
      if (lastKnownScopes && lastKnownScopes.length) renderScopes(lastKnownScopes);

      // Decrypt PAT to fetch fresh rate limit
      const decryptedPat = await grmCrypto.getDecryptedPAT();
      if (decryptedPat) {
        fetch(`${BASE}/rate_limit`, {
          headers: {
            'Authorization': `Bearer ${decryptedPat}`,
            'Accept': 'application/vnd.github+json',
            'X-GitHub-Api-Version': '2022-11-28'
          }
        }).then(r => {
          const resetEpoch = parseInt(r.headers.get('X-RateLimit-Reset') || '0');
          return r.json().then(data => ({ data, resetEpoch }));
        }).then(({ data, resetEpoch }) => {
          renderRateLimit(data.rate.remaining, data.rate.limit, resetEpoch);
        }).catch(() => {});
      }
    } else {
      setDisconnected();
    }

    // Clone style
    const style = cloneStyle || 'https';
    cloneHttps.classList.toggle('active', style === 'https');
    cloneSsh.classList.toggle('active', style === 'ssh');

    // Stale days
    staleDays.value = staleThresholdDays || 365;
  }
);

// ── Event listeners ───────────────────────────────────────────────────────────

saveBtn.addEventListener('click', () => {
  const val = patInput.value.trim();
  if (!val) { setStatus('Please enter a token', 'error'); return; }
  validateAndSave(val);
});

patInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveBtn.click();
});

patToggle.addEventListener('click', () => {
  const isHidden = patInput.type === 'password';
  patInput.type = isHidden ? 'text' : 'password';
  patToggle.textContent = isHidden ? '🔒' : '👁';
  patToggle.title = isHidden ? 'Hide token' : 'Show token';
});

clearBtn.addEventListener('click', () => {
  chrome.storage.local.set({ pat: null, lastKnownUser: null, lastKnownScopes: [] }, () => {
    setDisconnected();
    setStatus('Token cleared', 'success');

    // Tell any active GitHub tab to reset UI
    chrome.tabs.query({ url: 'https://github.com/*' }, (tabs) => {
      tabs.forEach(tab => {
        chrome.tabs.sendMessage(tab.id, { type: 'RESET_UI' }).catch(() => {});
      });
    });
  });
});

cloneHttps.addEventListener('click', () => {
  chrome.storage.local.set({ cloneStyle: 'https' });
  cloneHttps.classList.add('active');
  cloneSsh.classList.remove('active');
});

cloneSsh.addEventListener('click', () => {
  chrome.storage.local.set({ cloneStyle: 'ssh' });
  cloneSsh.classList.add('active');
  cloneHttps.classList.remove('active');
});

staleDays.addEventListener('change', () => {
  const val = parseInt(staleDays.value);
  if (val > 0) chrome.storage.local.set({ staleThresholdDays: val });
});
