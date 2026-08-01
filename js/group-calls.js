/* =========================================================
   group-calls.js
   Group voice/video calls via LiveKit SFU
   Loads LiveKit client SDK from CDN dynamically.
   ========================================================= */

const GroupCalls = {
  room: null,
  localTrack: null,

  async ensureSDK() {
    if (window.LiveKitRoom) return true;
    return new Promise((resolve) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/livekit-client@2.5.7/dist/livekit-client.umd.js';
      s.onload = () => resolve(!!window.LivekitClient);
      s.onerror = () => resolve(false);
      document.head.appendChild(s);
    });
  },

  async startGroupCall(type) {
    const c = AppState.currentChat;
    if (!c || c.type !== 'group') { Utils.toast('Open a group chat first', 'error'); return; }

    const ok = await GroupCalls.ensureSDK();
    if (!ok) { Utils.toast('Could not load call SDK', 'error'); return; }

    const roomName = c.id;
    let token = '';
    try {
      const res = await fetch(`${TERMII_CONFIG.serverUrl}/api/getToken`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: AppState.uid, username: AppState.userProfile.username, roomName })
      });
      const data = await res.json();
      token = data.token;
    } catch (e) {
      Utils.toast('Could not get call token (server offline). Demo only.', 'error');
      // open a demo UI
      GroupCalls.openDemoRoom(type, c);
      return;
    }

    const LK = window.LivekitClient;
    const room = new LK.Room({ adaptiveStream: true, dynacast: true });
    GroupCalls.room = room;

    try {
      await room.connect(LIVEKIT.url, token);
      await room.localParticipant.setMicrophoneEnabled(true);
      if (type === 'video') await room.localParticipant.setCameraEnabled(true);
      GroupCalls.openRoomUI(type, c, room);
      // notify group
      await db.collection('fwa_group_calls').doc(roomName).set({
        chatId: c.id, groupName: c.groupName, type, roomId: roomName,
        callerId: AppState.uid, callerName: AppState.userProfile.username,
        status: 'active', participants: [AppState.uid],
        timestamp: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.error('livekit connect', e);
      Utils.toast('Failed to join call', 'error');
    }
  },

  openRoomUI(type, chat, room) {
    const screen = Utils.$('#call-screen');
    Utils.$('#call-name').textContent = chat.groupName;
    Utils.$('#call-status-text').textContent = 'Group call • ' + (room.numParticipants || 1) + ' in call';
    Utils.$('#call-avatar').src = chat.groupPhotoURL || '';
    Utils.show(screen);
    Calls.ringInterval = null;

    // render local video
    if (type === 'video') {
      const lv = Utils.$('#call-local-video');
      Utils.show(Utils.$('#call-video-container'));
      room.localParticipant.videoTrackPublications.forEach(pub => {
        pub.track.attach(lv);
      });
    }

    room.on('participantConnected', () => {
      Utils.$('#call-status-text').textContent = 'Group call • ' + room.numParticipants + ' in call';
    });
    room.on('participantDisconnected', () => {
      Utils.$('#call-status-text').textContent = 'Group call • ' + room.numParticipants + ' in call';
    });

    Utils.$('#call-end').onclick = async () => {
      await room.disconnect();
      GroupCalls.room = null;
      Utils.hide(screen);
      if (firebaseReady) {
        await db.collection('fwa_group_calls').doc(chat.id).set({ status: 'ended', endedAt: firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
      }
      if (AppState.isMobile) Utils.show(Utils.$('#bottom-nav'));
    };
  },

  openDemoRoom(type, chat) {
    Utils.$('#call-name').textContent = chat.groupName;
    Utils.$('#call-status-text').textContent = 'Demo group call (no server)';
    Utils.$('#call-avatar').src = chat.groupPhotoURL || '';
    Utils.show(Utils.$('#call-screen'));
    Utils.$('#call-end').onclick = () => {
      Utils.hide(Utils.$('#call-screen'));
      if (AppState.isMobile) Utils.show(Utils.$('#bottom-nav'));
    };
  }
};

window.GroupCalls = GroupCalls;
