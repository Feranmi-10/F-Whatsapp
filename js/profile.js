/* =========================================================
   profile.js
   Profile settings, edit profile, contact info panel,
   desktop/mobile detection for settings
   ========================================================= */

const Profile = {
  init() {
    Utils.$$('#settings-page .settings-item[data-open]').forEach(item => {
      item.addEventListener('click', () => {
        const target = item.dataset.open;
        // hide settings page first (mobile z-index fix)
        if (AppState.isMobile) Utils.hide(Utils.$('#settings-page'));
        Profile.openSettingsOption(target);
      });
    });
    Utils.$('#settings-avatar').addEventListener('click', () => Profile.viewOwnProfilePic());
    Utils.$('.settings-profile').addEventListener('click', () => Profile.showEditProfile());

    // generic modal close
    Utils.$$('#generic-modal .modal-close').forEach(b => b.addEventListener('click', () => {
      Utils.hide(Utils.$('#generic-modal'));
      if (AppState.isMobile && AppState.activeTab === 'settings') AppLayout.switchTab('settings');
    }));
    Utils.$('#ppv-close').addEventListener('click', () => Utils.hide(Utils.$('#profile-pic-viewer')));
  },

  showSettings() {
    if (AppState.isMobile) AppLayout.switchTab('settings');
    else AppLayout.openSettingsPanel();
    Profile.populateSettings();
  },

  populateSettings() {
    const p = AppState.userProfile;
    if (!p) return;
    Utils.$('#settings-username').textContent = p.username || '';
    Utils.$('#settings-phone').textContent = p.phone ? Utils.maskPhone(p.phone) : '';
    Utils.$('#settings-bio').textContent = p.bio || '';
    const av = Utils.$('#settings-avatar');
    if (p.photoURL) { av.src = p.photoURL; av.style.display = ''; }
    else av.style.display = 'none';
    Utils.$('#dark-mode-toggle').checked = AppState.darkMode;
  },

  // ---------- Settings sub-options ----------
  openSettingsOption(target) {
    switch (target) {
      case 'edit-profile': Profile.showEditProfile(); break;
      case 'privacy': Privacy.showPrivacy(); break;
      case 'notifications': Privacy.showNotifications(); break;
      case 'wallpaper': Privacy.openWallpaper(); break;
      case 'chat-lock': AppLayout.openChatLock(null); break;
      case 'help': Profile.showHelp(); break;
      case 'starred': Privacy.showStarred(); break;
    }
  },

  showEditProfile() {
    if (AppState.isMobile) Utils.hide(Utils.$('#settings-page'));
    const p = AppState.userProfile;
    Profile.openGenericModal('Edit profile', `
      <div class="profile-avatar-picker" style="margin-bottom:16px">
        <div id="edit-avatar" class="setup-avatar">${p.photoURL ? `<img src="${p.photoURL}" />` : `<svg viewBox="0 0 24 24" width="40" height="40" fill="#fff"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-5 0-9 2.5-9 6v2h18v-2c0-3.5-4-6-9-6z"/></svg>`}<div class="avatar-camera">📷</div></div>
      </div>
      <label class="ci-label">Name</label>
      <input type="text" id="edit-username" class="text-input" value="${Utils.escapeHtml(p.username || '')}" />
      <label class="ci-label" style="display:block;margin-top:12px">Bio</label>
      <textarea id="edit-bio" class="text-input bio-input" style="margin-top:8px">${Utils.escapeHtml(p.bio || '')}</textarea>
      <button class="primary-btn" id="save-profile-btn" style="margin-top:16px">Save</button>
    `);
    let newAvatar = null;
    const fileInput = document.createElement('input');
    fileInput.type = 'file'; fileInput.accept = 'image/*';
    Utils.$('#edit-avatar').onclick = () => fileInput.click();
    fileInput.onchange = async () => {
      newAvatar = await Utils.compressImage(fileInput.files[0], 512, 0.85);
      Utils.$('#edit-avatar').innerHTML = `<img src="${newAvatar}" /><div class="avatar-camera">📷</div>`;
    };
    Utils.$('#save-profile-btn').onclick = async () => {
      const username = Utils.$('#edit-username').value.trim();
      const bio = Utils.$('#edit-bio').value.trim();
      if (!username) { Utils.toast('Name required', 'error'); return; }
      let photoURL = p.photoURL;
      if (newAvatar) {
        const file = Utils.dataURLToFile(newAvatar, 'avatar.jpg');
        const r = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/avatars' });
        photoURL = r.url;
      }
      AppState.userProfile.username = username;
      AppState.userProfile.bio = bio;
      AppState.userProfile.photoURL = photoURL;
      localStorage.setItem('fwhatsapp_user', JSON.stringify(AppState.userProfile));
      if (firebaseReady) await db.collection('fwa_users').doc(AppState.uid).set({ username, bio, photoURL }, { merge: true });
      Utils.hide(Utils.$('#generic-modal'));
      Utils.toast('Profile updated', 'success');
      Profile.populateSettings();
    };
  },

  // ---------- Contact info ----------
  async showContactInfo() {
    const c = AppState.currentChat;
    if (!c) return;
    if (c.type === 'group') { GroupFeatures.showGroupInfo(c.id); return; }
    const partner = AppState.currentChatPartner || c._partner;
    if (!partner) return;
    const body = Utils.$('#contact-info-body');
    body.innerHTML = `
      <div class="ci-hero">
        <img src="${partner.photoURL || ''}" onerror="this.src=''" id="ci-pic" />
        <div class="ci-hero-name">${Utils.escapeHtml(partner.username)}</div>
        <div class="ci-hero-phone">${partner.phone || ''}</div>
      </div>
      <div class="ci-actions">
        <div class="ci-action" data-act="message">💬<div>Message</div></div>
        <div class="ci-action" data-act="call">📞<div>Audio</div></div>
        <div class="ci-action" data-act="video">📹<div>Video</div></div>
      </div>
      <div class="ci-section"><div class="ci-label">About</div><div class="ci-value">${Utils.escapeHtml(partner.bio || 'Hey there! I am using F-Whatsapp.')}</div></div>
      <div class="ci-section"><div class="ci-label">Phone</div><div class="ci-value">${partner.phone || '—'}</div></div>
      <div class="ci-section"><div class="ci-label">Presence</div><div class="ci-value">${partner.online ? '🟢 online' : 'last seen ' + Utils.timeAgo(partner.lastSeen)}</div></div>
    `;
    body.querySelector('[data-act="message"]').onclick = () => Utils.hide(Utils.$('#contact-info'));
    body.querySelector('[data-act="call"]').onclick = () => { Utils.hide(Utils.$('#contact-info')); Calls.startCall('voice'); };
    body.querySelector('[data-act="video"]').onclick = () => { Utils.hide(Utils.$('#contact-info')); Calls.startCall('video'); };
    const pic = body.querySelector('#ci-pic');
    if (partner.photoURL && pic) {
      pic.onclick = () => { Utils.$('#ppv-image').src = partner.photoURL; Utils.$('#ppv-name').textContent = partner.username; Utils.show(Utils.$('#profile-pic-viewer')); };
    }
    AppLayout.showContactInfo();
  },

  viewOwnProfilePic() {
    const p = AppState.userProfile;
    if (!p.photoURL) return;
    Utils.$('#ppv-image').src = p.photoURL;
    Utils.$('#ppv-name').textContent = p.username;
    Utils.show(Utils.$('#profile-pic-viewer'));
  },

  // ---------- Generic modal ----------
  openGenericModal(title, bodyHtml) {
    Utils.$('#generic-modal-title').textContent = title;
    Utils.$('#generic-modal-body').innerHTML = bodyHtml;
    Utils.show(Utils.$('#generic-modal'));
  },

  showHelp() {
    Profile.openGenericModal('About', `
      <div class="about-modal">
        <h3 class="about-h">About the Developer</h3>
        <p class="about-p">This application was developed by a passionate and innovative software developer dedicated to creating seamless communication experiences. The goal of this project is to provide users with a fast, secure, and user-friendly messaging platform inspired by modern chat applications.</p>

        <h3 class="about-h">Developer Profile</h3>
        <ul class="about-list">
          <li><strong>Name:</strong> Feranmi Akinsola</li>
          <li><strong>Role:</strong> Full-Stack Web &amp; App Developer</li>
          <li><strong>Technologies Used:</strong> HTML, CSS, JavaScript, Firebase</li>
          <li><strong>Specialization:</strong> Real-time applications, web development, and user-focused design</li>
        </ul>

        <h3 class="about-h">About This App</h3>
        <p class="about-p">This messaging application is built to replicate essential real-time communication features such as:</p>
        <ul class="about-list">
          <li>Instant messaging</li>
          <li>User authentication</li>
          <li>Real-time data synchronization</li>
          <li>Media sharing (images, files, etc.)</li>
          <li>Online/offline status updates</li>
        </ul>
        <p class="about-p">The system leverages modern backend services to ensure speed, reliability, and scalability while maintaining a simple and clean user interface.</p>

        <h3 class="about-h">Purpose of the Project</h3>
        <p class="about-p">This project was developed for learning, innovation, and providing an alternative messaging experience. It demonstrates the power of real-time technologies and modern web development tools.</p>

        <h3 class="about-h">Support &amp; Feedback</h3>
        <p class="about-p">If you encounter any issues or have suggestions for improvement, feel free to reach out. Feedback is highly appreciated to improve the application experience.</p>
        <p class="about-contact">📞 Contact: +234 7086400013</p>
        <p class="about-contact">✉️ Email: feranmirashford51@gmail.com</p>
        <p class="about-thanks">Thank you for using our application! 🙏</p>
      </div>`);
  }
};

window.Profile = Profile;
