/* =========================================================
   firebase-config.js
   Firebase + Cloudinary + Termii + TURN + LiveKit config
   Plus the global AppState object.
   ========================================================= */

// ---------- Firebase config (NEW project: f-whatsapp-d5ace) ----------
const firebaseConfig = {
  apiKey: "AIzaSyCsYhp9O6rBtEEEoK4SgfoXEdr3lH3RGgs",
  authDomain: "f-whatsapp-d5ace.firebaseapp.com",
  projectId: "f-whatsapp-d5ace",
  storageBucket: "f-whatsapp-d5ace.firebasestorage.app",
  messagingSenderId: "912130698150",
  appId: "1:912130698150:web:33cf1e7f2be120a4207d67"
};

// FCM Web Push certificate (VAPID key) from Cloud Messaging → Web configuration
const FCM_VAPID_KEY = "BAGtCKSjtjvlUPM06ksQzJpwBspOWPJSql5n1l9ZCBFGLK5wIZ7aMU-TWDOTBPNdKpHdyYwEsjmbvNLaZkzLsY0";

// ---------- Cloudinary config ----------
// ✅ VERIFIED WORKING (live-tested). Cloud name 'dinypexvn', unsigned preset 'chatApp'.
const CLOUDINARY_CONFIG = {
  cloudName: 'dinypexvn',
  uploadPreset: 'chatApp',           // Unsigned upload preset
  uploadUrl: 'https://api.cloudinary.com/v1_1/dinypexvn'
};

// ---------- Metered.ca TURN config ----------
const TURN = {
  username: '838a45fd56404fdbc822a197',
  credential: 'fmo21pJmqxZI2pgt',
  urls: [
    'turn:a.relay.metered.ca:80',
    'turn:a.relay.metered.ca:443',
    'turn:a.relay.metered.ca:443?transport=tcp'
  ]
};

const STUN_URLS = [
  'stun:stun.l.google.com:19302',
  'stun:stun1.l.google.com:19302',
  'stun:stun2.l.google.com:19302'
];

// ---------- LiveKit config ----------
const LIVEKIT = {
  url: 'wss://project-f-whatsapp-3f11v37l.livekit.cloud',
  apiKey: 'APIbJ7amVMW3J8j',
  apiSecret: 'q9fp3v77w0rvB6yOSr7ZFslPIWAgVf4P5fTzfGg408JB'
};

// ---------- Termii config ----------
const TERMII_CONFIG = {
  apiKey: 'tlv_dcVp7rGxU6gqLXaM5MRKH99wVdQw6xHFMjvXZ4GkajM',
  baseUrl: 'https://api.ng.termii.com',
  senderId: 'N-PCM',
  channel: 'generic',
  // After deploying, change to your Vercel URL, e.g. 'https://f-whatsapp.vercel.app'
  serverUrl: (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    ? `${location.origin}` : location.origin
};

// ---------- Initialize Firebase ----------
let db = null, auth = null, messaging = null, firebaseReady = false;
try {
  if (typeof firebase !== 'undefined') {
    firebase.initializeApp(firebaseConfig);
    db = firebase.firestore();
    auth = firebase.auth();
    // Enable offline persistence so chats/messages are cached and offline sends are queued.
    try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) {}
    // Cloud Messaging (web push notifications) — optional, fails gracefully
    try { if (firebase.messaging) messaging = firebase.messaging(); } catch (e) { console.warn('messaging init skipped', e); }
    firebaseReady = true;
    if (location.hostname === 'localhost' && localStorage.getItem('useEmulator') === '1') {
      db.useEmulator('localhost', 8080);
      auth.useEmulator('http://localhost:9099');
    }
  }
} catch (e) {
  console.error('Firebase init error:', e);
  firebaseReady = false;
}

// ---------- Firestore collections (namespaced) ----------
// All collections use an "fwa_" prefix so this app lives in its own clean
// namespace and ignores any old data already in the database.
// Subcollections (messages, candidates) nest under these automatically.
const COLLECTIONS = {
  users:       'fwa_users',
  chats:       'fwa_chats',
  status:      'fwa_status',
  calls:       'fwa_calls',
  callLogs:    'fwa_call_logs',
  groupCalls:  'fwa_group_calls'
};

// ---------- Global App State ----------
const AppState = {
  // identity — STABLE, derived from phone (e.g. "u_2348012345678").
  // Same phone always = same uid, so calls/contacts/messages address correctly
  // regardless of Firebase anonymous-auth random uids.
  uid: null,
  // user
  currentUser: null,           // firebase user (for signOut / rules)
  userProfile: null,           // firestore user doc
  isAnonymous: false,
  demoMode: !firebaseReady,

  // active chat
  currentChatId: null,
  currentChat: null,           // chat doc data
  currentChatPartner: null,    // partner user data (private chats)
  currentChatUnsub: null,      // unsubscribe message listener
  currentTypingUnsub: null,
  replyTo: null,               // message being replied to
  editingMessage: null,

  // listeners
  chatsUnsub: null,
  statusUnsub: null,
  callsUnsub: null,
  presenceUnsub: null,

  // search/filter
  chatFilter: 'all',
  searchQuery: '',

  // status
  statusViewing: null,         // { userId, statuses[], index }

  // calls
  activeCall: null,            // call doc id
  pc: null,                    // RTCPeerConnection
  localStream: null,
  remoteStream: null,
  callTimer: null,
  callStartTime: null,

  // recording
  mediaRecorder: null,
  audioChunks: [],
  recordingStream: null,
  recAnalyser: null,
  recStartTime: null,
  recLocked: false,

  // ui
  activeTab: 'chats',
  isMobile: window.matchMedia('(max-width: 768px)').matches,
  darkMode: false,

  // auth flow
  pendingPhone: null,
  pendingPinId: null,
  setupAvatarData: null,

  // pinned chats
  pinnedChats: [],

  // misc
  toasts: []
};

// Update mobile flag on resize
window.addEventListener('resize', () => {
  AppState.isMobile = window.matchMedia('(max-width: 768px)').matches;
});

// Make available globally
window.firebaseConfig = firebaseConfig;
window.CLOUDINARY_CONFIG = CLOUDINARY_CONFIG;
window.TURN = TURN;
window.STUN_URLS = STUN_URLS;
window.LIVEKIT = LIVEKIT;
window.TERMII_CONFIG = TERMII_CONFIG;
window.db = db;
window.auth = auth;
window.messaging = messaging;
window.FCM_VAPID_KEY = FCM_VAPID_KEY;
window.firebaseReady = firebaseReady;
window.AppState = AppState;
