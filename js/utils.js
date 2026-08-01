/* =========================================================
   utils.js
   Utility functions, Cloudinary upload, helpers
   ========================================================= */

const Utils = {
  // ---------- DOM helpers ----------
  $(sel, root) { return (root || document).querySelector(sel); },
  $$(sel, root) { return Array.from((root || document).querySelectorAll(sel)); },
  el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    Object.entries(props).forEach(([k, v]) => {
      if (k === 'class') node.className = v;
      else if (k === 'dataset') Object.assign(node.dataset, v);
      else if (k === 'html') node.innerHTML = v;
      else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
      else node.setAttribute(k, v);
    });
    (Array.isArray(children) ? children : [children]).forEach(c => {
      if (c == null) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  },
  show(node) { if (node) node.classList.remove('hidden'); },
  hide(node) { if (node) node.classList.add('hidden'); },
  // If `show` is omitted -> flip current state; otherwise force show/hide.
  toggle(node, show) {
    if (!node) return;
    if (show === undefined) node.classList.toggle('hidden');
    else node.classList.toggle('hidden', !show);
  },

  // ---------- Time formatting ----------
  formatTime(ts) {
    if (!ts) return '';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  },
  formatChatListTime(ts) {
    if (!ts) return '';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    const diff = (now - d) / 86400000;
    if (diff < 7) return d.toLocaleDateString([], { weekday: 'short' });
    return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: '2-digit' });
  },
  formatDuration(secs) {
    secs = Math.floor(secs || 0);
    const m = Math.floor(secs / 60), s = secs % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  },
  timeAgo(ts) {
    if (!ts) return '';
    const d = ts.toDate ? ts.toDate() : new Date(ts);
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return Math.floor(diff / 86400) + 'd ago';
  },

  // ---------- ID & phone helpers ----------
  genId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
  },
  // Returns normalized phone e.g. "2348012345678"
  normalizePhone(cc, raw) {
    let digits = (raw || '').replace(/\D/g, '');
    // strip leading 0
    if (digits.startsWith('0')) digits = digits.slice(1);
    return cc.replace(/\D/g, '') + digits;
  },
  maskPhone(phone) {
    if (!phone) return '';
    return '+' + phone.slice(0, 4) + ' ••••• ' + phone.slice(-3);
  },
  // deterministic chat id for private chats
  privateChatId(uidA, uidB) {
    return [uidA, uidB].sort().join('__');
  },
  // color class for avatar placeholder based on name
  avatarColor(name) {
    let h = 0;
    for (let i = 0; i < (name || '').length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
    return 'ap-' + Math.abs(h) % 8;
  },
  // Distinct text color for a name (group sender names) — no background.
  senderColor(name) {
    const palette = ['#e542a3', '#df2056', '#ea580c', '#d97706', '#16a34a', '#0891b2', '#2563eb', '#7c3aed'];
    let h = 0;
    for (let i = 0; i < (name || '').length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
    return palette[Math.abs(h) % palette.length];
  },
  initials(name) {
    if (!name) return '?';
    const parts = name.trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  },

  // ---------- Escape & text ----------
  escapeHtml(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  },
  linkify(text) {
    const urlRe = /(https?:\/\/[^\s]+)/gi;
    return text.replace(urlRe, url => `<a href="${Utils.escapeHtml(url)}" target="_blank" rel="noopener" class="msg-link">${Utils.escapeHtml(url)}</a>`);
  },
  formatMessageText(text) {
    let safe = Utils.escapeHtml(text);
    safe = Utils.linkify(safe).replace(/<a/, '<a'); // linkify already escapes
    // re-handle because linkify escapes inside; simplest: escape first then wrap links
    return safe;
  },

  // ---------- Toast ----------
  toast(message, type = 'default', duration = 3000) {
    const container = Utils.$('#toast-container');
    if (!container) { console.log('[toast]', message); return; }
    const t = Utils.el('div', { class: 'toast' + (type !== 'default' ? ' ' + type : '') }, message);
    container.appendChild(t);
    setTimeout(() => {
      t.style.opacity = '0';
      t.style.transition = 'opacity .3s';
      setTimeout(() => t.remove(), 300);
    }, duration);
  },

  // ---------- File helpers ----------
  formatFileSize(bytes) {
    if (!bytes) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++; }
    return bytes.toFixed(bytes < 10 && i > 0 ? 1 : 0) + ' ' + units[i];
  },
  fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  },
  dataURLToFile(dataURL, filename) {
    const arr = dataURL.split(',');
    const mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8 = new Uint8Array(n);
    while (n--) u8[n] = bstr.charCodeAt(n);
    return new File([u8], filename, { type: mime });
  },

  // ---------- Image compression ----------
  compressImage(file, maxSize = 1280, quality = 0.8) {
    return new Promise((resolve) => {
      const img = new Image();
      const reader = new FileReader();
      reader.onload = e => { img.src = e.target.result; };
      reader.readAsDataURL(file);
      img.onload = () => {
        let { width, height } = img;
        if (width > height && width > maxSize) {
          height = Math.round(height * maxSize / width);
          width = maxSize;
        } else if (height > maxSize) {
          width = Math.round(width * maxSize / height);
          height = maxSize;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width; canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => resolve(null);
    });
  },

  // ---------- Cloudinary upload ----------
  // Uses the UNSIGNED upload preset ('chatApp' on cloud 'dinypexvn') for direct browser uploads.
  // On any failure, falls back to the /api/upload server endpoint (signed),
  // then to a base64 data URL (local preview only).
  async uploadToCloudinary(file, options = {}) {
    const resourceType = options.resourceType || 'image';
    const folder = options.folder || 'whatsapp_clone';
    // Prepare FormData
    const formData = new FormData();
    formData.append('file', file);
    if (options.eager) formData.append('eager', options.eager);

    // Attempt 1: unsigned preset upload (works only if preset is Unsigned)
    try {
      formData.append('upload_preset', CLOUDINARY_CONFIG.uploadPreset);
      if (folder) formData.append('folder', folder);
      const res = await fetch(`${CLOUDINARY_CONFIG.uploadUrl}/${resourceType}/upload`, {
        method: 'POST', body: formData
      });
      const data = await res.json();
      if (data.secure_url) {
        return { url: data.secure_url, publicId: data.public_id };
      }
      // If we reach here, likely preset error
      console.warn('[Cloudinary] Unsigned upload failed:', data.error);
    } catch (e) {
      console.warn('[Cloudinary] Unsigned upload exception:', e);
    }

    // Attempt 2: serverless /api/upload (signed) — base64 payload
    try {
      const base64 = await Utils.fileToBase64(file);
      const res = await fetch(`${TERMII_CONFIG.serverUrl}/api/upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ file: base64, folder, resourceType })
      });
      const data = await res.json();
      if (data.url) return { url: data.url, publicId: data.publicId };
      console.warn('[Cloudinary] Server upload failed:', data.error);
    } catch (e) {
      console.warn('[Cloudinary] Server upload exception:', e);
    }

    // Fallback: return base64 data URL (local preview only)
    const base64 = await Utils.fileToBase64(file);
    return { url: base64, publicId: null, local: true };
  },

  // ---------- Debounce ----------
  debounce(fn, wait) {
    let t;
    return function (...args) {
      clearTimeout(t);
      t = setTimeout(() => fn.apply(this, args), wait);
    };
  },

  // ---------- Audio ----------
  playSound(type) {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain); gain.connect(ctx.destination);
      if (type === 'notification') {
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.15, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
        osc.start(); osc.stop(ctx.currentTime + 0.3);
      } else if (type === 'sent') {
        osc.frequency.value = 1200;
        gain.gain.setValueAtTime(0.1, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.15);
        osc.start(); osc.stop(ctx.currentTime + 0.15);
      } else if (type === 'ring') {
        osc.frequency.value = 440;
        gain.gain.setValueAtTime(0.2, ctx.currentTime);
        osc.start(); osc.stop(ctx.currentTime + 0.5);
      }
    } catch (e) { /* audio not supported */ }
  },

  // ---------- Modal dialogs (replace native alert/prompt/confirm) ----------
  confirm(title, message, okText = 'OK', danger = false) {
    return new Promise(resolve => {
      const modal = Utils.$('#confirm-modal');
      Utils.$('#confirm-title').textContent = title || 'Confirm';
      Utils.$('#confirm-message').textContent = message || '';
      Utils.hide(Utils.$('#confirm-input'));
      const ok = Utils.$('#confirm-ok'), cancel = Utils.$('#confirm-cancel');
      ok.textContent = okText;
      ok.style.background = danger ? 'var(--danger)' : 'var(--secondary)';
      Utils.show(modal);
      const done = (v) => { Utils.hide(modal); ok.onclick = null; cancel.onclick = null; resolve(v); };
      ok.onclick = () => done(true);
      cancel.onclick = () => done(false);
    });
  },

  prompt(title, message, placeholder = '', defaultValue = '') {
    return new Promise(resolve => {
      const modal = Utils.$('#confirm-modal');
      const input = Utils.$('#confirm-input');
      Utils.$('#confirm-title').textContent = title || 'Input';
      Utils.$('#confirm-message').textContent = message || '';
      input.value = defaultValue;
      input.placeholder = placeholder;
      Utils.show(input);
      Utils.$('#confirm-ok').textContent = 'OK';
      Utils.$('#confirm-ok').style.background = 'var(--secondary)';
      Utils.show(modal);
      setTimeout(() => input.focus(), 50);
      const ok = Utils.$('#confirm-ok'), cancel = Utils.$('#confirm-cancel');
      const done = (v) => { Utils.hide(modal); ok.onclick = null; cancel.onclick = null; input.onkeypress = null; resolve(v); };
      ok.onclick = () => done(input.value);
      cancel.onclick = () => done(null);
      input.onkeypress = (e) => { if (e.key === 'Enter') done(input.value); };
    });
  },

  // ---------- Screenshot protection ----------
  enableScreenshotProtection() {
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && Utils.$('#profile-pic-viewer:not(.hidden)')) {
        // blank when app hidden while viewing a profile pic
        document.body.style.opacity = '0';
      } else {
        document.body.style.opacity = '1';
      }
    });
  }
};

window.Utils = Utils;
