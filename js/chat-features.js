/* =========================================================
   chat-features.js
   Reactions, forwarding, link preview, mentions,
   context menu, emoji picker
   ========================================================= */

const EMOJI_SETS = {
  smileys: ['😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','😉','😊','😇','🥰','😍','🤩','😘','😗','😚','😙','😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😑','😶','😏','😒','🙄','😬','😌','😔','😪','🤤','😴'],
  gestures: ['👍','👎','👌','🤌','🤏','✌️','🤞','🤟','🤘','🤙','👈','👉','👆','🖕','👇','☝️','👋','🤚','🖐','✋','🖖','👏','🙌','🤝','🙏','✍️','💪','🦾','🦿','🦵','🦶','👂','🦻','👃'],
  hearts: ['❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖','💘','💝','💟','💌','💋'],
  animals: ['🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐽','🐸','🐵','🙈','🙉','🙊','🐒','🐔','🐧','🐦','🐤','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝'],
  food: ['🍏','🍎','🍐','🍊','🍋','🍌','🍉','🍇','🍓','🫐','🍈','🍒','🍑','🥭','🍍','🥥','🥝','🍅','🍆','🥑','🥦','🥕','🌽','🌶','🥔','🍠','🥐','🍞','🥖','🧀','🥚','🍳','🥞','🍔','🍟','🍕'],
  activity: ['⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓','🏸','🏒','🏑','🥍','🏏','🥅','⛳','🏹','🎣','🥊','🥋','🎽','⛸','🥌','🛷','🎿','⛷','🏂','🪂','🏋️','🤸','🤼','🤽','🚴'],
  objects: ['💡','🔦','🕯','📱','💻','⌨️','🖥','🖨','🖱','🖲','💽','💾','💿','📀','📷','📸','📹','🎥','📽','🎞','📞','☎️','📟','📠','📺','📻','🎙','🎚','🎛','⏱','⏲','⏰','🕰','⌛','⏳','🔋'],
  symbols: ['✅','❌','⭕','🚫','💯','💢','♨️','🚷','🚯','🚳','🚱','🔞','📵','🚭','❗','❕','❓','❔','‼️','⁉️','🔅','🔆','〽️','⚠️','🚸','🔱','⚜️','🔰','♻️','✳️','❇️','✴️','🌀','🔔','🔕','🎵','🎶']
};

const ChatFeatures = {
  QUICK_REACTIONS: ['😂','😍','👍','😮','😢','🙏','❤️'],

  // ---------- Context menu ----------
  showContextMenu(e, msg, el) {
    const menu = Utils.$('#context-menu');
    const isOut = msg.senderId === AppState.uid;
    menu.innerHTML = '';
    const items = [
      { label: 'Reply', icon: '↩️', act: () => ChatFeatures.replyTo(msg) },
      { label: 'React', icon: '😊', act: () => ChatFeatures.showReactionPicker({ clientX: e.clientX, clientY: e.clientY, target: el, preventDefault(){} }, msg, el) },
      { label: msg.starred ? 'Unstar' : 'Star', icon: '⭐', act: () => ChatFeatures.toggleStar(msg) },
      { label: 'Forward', icon: '➡️', act: () => ChatFeatures.forward(msg) },
      { label: 'Copy', icon: '📋', act: () => ChatFeatures.copy(msg) },
    ];
    if (isOut && msg.type === 'text' && !msg.deleted) items.push({ label: 'Edit', icon: '✏️', act: () => ChatFeatures.edit(msg) });
    items.push({ label: 'Delete', icon: '🗑️', danger: true, act: () => ChatFeatures.deleteMessage(msg) });

    items.forEach(it => {
      const b = Utils.el('button', { class: it.danger ? 'danger' : '' });
      b.innerHTML = `<span>${it.icon}</span> ${it.label}`;
      b.addEventListener('click', () => { Utils.hide(menu); it.act(); });
      menu.appendChild(b);
    });

    // also show quick reaction bar inline
    ChatFeatures.showQuickReactions(e, msg, el);

    const x = Math.min(e.clientX, window.innerWidth - 200);
    const y = Math.min(e.clientY, window.innerHeight - items.length * 40 - 20);
    menu.style.left = x + 'px';
    menu.style.top = y + 'px';
    Utils.show(menu);
  },

  showQuickReactions(e, msg, el) {
    // For mobile/desktop: a small horizontal emoji bar above the message
    const picker = Utils.$('#reaction-picker');
    picker.innerHTML = '';
    this.QUICK_REACTIONS.forEach(em => {
      const b = Utils.el('button', {}, em);
      b.addEventListener('click', () => { Utils.hide(picker); ChatFeatures.react(msg, em); });
      picker.appendChild(b);
    });
    const plus = Utils.el('button', {}, '+');
    plus.addEventListener('click', () => { Utils.hide(picker); ChatFeatures.showReactionPicker(e, msg, el); });
    picker.appendChild(plus);
    const rect = el.getBoundingClientRect();
    picker.style.left = Math.max(8, rect.left) + 'px';
    picker.style.top = Math.max(8, rect.top - 48) + 'px';
    Utils.show(picker);
    setTimeout(() => {
      const hide = (ev) => {
        if (!ev.target.closest('#reaction-picker') && !ev.target.closest('.message')) {
          Utils.hide(picker); document.removeEventListener('click', hide);
        }
      };
      document.addEventListener('click', hide);
    }, 50);
  },

  showReactionPicker(e, msg, el) {
    Utils.hide(Utils.$('#reaction-picker'));
    const picker = Utils.$('#reaction-picker');
    picker.innerHTML = '';
    Object.values(EMOJI_SETS).flat().slice(0, 32).forEach(em => {
      const b = Utils.el('button', {}, em);
      b.addEventListener('click', () => { Utils.hide(picker); ChatFeatures.react(msg, em); });
      picker.appendChild(b);
    });
    picker.style.left = Math.max(8, Math.min(e.clientX, window.innerWidth - 250)) + 'px';
    picker.style.top = Math.max(8, (e.clientY || 100)) + 'px';
    Utils.show(picker);
    setTimeout(() => {
      const hide = (ev) => {
        if (!ev.target.closest('#reaction-picker')) { Utils.hide(picker); document.removeEventListener('click', hide); }
      };
      document.addEventListener('click', hide);
    }, 50);
  },

  async react(msg, emoji) {
    const uid = AppState.uid;
    let reactions = { ...(msg.reactions || {}) };
    const existing = reactions[emoji] || [];
    if (existing.includes(uid)) {
      reactions[emoji] = existing.filter(u => u !== uid);
      if (reactions[emoji].length === 0) delete reactions[emoji];
    } else {
      // remove any previous reaction by me
      Object.keys(reactions).forEach(k => {
        reactions[k] = reactions[k].filter(u => u !== uid);
        if (reactions[k].length === 0) delete reactions[k];
      });
      reactions[emoji] = [...(reactions[emoji] || []), uid];
    }
    Chat.updateMessage(msg.id, { reactions });
  },

  quickReact(msg) {
    ChatFeatures.react(msg, '👍');
  },

  replyTo(msg) {
    AppState.replyTo = msg;
    Utils.$('#reply-preview-name').textContent = msg.senderName || '';
    Utils.$('#reply-preview-text').textContent = (msg.text || msg.caption || msg.documentName || (msg.type === 'image' ? 'Photo' : msg.type === 'voice' ? 'Voice message' : 'Message')).slice(0, 60);
    Utils.show(Utils.$('#reply-preview'));
    Utils.$('#message-input').focus();
  },

  async toggleStar(msg) {
    await Chat.updateMessage(msg.id, { starred: !msg.starred });
    Utils.toast(msg.starred ? 'Unstarred' : 'Starred', 'success');
  },

  copy(msg) {
    const text = msg.text || msg.caption || '';
    if (!text) { Utils.toast('Nothing to copy', 'default'); return; }
    navigator.clipboard.writeText(text).then(() => Utils.toast('Copied', 'success'));
  },

  edit(msg) {
    Chat.showEditBar(msg);
  },

  forward(msg) {
    // open contact picker to forward
    Groups.openForwardModal(msg);
  },

  async deleteMessage(msg) {
    const isOut = msg.senderId === AppState.uid;
    let target = 'me';
    if (isOut) {
      const everyone = await Utils.confirm('Delete message?', 'Tap OK to delete for everyone, Cancel to delete for you only.', 'Delete for everyone', true);
      target = everyone ? 'everyone' : 'me';
    }
    if (target === 'everyone') {
      await Chat.updateMessage(msg.id, { deleted: true, text: '🚫 This message was deleted', imageURL: null, voiceURL: null, documentURL: null, type: 'text' });
    } else {
      await Chat.updateMessage(msg.id, { _hiddenFor: firebaseReady ? firebase.firestore.FieldValue.arrayUnion(AppState.uid) : [] });
      Utils.toast('Deleted for you', 'default');
    }
  },

  // ---------- Emoji picker ----------
  buildEmojiGrid(cat) {
    const grid = Utils.$('#emoji-grid');
    grid.innerHTML = '';
    EMOJI_SETS[cat].forEach(em => {
      const b = Utils.el('button', {}, em);
      b.addEventListener('click', () => {
        const input = Utils.$('#message-input');
        input.value += em;
        input.focus();
        input.dispatchEvent(new Event('input'));
      });
      grid.appendChild(b);
    });
    Utils.$$('.emoji-cat').forEach(c => c.classList.toggle('active', c.dataset.cat === cat));
  },

  initEmojiPicker() {
    Utils.$$('.emoji-cat').forEach(c => {
      c.addEventListener('click', () => ChatFeatures.buildEmojiGrid(c.dataset.cat));
    });
  },

  // ---------- Search in chat ----------
  async searchInChat() {
    const q = await Utils.prompt('Search', 'Search messages in this chat:', 'Search...');
    if (!q) return;
    const msgs = Utils.$$('#chat-messages .message');
    let found = 0;
    msgs.forEach(m => m.style.background = '');
    msgs.forEach(m => {
      if (m.textContent.toLowerCase().includes(q.toLowerCase())) {
        m.style.background = 'rgba(255,235,59,0.3)';
        if (found === 0) m.scrollIntoView({ behavior: 'smooth', block: 'center' });
        found++;
      }
    });
    Utils.toast(`${found} result(s)`, 'default');
  },

  // ---------- Image viewer ----------
  openImage(url) {
    if (!url) return;
    const viewer = Utils.$('#profile-pic-viewer');
    Utils.$('#ppv-image').src = url;
    Utils.$('#ppv-name').textContent = '';
    Utils.show(viewer);
  },

  showSharedMedia() {
    Profile.openGenericModal('Shared media', '<p style="color:var(--text-secondary)">Shared media appears here.</p>');
  }
};

window.ChatFeatures = ChatFeatures;
