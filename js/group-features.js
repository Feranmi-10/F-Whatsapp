/* =========================================================
   group-features.js
   Group admin controls, group info panel, members management
   ========================================================= */

const GroupFeatures = {
  async showGroupInfo(chatId) {
    const c = Chat.chats.find(x => x.id === chatId);
    if (!c) return;
    const isAdmin = (c.admins || []).includes(AppState.uid);
    // fetch member details
    let members = [];
    for (const uid of c.participants) {
      try {
        const doc = await db.collection('fwa_users').doc(uid).get();
        members.push(doc.exists ? { uid, ...doc.data() } : { uid, username: 'Unknown' });
      } catch (e) {
        members.push({ uid, username: 'User' });
      }
    }

    const body = Utils.$('#contact-info-body');
    body.innerHTML = `
      <div class="ci-hero">
        <img src="${c.groupPhotoURL || ''}" onerror="this.style.display='none'" />
        <div class="ci-hero-name">${Utils.escapeHtml(c.groupName)}</div>
        <div class="ci-hero-phone">Group • ${c.participants.length} participants</div>
      </div>
      <div class="ci-section">
        <div class="ci-label">Description</div>
        <div class="ci-value">${Utils.escapeHtml(c.groupDescription || 'No description')}</div>
      </div>
      <div class="ci-section">
        <div class="ci-label">Created by</div>
        <div class="ci-value">${Utils.escapeHtml(members.find(m => m.uid === c.createdBy)?.username || 'Unknown')}</div>
      </div>
      <div class="ci-section">
        <div class="ci-label">${members.length} participants</div>
        <div class="ci-members">
          ${members.map(m => `
            <div class="ci-member" data-uid="${m.uid}">
              ${m.photoURL ? `<img src="${m.photoURL}" />` : `<div class="contact-avatar ${Utils.avatarColor(m.username)}" style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(m.username)}</div>`}
              <div>
                <div class="ci-member-name">${Utils.escapeHtml(m.username)}${m.uid === AppState.uid ? ' (You)' : ''}</div>
                <div class="ci-member-role">${(c.admins || []).includes(m.uid) ? 'Admin' : 'Member'}</div>
              </div>
            </div>`).join('')}
        </div>
      </div>
      ${isAdmin ? `
      <div class="ci-section">
        ${isAdmin ? `<button class="settings-item" style="width:100%" data-act="add-member"><span class="settings-icon">➕</span> Add member</button>` : ''}
        <button class="settings-item danger" style="width:100%" data-act="exit-group"><span class="settings-icon">🚪</span> Exit group</button>
      </div>` : `
      <div class="ci-section">
        <button class="settings-item danger" style="width:100%" data-act="exit-group"><span class="settings-icon">🚪</span> Exit group</button>
      </div>`}
    `;

    body.querySelectorAll('[data-act]').forEach(b => b.addEventListener('click', () => GroupFeatures.groupAction(b.dataset.act, c, members)));

    AppLayout.showContactInfo();
  },

  async groupAction(act, group, members) {
    if (act === 'exit-group') {
      if (!await Utils.confirm('Exit group?', 'Exit this group?', 'Exit', true)) return;
      const newParticipants = group.participants.filter(u => u !== AppState.uid);
      await db.collection('fwa_chats').doc(group.id).set({ participants: newParticipants }, { merge: true });
      Utils.hide(Utils.$('#contact-info'));
      Utils.toast('You left the group', 'success');
      Chat.closeChat();
    } else if (act === 'add-member') {
      // pick from contacts not in group
      const available = Groups.contacts.filter(c => !group.participants.includes(c.uid));
      if (available.length === 0) { Utils.toast('No contacts to add', 'default'); return; }
      Profile.openGenericModal('Add member', available.map(c =>
        `<div class="contact-item" data-uid="${c.uid}">${c.photoURL ? `<img class="contact-avatar" src="${c.photoURL}" />` : `<div class="contact-avatar ${Utils.avatarColor(c.username)}" style="display:flex;align-items:center;justify-content:center;color:#fff;font-weight:600">${Utils.initials(c.username)}</div>`}<div class="contact-name">${Utils.escapeHtml(c.username)}</div></div>`
      ).join(''));
      Utils.$$('#generic-modal-body .contact-item').forEach(item => {
        item.onclick = async () => {
          const uid = item.dataset.uid;
          await db.collection('fwa_chats').doc(group.id).set({
            participants: firebase.firestore.FieldValue.arrayUnion(uid)
          }, { merge: true });
          Utils.hide(Utils.$('#generic-modal'));
          Utils.toast('Member added', 'success');
          GroupFeatures.showGroupInfo(group.id);
        };
      });
    }
  }
};

window.GroupFeatures = GroupFeatures;
