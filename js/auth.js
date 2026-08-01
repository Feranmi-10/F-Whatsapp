/* =========================================================
   auth.js
   Simple phone-number entry + on-screen code (no SMS / no Phone Auth).
   Signs in anonymously so it works on the free Spark plan.
   ========================================================= */

const Auth = {
  currentStep: 'phone',
  demoCode: null,            // verification code shown on screen

  // Stable, deterministic uid from a phone number.
  stableUid(phone) { return 'u_' + String(phone || '').replace(/\D/g, ''); },

  init() {
    Utils.$('#send-otp-btn').addEventListener('click', () => this.sendOtp());
    Utils.$('#verify-otp-btn').addEventListener('click', () => this.verifyOtp());
    Utils.$('#resend-otp-btn').addEventListener('click', () => this.sendOtp());
    Utils.$('#change-phone-btn').addEventListener('click', () => this.goToStep('phone'));
    Utils.$('#finish-setup-btn').addEventListener('click', () => this.finishSetup());
    Utils.$('#setup-avatar').addEventListener('click', () => Utils.$('#setup-avatar-input').click());
    Utils.$('#setup-avatar-input').addEventListener('change', e => this.handleAvatarPick(e));
    Utils.$('#phone-input').addEventListener('keypress', e => { if (e.key === 'Enter') this.sendOtp(); });
    Utils.$('#otp-input').addEventListener('keypress', e => { if (e.key === 'Enter') this.verifyOtp(); });
    Utils.$('#otp-input').addEventListener('input', e => { e.target.value = e.target.value.replace(/\D/g, ''); });
    Utils.$('#logout-btn').addEventListener('click', () => this.logout());
  },

  start() {
    Utils.hide(Utils.$('#loading-screen'));
    Utils.show(Utils.$('#auth-screen'));
    this.goToStep('phone');
    Utils.$('#phone-input').focus();
  },

  goToStep(step) {
    this.currentStep = step;
    Utils.toggle(Utils.$('#phone-step'), step === 'phone');
    Utils.toggle(Utils.$('#otp-step'), step === 'otp');
    Utils.toggle(Utils.$('#profile-step'), step === 'profile');
    if (step === 'phone') setTimeout(() => Utils.$('#phone-input').focus(), 50);
    if (step === 'otp') setTimeout(() => Utils.$('#otp-input').focus(), 50);
    if (step === 'profile') setTimeout(() => Utils.$('#setup-username').focus(), 50);
  },

  async sendOtp() {
    const cc = Utils.$('#country-code').value;
    const raw = Utils.$('#phone-input').value.trim();
    if (!raw || raw.replace(/\D/g, '').length < 6) {
      Utils.toast('Enter a valid phone number', 'error'); return;
    }
    const phone = Utils.normalizePhone(cc, raw);
    AppState.pendingPhone = phone;
    AppState.uid = Auth.stableUid(phone);

    // Generate a 6-digit code and show it on screen (no SMS — works free).
    this.demoCode = Math.floor(100000 + Math.random() * 900000).toString();
    const disp = Utils.$('#demo-code-display');
    disp.classList.remove('hidden');
    disp.textContent = `Your verification code: ${this.demoCode}`;

    Utils.$('#otp-phone-display').textContent = Utils.maskPhone(phone);
    this.goToStep('otp');
    Utils.toast('Code generated', 'success');
  },

  async verifyOtp() {
    const pin = Utils.$('#otp-input').value.trim();
    if (pin.length < 4) { Utils.toast('Enter the full code', 'error'); return; }
    if (pin !== this.demoCode) { Utils.toast('Invalid code. Try again.', 'error'); return; }

    // Sign in anonymously (free on Spark). If Anonymous isn't enabled in Firebase,
    // we fall back to a local user — still works with the open rules.
    await Auth.anonSignIn();
    const restored = await Auth.afterVerified();
    if (!restored) this.goToStep('profile');
  },

  async anonSignIn() {
    if (!firebaseReady) { AppState.currentUser = { uid: AppState.uid, isAnonymous: true }; return; }
    try {
      await auth.signInAnonymously();
      AppState.currentUser = auth.currentUser || { uid: AppState.uid, isAnonymous: true };
    } catch (e) {
      console.warn('Anonymous sign-in unavailable, using local user', e);
      AppState.currentUser = { uid: AppState.uid, isAnonymous: true };
    }
  },

  // After the code is verified — restore an existing profile or go to setup.
  async afterVerified() {
    if (!firebaseReady) return false;
    try {
      const doc = await db.collection('fwa_users').doc(AppState.uid).get();
      if (doc.exists && doc.data().profileComplete) {
        AppState.userProfile = { id: doc.id, ...doc.data() };
        await AppLayout.onAuthenticated(AppState.userProfile);
        return true; // restored
      }
    } catch (e) { console.error('afterVerified', e); }
    return false;
  },

  handleAvatarPick(e) {
    const file = e.target.files[0];
    if (!file) return;
    Utils.compressImage(file, 512, 0.85).then(data => {
      AppState.setupAvatarData = data;
      Utils.$('#setup-avatar').innerHTML = `<img src="${data}" alt="avatar" /><div class="avatar-camera"><svg viewBox="0 0 24 24" width="18" height="18" fill="#fff"><path d="M12 15a3 3 0 100-6 3 3 0 000 6z"/><path d="M9 3l-1.5 2H4a2 2 0 00-2 2v11a2 2 0 002 2h16a2 2 0 002-2V7a2 2 0 00-2-2h-3.5L15 3H9z"/></svg></div>`;
    });
  },

  async finishSetup() {
    const username = Utils.$('#setup-username').value.trim();
    const bio = Utils.$('#setup-bio').value.trim();
    if (!username) { Utils.toast('Please enter your name', 'error'); return; }
    const btn = Utils.$('#finish-setup-btn');
    btn.disabled = true; btn.textContent = 'Setting up...';

    let photoURL = '';
    if (AppState.setupAvatarData && !AppState.setupAvatarData.startsWith('data:')) {
      photoURL = AppState.setupAvatarData;
    } else if (AppState.setupAvatarData) {
      const file = Utils.dataURLToFile(AppState.setupAvatarData, 'avatar.jpg');
      const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/avatars' });
      photoURL = result.url;
    }

    const profile = {
      uid: AppState.uid, username, bio: bio || '', phone: AppState.pendingPhone, photoURL,
      online: true,
      lastSeen: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      profileComplete: true,
      createdAt: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      blockedUsers: [], mutedChats: [],
      settings: { darkMode: false, notifications: true, readReceipts: true, lastSeen: 'everyone' }
    };
    AppState.userProfile = profile;

    if (firebaseReady) {
      try { await db.collection('fwa_users').doc(AppState.uid).set(profile, { merge: true }); }
      catch (e) { console.error('Profile save error', e); Utils.toast('Saved locally (cloud offline)', 'default'); }
    }
    localStorage.setItem('fwhatsapp_user', JSON.stringify(profile));
    AppState.demoMode = !firebaseReady;
    btn.disabled = false; btn.textContent = 'Start Messaging';
    await AppLayout.onAuthenticated(profile);
  },

  async logout() {
    if (!await Utils.confirm('Log out?', 'Log out of F-Whatsapp?', 'Log out', true)) return;
    try { if (firebaseReady && auth.currentUser) await auth.signOut(); } catch (e) {}
    if (firebaseReady && AppState.uid) {
      try { await db.collection('fwa_users').doc(AppState.uid).set({ online: false }, { merge: true }); } catch (e) {}
    }
    localStorage.removeItem('fwhatsapp_user');
    location.reload();
  },

  // Restore session on reload — ALWAYS restore from local storage so the user
  // is never forced to re-enter their number/OTP (best-effort Firebase refresh).
  async restore() {
    const stored = localStorage.getItem('fwhatsapp_user');
    if (!stored) return false;
    let profile;
    try { profile = JSON.parse(stored); } catch (e) { return false; }
    AppState.uid = profile.uid;
    AppState.currentUser = { uid: AppState.uid, isAnonymous: true };
    AppState.userProfile = profile;
    // Try to refresh from Firebase, but never block the login on it
    if (firebaseReady) {
      try {
        const user = await new Promise(resolve => {
          let done = false;
          const unsub = auth.onAuthStateChanged(u => { if (!done) { done = true; unsub(); resolve(u); } });
          setTimeout(() => { if (!done) { done = true; resolve(null); } }, 1500);
        });
        if (user) AppState.currentUser = user;
        const doc = await db.collection('fwa_users').doc(AppState.uid).get();
        if (doc.exists) AppState.userProfile = { id: doc.id, ...doc.data() };
      } catch (e) { console.warn('restore: Firebase refresh skipped', e); }
    }
    AppState.demoMode = !firebaseReady;
    await AppLayout.onAuthenticated(AppState.userProfile);
    return true;
  }
};

window.Auth = Auth;
