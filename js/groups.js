/* =========================================================
   groups.js
   Per-user contact book (WhatsApp-style) + group creation + forward
   Each user manages ONLY their own contacts. Nobody sees all users.
   ========================================================= */

const Groups = {
  selectedMembers: new Set(),
  groupIconData: null,
  forwardMsg: null,
  contacts: [],          // [{ uid, name, phone, username, photoURL, registered }]
  contactsUnsub: null,

  init() {
    Utils.$('#new-chat-header-btn').addEventListener('click', () => Groups.openNewChatModal());
    Utils.$('#main-fab').addEventListener('click', () => Groups.openNewChatModal());
    Utils.$$('#new-chat-modal .modal-close').forEach(b => b.addEventListener('click', () => Utils.hide(Utils.$('#new-chat-modal'))));
    Utils.$('#new-chat-search').addEventListener('input', Utils.debounce(e => Groups.renderContacts(e.target.value), 200));
    Utils.$('#new-group-btn').addEventListener('click', () => Groups.openGroupModal());
    Utils.$('#add-contact-btn').addEventListener('click', () => Groups.openAddContactModal());

    // group modal
    Utils.$$('#group-modal .modal-close').forEach(b => b.addEventListener('click', () => Utils.hide(Utils.$('#group-modal'))));
    Utils.$('#group-icon').addEventListener('click', () => Utils.$('#group-icon-input').click());
    Utils.$('#group-icon-input').addEventListener('change', e => Groups.onIconPick(e));
    Utils.$('#group-name-input').addEventListener('input', () => Groups.validateGroup());
    Utils.$('#create-group-btn').addEventListener('click', () => Groups.createGroup());

    Utils.$('#invite-friend-btn').addEventListener('click', () => {
      navigator.clipboard?.writeText(location.origin).then(() => Utils.toast('App link copied — share it so friends can sign up', 'success'));
    });
  },

  // ---------- My contact book ----------
  async loadContacts() {
    if (!firebaseReady) { Groups.renderContacts(); return; }
    // Listen to MY contacts subcollection only
    if (Groups.contactsUnsub) Groups.contactsUnsub();
    Groups.contactsUnsub = db.collection('fwa_users').doc(AppState.uid).collection('contacts')
      .onSnapshot(async snap => {
        Groups.contacts = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        // refresh live username/photo for registered contacts
        for (const c of Groups.contacts) {
          if (c.uid) {
            try {
              const u = await db.collection('fwa_users').doc(c.uid).get();
              if (u.exists) { c.username = u.data().username; c.photoURL = u.data().photoURL; c.registered = !!u.data().profileComplete; }
              else c.registered = false;
            } catch (e) { c.registered = !!c.uid; }
          }
        }
        Groups.renderContacts();
        if (window.Status) Status.renderStatusPage(); // re-filter statuses by contacts
      }, err => { console.error('contacts snapshot', err); Groups.renderContacts(); });
  },

  async openNewChatModal() {
    Utils.show(Utils.$('#new-chat-modal'));
    Utils.$('#new-chat-search').value = '';
    await Groups.loadContacts();
  },

  renderContacts(query = '') {
    const list = Utils.$('#contact-list');
    let contacts = Groups.contacts.slice();
    if (query) {
      const q = query.toLowerCase();
      contacts = contacts.filter(c => (c.name || c.username || '').toLowerCase().includes(q) || (c.phone || '').includes(q));
    }
    if (contacts.length === 0) {
      list.innerHTML = `<div class="chat-list-empty">
        <p style="margin-bottom:12px">No contacts yet.</p>
        <p>Add people by their phone number — just like WhatsApp. Tap <strong>+ Add contact</strong> above.</p>
      </div>`;
      return;
    }
    contacts.sort((a, b) => (a.name || a.username || '').localeCompare(b.name || b.username || ''));
    list.innerHTML = '';
    contacts.forEach(c => {
      const item = Utils.el('div', { class: 'contact-item', dataset: { uid: c.uid || '' } });
      const displayName = c.name || c.username || c.phone;
      const avatar = c.photoURL
        ? `<img class="contact-avatar" src="${c.photoURL}" />`
        : `<div class="contact-avatar ${Utils.avatarColor(displayName)}" style="display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(displayName)}</div>`;
      const badge = c.registered
        ? `<span class="contact-status on">on F-Whatsapp</span>`
        : `<span class="contact-status off">invite</span>`;
      item.innerHTML = `${avatar}<div style="flex:1;min-width:0"><div class="contact-name">${Utils.escapeHtml(displayName)}</div><div class="contact-phone">${c.phone || ''} ${badge}</div></div>
        <button class="icon-btn contact-menu" title="Options">⋮</button>`;
      item.addEventListener('click', (e) => {
        if (e.target.closest('.contact-menu')) { Groups.openContactMenu(c); return; }
        if (!c.uid || !c.registered) { Utils.toast('This contact is not on F-Whatsapp yet', 'default'); return; }
        Utils.hide(Utils.$('#new-chat-modal'));
        Chat.startPrivateChat(c.uid, { uid: c.uid, username: c.username, photoURL: c.photoURL, phone: c.phone });
      });
      list.appendChild(item);
    });
  },

  async openContactMenu(c) {
    Profile.openGenericModal(c.name || c.username || c.phone, `
      <button class="settings-item" id="cm-edit" style="width:100%;text-align:left"><span class="settings-icon">✏️</span> Edit name</button>
      <button class="settings-item danger" id="cm-remove" style="width:100%;text-align:left"><span class="settings-icon">🗑️</span> Remove contact</button>
    `);
    const close = () => Utils.hide(Utils.$('#generic-modal'));
    const editBtn = Utils.$('#cm-edit'), removeBtn = Utils.$('#cm-remove');
    if (editBtn) editBtn.onclick = async () => {
      close();
      const n = await Utils.prompt('Edit name', 'Set a name for this contact', 'Contact name', c.name || c.username || '');
      if (n) await Groups.renameContact(c, n.trim());
    };
    if (removeBtn) removeBtn.onclick = async () => {
      close();
      if (await Utils.confirm('Remove contact?', `Remove ${c.name || c.username || c.phone}?`, 'Remove', true)) Groups.removeContact(c);
    };
  },

  async renameContact(c, name) {
    if (!name) return;
    if (firebaseReady) {
      try { await db.collection('fwa_users').doc(AppState.uid).collection('contacts').doc(c.id).set({ name }, { merge: true }); }
      catch (e) { Utils.toast('Could not save', 'error'); return; }
    }
    c.name = name;
    Groups.renderContacts();
    Utils.toast('Name updated', 'success');
  },

  async removeContact(c) {
    if (!firebaseReady) { Groups.contacts = Groups.contacts.filter(x => x.id !== c.id); Groups.renderContacts(); return; }
    await db.collection('fwa_users').doc(AppState.uid).collection('contacts').doc(c.id).delete();
    Utils.toast('Contact removed', 'success');
  },

  // ---------- Add new contact (by name + phone, WhatsApp-style) ----------
  openAddContactModal() {
    Profile.openGenericModal('New contact', `
      <label class="ci-label">Name</label>
      <input type="text" id="ac-name" class="text-input" placeholder="Contact name" style="margin-top:8px" />
      <label class="ci-label" style="display:block;margin-top:14px">Phone number (with country code)</label>
      <input type="tel" id="ac-phone" class="text-input" placeholder="e.g. 2348012345678" style="margin-top:8px" />
      <button class="primary-btn" id="ac-save" style="margin-top:18px">Save contact</button>
      <p style="color:var(--text-secondary);font-size:12px;margin-top:10px">If they're on F-Whatsapp you can message them right away.</p>
    `);
    Utils.$('#ac-save').onclick = () => Groups.saveContact();
    Utils.$('#ac-phone').onkeypress = e => { if (e.key === 'Enter') Groups.saveContact(); };
    setTimeout(() => Utils.$('#ac-name').focus(), 50);
  },

  async saveContact() {
    const name = Utils.$('#ac-name').value.trim();
    const phone = Utils.normalizePhone('', Utils.$('#ac-phone').value.trim());
    if (!name) { Utils.toast('Enter a name', 'error'); return; }
    if (!phone || phone.length < 10) { Utils.toast('Enter a valid phone number', 'error'); return; }

    const btn = Utils.$('#ac-save');
    btn.disabled = true; btn.textContent = 'Saving...';

    // Look up whether this phone is a registered user
    let uid = null, username = null, photoURL = '', registered = false;
    if (firebaseReady) {
      try {
        const snap = await db.collection('fwa_users').where('phone', '==', phone).limit(1).get();
        if (!snap.empty) {
          const u = snap.docs[0].data();
          uid = snap.docs[0].id; username = u.username; photoURL = u.photoURL || '';
          registered = !!u.profileComplete;
        }
      } catch (e) { console.error('lookup', e); }
    }

    const contact = {
      name, phone, uid, username, photoURL, registered,
      addedAt: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date()
    };

    if (firebaseReady) {
      await db.collection('fwa_users').doc(AppState.uid).collection('contacts').doc(phone).set(contact, { merge: true });
      // Mutual add: if the contact is registered, also add ME to THEIR contact book automatically
      if (uid) {
        const myPhone = (AppState.userProfile && AppState.userProfile.phone) || AppState.pendingPhone;
        try {
          await db.collection('fwa_users').doc(uid).collection('contacts').doc(myPhone).set({
            name: AppState.userProfile.username, phone: myPhone, uid: AppState.uid,
            username: AppState.userProfile.username, photoURL: AppState.userProfile.photoURL || '',
            registered: true,
            addedAt: firebase.firestore.FieldValue.serverTimestamp()
          }, { merge: true });
        } catch (e) { console.warn('mutual add failed', e); }
      }
    } else {
      Groups.contacts.push({ id: phone, ...contact });
    }
    Utils.hide(Utils.$('#generic-modal'));
    Utils.toast(registered ? 'Contact added — they are on F-Whatsapp!' : 'Contact added', 'success');
    if (!AppState.isMobile || AppState.activeTab !== 'settings') AppLayout.switchTab('chats');
  },

  // ---------- Group creation ----------
  openGroupModal() {
    Utils.hide(Utils.$('#new-chat-modal'));
    Utils.show(Utils.$('#group-modal'));
    Groups.selectedMembers.clear();
    Groups.groupIconData = null;
    Utils.$('#group-name-input').value = '';
    Utils.$('#group-desc-input').value = '';
    Groups.renderMemberList();
    Groups.validateGroup();
  },

  renderMemberList(query = '') {
    const list = Utils.$('#group-member-list');
    let contacts = Groups.contacts.filter(c => c.registered && c.uid);
    if (query) contacts = contacts.filter(c => (c.name || c.username || '').toLowerCase().includes(query.toLowerCase()));
    list.innerHTML = '';
    if (contacts.length === 0) {
      list.innerHTML = '<div class="chat-list-empty">Add contacts first via "New chat".</div>';
      return;
    }
    contacts.forEach(c => {
      const selected = Groups.selectedMembers.has(c.uid);
      const item = Utils.el('div', { class: 'contact-item' + (selected ? ' selected' : ''), dataset: { uid: c.uid } });
      const displayName = c.name || c.username;
      const avatar = c.photoURL
        ? `<img class="contact-avatar" src="${c.photoURL}" />`
        : `<div class="contact-avatar ${Utils.avatarColor(displayName)}" style="display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(displayName)}</div>`;
      item.innerHTML = `${avatar}<div><div class="contact-name">${Utils.escapeHtml(displayName)}</div><div class="contact-phone">${c.phone || ''}</div></div>${selected ? '<span class="contact-check">✓</span>' : ''}`;
      item.addEventListener('click', () => {
        if (Groups.selectedMembers.has(c.uid)) Groups.selectedMembers.delete(c.uid);
        else Groups.selectedMembers.add(c.uid);
        Groups.renderMemberList(query);
        Groups.validateGroup();
      });
      list.appendChild(item);
    });
  },

  validateGroup() {
    const name = Utils.$('#group-name-input').value.trim();
    Utils.$('#create-group-btn').disabled = !(name.length > 0 && Groups.selectedMembers.size > 0);
  },

  async onIconPick(e) {
    const file = e.target.files[0];
    if (!file) return;
    const data = await Utils.compressImage(file, 512, 0.85);
    Groups.groupIconData = data;
    Utils.$('#group-icon').innerHTML = `<img src="${data}" />`;
  },

  async createGroup() {
    const name = Utils.$('#group-name-input').value.trim();
    const desc = Utils.$('#group-desc-input').value.trim();
    if (!name || Groups.selectedMembers.size === 0) return;

    let photoURL = '';
    if (Groups.groupIconData && Groups.groupIconData.startsWith('data:')) {
      const file = Utils.dataURLToFile(Groups.groupIconData, 'group.jpg');
      const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/groups' });
      photoURL = result.url;
    } else if (Groups.groupIconData) {
      photoURL = Groups.groupIconData;
    }

    const members = Array.from(Groups.selectedMembers);
    const participants = [AppState.uid, ...members];
    const groupId = 'group_' + Utils.genId();

    const group = {
      participants, type: 'group', groupName: name, groupDescription: desc, groupPhotoURL: photoURL,
      admins: [AppState.uid], createdBy: AppState.uid,
      createdAt: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      lastMessageTime: firebaseReady ? firebase.firestore.FieldValue.serverTimestamp() : new Date(),
      unreadCount: {}, typing: {}, mutedBy: [], pinnedMessage: null, disappearing: 'off'
    };

    Utils.hide(Utils.$('#group-modal'));
    if (!firebaseReady) {
      group.id = groupId; Chat.chats.push(group); Chat.renderChatList();
    } else {
      await db.collection('fwa_chats').doc(groupId).set(group);
    }
    Utils.toast('Group created', 'success');
    Chat.openChat(groupId);
  },

  // ---------- Forward ----------
  openForwardModal(msg) {
    Groups.forwardMsg = msg;
    Groups.openNewChatModal();
    Utils.$('#new-chat-modal').dataset.mode = 'forward';
  }
};

window.Groups = Groups;
