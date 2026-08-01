/* =========================================================
   chat.js
   Real-time messaging, chat list, message rendering,
   read receipts, typing indicators, context menu
   ========================================================= */

const Chat = {
  chats: [],            // chat list data
  messages: {},         // { chatId: [msgs] }
  unsubChats: null,
  unsubMessages: {},
  unsubTyping: {},
  deliveryListeners: {},
  lastDateKey: {},

  init() {
    // search
    Utils.$('#chat-search').addEventListener('input', Utils.debounce(e => {
      AppState.searchQuery = e.target.value.toLowerCase();
      Chat.renderChatList();
    }, 200));
    // filter tabs
    Utils.$$('.filter-tab').forEach(t => t.addEventListener('click', () => {
      Utils.$$('.filter-tab').forEach(x => x.classList.remove('active'));
      t.classList.add('active');
      AppState.chatFilter = t.dataset.filter;
      Chat.renderChatList();
    }));
    // message input
    const input = Utils.$('#message-input');
    input.addEventListener('input', () => {
      Utils.toggle(Utils.$('#send-btn'), input.value.trim().length > 0);
      Utils.toggle(Utils.$('#mic-btn'), input.value.trim().length === 0);
      Chat.setTyping(input.value.length > 0);
    });
    input.addEventListener('keypress', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        Chat.handleSend();
      }
    });
    Utils.$('#send-btn').addEventListener('click', () => Chat.handleSend());
    // mic — tap to start recording, then use the recording bar to send/cancel.
    // Works reliably on both desktop (mouse) and mobile (touch) without hold gestures.
    Utils.$('#mic-btn').addEventListener('click', () => Chat.toggleRecord());
    Utils.$('#rec-send').addEventListener('click', () => Media.stopRecording(true));
    Utils.$('#rec-cancel').addEventListener('click', () => Media.cancelRecording());

    // attach
    Utils.$('#attach-btn').addEventListener('click', e => { e.stopPropagation(); Utils.toggle(Utils.$('#attach-popover')); });
    Utils.$$('.attach-item').forEach(b => b.addEventListener('click', e => { e.stopPropagation(); Chat.onAttach(b.dataset.type); }));
    Utils.$('#image-input').addEventListener('change', e => Chat.onImagesPicked(e));
    Utils.$('#document-input').addEventListener('change', e => Chat.onDocumentsPicked(e));
    Utils.$('#audio-input').addEventListener('change', e => { const f = e.target.files[0]; if (f) Media.sendAudio(f); });
    Utils.$('#emoji-btn').addEventListener('click', () => Chat.toggleEmojiPicker());
    Utils.$('#reply-cancel').addEventListener('click', () => Chat.cancelReply());

    // header
    Utils.$('#back-to-list').addEventListener('click', () => Chat.closeChat());
    Utils.$('#chat-menu-btn').addEventListener('click', e => { e.stopPropagation(); Utils.toggle(Utils.$('#chat-dropdown')); });
    Utils.$('#chat-header-info').addEventListener('click', () => Profile.showContactInfo());
    Utils.$$('#chat-dropdown .dropdown-item').forEach(it => it.addEventListener('click', () => Chat.onDropdown(it)));
    document.addEventListener('click', e => {
      if (!e.target.closest('#chat-menu-btn') && !e.target.closest('#chat-dropdown')) Utils.hide(Utils.$('#chat-dropdown'));
      if (!e.target.closest('#attach-btn') && !e.target.closest('#attach-popover')) Utils.hide(Utils.$('#attach-popover'));
    });

    // keyboard shortcuts
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') { e.preventDefault(); Chat.openNewChatModal(); }
      if (e.key === 'Escape') Chat.closeOverlays();
    });
  },

  toggleRecord() {
    if (AppState.mediaRecorder && AppState.mediaRecorder.state === 'recording') {
      Media.stopRecording(true);
    } else {
      Media.startRecording();
    }
  },

  // ---------- Delivery receipts (turns single ✓ into double ✓✓ once delivered) ----------
  // For each chat, listen for incoming messages that are still 'sent' and mark them 'delivered'.
  setupDeliveryListeners() {
    if (!firebaseReady || !AppState.uid) return;
    Chat.chats.forEach(c => {
      if (Chat.deliveryListeners[c.id]) return;
      try {
        Chat.deliveryListeners[c.id] = db.collection('fwa_chats').doc(c.id).collection('messages')
          .where('status', '==', 'sent')
          .onSnapshot(snap => {
            const updates = [];
            snap.docs.forEach(d => {
              if (d.data().senderId !== AppState.uid) updates.push(d.ref.update({ status: 'delivered' }));
            });
            if (updates.length) {
              Promise.all(updates).catch(() => {});
              const chat = Chat.chats.find(x => x.id === c.id);
              if (chat && chat.lastMessageStatus !== 'read') {
                db.collection('fwa_chats').doc(c.id).set({ lastMessageStatus: 'delivered' }, { merge: true }).catch(() => {});
              }
            }
          }, () => {});
      } catch (e) { /* ignore */ }
    });
  },

  // ---------- Load chat list ----------
  loadChats() {
    if (!firebaseReady || !AppState.currentUser) { Chat.renderChatList(); return; }
    if (Chat.unsubChats) Chat.unsubChats();
    Chat.unsubChats = db.collection('fwa_chats')
      .where('participants', 'array-contains', AppState.uid)
      .onSnapshot(snap => {
        Chat.chats = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        // load pinned from localStorage
        AppState.pinnedChats = JSON.parse(localStorage.getItem('fwhatsapp_pinned') || '[]');
        Chat.renderChatList();
        Chat.updateUnreadBadge();
        Chat.setupDeliveryListeners();
      }, err => console.error('chats snapshot', err));
  },

  renderChatList() {
    const list = Utils.$('#chat-list');
    // Hide legacy / orphan chats whose partner no longer exists in the DB
    let chats = Chat.chats.slice().filter(c => !c._orphan);
    // filter
    if (AppState.chatFilter === 'unread') {
      chats = chats.filter(c => (c.unreadCount && c.unreadCount[AppState.uid]) > 0);
    } else if (AppState.chatFilter === 'groups') {
      chats = chats.filter(c => c.type === 'group');
    }
    // search
    if (AppState.searchQuery) {
      chats = chats.filter(c => {
        const name = Chat.chatDisplayName(c).toLowerCase();
        const lm = (c.lastMessage || '').toLowerCase();
        return name.includes(AppState.searchQuery) || lm.includes(AppState.searchQuery);
      });
    }
    // sort: pinned first, then by lastMessageTime
    chats.sort((a, b) => {
      const pa = AppState.pinnedChats.includes(a.id) ? 1 : 0;
      const pb = AppState.pinnedChats.includes(b.id) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      const ta = a.lastMessageTime?.toMillis?.() || a.lastMessageTime?.getTime?.() || 0;
      const tb = b.lastMessageTime?.toMillis?.() || b.lastMessageTime?.getTime?.() || 0;
      return tb - ta;
    });

    if (chats.length === 0) {
      list.innerHTML = '<div class="chat-list-empty">No chats yet. Tap the pencil to start chatting.</div>';
      return;
    }
    list.innerHTML = '';
    chats.forEach(c => list.appendChild(Chat.buildChatItem(c)));
  },

  buildChatItem(c) {
    const isGroup = c.type === 'group';
    const name = Chat.chatDisplayName(c);
    const otherUid = !isGroup && c.participants ? c.participants.find(p => p !== AppState.uid) : null;
    const photo = isGroup ? c.groupPhotoURL : ((c._partner && c._partner.photoURL) || (c.meta && otherUid && c.meta[otherUid] && c.meta[otherUid].photo));
    const time = Utils.formatChatListTime(c.lastMessageTime);
    const unread = c.unreadCount && c.unreadCount[AppState.uid] || 0;
    const muted = c.mutedBy && c.mutedBy.includes(AppState.uid);
    const pinned = AppState.pinnedChats.includes(c.id);
    const item = Utils.el('div', { class: 'chat-item' + (c.id === AppState.currentChatId ? ' active' : ''), dataset: { id: c.id } });

    // avatar
    let avatarHtml;
    if (photo) avatarHtml = `<img class="chat-avatar" src="${photo}" alt="" />`;
    else avatarHtml = `<div class="chat-avatar-placeholder ${Utils.avatarColor(name)}">${Utils.initials(name)}</div>`;

    // last message preview
    const lastSender = c.lastMessageSender && c.lastMessageSender !== AppState.uid;
    let preview = Utils.escapeHtml(c.lastMessage || '');
    if (c.lastMessageType === 'image') preview = '📷 Photo';
    else if (c.lastMessageType === 'voice') preview = '🎤 Voice message';
    else if (c.lastMessageType === 'document') preview = '📄 Document';
    else if (c.lastMessageType === 'audio') preview = '🎵 Audio';
    if (lastSender && c.lastMessage && c.lastMessageType === 'text') preview = preview;

    // status tick for own last message
    let tick = '';
    if (!lastSender && c.lastMessage) {
      const st = c.lastMessageStatus || 'sent';
      const cls = st === 'read' ? 'read' : '';
      tick = `<span class="tick ${cls}">${st === 'sent' ? Icons.tickSingle : Icons.tickDouble}</span>`;
    }

    item.innerHTML = `
      <div class="avatar-wrap">${avatarHtml}</div>
      <div class="chat-item-main">
        <div class="chat-item-row">
          <div class="chat-item-name">${Utils.escapeHtml(name)}</div>
          <div class="chat-item-meta">
            <span class="chat-item-time">${time}</span>
            ${unread > 0 ? `<span class="unread-badge">${unread > 99 ? '99+' : unread}</span>` : ''}
          </div>
        </div>
        <div class="chat-item-preview">
          <div class="chat-item-lastmsg">${tick} ${preview}</div>
          ${muted ? '<span class="muted-icon">🔕</span>' : (pinned ? '<svg class="pin-icon" viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M16 9V4l1-1H7l1 1v5l-2 2v2h6v6l1 1 1-1v-6h4v-2z"/></svg>' : '')}
        </div>
      </div>`;
    item.addEventListener('click', () => Chat.openChat(c.id));
    return item;
  },

  chatDisplayName(c) {
    if (c.type === 'group') return c.groupName || 'Group';
    if (c._partner && c._partner.username) return c._partner.username;
    // Instant name from the denormalized meta stored on the chat doc (no extra fetch / no flash)
    if (c.meta) {
      const other = Object.keys(c.meta).find(k => k !== AppState.uid);
      if (other && c.meta[other] && c.meta[other].name) return c.meta[other].name;
    }
    if (c._cachedName && c._cachedName !== 'Unknown user') return c._cachedName;
    // Neutral placeholder until the partner resolves (never a raw UID)
    return '';
  },

  async resolvePartnerNames() {
    for (const c of Chat.chats) {
      if (c.type === 'group') continue;
      if (c._partner) continue;
      const partnerUid = c.participants.find(p => p !== AppState.uid);
      if (!partnerUid) { c._orphan = true; continue; }
      try {
        const doc = await db.collection('fwa_users').doc(partnerUid).get();
        if (doc.exists && doc.data().username) {
          c._partner = doc.data();
          c._cachedName = c._partner.username;
        } else {
          // legacy / orphan chat — partner missing or has no name
          c._orphan = true;
          c._cachedName = 'Unknown user';
        }
      } catch (e) {
        c._cachedName = 'Unknown user';
      }
    }
    Chat.renderChatList();
  },

  // ---------- Open a chat ----------
  async openChat(chatId) {
    Chat.closeChat(true);
    AppState.currentChatId = chatId;
    document.body.classList.add('chat-open');
    Utils.show(Utils.$('#chat-active'));
    Utils.hide(Utils.$('#chat-empty'));
    if (AppState.isMobile) Utils.hide(Utils.$('#bottom-nav'));
    Utils.hide(Utils.$('#main-fab'));

    // get chat data
    const c = Chat.chats.find(x => x.id === chatId);
    AppState.currentChat = c || null;
    if (c) {
      Chat.renderHeader(c);
      // resolve partner for private chat
      if (c.type !== 'group' && !c._partner) {
        const partnerUid = c.participants.find(p => p !== AppState.uid);
        try {
          const doc = await db.collection('fwa_users').doc(partnerUid).get();
          c._partner = doc.exists ? doc.data() : null;
          AppState.currentChatPartner = c._partner;
          Chat.renderHeader(c);
        } catch (e) {}
      } else if (c.type !== 'group') {
        AppState.currentChatPartner = c._partner;
      }
    }

    Chat.renderChatList();
    Chat.loadMessages(chatId);
    Chat.listenTyping(chatId);
    Chat.markRead(chatId);

    // clear notifications
    if ('Notification' in window) Notification;
  },

  renderHeader(c) {
    const isGroup = c.type === 'group';
    const name = Chat.chatDisplayName(c);
    const otherUid = !isGroup && c.participants ? c.participants.find(p => p !== AppState.uid) : null;
    const photo = isGroup ? c.groupPhotoURL : ((c._partner && c._partner.photoURL) || (c.meta && otherUid && c.meta[otherUid] && c.meta[otherUid].photo));
    Utils.$('#chat-header-name').textContent = name;
    const av = Utils.$('#chat-header-avatar');
    if (photo) { av.src = photo; av.style.display = ''; av.style.cursor = 'pointer'; }
    else { av.style.display = 'none'; av.style.cursor = 'default'; }
    // Tap avatar / name to view the profile picture fullscreen
    av.onclick = () => {
      if (photo) {
        Utils.$('#ppv-image').src = photo;
        Utils.$('#ppv-name').textContent = name;
        Utils.show(Utils.$('#profile-pic-viewer'));
      }
    };
    Utils.$('#chat-header-status').textContent = isGroup ? 'Tap for group info' : (c._partner ? 'tap here for contact info' : '');
  },

  loadMessages(chatId) {
    if (Chat.unsubMessages[chatId]) Chat.unsubMessages[chatId]();
    const msgs = Utils.$('#chat-messages');
    // keep encryption notice, clear rest
    Utils.$$('.message, .date-divider, .new-msg-divider', msgs).forEach(n => n.remove());
    Chat.lastDateKey[chatId] = null;

    if (!firebaseReady) { Chat.renderDemoWelcome(); return; }

    Chat.unsubMessages[chatId] = db.collection('fwa_chats').doc(chatId)
      .collection('messages').orderBy('timestamp', 'asc').limitToLast(200)
      .onSnapshot(snap => {
        const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        Chat.messages[chatId] = list;
        Chat.renderMessages(chatId, list);
        Chat.markRead(chatId);
      }, err => console.error('messages snapshot', err));
  },

  renderDemoWelcome() {
    const msgs = Utils.$('#chat-messages');
    const welcome = Utils.el('div', { class: 'message in' }, '');
    welcome.innerHTML = `<div class="bubble"><div class="bubble-text">👋 Welcome to F-Whatsapp demo mode!

Your data is stored locally. Sign in friends on the same network to test real-time chat.</div></div>`;
    msgs.appendChild(welcome);
  },

  renderMessages(chatId, list) {
    const msgs = Utils.$('#chat-messages');
    const wasNearBottom = msgs.scrollHeight - msgs.scrollTop - msgs.clientHeight < 200;
    // remove existing messages
    Utils.$$('.message, .date-divider, .new-msg-divider', msgs).forEach(n => n.remove());

    let prevDate = null;
    list.forEach(m => {
      if (m.deleted) return;
      const t = m.timestamp?.toDate?.() || (m.timestamp instanceof Date ? m.timestamp : new Date());
      const dKey = t.toDateString();
      if (dKey !== prevDate) {
        msgs.appendChild(Utils.el('div', { class: 'date-divider' }, Chat.dateLabel(t)));
        prevDate = dKey;
      }
      msgs.appendChild(Chat.buildMessage(m));
    });
    if (wasNearBottom) msgs.scrollTop = msgs.scrollHeight;
  },

  dateLabel(d) {
    const today = new Date();
    if (d.toDateString() === today.toDateString()) return 'Today';
    const y = new Date(today); y.setDate(today.getDate() - 1);
    if (d.toDateString() === y.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  },

  buildMessage(m) {
    const out = m.senderId === AppState.uid;
    const wrap = Utils.el('div', { class: 'message ' + (out ? 'out' : 'in'), dataset: { id: m.id } });

    let inner = '';
    // group chats: show the sender's name above incoming messages
    if (!out && AppState.currentChat && AppState.currentChat.type === 'group' && m.senderName) {
      inner += `<div class="msg-sender" style="color:${Utils.senderColor(m.senderName)}">${Utils.escapeHtml(m.senderName)}</div>`;
    }
    // reply quote
    if (m.replyTo && m.replyText) {
      inner += `<div class="reply-quote"><div class="rq-name">${Utils.escapeHtml(m.replyName || '')}</div><div class="rq-text">${Utils.escapeHtml(m.replyText || '')}</div></div>`;
    }

    // body by type
    if (m.type === 'image') {
      const opened = m.viewOnce && m.viewOnceOpened;
      const localNote = m.imageLocal ? '<div class="caption" style="color:var(--text-secondary);font-size:11px">⚠️ Local preview (not uploaded)</div>' : '';
      if (m.viewOnce) {
        inner += `<div class="view-once-wrap" data-msg-action="viewonce"><div class="bubble" style="padding:30px;display:flex;align-items:center;gap:8px"><span style="font-size:24px">${opened ? '🔒' : '📷'}</span><span>${opened ? 'Photo expired' : 'View once photo — tap to view'}</span></div></div>`;
      } else {
        inner += `<div data-msg-action="openimage"><img class="msg-image" src="${m.imageURL}" alt="photo" loading="lazy" /></div>`;
      }
      if (m.caption) inner += `<div class="caption">${Utils.formatMessageText(m.caption)}</div>`;
      inner += localNote;
    } else if (m.type === 'voice') {
      if (m.viewOnce) {
        inner += `<div class="view-once-wrap" data-msg-action="viewonce"><div class="bubble" style="display:flex;align-items:center;gap:8px"><span style="font-size:24px">${m.viewOnceOpened ? '🔒' : '🎤'}</span><span>${m.viewOnceOpened ? 'Voice message expired' : 'View once voice — tap to view'}</span></div></div>`;
      } else {
        const bars = (m.waveform || new Array(32).fill(6)).map(h => `<div class="bar" style="height:${Math.min(26, h)}px"></div>`).join('');
        inner += `<div class="bubble voice-msg">
          <audio class="voice-audio hidden" src="${m.voiceURL}"></audio>
          <button class="voice-play-btn" data-msg-action="playvoice">${Icons.play}</button>
          <div class="voice-waveform">${bars}</div>
          <div class="voice-duration">${m.voiceDuration || '0:00'}</div>
        </div>`;
      }
    } else if (m.type === 'document' || m.type === 'audio') {
      const ext = (m.documentName || '').split('.').pop().toUpperCase().slice(0, 4);
      inner += `<a class="doc-msg" href="${m.documentURL}" target="_blank" download><div class="doc-icon">${m.type === 'audio' ? '🎵' : '📄'}</div><div class="doc-info"><div class="doc-name">${Utils.escapeHtml(m.documentName || 'file')}</div><div class="doc-size">${ext} • ${Utils.formatFileSize(m.documentSize)}</div></div></a>`;
    } else {
      // text
      inner += `<div class="bubble-text">${Utils.formatMessageText(m.text || '')}</div>`;
    }

    // reactions
    if (m.reactions && Object.keys(m.reactions).length > 0) {
      let chips = '';
      for (const [emoji, uids] of Object.entries(m.reactions)) {
        if (uids && uids.length) chips += `<span class="reaction-chip" data-msg-action="react">${emoji}<span class="rc-count">${uids.length}</span></span>`;
      }
      if (chips) inner += `<div class="msg-reactions">${chips}</div>`;
    }

    // forwarded
    if (m.forwarded) inner = `<div style="font-size:12px;color:var(--text-secondary)"><svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" style="display:inline-block;vertical-align:middle"><path d="M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z"/></svg> Forwarded</div>` + inner;

    const edited = m.edited ? '<span class="edited-tag">Edited</span>' : '';
    const meta = out ? Chat.outgoingTick(m.status) : '';
    inner += `<div class="msg-meta">${edited} <span class="time">${Utils.formatTime(m.timestamp)}</span>${meta}</div>`;

    wrap.innerHTML = `<div class="bubble">${inner}</div>`;

    // event handlers
    wrap.addEventListener('contextmenu', e => { e.preventDefault(); ChatFeatures.showContextMenu(e, m, wrap); });
    wrap.addEventListener('longpress', e => { ChatFeatures.showContextMenu({ clientX: e.detail?.x || e.clientX, clientY: e.detail?.y || e.clientY, preventDefault(){} }, m, wrap); });
    wrap.addEventListener('dblclick', () => ChatFeatures.quickReact(m));

    // action delegation
    wrap.addEventListener('click', e => {
      const act = e.target.closest('[data-msg-action]');
      if (!act) return;
      const a = act.dataset.msgAction;
      if (a === 'playvoice') Media.toggleVoice(act);
      else if (a === 'openimage') ChatFeatures.openImage(m.imageURL);
      else if (a === 'viewonce') Media.openViewOnce(wrap, m);
      else if (a === 'react') ChatFeatures.showReactionPicker(e, m, wrap);
    });

    return wrap;
  },

  outgoingTick(status) {
    if (status === 'read') return `<span class="tick-check read">${Icons.tickDouble}</span>`;
    if (status === 'delivered') return `<span class="tick-check">${Icons.tickDouble}</span>`;
    return `<span class="tick-check">${Icons.tickSingle}</span>`;
  },

  closeChat(keepBody) {
    if (AppState.currentChatId && Chat.unsubMessages[AppState.currentChatId]) {
      // keep listener but we can detach
    }
    AppState.currentChatId = null;
    document.body.classList.remove('chat-open');
    if (!keepBody) {
      Utils.hide(Utils.$('#chat-active'));
      Utils.show(Utils.$('#chat-empty'));
      if (AppState.isMobile) Utils.show(Utils.$('#bottom-nav'));
      AppLayout.showFab();
    }
  },

  // ---------- Send message ----------
  async handleSend() {
    const input = Utils.$('#message-input');
    const text = input.value.trim();
    if (!text) return;
    // Edit mode: update the existing message instead of sending a new one
    if (AppState.editingMessage) {
      const msg = AppState.editingMessage;
      AppState.editingMessage = null;
      input.value = '';
      Utils.toggle(Utils.$('#send-btn'), false);
      Utils.toggle(Utils.$('#mic-btn'), true);
      Utils.hide(Utils.$('#reply-preview'));
      if (text !== msg.text) await Chat.updateMessage(msg.id, { text, edited: true });
      return;
    }
    input.value = '';
    Utils.toggle(Utils.$('#send-btn'), false);
    Utils.toggle(Utils.$('#mic-btn'), true);
    Chat.setTyping(false);
    await Chat.sendMessage({ type: 'text', text });
    Chat.cancelReply();
  },

  // Show the "editing" bar above the input and pre-fill it
  showEditBar(msg) {
    AppState.editingMessage = msg;
    AppState.replyTo = null;
    const bar = Utils.$('#reply-preview');
    Utils.$('#reply-preview-icon').textContent = '✏️';
    Utils.$('#reply-preview-name').textContent = 'Editing';
    Utils.$('#reply-preview-text').textContent = (msg.text || '[Media]').slice(0, 60);
    Utils.show(bar);
    const input = Utils.$('#message-input');
    input.value = msg.text || '';
    input.focus();
    Utils.toggle(Utils.$('#send-btn'), true);
    Utils.toggle(Utils.$('#mic-btn'), false);
  },

  async sendMessage(partial) {
    if (!AppState.currentChatId) return;
    const chatId = AppState.currentChatId;
    const msg = {
      senderId: AppState.uid,
      senderName: AppState.userProfile.username,
      timestamp: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      status: 'sent',
      deleted: false,
      edited: false,
      starred: false,
      reactions: {},
      ...partial
    };
    if (AppState.replyTo) {
      msg.replyTo = AppState.replyTo.id;
      msg.replyText = (AppState.replyTo.text || AppState.replyTo.caption || AppState.replyTo.documentName || '[Media]').slice(0, 60);
      msg.replyName = AppState.replyTo.senderName || '';
    }
    // optimistic local render for non-firebase
    if (!firebaseReady) {
      if (!Chat.messages[chatId]) Chat.messages[chatId] = [];
      Chat.messages[chatId].push({ ...msg, id: Utils.genId(), timestamp: new Date() });
      Chat.renderMessages(chatId, Chat.messages[chatId]);
      Utils.playSound('sent');
      return;
    }
    try {
      const ref = await db.collection('fwa_chats').doc(chatId).collection('messages').add(msg);
      // update chat meta
      const lastType = msg.type;
      const chatRef = db.collection('fwa_chats').doc(chatId);
      // Increment unread count for every OTHER participant (so the badge + Unread tab work).
      // Nested-object form (reliable with set+merge — preserves other participants' counts).
      const participants = (AppState.currentChat && AppState.currentChat.participants) || [];
      const unreadInc = {};
      participants.forEach(p => { if (p !== AppState.uid) unreadInc[p] = firebase.firestore.FieldValue.increment(1); });
      chatRef.set({
        lastMessage: msg.text || (lastType === 'image' ? '📷 Photo' : lastType === 'voice' ? '🎤 Voice message' : lastType === 'document' ? '📄 Document' : ''),
        lastMessageTime: msg.timestamp,
        lastMessageSender: msg.senderId,
        lastMessageStatus: 'sent',
        lastMessageType: lastType,
        // keep the sender's cached info fresh so the partner sees the right name/photo
        meta: { [AppState.uid]: { name: AppState.userProfile.username, photo: AppState.userProfile.photoURL || '' } },
        unreadCount: unreadInc
      }, { merge: true });
      // Fire-and-forget push to recipients (delivers to closed apps once FCM key is set)
      participants.forEach(p => {
        if (p !== AppState.uid) {
          const preview = msg.text || (lastType === 'image' ? '📷 Photo' : lastType === 'voice' ? '🎤 Voice message' : lastType === 'document' ? '📄 Document' : 'New message');
          fetch(`${TERMII_CONFIG.serverUrl}/api/push`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ recipientUid: p, title: AppState.userProfile.username, body: preview, data: { chatId, type: 'message' } })
          }).catch(() => {});
        }
      });
      Utils.playSound('sent');
    } catch (e) {
      console.error('sendMessage', e);
      Utils.toast('Message failed to send', 'error');
    }
  },

  async updateMessage(msgId, updates) {
    if (!firebaseReady || !AppState.currentChatId) return;
    try {
      await db.collection('fwa_chats').doc(AppState.currentChatId).collection('messages').doc(msgId).update(updates);
    } catch (e) { console.error('updateMessage', e); }
  },

  // ---------- Read receipts & typing ----------
  async markRead(chatId) {
    if (!firebaseReady || !AppState.uid) return;
    try {
      const c = Chat.chats.find(x => x.id === chatId);
      // reset my unread count
      if (c && c.unreadCount && c.unreadCount[AppState.uid]) {
        await db.collection('fwa_chats').doc(chatId).set({
          unreadCount: { [AppState.uid]: 0 }
        }, { merge: true });
      }
      // Mark incoming messages as READ (single-field != query — no composite index needed).
      // This is what turns the sender's ticks from single ✓ to blue double ✓✓.
      const incoming = await db.collection('fwa_chats').doc(chatId).collection('messages')
        .where('senderId', '!=', AppState.uid).get().catch(() => null);
      if (incoming && !incoming.empty) {
        const batch = db.batch();
        let changed = false;
        incoming.docs.forEach(d => {
          if (d.data().status !== 'read') { batch.update(d.ref, { status: 'read' }); changed = true; }
        });
        if (changed) {
          await batch.commit();
          // Reflect "read" on the chat list too (sender sees blue double ✓✓)
          await db.collection('fwa_chats').doc(chatId).set({ lastMessageStatus: 'read' }, { merge: true });
        }
      }
    } catch (e) { console.error('markRead', e); }
  },

  typingTimeout: null,
  async setTyping(isTyping) {
    if (!firebaseReady || !AppState.currentChatId) return;
    clearTimeout(Chat.typingTimeout);
    try {
      await db.collection('fwa_chats').doc(AppState.currentChatId).set({
        typing: { [AppState.uid]: isTyping }
      }, { merge: true });
      if (isTyping) {
        Chat.typingTimeout = setTimeout(() => Chat.setTyping(false), 4000);
      }
    } catch (e) {}
  },

  listenTyping(chatId) {
    if (Chat.unsubTyping[chatId]) Chat.unsubTyping[chatId]();
    if (!firebaseReady) return;
    Chat.unsubTyping[chatId] = db.collection('fwa_chats').doc(chatId).onSnapshot(doc => {
      const c = Chat.chats.find(x => x.id === chatId);
      if (c && doc.exists) {
        Object.assign(c, doc.data());
      }
      const data = doc.exists ? doc.data() : null;
      const typing = data && data.typing ? data.typing : {};
      const otherTyping = Object.entries(typing).find(([uid, v]) => v && uid !== AppState.uid);
      const statusEl = Utils.$('#chat-header-status');
      const isGroup = AppState.currentChat && AppState.currentChat.type === 'group';
      if (otherTyping) {
        statusEl.textContent = 'typing...';
        statusEl.classList.add('online');
      } else if (AppState.currentChatPartner) {
        statusEl.textContent = AppState.currentChatPartner.online ? 'online' : 'last seen ' + Utils.timeAgo(AppState.currentChatPartner.lastSeen);
        statusEl.classList.toggle('online', !!AppState.currentChatPartner.online);
      } else if (isGroup) {
        statusEl.textContent = (AppState.currentChat.participants || []).length + ' members';
      }
    });
  },

  updateUnreadBadge() {
    const badge = Utils.$('#nav-unread-badge');
    let total = 0;
    Chat.chats.forEach(c => {
      if (c.unreadCount && c.unreadCount[AppState.uid]) total += c.unreadCount[AppState.uid];
    });
    if (total > 0) { badge.textContent = total > 99 ? '99+' : total; Utils.show(badge); }
    else Utils.hide(badge);
    // App icon badge (red number on the home-screen icon) — works on installed Android PWA
    if ('setAppBadge' in navigator) {
      if (total > 0) navigator.setAppBadge(total).catch(() => {});
      else navigator.clearAppBadge().catch(() => {});
    }
  },

  // ---------- Attach ----------
  onAttach(type) {
    Utils.hide(Utils.$('#attach-popover'));
    if (type === 'photo') Utils.$('#image-input').click();
    else if (type === 'document') Utils.$('#document-input').click();
    else if (type === 'audio') Utils.$('#audio-input').click();
    else if (type === 'camera') Utils.$('#camera-input').click();
  },

  async onImagesPicked(e) {
    const files = Array.from(e.target.files);
    if (files.length > 1) {
      files.forEach(f => Media.sendImage(f, ''));
    } else if (files.length === 1) {
      const caption = (await Utils.prompt('Add caption', 'Add a caption (optional):', 'Caption...', '')) || '';
      Media.sendImage(files[0], caption, false);
    }
    e.target.value = '';
  },

  onDocumentsPicked(e) {
    Array.from(e.target.files).forEach(f => Media.sendDocument(f));
    e.target.value = '';
  },

  // ---------- Emoji picker ----------
  toggleEmojiPicker() {
    const picker = Utils.$('#emoji-picker');
    if (picker.classList.contains('hidden')) {
      ChatFeatures.buildEmojiGrid('smileys');
      Utils.show(picker);
    } else Utils.hide(picker);
  },

  cancelReply() {
    AppState.replyTo = null;
    AppState.editingMessage = null;
    Utils.hide(Utils.$('#reply-preview'));
    const hasText = Utils.$('#message-input').value.trim().length > 0;
    Utils.toggle(Utils.$('#send-btn'), hasText);
    Utils.toggle(Utils.$('#mic-btn'), !hasText);
  },

  // ---------- Dropdown actions ----------
  async onDropdown(item) {
    Utils.hide(Utils.$('#chat-dropdown'));
    const action = item.dataset.action;
    const chatId = AppState.currentChatId;
    if (action === 'view-contact') Profile.showContactInfo();
    else if (action === 'search-chat') ChatFeatures.searchInChat();
    else if (action === 'mute') Chat.toggleMute(chatId);
    else if (action === 'disappear') Privacy.toggleDisappearing(chatId);
    else if (action === 'wallpaper') Privacy.openWallpaper();
    else if (action === 'lock') Chat.lockChat(chatId);
    else if (action === 'clear') { if (await Utils.confirm('Clear chat?', 'Clear all messages in this chat?', 'Clear', true)) Chat.clearChat(chatId); }
    else if (action === 'media') ChatFeatures.showSharedMedia();
  },

  async toggleMute(chatId) {
    const c = Chat.chats.find(x => x.id === chatId);
    if (!c || !firebaseReady) return;
    const muted = c.mutedBy && c.mutedBy.includes(AppState.uid);
    const arr = muted
      ? c.mutedBy.filter(u => u !== AppState.uid)
      : [...(c.mutedBy || []), AppState.uid];
    await db.collection('fwa_chats').doc(chatId).set({ mutedBy: arr }, { merge: true });
    Utils.toast(muted ? 'Unmuted' : 'Muted', 'success');
  },

  async clearChat(chatId) {
    if (!firebaseReady) return;
    const snap = await db.collection('fwa_chats').doc(chatId).collection('messages').get();
    const batch = db.batch();
    snap.docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    await db.collection('fwa_chats').doc(chatId).set({ lastMessage: '', lastMessageTime: null }, { merge: true });
  },

  async deleteChat(chatId) {
    if (!await Utils.confirm('Delete chat?', 'Delete this chat? All messages will be removed.', 'Delete', true)) return;
    if (!firebaseReady) return;
    await Chat.clearChat(chatId);
    await db.collection('fwa_chats').doc(chatId).delete();
    Chat.closeChat();
    Utils.toast('Chat deleted', 'success');
  },

  async pinChat(chatId) {
    let pinned = JSON.parse(localStorage.getItem('fwhatsapp_pinned') || '[]');
    if (pinned.includes(chatId)) {
      pinned = pinned.filter(id => id !== chatId);
      Utils.toast('Unpinned', 'default');
    } else {
      if (pinned.length >= 3) { Utils.toast('You can pin up to 3 chats', 'error'); return; }
      pinned.unshift(chatId);
      Utils.toast('Pinned', 'success');
    }
    localStorage.setItem('fwhatsapp_pinned', JSON.stringify(pinned));
    AppState.pinnedChats = pinned;
    Chat.renderChatList();
  },

  lockChat(chatId) {
    AppLayout.openChatLock(chatId);
  },

  closeOverlays() {
    Utils.hide(Utils.$('#emoji-picker'));
    Utils.hide(Utils.$('#attach-popover'));
    Utils.hide(Utils.$('#chat-dropdown'));
    Utils.hide(Utils.$('#context-menu'));
    Utils.hide(Utils.$('#reaction-picker'));
  },

  openNewChatModal() {
    Groups.openNewChatModal();
  },

  // ---------- Start / create a private chat ----------
  async startPrivateChat(otherUid, otherProfile) {
    const chatId = Utils.privateChatId(AppState.uid, otherUid);
    // create if not exists
    if (firebaseReady) {
      const ref = db.collection('fwa_chats').doc(chatId);
      const doc = await ref.get();
      if (!doc.exists) {
        await ref.set({
          participants: [AppState.uid, otherUid],
          type: 'private',
          createdAt: firebase.firestore.FieldValue.serverTimestamp(),
          lastMessageTime: firebase.firestore.FieldValue.serverTimestamp(),
          unreadCount: {},
          typing: {},
          mutedBy: [],
          pinnedMessage: null,
          disappearing: 'off',
          // denormalized participant info so names/photos show instantly (no flash)
          meta: {
            [AppState.uid]: { name: AppState.userProfile.username, photo: AppState.userProfile.photoURL || '' },
            [otherUid]: { name: (otherProfile && otherProfile.username) || '', photo: (otherProfile && otherProfile.photoURL) || '' }
          }
        });
      }
    }
    // open
    const existing = Chat.chats.find(c => c.id === chatId);
    if (!existing) {
      Chat.chats.push({ id: chatId, participants: [AppState.uid, otherUid], type: 'private', _partner: otherProfile, unreadCount: {}, meta: { [otherUid]: { name: (otherProfile && otherProfile.username) || '' } } });
    } else {
      existing._partner = otherProfile;
    }
    Utils.hide(Utils.$('#new-chat-modal'));
    await new Promise(r => setTimeout(r, 100));
    Chat.openChat(chatId);
  }
};

// long-press helper
(function () {
  function attach() {
    document.addEventListener('touchstart', e => {
      const target = e.target.closest('.message');
      if (!target) return;
      const touch = e.touches[0];
      const timer = setTimeout(() => {
        const evt = new CustomEvent('longpress', { detail: { x: touch.clientX, y: touch.clientY } });
        target.dispatchEvent(evt);
        navigator.vibrate && navigator.vibrate(30);
      }, 500);
      const cancel = () => { clearTimeout(timer); document.removeEventListener('touchend', cancel); document.removeEventListener('touchmove', cancel); };
      document.addEventListener('touchend', cancel);
      document.addEventListener('touchmove', cancel);
    }, { passive: true });
  }
  if (document.readyState !== 'loading') attach();
  else document.addEventListener('DOMContentLoaded', attach);
})();

window.Chat = Chat;
