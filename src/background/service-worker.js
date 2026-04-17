// src/background/service-worker.js
// Background service worker — handles all GitHub API bulk operations
// Uses grmCrypto for encrypted PAT decryption

// Import crypto utility (path relative to extension root)
importScripts('../utils/crypto.js');

const BASE = 'https://api.github.com';

function githubHeaders(pat) {
  return {
    'Authorization': `Bearer ${pat}`,
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

function parseRepo(fullName) {
  const idx = fullName.indexOf('/');
  return { owner: fullName.slice(0, idx), repo: fullName.slice(idx + 1) };
}

async function apiCall(pat, method, path, body, tabId) {
  const opts = { method, headers: githubHeaders(pat) };
  if (body) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const res = await fetch(`${BASE}${path}`, opts);

  const scopeHeader = res.headers.get('X-OAuth-Scopes');
  if (scopeHeader !== null) {
    const scopes = scopeHeader ? scopeHeader.split(', ').filter(Boolean) : [];
    chrome.storage.local.set({ lastKnownScopes: scopes });
  }

  const remaining = parseInt(res.headers.get('X-RateLimit-Remaining') || '5000');
  const resetAt = parseInt(res.headers.get('X-RateLimit-Reset') || '0');
  if (remaining < 10 && resetAt) {
    const waitMs = Math.max(0, (resetAt * 1000) - Date.now()) + 1000;
    if (tabId) {
      chrome.tabs.sendMessage(tabId, {
        type: 'PROGRESS_MSG',
        message: `Rate limit low — waiting ${Math.ceil(waitMs / 1000)}s for reset…`
      }).catch(() => {});
    }
    await sleep(waitMs);
  }

  return res;
}

async function getTopics(pat, owner, repo) {
  try {
    const res = await fetch(`${BASE}/repos/${owner}/${repo}/topics`, { headers: githubHeaders(pat) });
    if (!res.ok) return [];
    const data = await res.json();
    return data.names || [];
  } catch (_) { return []; }
}

async function runBulkAction(action, repos, params, pat, tabId) {
  const results = { success: [], failed: [] };

  for (let i = 0; i < repos.length; i++) {
    const fullName = repos[i];
    const { owner, repo } = parseRepo(fullName);

    if (tabId) {
      chrome.tabs.sendMessage(tabId, {
        type: 'PROGRESS', done: i, total: repos.length, current: fullName, action
      }).catch(() => {});
    }

    if (i > 0) await sleep(300);

    try {
      let res;
switch (action) {
  case 'archive':
    res = await apiCall(pat, 'PATCH', `/repos/${owner}/${repo}`, { archived: true }, tabId);
    break;
  case 'unarchive':
    res = await apiCall(pat, 'PATCH', `/repos/${owner}/${repo}`, { archived: false }, tabId);
    break;
  case 'delete':
    res = await apiCall(pat, 'DELETE', `/repos/${owner}/${repo}`, null, tabId);
    break;
        case 'makePrivate':
          res = await apiCall(pat, 'PATCH', `/repos/${owner}/${repo}`, { private: true }, tabId);
          break;
        case 'makePublic':
          res = await apiCall(pat, 'PATCH', `/repos/${owner}/${repo}`, { private: false }, tabId);
          break;
        case 'addTopics': {
          const current = await getTopics(pat, owner, repo);
          const merged = [...new Set([...current, ...(params.topics || [])])];
          res = await apiCall(pat, 'PUT', `/repos/${owner}/${repo}/topics`, { names: merged }, tabId);
          break;
        }
        case 'removeTopics': {
          const current = await getTopics(pat, owner, repo);
          const filtered = current.filter(t => !(params.topics || []).includes(t));
          res = await apiCall(pat, 'PUT', `/repos/${owner}/${repo}/topics`, { names: filtered }, tabId);
          break;
        }
        case 'replaceTopics':
          res = await apiCall(pat, 'PUT', `/repos/${owner}/${repo}/topics`, { names: params.topics || [] }, tabId);
          break;
        case 'star':
          res = await apiCall(pat, 'PUT', `/user/starred/${owner}/${repo}`, null, tabId);
          break;
        case 'unstar':
          res = await apiCall(pat, 'DELETE', `/user/starred/${owner}/${repo}`, null, tabId);
          break;
        default:
          results.failed.push({ repo: fullName, error: `Unknown action: ${action}` });
          continue;
      }

      const ok = (action === 'star' || action === 'unstar') ? res.status === 204 : res.ok;
      if (ok) results.success.push(fullName);
      else results.failed.push({ repo: fullName, status: res.status });

    } catch (err) {
      results.failed.push({ repo: fullName, error: err.message });
    }
  }

  if (tabId) {
    chrome.tabs.sendMessage(tabId, {
      type: 'BULK_COMPLETE', action,
      success: results.success, failed: results.failed, total: repos.length
    }).catch(() => {});
  }

  return results;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type !== 'BULK_ACTION') return;

  const tabId = sender.tab && sender.tab.id;

  // Decrypt the PAT before using it for API calls
  grmCrypto.getDecryptedPAT().then(pat => {
    if (!pat) {
      if (tabId) {
        chrome.tabs.sendMessage(tabId, {
          type: 'BULK_ERROR',
          message: 'No GitHub token configured. Click the extension icon to add your PAT.'
        }).catch(() => {});
      }
      sendResponse({ ok: false, error: 'No PAT configured' });
      return;
    }
    runBulkAction(message.action, message.repos || [], message.params || {}, pat, tabId)
      .then(results => sendResponse({ ok: true, results }))
      .catch(err => sendResponse({ ok: false, error: err.message }));
  }).catch(err => {
    if (tabId) {
      chrome.tabs.sendMessage(tabId, {
        type: 'BULK_ERROR',
        message: 'Failed to decrypt token. Try re-saving your PAT in the extension popup.'
      }).catch(() => {});
    }
    sendResponse({ ok: false, error: 'Decryption failed' });
  });

  return true;
});
