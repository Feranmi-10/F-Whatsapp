/* =========================================================
   privacy.js
   Privacy settings, wallpaper, starred messages,
   disappearing messages, dark mode
   ========================================================= */

const WALLPAPERS = [
  { name: 'Default', value: '' },
  { name: 'Beach', value: 'linear-gradient(135deg,#a1c4fd 0%,#c2e9fb 100%)' },
  { name: 'Sunset', value: 'linear-gradient(135deg,#ff9a9e 0%,#fad0c4 100%)' },
  { name: 'Mint', value: 'linear-gradient(135deg,#84fab0 0%,#8fd3f4 100%)' },
  { name: 'Lavender', value: 'linear-gradient(135deg,#e0c3fc 0%,#8ec5fc 100%)' },
  { name: 'Dark', value: '#0b141a' },
  { name: 'Warm', value: 'linear-gradient(135deg,#f6d365 0%,#fda085 100%)' },
  { name: 'Cool', value: 'linear-gradient(135deg,#667eea 0%,#764ba2 100%)' },
  { name: 'Paper', value: '#efeae2' }
];

const Privacy = {
  init() {
    Utils.$('#dark-mode-toggle').addEventListener('change', e => Privacy.toggleDarkMode(e.target.checked));
  },

  toggleDarkMode(on) {
    AppState.darkMode = on;
    document.body.classList.toggle('dark-mode', on);
    localStorage.setItem('fwhatsapp_dark', on ? '1' : '0');
    if (AppState.userProfile && firebaseReady) {
      db.collection('fwa_users').doc(AppState.uid).set({ settings: { darkMode: on } }, { merge: true });
    }
  },

  loadDarkMode() {
    const on = localStorage.getItem('fwhatsapp_dark') === '1';
    Privacy.toggleDarkMode(on);
  },

  // ---------- Privacy settings ----------
  showPrivacy() {
    const p = AppState.userProfile;
    const settings = p.settings || {};
    Profile.openGenericModal('Privacy', `
      <div class="settings-list" style="background:transparent">
        <div class="settings-item toggle-item"><span class="settings-icon">👁️</span> Read receipts <label class="switch"><input type="checkbox" id="pp-read" ${settings.readReceipts !== false ? 'checked' : ''}/><span class="slider"></span></label></div>
        <button class="settings-item" id="pp-lastseen"><span class="settings-icon">🕐</span> Last seen <span style="margin-left:auto;color:var(--text-secondary)">${settings.lastSeen || 'everyone'}</span></button>
        <button class="settings-item" id="pp-blocked"><span class="settings-icon">🚫</span> Blocked contacts</button>
        <div class="settings-item toggle-item"><span class="settings-icon">⏱️</span> Default disappearing messages <label class="switch"><input type="checkbox" id="pp-default-disappear" ${settings.defaultDisappear ? 'checked' : ''}/><span class="slider"></span></label></div>
      </div>`);
    Utils.$('#pp-read').onchange = e => Privacy.saveSetting('readReceipts', e.target.checked);
    Utils.$('#pp-default-disappear').onchange = e => Privacy.saveSetting('defaultDisappear', e.target.checked);
    Utils.$('#pp-lastseen').onclick = () => Privacy.pickLastSeen();
    Utils.$('#pp-blocked').onclick = () => Utils.toast('No blocked contacts', 'default');
  },

  async pickLastSeen() {
    const opts = ['everyone', 'contacts', 'nobody'];
    const choice = await Utils.prompt('Last seen', 'Visibility: everyone, contacts, or nobody?', 'everyone / contacts / nobody', AppState.userProfile.settings?.lastSeen || 'everyone');
    if (choice && opts.includes(choice.toLowerCase().trim())) {
      await Privacy.saveSetting('lastSeen', choice.toLowerCase().trim());
      Privacy.showPrivacy();
    }
  },

  async saveSetting(key, value) {
    if (!AppState.userProfile.settings) AppState.userProfile.settings = {};
    AppState.userProfile.settings[key] = value;
    localStorage.setItem('fwhatsapp_user', JSON.stringify(AppState.userProfile));
    if (firebaseReady) {
      await db.collection('fwa_users').doc(AppState.uid).set({ settings: AppState.userProfile.settings }, { merge: true });
    }
    Utils.toast('Saved', 'success');
  },

  // ---------- Notifications ----------
  showNotifications() {
    const enabled = localStorage.getItem('fwhatsapp_notifications') !== 'off';
    const sounds = localStorage.getItem('fwhatsapp_sounds') !== 'off';
    Profile.openGenericModal('Notifications', `
      <div class="settings-list" style="background:transparent">
        <div class="settings-item toggle-item"><span class="settings-icon">🔔</span> Browser notifications <label class="switch"><input type="checkbox" id="nt-toggle" ${enabled ? 'checked' : ''}/><span class="slider"></span></label></div>
        <div class="settings-item toggle-item"><span class="settings-icon">🔊</span> Sounds <label class="switch"><input type="checkbox" id="nt-sounds" ${sounds ? 'checked' : ''}/><span class="slider"></span></label></div>
      </div>`);
    Utils.$('#nt-toggle').onchange = async e => {
      localStorage.setItem('fwhatsapp_notifications', e.target.checked ? 'on' : 'off');
      if (e.target.checked) await Notifications.requestPermission();
    };
    Utils.$('#nt-sounds').onchange = e => localStorage.setItem('fwhatsapp_sounds', e.target.checked ? 'on' : 'off');
  },

  // ---------- Wallpaper ----------
  openWallpaper() {
    const current = localStorage.getItem('fwhatsapp_wallpaper') || '';
    const grid = WALLPAPERS.map(w =>
      `<div class="wallpaper-option ${w.value === current ? 'active' : ''}" data-bg="${Utils.escapeHtml(w.value)}" title="${w.name}" style="background:${w.value || "var(--chat-bg)"}"></div>`
    ).join('');
    Profile.openGenericModal('Wallpaper', `<div class="wallpaper-grid">${grid}<div class="wallpaper-option" data-bg="custom" style="display:flex;align-items:center;justify-content:center;font-size:24px;background:var(--divider)">+</div></div>`);
    Utils.$$('.wallpaper-option').forEach(o => o.onclick = () => {
      const bg = o.dataset.bg;
      if (bg === 'custom') {
        const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/*';
        input.onchange = async () => {
          const r = await Utils.uploadToCloudinary(input.files[0], { folder: 'whatsapp_clone/wallpaper' });
          localStorage.setItem('fwhatsapp_wallpaper', r.url);
          Privacy.applyWallpaper();
          Utils.hide(Utils.$('#generic-modal'));
        };
        input.click();
        return;
      }
      localStorage.setItem('fwhatsapp_wallpaper', bg);
      Privacy.applyWallpaper();
      Utils.hide(Utils.$('#generic-modal'));
    });
  },

  applyWallpaper() {
    const bg = localStorage.getItem('fwhatsapp_wallpaper') || '';
    const msgs = Utils.$('#chat-messages');
    if (bg.startsWith('http')) {
      msgs.style.backgroundImage = `url(${bg})`;
      msgs.style.backgroundSize = 'cover';
    } else if (bg) {
      msgs.style.background = bg;
    } else {
      msgs.style.background = '';
      Privacy.loadDarkMode();
    }
  },

  // ---------- Disappearing messages ----------
  async toggleDisappearing(chatId) {
    const c = Chat.chats.find(x => x.id === chatId);
    const opts = ['off', '24h', '7d'];
    const cur = c?.disappearing || 'off';
    const choice = await Utils.prompt('Disappearing messages', `Current: ${cur}. Enter off, 24h, or 7d:`, 'off / 24h / 7d', cur);
    if (choice && opts.includes(choice.toLowerCase().trim())) {
      const v = choice.toLowerCase().trim();
      if (firebaseReady) await db.collection('fwa_chats').doc(chatId).set({ disappearing: v }, { merge: true });
      Utils.toast('Set to ' + v, 'success');
    }
  },

  // ---------- Starred messages ----------
  async showStarred() {
    if (!firebaseReady || !AppState.currentUser) {
      Profile.openGenericModal('Starred messages', '<p style="color:var(--text-secondary)">No starred messages.</p>');
      return;
    }
    // scan all chats for starred messages
    let html = '<p style="color:var(--text-secondary)">Loading...</p>';
    Profile.openGenericModal('Starred messages', html);
    try {
      const chatsSnap = await db.collection('fwa_chats').where('participants', 'array-contains', AppState.uid).get();
      let starred = [];
      for (const cdoc of chatsSnap.docs) {
        const mSnap = await cdoc.ref.collection('messages').where('starred', '==', true).get();
        mSnap.docs.forEach(d => starred.push({ chatId: cdoc.id, ...d.data() }));
      }
      const body = Utils.$('#generic-modal-body');
      if (starred.length === 0) { body.innerHTML = '<p style="color:var(--text-secondary)">No starred messages.</p>'; return; }
      body.innerHTML = starred.map(m => `<div class="starred-item"><div class="si-text">${Utils.escapeHtml(m.text || m.caption || '[Media]')}</div><div class="si-meta">${Utils.escapeHtml(m.senderName)} • ${Utils.formatTime(m.timestamp)}</div></div>`).join('');
    } catch (e) {
      Utils.$('#generic-modal-body').innerHTML = '<p style="color:var(--text-secondary)">Could not load starred messages.</p>';
    }
  }
};

window.Privacy = Privacy;
