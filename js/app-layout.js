/* =========================================================
   app-layout.js
   Layout manager: bottom nav, tabs, side panels,
   FABs, chat lock, mobile/desktop detection
   ========================================================= */

const AppLayout = {
  presenceInterval: null,

  async onAuthenticated(profile) {
    AppState.userProfile = profile;
    Utils.hide(Utils.$('#auth-screen'));
    Utils.show(Utils.$('#app'));
    if (AppState.isMobile) Utils.show(Utils.$('#bottom-nav'));
    AppLayout.showFab();
    Privacy.loadDarkMode();
    Privacy.applyWallpaper();
    Utils.enableScreenshotProtection();

    // set online presence
    AppLayout.setOnline(true);
    AppLayout.presenceInterval = setInterval(() => AppLayout.setOnline(true), 30000);
    window.addEventListener('beforeunload', () => AppLayout.setOnline(false));
    document.addEventListener('visibilitychange', () => {
      AppLayout.setOnline(!document.hidden);
    });

    // load data
    await Notifications.init();
    Chat.loadChats();
    setTimeout(() => Chat.resolvePartnerNames(), 1500);
    Status.loadStatus();
    Calls.listenIncoming();
    AppLayout.switchTab('chats');
    Utils.toast('Welcome, ' + (profile.username || 'there') + '!', 'success');
  },

  async setOnline(online) {
    if (!firebaseReady || !AppState.currentUser) return;
    try {
      await db.collection('fwa_users').doc(AppState.uid).set({
        online,
        lastSeen: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (e) {}
  },

  // ---------- Tab / page switching ----------
  switchTab(tab) {
    AppState.activeTab = tab;
    // hide all pages
    Utils.hide(Utils.$('#status-page'));
    Utils.hide(Utils.$('#calls-page'));
    Utils.hide(Utils.$('#settings-page'));
    // hide FABs
    Utils.hide(Utils.$('#status-fab'));
    Utils.hide(Utils.$('#call-fab'));

    if (tab === 'chats') {
      Utils.show(Utils.$('#main-fab'));
      Chat.loadChats();
    } else Utils.hide(Utils.$('#main-fab'));

    if (tab === 'status') {
      AppLayout.openStatusPanel();
    }
    if (tab === 'calls') {
      Utils.show(Utils.$('#calls-page'));
      Utils.show(Utils.$('#call-fab'));
      Calls.loadCallHistory();
    }
    if (tab === 'settings') {
      AppLayout.openSettingsPanel();
    }

    // update nav active state (both mobile bottom-nav and desktop top-nav)
    Utils.$$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.tab === tab));
    Utils.$$('.dnav-item').forEach(n => n.classList.toggle('active', n.dataset.tab === tab));
  },

  openStatusPanel() {
    Status.loadStatus();
    Utils.show(Utils.$('#status-page'));
    if (AppState.isMobile) Utils.show(Utils.$('#status-fab'));
  },

  openSettingsPanel() {
    Profile.populateSettings();
    Utils.show(Utils.$('#settings-page'));
  },

  // page-back buttons
  backFromPage() {
    AppLayout.switchTab('chats');
  },

  showContactInfo() {
    Utils.show(Utils.$('#contact-info'));
  },

  showFab() {
    if (AppState.activeTab === 'chats') Utils.show(Utils.$('#main-fab'));
    else if (AppState.activeTab === 'status') Utils.show(Utils.$('#status-fab'));
    else if (AppState.activeTab === 'calls') Utils.show(Utils.$('#call-fab'));
  },

  // ---------- Chat lock (modern numpad flow) ----------
  lockMode: 'enter',     // 'create' | 'confirm' | 'enter'
  lockFirstPin: null,
  lockEntry: '',

  openChatLock(chatId) {
    AppState.lockChatId = chatId;
    const hasPin = !!localStorage.getItem('fwhatsapp_pin');
    AppLayout.lockMode = hasPin ? 'enter' : 'create';
    AppLayout.lockFirstPin = null;
    AppLayout.lockEntry = '';
    AppLayout.buildNumpad();
    AppLayout.renderLockState();
    Utils.show(Utils.$('#chat-lock-overlay'));
  },

  buildNumpad() {
    const pad = Utils.$('#chat-lock-numpad');
    if (pad.children.length) return;
    ['1','2','3','4','5','6','7','8','9','','0','back'].forEach(k => {
      const b = Utils.el('button', { class: 'numpad-key' + (k === '' ? ' empty' : ''), dataset: { key: k } });
      if (k === 'back') {
        b.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor"><path d="M22 3H7c-.7 0-1.3.4-1.6 1L1 12l4.4 8c.3.6.9 1 1.6 1h15a2 2 0 002-2V5a2 2 0 00-2-2zm-3 12.6L17.6 17 14 13.4 10.4 17 9 15.6 12.6 12 9 8.4 10.4 7 14 10.6 17.6 7 19 8.4 15.4 12 19 15.6z"/></svg>';
      } else {
        b.textContent = k;
      }
      b.addEventListener('click', () => AppLayout.numpadPress(k));
      pad.appendChild(b);
    });
  },

  numpadPress(k) {
    if (k === '' || k === 'back') {
      AppLayout.lockEntry = AppLayout.lockEntry.slice(0, -1);
    } else if (AppLayout.lockEntry.length < 4) {
      AppLayout.lockEntry += k;
    }
    Utils.hide(Utils.$('#chat-lock-error'));
    AppLayout.renderLockState();
    if (AppLayout.lockEntry.length === 4) {
      setTimeout(() => AppLayout.submitLock(), 150);
    }
  },

  renderLockState() {
    const dots = Utils.$$('#chat-lock-dots span');
    dots.forEach((d, i) => d.classList.toggle('filled', i < AppLayout.lockEntry.length));
    const title = Utils.$('#chat-lock-title');
    const sub = Utils.$('#chat-lock-subtitle');
    const icon = Utils.$('#chat-lock-icon');
    const btn = Utils.$('#chat-lock-unlock');
    if (AppLayout.lockMode === 'create') {
      icon.textContent = '🔐'; title.textContent = 'Create PIN'; sub.textContent = 'Set a 4-digit PIN to lock chats';
      btn.textContent = 'Set PIN';
    } else if (AppLayout.lockMode === 'confirm') {
      icon.textContent = '🔐'; title.textContent = 'Confirm PIN'; sub.textContent = 'Re-enter your PIN';
      btn.textContent = 'Confirm';
    } else {
      icon.textContent = '🔒'; title.textContent = 'Enter PIN'; sub.textContent = 'This chat is locked';
      btn.textContent = 'Unlock';
      Utils.show(Utils.$('#chat-lock-forgot'));
    }
    btn.classList.toggle('hidden', AppLayout.lockEntry.length < 4);
  },

  submitLock() {
    const err = Utils.$('#chat-lock-error');
    if (AppLayout.lockMode === 'create') {
      AppLayout.lockFirstPin = AppLayout.lockEntry;
      AppLayout.lockMode = 'confirm';
      AppLayout.lockEntry = '';
      AppLayout.renderLockState();
      return;
    }
    if (AppLayout.lockMode === 'confirm') {
      if (AppLayout.lockEntry === AppLayout.lockFirstPin) {
        localStorage.setItem('fwhatsapp_pin', AppLayout.lockEntry);
        Utils.hide(Utils.$('#chat-lock-overlay'));
        Utils.toast('Chat lock enabled', 'success');
      } else {
        Utils.show(err); err.textContent = 'PINs do not match. Try again.';
        AppLayout.lockMode = 'create'; AppLayout.lockEntry = ''; AppLayout.renderLockState();
      }
      return;
    }
    // enter
    if (AppLayout.lockEntry === localStorage.getItem('fwhatsapp_pin')) {
      Utils.hide(Utils.$('#chat-lock-overlay'));
    } else {
      Utils.show(err); err.textContent = 'Wrong PIN';
      AppLayout.lockEntry = ''; AppLayout.renderLockState();
    }
  },

  unlockChat() { AppLayout.submitLock(); }
};

window.AppLayout = AppLayout;
