/* =========================================================
   notifications.js
   Browser notifications + sound helpers
   ========================================================= */

const Notifications = {
  permission: 'default',
  granted: false,

  async init() {
    if (!('Notification' in window)) return;
    this.permission = Notification.permission;
    this.granted = this.permission === 'granted';
    Notifications.registerFCM();
  },

  // Register an FCM push token + store it on the user profile for web push.
  async registerFCM() {
    if (typeof messaging === 'undefined' || !messaging || !FCM_VAPID_KEY) return;
    if (!('serviceWorker' in navigator) || Notification.permission !== 'granted') return;
    try {
      const token = await messaging.getToken({ vapidKey: FCM_VAPID_KEY });
      if (token && AppState.uid && firebaseReady) {
        await db.collection('fwa_users').doc(AppState.uid).set({ fcmToken: token }, { merge: true });
        console.log('[FCM] token registered');
      }
      messaging.onTokenRefresh(async () => {
        const t = await messaging.getToken({ vapidKey: FCM_VAPID_KEY });
        if (t && AppState.uid) await db.collection('fwa_users').doc(AppState.uid).set({ fcmToken: t }, { merge: true });
      });
      messaging.onMessage(payload => {
        const n = payload.notification || {};
        Notifications.show(n.title || 'New message', n.body || '', {});
        if (localStorage.getItem('fwhatsapp_sounds') !== 'off') Utils.playSound('notification');
      });
    } catch (e) {
      console.warn('[FCM] token not obtained (needs HTTPS/permission):', e.message);
    }
  },

  async requestPermission() {
    if (!('Notification' in window)) return false;
    try {
      this.permission = await Notification.requestPermission();
      this.granted = this.permission === 'granted';
      if (this.granted) Notifications.registerFCM();
      return this.granted;
    } catch (e) {
      return false;
    }
  },

  show(title, body, opts = {}) {
    if (!this.granted) return;
    try {
      const n = new Notification(title, {
        body,
        icon: opts.icon,
        tag: opts.tag || 'f-whatsapp',
        silent: opts.silent || false
      });
      n.onclick = () => {
        window.focus();
        if (opts.onClick) opts.onClick();
        n.close();
      };
      setTimeout(() => n.close(), opts.duration || 5000);
    } catch (e) { /* ignore */ }
  },

  onMessage(chatName, text, chatId) {
    if (document.hasFocus() && AppState.currentChatId === chatId) return; // active chat
    this.show(chatName || 'New message', text, {
      tag: chatId,
      onClick: () => {
        if (chatId) Chat.openChat(chatId);
      }
    });
    if (localStorage.getItem('fwhatsapp_sounds') !== 'off') {
      Utils.playSound('notification');
    }
  },

  onIncomingCall(name, isVideo) {
    this.show('Incoming call', `${isVideo ? 'Video' : 'Voice'} call from ${name}`, {
      tag: 'incoming-call',
      onClick: () => { Utils.show(Utils.$('#incoming-call')); }
    });
  }
};

window.Notifications = Notifications;
