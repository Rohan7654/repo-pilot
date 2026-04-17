// src/utils/crypto.js
// AES-GCM encryption for PAT storage — uses PBKDF2 key derivation
// from chrome.runtime.id so only this extension can decrypt the token.
// Works in both service worker and popup contexts (non-module script).

(function () {
  'use strict';

  // Fixed salt specific to this extension (ASCII: "GRM-PAT-ENCRYPT")
  const GRM_SALT = new Uint8Array([71, 82, 77, 45, 80, 65, 84, 45, 69, 78, 67, 82, 89, 80, 84]);
  const GRM_ITERATIONS = 100000;

  /**
   * Derive a stable AES-256-GCM key from chrome.runtime.id via PBKDF2.
   * The extension ID is unique per installation, acting as a secret
   * that ties encrypted data to this specific extension instance.
   */
  async function deriveKey() {
    const encoder = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
      'raw',
      encoder.encode(chrome.runtime.id),
      'PBKDF2',
      false,
      ['deriveKey']
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: GRM_SALT,
        iterations: GRM_ITERATIONS,
        hash: 'SHA-256'
      },
      keyMaterial,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  /**
   * Encrypt a plaintext PAT string.
   * Returns a JSON-serializable object: { iv: number[], data: number[], _encrypted: true }
   */
  async function encryptPAT(plaintext) {
    const key = await deriveKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const ciphertext = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      key,
      encoded
    );
    return {
      iv: Array.from(iv),
      data: Array.from(new Uint8Array(ciphertext)),
      _encrypted: true
    };
  }

  /**
   * Decrypt a previously encrypted PAT object.
   * Handles legacy unencrypted PATs (plain strings) gracefully — returns them as-is
   * and triggers a silent migration to encrypted form.
   */
  async function decryptPAT(stored) {
    // Legacy: plain string PAT (pre-encryption migration)
    if (typeof stored === 'string') {
      return stored;
    }
    // Null / undefined / missing
    if (!stored || !stored._encrypted) {
      return null;
    }
    try {
      const key = await deriveKey();
      const iv = new Uint8Array(stored.iv);
      const data = new Uint8Array(stored.data);
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv },
        key,
        data
      );
      return new TextDecoder().decode(decrypted);
    } catch (err) {
      console.error('[GRM] Failed to decrypt PAT:', err.message);
      return null;
    }
  }

  /**
   * Check if a stored value is a legacy unencrypted PAT string.
   */
  function isLegacyPAT(stored) {
    return typeof stored === 'string' && stored.length > 0;
  }

  /**
   * Migrate a legacy plaintext PAT to encrypted form in storage.
   * Called automatically when a plaintext PAT is detected.
   */
  async function migratePAT(plaintext) {
    const encrypted = await encryptPAT(plaintext);
    return new Promise(resolve => {
      chrome.storage.local.set({ pat: encrypted }, resolve);
    });
  }

  /**
   * High-level helper: read PAT from storage, decrypt, auto-migrate legacy tokens.
   * Returns the plaintext PAT string or null.
   */
  async function getDecryptedPAT() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['pat'], async ({ pat }) => {
        if (!pat) {
          resolve(null);
          return;
        }
        // Auto-migrate legacy plaintext PATs
        if (isLegacyPAT(pat)) {
          await migratePAT(pat);
          resolve(pat);
          return;
        }
        const decrypted = await decryptPAT(pat);
        resolve(decrypted);
      });
    });
  }

  // Expose globally for both popup and service worker contexts
  const api = { encryptPAT, decryptPAT, isLegacyPAT, migratePAT, getDecryptedPAT };

  if (typeof self !== 'undefined') {
    self.grmCrypto = api;
  }
  if (typeof globalThis !== 'undefined') {
    globalThis.grmCrypto = api;
  }
})();
