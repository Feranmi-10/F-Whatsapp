/* =========================================================
   app.js
   Main init, event binding, bootstrap
   ========================================================= */

(function () {
  async function boot() {
    // init all modules
    Chat.init();
    ChatFeatures.initEmojiPicker();
    Media; // loaded
    Auth.init();
    Groups.init();
    Status.init();
    GroupFeatures;
    Calls.init();
    GroupCalls;
    Profile.init();
    Privacy.init();
    AppLayout;

    // bottom nav (mobile) + desktop nav
    Utils.$$('.nav-item').forEach(n => n.addEventListener('click', () => AppLayout.switchTab(n.dataset.tab)));
    Utils.$$('.dnav-item').forEach(n => n.addEventListener('click', () => AppLayout.switchTab(n.dataset.tab)));
    // page back buttons
    Utils.$$('.page-back').forEach(b => b.addEventListener('click', () => {
      Utils.$('.page:not(.hidden)') && Utils.hide(Utils.$('.page:not(.hidden)'));
      AppLayout.switchTab('chats');
    }));
    // FABs
    Utils.$('#status-fab').addEventListener('click', () => Status.openTextCompose());
    Utils.$('#call-fab').addEventListener('click', () => Groups.openNewChatModal());
    // chat lock (modern numpad)
    Utils.$('#chat-lock-unlock').addEventListener('click', () => AppLayout.unlockChat());
    Utils.$('#chat-lock-cancel').addEventListener('click', () => Utils.hide(Utils.$('#chat-lock-overlay')));
    Utils.$('#chat-lock-forgot').addEventListener('click', async () => {
      if (await Utils.confirm('Reset PIN?', 'You will be logged out.', 'Reset', true)) {
        localStorage.removeItem('fwhatsapp_pin');
        Auth.logout();
      }
    });
    // pin/delete from dropdown
    const pinBtn = Utils.$('#chat-dropdown-pin');
    if (pinBtn) pinBtn.addEventListener('click', () => { Utils.hide(Utils.$('#chat-dropdown')); Chat.pinChat(AppState.currentChatId); });
    const delBtn = Utils.$('#chat-dropdown-delete');
    if (delBtn) delBtn.addEventListener('click', () => { Utils.hide(Utils.$('#chat-dropdown')); Chat.deleteChat(AppState.currentChatId); });
    // settings header
    Utils.$('#settings-header-btn').addEventListener('click', () => Profile.showSettings());

    // hide loading, attempt restore
    // First, try firebase auth state
    if (firebaseReady) {
      auth.onAuthStateChanged(async user => {
        if (user && !AppState.currentUser) {
          AppState.currentUser = user;
          AppState.isAnonymous = user.isAnonymous;
        }
      });
    }

    const restored = await Auth.restore();
    if (!restored) {
      // small delay for nicer UX
      setTimeout(() => Auth.start(), 600);
    } else {
      Utils.hide(Utils.$('#loading-screen'));
    }

    // register service worker (absolute path + scope, with logging + take-control on change)
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/sw.js', { scope: '/' })
          .then((reg) => {
            console.log('[SW] registered, scope:', reg.scope);
            if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          })
          .catch((err) => console.error('[SW] registration FAILED:', err));
      });
      // Reload once when a new/updated SW takes control so the page is fully controlled
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });
    }

    // PWA install — always show an "Install App" button in Settings.
    // When the browser offers install it triggers the native prompt; otherwise it shows instructions.
    function ensureInstallButton() {
      const settingsList = document.querySelector('.settings-list');
      if (!settingsList || document.getElementById('install-app-btn')) return;
      const btn = document.createElement('button');
      btn.id = 'install-app-btn';
      btn.className = 'settings-item';
      btn.style.color = 'var(--secondary)';
      btn.innerHTML = '<span class="settings-icon">📲</span> Install App';
      btn.addEventListener('click', async () => {
        const promptEvent = window.__deferredPrompt;
        if (promptEvent) {
          promptEvent.prompt();
          const { outcome } = await promptEvent.userChoice;
          if (outcome === 'accepted') Utils.toast('Installed! Check your home screen 🎉', 'success');
          window.__deferredPrompt = null;
        } else {
          Profile.openGenericModal('Install F-WhatsApp', `<div class="about-modal" style="font-size:14px;line-height:1.7">
            <p class="about-p"><b>📱 Android (Chrome):</b><br>Menu ⋮ → <i>Install app</i> or <i>Add to Home screen</i></p>
            <p class="about-p"><b>🍎 iPhone (Safari):</b><br>Tap <i>Share</i> → <i>Add to Home Screen</i></p>
            <p class="about-p"><b>💻 Desktop (Chrome/Edge):</b><br>Click the ⊕ icon in the address bar, or menu ⋮ → <i>Install F-WhatsApp</i></p>
            <p class="about-p" style="color:var(--text-secondary);margin-top:10px">Make sure you opened the <b>https://</b> site (not a local file) and used the app a little first.</p>
          </div>`);
        }
      });
      settingsList.appendChild(btn);
    }
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      window.__deferredPrompt = e;
      ensureInstallButton();
    });
    setTimeout(ensureInstallButton, 2500); // show it even when no auto-prompt (iOS/desktop)
    window.addEventListener('appinstalled', () => {
      Utils.toast('F-WhatsApp installed 🎉', 'success');
      const b = document.getElementById('install-app-btn');
      if (b) b.remove();
    });

    // request notification permission on first interaction
    document.addEventListener('click', function once() {
      if (localStorage.getItem('fwhatsapp_notifications') !== 'off') {
        Notifications.requestPermission();
      }
      document.removeEventListener('click', once);
    });
  }

  if (document.readyState !== 'loading') boot();
  else document.addEventListener('DOMContentLoaded', boot);
})();
