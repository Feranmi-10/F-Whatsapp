/* =========================================================
   status.js
   Status posting, viewing, reactions, reply, reshare, viewers
   ========================================================= */

const STATUS_COLORS = ['#075e54', '#128c7e', '#25d366', '#dc3545', '#6f42c1', '#fd7e14', '#0d6efd', '#1a1a1a'];
const STATUS_REACTIONS = ['❤️','👍','😮','😢','😂','🙏'];

const Status = {
  statuses: [],
  unsubStatus: null,
  currentColor: STATUS_COLORS[0],
  timer: null,
  currentGroup: null,
  currentIndex: 0,

  // Generate an SVG data-URI avatar with initials on a colored circle (used when no photo).
  initialsAvatar(name) {
    const init = Utils.initials(name || '?');
    const colors = ['#e542a3', '#df2056', '#ea580c', '#d97706', '#16a34a', '#0891b2', '#2563eb', '#7c3aed'];
    let h = 0; for (let i = 0; i < (name || '').length; i++) h = name.charCodeAt(i) + ((h << 5) - h);
    const bg = colors[Math.abs(h) % colors.length];
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='80' height='80'><rect width='80' height='80' rx='40' fill='${bg}'/><text x='40' y='48' font-size='30' font-family='Arial,sans-serif' fill='#fff' text-anchor='middle' font-weight='600'>${init}</text></svg>`;
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  },

  init() {
    // status page buttons
    Utils.$('#photo-status-btn').addEventListener('click', () => Utils.$('#status-photo-input').click());
    Utils.$('#text-status-btn').addEventListener('click', () => Status.openTextCompose());
    Utils.$('#status-photo-input').addEventListener('change', e => Status.onPhotoPicked(e));
    // compose
    Utils.$('#status-compose-close').addEventListener('click', () => Utils.hide(Utils.$('#status-compose')));
    Utils.$('#status-compose-send').addEventListener('click', () => Status.sendTextStatus());
    Status.buildColorPicker();
    // viewer
    Utils.$('#status-viewer-close').addEventListener('click', () => Status.closeViewer());
    Utils.$('.status-reaction-btn').addEventListener('click', () => Status.reactToStatus('❤️'));
    Utils.$('#status-reply-input').addEventListener('keypress', e => {
      if (e.key === 'Enter' && e.target.value.trim()) Status.replyToStatus(e.target.value.trim());
    });
    Utils.$('#status-send-btn').addEventListener('click', () => {
      const v = Utils.$('#status-reply-input').value.trim();
      if (v) Status.replyToStatus(v);
    });
  },

  loadStatus() {
    if (!firebaseReady) { Status.renderStatusPage(); return; }
    if (Status.unsubStatus) Status.unsubStatus();
    Status.unsubStatus = db.collection('fwa_status')
      .where('expiresAt', '>', firebase.firestore.Timestamp.now())
      .onSnapshot(snap => {
        Status.statuses = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        // purge expired client-side too
        const now = Date.now();
        Status.statuses = Status.statuses.filter(s => {
          const t = s.expiresAt?.toMillis?.() || (s.expiresAt && new Date(s.expiresAt).getTime());
          return t > now;
        });
        Status.renderStatusPage();
      }, err => console.error('status snapshot', err));
  },

  groupedStatuses() {
    // Only show your own statuses + statuses from people in YOUR contact book (WhatsApp-style).
    const contactUids = new Set([AppState.uid, ...((Groups.contacts || []).map(c => c.uid).filter(Boolean))]);
    const visible = Status.statuses.filter(s => contactUids.has(s.userId));
    // group by userId, sorted by latest
    const groups = {};
    visible.forEach(s => {
      if (!groups[s.userId]) groups[s.userId] = { userId: s.userId, username: s.username, photoURL: s.photoURL, items: [] };
      groups[s.userId].items.push(s);
    });
    return Object.values(groups).map(g => {
      g.items.sort((a, b) => (a.timestamp?.toMillis?.() || 0) - (b.timestamp?.toMillis?.() || 0));
      g.latest = g.items[g.items.length - 1];
      return g;
    }).sort((a, b) => (b.latest.timestamp?.toMillis?.() || 0) - (a.latest.timestamp?.toMillis?.() || 0));
  },

  renderStatusPage() {
    const container = Utils.$('#status-page-list');
    const uid = AppState.uid;
    const groups = Status.groupedStatuses();
    const myGroup = groups.find(g => g.userId === uid);
    const others = groups.filter(g => g.userId !== uid);

    let html = '';
    // My status
    html += `<div class="status-row" data-action="my-status">
      <div class="status-ring ${myGroup ? 'unseen' : 'add'}" style="position:relative">
        ${myGroup
          ? `<div class="status-ring-inner">${myGroup.photoURL ? `<img src="${myGroup.photoURL}" />` : `<div class="chat-avatar-placeholder ${Utils.avatarColor(myGroup.username)}" style="border-radius:50%;width:100%;height:100%">${Utils.initials(myGroup.username)}</div>`}</div>`
          : `<svg viewBox="0 0 24 24" width="22" height="22" fill="var(--text-secondary)"><path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"/></svg>`}
        ${!myGroup ? '<span class="status-add-btn">+</span>' : ''}
      </div>
      <div class="status-row-main">
        <div class="status-row-name">My status</div>
        <div class="status-row-time">${myGroup ? Utils.timeAgo(myGroup.latest.timestamp) : 'Tap to add status'}</div>
      </div>
    </div>`;

    if (others.length) {
      html += '<div class="status-section-title">Recent updates</div>';
      others.forEach(g => {
        const seen = g.items.every(s => s.viewers && s.viewers.includes(uid));
        html += `<div class="status-row" data-action="view" data-uid="${g.userId}">
          <div class="status-ring ${seen ? 'seen' : 'unseen'}"><div class="status-ring-inner">${g.photoURL ? `<img src="${g.photoURL}" />` : `<div class="chat-avatar-placeholder ${Utils.avatarColor(g.username)}" style="border-radius:50%;width:100%;height:100%">${Utils.initials(g.username)}</div>`}</div></div>
          <div class="status-row-main">
            <div class="status-row-name">${Utils.escapeHtml(g.username)}</div>
            <div class="status-row-time">${Utils.timeAgo(g.latest.timestamp)}</div>
          </div>
        </div>`;
      });
    } else if (!myGroup) {
      html += '<div class="chat-list-empty" style="padding:30px">No status updates yet. Add your first status!</div>';
    }

    container.innerHTML = html;
    Utils.$$('.status-row[data-action="my-status"]').forEach(r => r.addEventListener('click', () => {
      if (myGroup) Status.openViewer(uid);
      else Status.openTextCompose();
    }));
    Utils.$$('.status-row[data-action="view"]').forEach(r => r.addEventListener('click', () => Status.openViewer(r.dataset.uid)));
  },

  buildColorPicker() {
    const picker = Utils.$('#status-color-picker');
    picker.innerHTML = '';
    STATUS_COLORS.forEach((c, i) => {
      const sw = Utils.el('div', { class: 'status-color-swatch' + (i === 0 ? ' active' : '') });
      sw.style.background = c;
      sw.addEventListener('click', () => {
        Status.currentColor = c;
        Utils.$$('.status-color-swatch').forEach(s => s.classList.remove('active'));
        sw.classList.add('active');
        Utils.$('#status-compose').style.background = c;
      });
      picker.appendChild(sw);
    });
  },

  openTextCompose() {
    Utils.hide(Utils.$('#status-page'));
    const compose = Utils.$('#status-compose');
    compose.style.background = Status.currentColor;
    Utils.show(compose);
    Utils.$('#status-text-input').value = '';
    setTimeout(() => Utils.$('#status-text-input').focus(), 50);
  },

  async sendTextStatus() {
    const text = Utils.$('#status-text-input').value.trim();
    if (!text) { Utils.toast('Write something', 'error'); return; }
    await Status.postStatus({ text, bgColor: Status.currentColor });
    Utils.hide(Utils.$('#status-compose'));
    Utils.toast('Status posted', 'success');
    if (AppState.isMobile) AppLayout.switchTab('status');
  },

  async onPhotoPicked(e) {
    const file = e.target.files[0];
    if (!file) return;
    const r = await Utils.prompt('Caption', 'Add a caption (optional):', 'Caption...');
    if (r === null) { e.target.value = ''; return; } // cancelled
    const caption = r;
    Utils.hide(Utils.$('#status-page'));
    Utils.toast('Uploading...', 'default');
    const isVideo = file.type.startsWith('video');
    const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/status', resourceType: isVideo ? 'video' : 'image' });
    await Status.postStatus({ imageURL: result.url, isVideo, caption, text: caption });
    Utils.toast('Status posted', 'success');
    if (AppState.isMobile) AppLayout.switchTab('status');
    e.target.value = '';
  },

  async postStatus(data) {
    const now = Date.now();
    const expires = now + 24 * 3600 * 1000;
    const status = {
      userId: AppState.uid,
      username: AppState.userProfile.username,
      photoURL: AppState.userProfile.photoURL || '',
      text: data.text || '',
      bgColor: data.bgColor || '#075e54',
      imageURL: data.imageURL || '',
      isVideo: data.isVideo || false,
      resharedFrom: null,
      viewers: [],
      reactions: [],
      replies: [],
      timestamp: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      expiresAt: firebaseReady ? firebase.firestore.Timestamp.fromMillis(expires) : expires
    };
    if (!firebaseReady) {
      Status.statuses.push({ ...status, id: Utils.genId(), timestamp: new Date(), expiresAt: expires });
      Status.renderStatusPage();
      return;
    }
    await db.collection('fwa_status').add(status);
  },

  async deleteStatus(itemId) {
    if (!await Utils.confirm('Delete status?', 'Delete this status update?', 'Delete', true)) return;
    if (firebaseReady) { try { await db.collection('fwa_status').doc(itemId).delete(); } catch (e) {} }
    Status.statuses = Status.statuses.filter(s => s.id !== itemId);
    Utils.toast('Status deleted', 'success');
    Status.closeViewer();
    Status.renderStatusPage();
  },

  // ---------- Viewer ----------
  openViewer(userId) {
    const groups = Status.groupedStatuses();
    let group = groups.find(g => g.userId === userId);
    if (!group) { Utils.toast('No status to view', 'default'); return; }
    // filter out viewed? We show all but mark progress
    Status.currentGroup = group;
    Status.currentIndex = 0;
    Status.renderStatusView();
    Utils.show(Utils.$('#status-viewer'));
    Utils.hide(Utils.$('#bottom-nav'));
  },

  renderStatusView() {
    const g = Status.currentGroup;
    const item = g.items[Status.currentIndex];
    if (!item) { Status.closeViewer(); return; }

    // bars
    const bars = Utils.$('#status-viewer-bars');
    bars.innerHTML = '';
    g.items.forEach((_, i) => {
      const bar = Utils.el('div', { class: 'status-bar' });
      const fill = Utils.el('div', { class: 'status-bar-fill' });
      if (i < Status.currentIndex) fill.style.width = '100%';
      bar.appendChild(fill);
      bars.appendChild(bar);
      if (i === Status.currentIndex) {
        // animate
        fill.style.transition = 'width 5s linear';
        requestAnimationFrame(() => fill.style.width = '100%');
      }
    });

    Utils.$('#status-viewer-avatar').src = g.photoURL || Status.initialsAvatar(g.username);
    Utils.$('#status-viewer-avatar').onerror = function () { this.src = Status.initialsAvatar(g.username); };
    Utils.$('#status-viewer-name').textContent = g.username;
    Utils.$('#status-viewer-time').textContent = Utils.timeAgo(item.timestamp);

    // Footer: own status shows viewers/reactions/replies + delete; others see reply bar
    Status.renderStatusFooter(item, g.userId === AppState.uid);

    const content = Utils.$('#status-viewer-content');
    if (item.imageURL) {
      content.innerHTML = `<img class="status-media" src="${item.imageURL}" />${item.caption ? `<div class="status-text" style="position:absolute;bottom:60px">${Utils.escapeHtml(item.caption)}</div>` : ''}`;
    } else {
      content.innerHTML = `<div class="status-text" style="background:${item.bgColor};width:100%;height:100%;display:flex;align-items:center;justify-content:center">${Utils.escapeHtml(item.text)}</div>`;
      content.style.background = item.bgColor;
    }
    content.style.background = item.imageURL ? '#000' : item.bgColor;

    // mark viewed
    if (firebaseReady && !(item.viewers || []).includes(AppState.uid)) {
      db.collection('fwa_status').doc(item.id).update({
        viewers: firebase.firestore.FieldValue.arrayUnion(AppState.uid)
      }).catch(() => {});
    }

    // Tap to navigate (left third = previous, else next). Press-and-hold to PAUSE.
    clearTimeout(Status.timer);
    let duration = item.isVideo ? 15000 : 5000;
    let remaining = duration, start = Date.now(), paused = false, pressStart = 0;
    const tick = () => { Status.timer = setTimeout(() => Status.nextStatus(), remaining); };
    const pause = () => { if (!paused) { paused = true; clearTimeout(Status.timer); remaining = Math.max(0, remaining - (Date.now() - start)); } };
    const resume = () => { if (paused) { paused = false; start = Date.now(); tick(); } };
    const navigate = (clientX) => {
      const rect = content.getBoundingClientRect();
      if (clientX - rect.left < rect.width / 3) Status.prevStatus(); else Status.nextStatus();
    };
    let holdTimer = null, held = false;
    content.onpointerdown = () => { held = false; holdTimer = setTimeout(() => { held = true; pause(); }, 300); };
    content.onpointerup = (e) => { clearTimeout(holdTimer); if (held) { resume(); } else { navigate(e.clientX); } };
    content.onpointerleave = content.onpointercancel = () => { clearTimeout(holdTimer); if (paused) resume(); };
    tick();
  },

  // Footer for the status viewer. Own status → centered counts + small delete icon.
  // Eye (views) is centered and toggles a bigger list; likes show as a badge beside each name.
  async renderStatusFooter(item, isOwn) {
    const replyBar = Utils.$('#status-viewer-reply-bar');
    const info = Utils.$('#status-viewer-info');
    if (!isOwn) { Utils.show(replyBar); Utils.hide(info); return; }
    Utils.hide(replyBar);
    Utils.show(info);
    const viewers = item.viewers || [];
    const reactions = item.reactions || [];
    const replies = item.replies || [];
    info.innerHTML = `<div class="svi-head">
        <span class="svi-toggle" id="svi-eye" title="Tap to see who viewed / reacted">👁️ ${viewers.length}</span>
        <span>❤️ ${reactions.length}</span>
        <span>💬 ${replies.length}</span>
        <button class="svi-del-icon" id="svi-del-btn" title="Delete status">🗑️</button>
      </div>
      <div class="svi-list hidden" id="svi-list"></div>`;
    const allUids = [...new Set([...viewers, ...reactions.map(r => r.userId), ...replies.map(r => r.userId)].filter(Boolean))];
    const people = {};
    if (firebaseReady) {
      for (const u of allUids) {
        try { const d = await db.collection('fwa_users').doc(u).get(); people[u] = d.exists ? { name: d.data().username || 'User', photo: d.data().photoURL || '' } : { name: 'User', photo: '' }; }
        catch (e) { people[u] = { name: 'User', photo: '' }; }
      }
    }
    const av = (p) => p.photo ? `<img class="svi-mini-avatar" src="${p.photo}" />` : `<div class="svi-mini-avatar" style="display:flex;align-items:center;justify-content:center;background:var(--secondary);color:#fff;font-weight:600">${Utils.initials(p.name)}</div>`;
    const reactionByUid = {};
    reactions.forEach(r => { reactionByUid[r.userId] = r.emoji; });
    let html = '';
    replies.forEach(rp => {
      const p = people[rp.userId] || { name: rp.username || 'Someone', photo: '' };
      html += `<div class="svi-reply"><div class="svi-reply-head"><b>${Utils.escapeHtml(rp.username || p.name)}</b> replied</div><div class="svi-text">${Utils.escapeHtml(rp.text || '')}</div></div>`;
    });
    viewers.forEach(v => {
      const p = people[v] || { name: 'User', photo: '' };
      const like = reactionByUid[v] ? `<span class="svi-like-badge">${reactionByUid[v]}</span>` : '<span class="svi-viewed">viewed</span>';
      html += `<div class="svi-row">${av(p)}<span>${Utils.escapeHtml(p.name)}</span>${like}</div>`;
      delete reactionByUid[v];
    });
    Object.entries(reactionByUid).forEach(([u, em]) => {
      const p = people[u] || { name: 'User', photo: '' };
      html += `<div class="svi-row">${av(p)}<span>${Utils.escapeHtml(p.name)}</span><span class="svi-like-badge">${em}</span></div>`;
    });
    Utils.$('#svi-list').innerHTML = html || '<div class="svi-empty">No views yet</div>';
    Utils.$('#svi-eye').onclick = () => Utils.$('#svi-list').classList.toggle('hidden');
    Utils.$('#svi-del-btn').onclick = () => Status.deleteStatus(item.id);
  },

  nextStatus() {
    Status.currentIndex++;
    if (Status.currentIndex >= Status.currentGroup.items.length) Status.closeViewer();
    else Status.renderStatusView();
  },

  prevStatus() {
    if (Status.currentIndex > 0) { Status.currentIndex--; Status.renderStatusView(); }
  },

  closeViewer() {
    clearTimeout(Status.timer);
    Utils.hide(Utils.$('#status-viewer'));
    if (AppState.isMobile && AppState.activeTab === 'status') Utils.show(Utils.$('#bottom-nav'));
    Status.currentGroup = null;
  },

  async reactToStatus(emoji) {
    if (!Status.currentGroup) return;
    const item = Status.currentGroup.items[Status.currentIndex];
    if (!firebaseReady || !item) return;
    // replace my previous reaction with the new one (one reaction per person)
    const existing = (item.reactions || []).filter(r => r.userId !== AppState.uid);
    existing.push({ userId: AppState.uid, emoji });
    await db.collection('fwa_status').doc(item.id).update({ reactions: existing }).catch(() => {});
    Utils.toast('Reacted ' + emoji, 'success');
    if (Status.currentGroup.userId === AppState.uid) Status.renderStatusFooter(item, true);
  },

  async replyToStatus(text) {
    if (!Status.currentGroup) return;
    const g = Status.currentGroup;
    const item = g.items[Status.currentIndex];
    // store the reply on the status so the poster sees it
    if (firebaseReady && item && g.userId !== AppState.uid) {
      await db.collection('fwa_status').doc(item.id).update({
        replies: firebase.firestore.FieldValue.arrayUnion({ userId: AppState.uid, username: AppState.userProfile.username, text, ts: Date.now() })
      }).catch(() => {});
    }
    // also open a chat with the poster and send the reply
    const partner = { uid: g.userId, username: g.username, photoURL: g.photoURL };
    Status.closeViewer();
    await Chat.startPrivateChat(g.userId, partner);
    setTimeout(() => {
      Chat.sendMessage({ type: 'text', text });
      Utils.$('#status-reply-input').value = '';
    }, 400);
    Utils.toast('Reply sent', 'success');
  },

  showStatusModal() {
    if (AppState.isMobile) AppLayout.switchTab('status');
    else AppLayout.openStatusPanel();
  }
};

window.Status = Status;
