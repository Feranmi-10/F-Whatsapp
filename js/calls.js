/* =========================================================
   calls.js
   1-on-1 WebRTC voice/video calls with Firestore signaling.
   Outgoing, incoming, active, mute/speaker/camera switch.
   ========================================================= */

const Calls = {
  iceConfig: {
    iceServers: [
      { urls: STUN_URLS },
      // Your Metered TURN relay
      { urls: TURN.urls, username: TURN.username, credential: TURN.credential },
      // OpenRelay — free PUBLIC TURN relay (reliable across networks, no account needed)
      { urls: ['turn:openrelay.metered.ca:80', 'turn:openrelay.metered.ca:443', 'turn:openrelay.metered.ca:443?transport=tcp'], username: 'openrelayproject', credential: 'openrelayproject' }
    ],
    iceCandidatePoolSize: 10,
    iceTransportPolicy: 'all'
  },
  callDoc: null,
  candidatesUnsub: null,
  callUnsub: null,
  isCaller: false,
  callType: 'voice',
  callPartner: null,
  timerInterval: null,
  ringInterval: null,
  _callerConnected: false,

  init() {
    Utils.$('#call-voice-btn').addEventListener('click', () => Calls.startCall('voice'));
    Utils.$('#call-video-btn').addEventListener('click', () => Calls.startCall('video'));
    Utils.$('#call-end').addEventListener('click', () => Calls.endCall('user'));
    Utils.$('#call-mute').addEventListener('click', () => Calls.toggleMute());
    Utils.$('#call-speaker').addEventListener('click', () => Calls.toggleSpeaker());
    Utils.$('#call-camera-toggle').addEventListener('click', () => Calls.toggleCamera());
    Utils.$('#call-switch-cam').addEventListener('click', () => Calls.switchCamera());
    Utils.$('#incoming-accept').addEventListener('click', () => Calls.acceptIncoming());
    Utils.$('#incoming-decline').addEventListener('click', () => Calls.declineIncoming());

    Calls.listenIncoming();
    Calls.loadCallHistory();
  },

  // ---------- Determine target ----------
  async startCall(type) {
    const c = AppState.currentChat;
    if (!c) return;
    if (c.type === 'group') {
      // route to group calls
      GroupCalls.startGroupCall(type);
      return;
    }
    Calls.callType = type;
    Calls.isCaller = true;
    let partner = AppState.currentChatPartner;
    if (!partner) {
      const partnerUid = c.participants.find(p => p !== AppState.uid);
      try {
        const doc = await db.collection('fwa_users').doc(partnerUid).get();
        partner = doc.exists ? { uid: partnerUid, ...doc.data() } : null;
        AppState.currentChatPartner = partner;
      } catch (e) { partner = null; }
    }
    Calls.callPartner = partner;
    if (!partner) { Utils.toast('Could not find user', 'error'); return; }

    // WhatsApp-style: log the call as the last message in this chat
    if (AppState.currentChatId) {
      Chat.sendMessage({ type: 'text', text: type === 'video' ? '📹 Video call' : '📞 Voice call' });
    }

    await Calls.setupLocalStream();
    Calls.showOutgoingUI(partner, type);
    await Calls.createOffer();
  },

  async setupLocalStream() {
    try {
      const constraints = {
        audio: true,
        video: Calls.callType === 'video' ? { facingMode: 'user' } : false
      };
      AppState.localStream = await navigator.mediaDevices.getUserMedia(constraints);
      if (Calls.callType === 'video') {
        const lv = Utils.$('#call-local-video');
        lv.srcObject = AppState.localStream;
      }
    } catch (e) {
      Utils.toast('Camera/Mic permission denied', 'error');
      throw e;
    }
  },

  showOutgoingUI(partner, type) {
    Utils.$('#call-avatar').src = partner.photoURL || '';
    Utils.$('#call-name').textContent = partner.username;
    Utils.$('#call-status-text').textContent = 'Calling...';
    Utils.hide(Utils.$('#call-timer'));
    Utils.toggle(Utils.$('#call-video-container'), type === 'video');
    Utils.toggle(Utils.$('#call-camera-toggle'), type === 'video');
    Utils.toggle(Utils.$('#call-switch-cam'), type === 'video');
    Utils.show(Utils.$('#call-screen'));
    // ring
    Calls.ringInterval = setInterval(() => Utils.playSound('ring'), 1500);
  },

  async createOffer() {
    const c = AppState.currentChat;
    const callId = Utils.privateChatId(c.participants[0], c.participants[1]) + '_call_' + Date.now();
    AppState.pc = new RTCPeerConnection(Calls.iceConfig);
    AppState.pc.oniceconnectionstatechange = () => {
      console.log('[call] ICE state:', AppState.pc && AppState.pc.iceConnectionState);
      if (AppState.pc && AppState.pc.iceConnectionState === 'failed') Utils.toast('Call failed to connect (network)', 'error');
    };
    AppState.pc.onicecandidate = e => {
      if (e.candidate) {
        db.collection('fwa_calls').doc(callId).collection('candidates').add({
          from: AppState.uid, candidate: e.candidate.toJSON(), timestamp: Date.now()
        });
      }
    };
    AppState.pc.ontrack = e => {
      AppState.remoteStream = e.streams[0];
      if (Calls.callType === 'video') {
        Utils.$('#call-remote-video').srcObject = e.streams[0];
      } else {
        // play audio
        const audio = new Audio();
        audio.srcObject = e.streams[0];
        audio.play().catch(() => {});
      }
    };
    AppState.localStream.getTracks().forEach(t => AppState.pc.addTrack(t, AppState.localStream));

    Calls.callDoc = callId;
    const offer = await AppState.pc.createOffer();
    await AppState.pc.setLocalDescription(offer);

    await db.collection('fwa_calls').doc(callId).set({
      callerId: AppState.uid,
      callerName: AppState.userProfile.username,
      callerPhoto: AppState.userProfile.photoURL || '',
      calleeId: Calls.callPartner.uid,
      calleeName: Calls.callPartner.username,
      calleePhoto: Calls.callPartner.photoURL || '',
      participants: [AppState.uid, Calls.callPartner.uid],
      type: Calls.callType,
      status: 'ringing',
      offer: { type: offer.type, sdp: offer.sdp },
      timestamp: firebase.firestore.FieldValue.serverTimestamp()
    });

    // Push the callee so they get notified even if the app is closed (needs FCM key)
    fetch(`${TERMII_CONFIG.serverUrl}/api/push`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientUid: Calls.callPartner.uid, title: AppState.userProfile.username, body: Calls.callType === 'video' ? 'Incoming video call' : 'Incoming voice call', data: { type: 'call', callId } })
    }).catch(() => {});

    // listen for answer + status
    Calls.callUnsub = db.collection('fwa_calls').doc(callId).onSnapshot(doc => {
      const data = doc.data();
      if (!data) return;
      if (data.status === 'answered') {
        clearInterval(Calls.ringInterval);
        // apply the callee's answer once
        if (data.answer && AppState.pc && !AppState.pc.currentRemoteDescription) {
          AppState.pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
        }
        // Caller transitions to the connected/active state (once) — stops showing "Calling..."
        if (!Calls._callerConnected) {
          Calls._callerConnected = true;
          Calls.startTimer();
          Calls.logCall(Calls.callPartner.username, Calls.callPartner.uid, Calls.callType, 'outgoing');
        }
      } else if (data.status === 'ended') {
        Calls.cleanup('Call ended');
      }
    });
    Calls.listenCandidates(callId, 'callee');
  },

  listenCandidates(callId, role) {
    if (Calls.candidatesUnsub) Calls.candidatesUnsub();
    Calls.candidatesUnsub = db.collection('fwa_calls').doc(callId).collection('candidates')
      .where('from', '!=', AppState.uid)
      .onSnapshot(snap => {
        snap.docChanges().forEach(change => {
          if (change.type === 'added') {
            const c = change.doc.data().candidate;
            if (AppState.pc && AppState.pc.remoteDescription) {
              AppState.pc.addIceCandidate(new RTCIceCandidate(c)).catch(() => {});
            }
          }
        });
      });
  },

  // ---------- Incoming call listener ----------
  // Single-field query (no composite index needed). We filter status client-side.
  listenIncoming() {
    if (!firebaseReady || !AppState.uid) return;
    if (Calls._incomingUnsub) Calls._incomingUnsub();
    Calls._incomingUnsub = db.collection('fwa_calls')
      .where('participants', 'array-contains', AppState.uid)
      .onSnapshot(snap => {
        snap.docChanges().forEach(change => {
          const data = change.doc.data();
          if (data.status === 'ringing' && data.calleeId === AppState.uid && data.callerId !== AppState.uid) {
            if (change.type === 'added' || change.type === 'modified') {
              if (!AppState.activeCall && Calls.currentIncomingId !== change.doc.id) {
                Calls.showIncoming(change.doc.id, data);
              }
            }
          }
          if (Calls.currentIncomingId === change.doc.id && (data.status === 'ended' || data.status === 'answered')) {
            clearInterval(Calls.ringInterval);
            Utils.hide(Utils.$('#incoming-call'));
            Calls.currentIncomingId = null;
          }
        });
      }, err => console.error('incoming calls snapshot', err));
  },

  currentIncomingId: null,
  showIncoming(callId, data) {
    if (AppState.activeCall) return; // busy
    Calls.currentIncomingId = callId;
    Calls.callType = data.type;
    Calls.isCaller = false;
    Calls.callPartner = { uid: data.callerId, username: data.callerName, photoURL: data.callerPhoto };
    Utils.$('#incoming-call-avatar').src = data.callerPhoto || '';
    Utils.$('#incoming-call-name').textContent = data.callerName;
    Utils.$('#incoming-call-type').textContent = `Incoming ${data.type} call...`;
    Utils.show(Utils.$('#incoming-call'));
    Notifications.onIncomingCall(data.callerName, data.type === 'video');
    Calls.ringInterval = setInterval(() => Utils.playSound('ring'), 1500);
  },

  async acceptIncoming() {
    clearInterval(Calls.ringInterval);
    Utils.hide(Utils.$('#incoming-call'));
    const callId = Calls.currentIncomingId;
    Utils.hide(Utils.$('#bottom-nav'));
    await Calls.setupLocalStream();
    Utils.$('#call-avatar').src = Calls.callPartner.photoURL || '';
    Utils.$('#call-name').textContent = Calls.callPartner.username;
    Utils.$('#call-status-text').textContent = 'Connecting...';
    Utils.toggle(Utils.$('#call-video-container'), Calls.callType === 'video');
    Utils.toggle(Utils.$('#call-camera-toggle'), Calls.callType === 'video');
    Utils.show(Utils.$('#call-screen'));

    const doc = await db.collection('fwa_calls').doc(callId).get();
    const data = doc.data();
    AppState.pc = new RTCPeerConnection(Calls.iceConfig);
    AppState.pc.oniceconnectionstatechange = () => {
      console.log('[call] ICE state:', AppState.pc && AppState.pc.iceConnectionState);
      if (AppState.pc && AppState.pc.iceConnectionState === 'failed') Utils.toast('Call failed to connect (network)', 'error');
    };
    AppState.pc.onicecandidate = e => {
      if (e.candidate) {
        db.collection('fwa_calls').doc(callId).collection('candidates').add({
          from: AppState.uid, candidate: e.candidate.toJSON(), timestamp: Date.now()
        });
      }
    };
    AppState.pc.ontrack = e => {
      AppState.remoteStream = e.streams[0];
      if (Calls.callType === 'video') Utils.$('#call-remote-video').srcObject = e.streams[0];
      else { const a = new Audio(); a.srcObject = e.streams[0]; a.play().catch(() => {}); }
    };
    AppState.localStream.getTracks().forEach(t => AppState.pc.addTrack(t, AppState.localStream));

    await AppState.pc.setRemoteDescription(new RTCSessionDescription(data.offer));
    const answer = await AppState.pc.createAnswer();
    await AppState.pc.setLocalDescription(answer);
    await db.collection('fwa_calls').doc(callId).set({
      status: 'answered', answer: { type: answer.type, sdp: answer.sdp }
    }, { merge: true });
    Calls.callDoc = callId;
    Calls.startTimer();
    Calls.listenCandidates(callId, 'caller');

    // log to call history
    Calls.logCall(data.callerName, data.callerId, Calls.callType, 'incoming');
  },

  declineIncoming() {
    clearInterval(Calls.ringInterval);
    Utils.hide(Utils.$('#incoming-call'));
    if (Calls.currentIncomingId) {
      db.collection('fwa_calls').doc(Calls.currentIncomingId).set({
        status: 'ended', endedBy: AppState.uid, endedAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    }
    Calls.currentIncomingId = null;
  },

  startTimer() {
    Utils.$('#call-status-text').textContent = '';
    Utils.show(Utils.$('#call-timer'));
    AppState.callStartTime = Date.now();
    clearInterval(Calls.timerInterval);
    Calls.timerInterval = setInterval(() => {
      const secs = (Date.now() - AppState.callStartTime) / 1000;
      Utils.$('#call-timer').textContent = Utils.formatDuration(secs);
    }, 1000);
    AppState.activeCall = Calls.callDoc;
  },

  // ---------- In-call controls ----------
  toggleMute() {
    if (!AppState.localStream) return;
    const track = AppState.localStream.getAudioTracks()[0];
    track.enabled = !track.enabled;
    Utils.$('#call-mute').classList.toggle('active', !track.enabled);
  },
  toggleSpeaker() {
    Utils.$('#call-speaker').classList.toggle('active');
    // browser speaker selection is limited; toggle video display
  },
  toggleCamera() {
    if (!AppState.localStream) return;
    AppState.localStream.getVideoTracks().forEach(t => t.enabled = !t.enabled);
    Utils.$('#call-camera-toggle').classList.toggle('active', !AppState.localStream.getVideoTracks()[0]?.enabled);
  },
  async switchCamera() {
    if (!AppState.localStream) return;
    const track = AppState.localStream.getVideoTracks()[0];
    const sender = AppState.pc?.getSenders().find(s => s.track && s.track.kind === 'video');
    const newFacing = track.getSettings().facingMode === 'user' ? 'environment' : 'user';
    const newStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: newFacing } });
    const newTrack = newStream.getVideoTracks()[0];
    if (sender) sender.replaceTrack(newTrack);
    track.stop();
    AppState.localStream.removeTrack(track);
    AppState.localStream.addTrack(newTrack);
    Utils.$('#call-local-video').srcObject = AppState.localStream;
  },

  // ---------- End call ----------
  endCall(byUser = true) {
    if (Calls.callDoc && firebaseReady) {
      db.collection('fwa_calls').doc(Calls.callDoc).set({
        status: 'ended',
        endedBy: AppState.uid,
        endedAt: firebase.firestore.FieldValue.serverTimestamp(),
        duration: AppState.callStartTime ? Math.floor((Date.now() - AppState.callStartTime) / 1000) : 0
      }, { merge: true });
    }
    Calls.cleanup(byUser ? 'Call ended' : null);
    if (byUser) Utils.toast('Call ended', 'default');
  },

  cleanup(statusMsg) {
    clearInterval(Calls.timerInterval);
    clearInterval(Calls.ringInterval);
    if (Calls.callUnsub) { Calls.callUnsub(); Calls.callUnsub = null; }
    if (Calls.candidatesUnsub) { Calls.candidatesUnsub(); Calls.candidatesUnsub = null; }
    if (AppState.pc) { AppState.pc.close(); AppState.pc = null; }
    if (AppState.localStream) {
      AppState.localStream.getTracks().forEach(t => t.stop());
      AppState.localStream = null;
    }
    Utils.hide(Utils.$('#call-screen'));
    Utils.hide(Utils.$('#call-video-container'));
    Utils.hide(Utils.$('#call-timer'));
    if (AppState.isMobile && AppState.activeTab === 'chats') Utils.show(Utils.$('#bottom-nav'));
    AppState.activeCall = null;
    Calls.callDoc = null;
    Calls.currentIncomingId = null;
    Calls._callerConnected = false;
    Calls.loadCallHistory();
  },

  // ---------- Call history ----------
  async logCall(name, uid, type, direction) {
    if (!firebaseReady) return;
    try {
      await db.collection('fwa_call_logs').add({
        userId: AppState.uid,
        withName: name, withUid: uid, type, direction,
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
        duration: AppState.callStartTime ? Math.floor((Date.now() - AppState.callStartTime) / 1000) : 0
      });
    } catch (e) {}
  },

  async loadCallHistory() {
    const list = Utils.$('#call-list');
    if (!firebaseReady || !AppState.uid) {
      list.innerHTML = '<div class="chat-list-empty">No recent calls.</div>';
      return;
    }
    // --- Contacts you can call (with voice + video icons) ---
    let html = '<div class="call-section-title">Start new call</div>';
    const contacts = (Groups.contacts || []).filter(c => c.registered && c.uid);
    if (contacts.length === 0) {
      html += '<div class="chat-list-empty" style="padding:14px">No contacts to call yet. Add contacts from the Chats tab.</div>';
    } else {
      contacts.forEach(c => {
        const disp = c.name || c.username || 'User';
        const av = c.photoURL
          ? `<img class="contact-avatar" src="${c.photoURL}" />`
          : `<div class="contact-avatar ${Utils.avatarColor(disp)}" style="display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(disp)}</div>`;
        const dd = `data-uid="${c.uid}" data-name="${Utils.escapeHtml(disp)}" data-photo="${c.photoURL || ''}"`;
        html += `<div class="call-contact">${av}<div class="call-contact-name">${Utils.escapeHtml(disp)}</div>
          <button class="icon-btn call-act" ${dd} data-type="voice" title="Voice call">📞</button>
          <button class="icon-btn call-act" ${dd} data-type="video" title="Video call">📹</button></div>`;
      });
    }
    // --- Call history ---
    html += '<div class="call-section-title">Recent</div>';
    try {
      const snap = await db.collection('fwa_call_logs').where('userId', '==', AppState.uid).orderBy('timestamp', 'desc').limit(50).get().catch(() => null);
      if (!snap || snap.empty) {
        html += '<div class="chat-list-empty" style="padding:14px">No recent calls.</div>';
      } else {
        snap.docs.forEach(d => {
          const c = d.data();
          const isMissed = c.direction === 'incoming' && !c.duration;
          const dur = c.duration ? ' · ' + Utils.formatDuration(c.duration) : '';
          html += `<div class="call-item">
            <div class="call-item-icon ${Utils.avatarColor(c.withName)}" style="display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(c.withName)}</div>
            <div class="call-item-main"><div class="call-item-name">${Utils.escapeHtml(c.withName)}</div>
              <div class="call-item-info ${isMissed ? 'missed' : ''}"><span>${c.direction === 'incoming' ? '↙️' : '↗️'}</span> ${Utils.formatChatListTime(c.timestamp)}${dur}</div></div>
            <button class="icon-btn call-act" data-uid="${c.withUid || ''}" data-name="${Utils.escapeHtml(c.withName)}" data-photo="" data-type="${c.type === 'video' ? 'video' : 'voice'}" title="Call back">${c.type === 'video' ? '📹' : '📞'}</button>
          </div>`;
        });
      }
    } catch (e) { /* ignore */ }
    list.innerHTML = html;
    list.querySelectorAll('.call-act').forEach(btn => {
      btn.onclick = () => {
        const c = { uid: btn.dataset.uid, username: btn.dataset.name, photoURL: btn.dataset.photo || '', registered: true };
        Calls.callContact(c, btn.dataset.type || 'voice');
      };
    });
  },

  // Start a call with a contact straight from the Calls page (ensures a chat exists first)
  async callContact(contact, type) {
    if (!contact || !contact.uid) { Utils.toast('Contact unavailable', 'error'); return; }
    const chatId = Utils.privateChatId(AppState.uid, contact.uid);
    if (firebaseReady) {
      try {
        const ref = db.collection('fwa_chats').doc(chatId);
        const d = await ref.get();
        if (!d.exists) {
          await ref.set({
            participants: [AppState.uid, contact.uid], type: 'private',
            createdAt: firebase.firestore.FieldValue.serverTimestamp(),
            lastMessageTime: firebase.firestore.FieldValue.serverTimestamp(),
            unreadCount: {}, typing: {}, mutedBy: [], disappearing: 'off',
            meta: {
              [AppState.uid]: { name: AppState.userProfile.username, photo: AppState.userProfile.photoURL || '' },
              [contact.uid]: { name: contact.username || '', photo: contact.photoURL || '' }
            }
          });
        }
      } catch (e) { /* ignore */ }
    }
    AppState.currentChatId = chatId;
    AppState.currentChat = { id: chatId, participants: [AppState.uid, contact.uid], type: 'private' };
    AppState.currentChatPartner = { uid: contact.uid, username: contact.username, photoURL: contact.photoURL };
    await Calls.startCall(type);
  }
};

window.Calls = Calls;
