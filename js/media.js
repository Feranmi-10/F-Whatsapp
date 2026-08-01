/* =========================================================
   media.js
   Media uploads, VoicePlayer, ViewOnceManager, recorder UI
   ========================================================= */

const Media = {
  // ---------- Image / document sending ----------
  async sendImage(file, caption = '', viewOnce = false) {
    if (!AppState.currentChatId) return;
    const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/images', resourceType: 'image' });
    Chat.sendMessage({
      type: 'image',
      imageURL: result.url,
      caption,
      imageLocal: !!result.local,
      viewOnce
    });
  },

  async sendDocument(file) {
    if (!AppState.currentChatId) return;
    const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/docs', resourceType: 'auto' });
    Chat.sendMessage({
      type: 'document',
      documentURL: result.url,
      documentName: file.name,
      documentSize: file.size,
      docLocal: !!result.local
    });
  },

  async sendAudio(file) {
    if (!AppState.currentChatId) return;
    const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/audio', resourceType: 'auto' });
    Chat.sendMessage({
      type: 'audio',
      documentURL: result.url,
      documentName: file.name,
      documentSize: file.size,
      docLocal: !!result.local
    });
  },

  async sendVoiceNote(blob, durationSecs, waveform) {
    if (!AppState.currentChatId) return;
    const file = new File([blob], 'voice_' + Utils.genId() + '.webm', { type: blob.type || 'audio/webm' });
    const result = await Utils.uploadToCloudinary(file, { folder: 'whatsapp_clone/voice', resourceType: 'video' });
    Chat.sendMessage({
      type: 'voice',
      voiceURL: result.url,
      voiceDuration: Utils.formatDuration(durationSecs),
      voiceDurationSecs: durationSecs,
      waveform,
      voiceLocal: !!result.local
    });
  },

  // ---------- Voice recorder ----------
  startRecording() {
    navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
      AppState.recordingStream = stream;
      AppState.audioChunks = [];
      const mr = new MediaRecorder(stream);
      AppState.mediaRecorder = mr;
      mr.ondataavailable = e => { if (e.data.size) AppState.audioChunks.push(e.data); };
      mr.onstop = () => Media.onRecorderStop();
      mr.start();

      // waveform analyser
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const source = ctx.createMediaStreamSource(stream);
      AppState.recAnalyser = ctx.createAnalyser();
      AppState.recAnalyser.fftSize = 64;
      source.connect(AppState.recAnalyser);

      AppState.recStartTime = Date.now();
      Utils.show(Utils.$('#recording-bar'));
      Media.drawWaveform();
      Media.updateRecTime();
    }).catch(e => {
      Utils.toast('Microphone access denied', 'error');
    });
  },

  drawWaveform() {
    if (!AppState.mediaRecorder || AppState.mediaRecorder.state !== 'recording') return;
    const bars = 32;
    const wf = Utils.$('#rec-waveform');
    if (wf.children.length === 0) {
      for (let i = 0; i < bars; i++) wf.appendChild(Utils.el('div', { class: 'bar' }));
    }
    const data = new Uint8Array(AppState.recAnalyser.frequencyBinCount);
    AppState.recAnalyser.getByteFrequencyData(data);
    for (let i = 0; i < bars; i++) {
      const v = data[i] || 0;
      wf.children[i].style.height = Math.max(3, (v / 255) * 26) + 'px';
    }
    requestAnimationFrame(Media.drawWaveform);
  },

  updateRecTime() {
    if (!AppState.mediaRecorder || AppState.mediaRecorder.state !== 'recording') return;
    const secs = (Date.now() - AppState.recStartTime) / 1000;
    Utils.$('#rec-time').textContent = Utils.formatDuration(secs);
    setTimeout(Media.updateRecTime, 250);
  },

  stopRecording(send = true) {
    if (AppState.mediaRecorder && AppState.mediaRecorder.state !== 'inactive') {
      AppState.recSend = send;
      AppState.mediaRecorder.stop();
    }
  },

  cancelRecording() {
    if (AppState.mediaRecorder && AppState.mediaRecorder.state !== 'inactive') {
      AppState.recSend = false;
      AppState.mediaRecorder.stop();
    }
  },

  async onRecorderStop() {
    // stop tracks
    if (AppState.recordingStream) {
      AppState.recordingStream.getTracks().forEach(t => t.stop());
      AppState.recordingStream = null;
    }
    Utils.hide(Utils.$('#recording-bar'));
    const duration = (Date.now() - AppState.recStartTime) / 1000;
    if (duration < 0.5 || !AppState.recSend) {
      Utils.toast('Recording cancelled', 'default');
      return;
    }
    const blob = new Blob(AppState.audioChunks, { type: 'audio/webm' });
    // build waveform array
    const waveform = [];
    const wf = Utils.$('#rec-waveform');
    for (let i = 0; i < wf.children.length; i++) {
      waveform.push(parseInt(wf.children[i].style.height) || 4);
    }
    await Media.sendVoiceNote(blob, duration, waveform.length ? waveform : new Array(32).fill(6));
  },

  // ---------- Voice player (playback) ----------
  toggleVoice(btn) {
    const audio = btn.closest('.voice-msg').querySelector('audio');
    if (!audio) return;
    document.querySelectorAll('audio.voice-audio').forEach(a => {
      if (a !== audio) { a.pause(); a.currentTime = 0; }
    });
    if (audio.paused) {
      audio.play();
      btn.innerHTML = Icons.pause;
    } else {
      audio.pause();
      btn.innerHTML = Icons.play;
    }
    audio.onended = () => { btn.innerHTML = Icons.play; };
    audio.ontimeupdate = () => Media.updateVoiceProgress(audio, btn);
  },

  updateVoiceProgress(audio, btn) {
    const wrap = btn.closest('.voice-msg');
    const wf = wrap.querySelector('.voice-waveform');
    const dur = wrap.querySelector('.voice-duration');
    const pct = audio.duration ? (audio.currentTime / audio.duration) : 0;
    Array.from(wf.children).forEach((bar, i) => {
      bar.style.background = (i / wf.children.length) <= pct ? 'var(--secondary)' : 'var(--text-secondary)';
    });
    if (dur) dur.textContent = Utils.formatDuration(audio.duration - audio.currentTime || audio.duration);
  },

  // ---------- View once ----------
  openViewOnce(msgEl, msg) {
    const opened = msg.viewOnceOpened;
    if (opened) {
      Utils.toast('Already opened', 'default');
      return;
    }
    // mark opened
    Chat.updateMessage(msg.id, { viewOnceOpened: true });
    // show overlay
    const overlay = Utils.el('div', { class: 'profile-pic-viewer' });
    overlay.innerHTML = `<button class="icon-btn ppv-close" style="top:16px;right:16px;position:absolute">${Icons.close}</button>
      ${msg.type === 'voice' ? '<div class="call-screen" style="position:relative;background:#000;min-height:200px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:20px;padding:40px">Voice note opened and deleted</div>'
      : `<img class="ppv-image" src="${msg.imageURL || msg.voiceURL}" />`}`;
    overlay.addEventListener('click', e => { if (e.target === overlay || e.target.closest('.ppv-close')) overlay.remove(); });
    document.body.appendChild(overlay);
  }
};

// SVG icons used in media UI
const Icons = {
  play: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M19 6.4L17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"/></svg>',
  tickSingle: '<svg viewBox="0 0 16 11" width="16" height="11" fill="currentColor"><path d="M11.07.65a.5.5 0 00-.7.06L5.27 6.83 3.4 4.96a.5.5 0 10-.7.71l2.21 2.22a.5.5 0 00.71 0L11.14 1.35a.5.5 0 00-.07-.7z"/></svg>',
  tickDouble: '<svg viewBox="0 0 16 11" width="16" height="11" fill="currentColor"><path d="M15.07.65a.5.5 0 00-.7.06L9.27 7.83 7.4 5.96a.5.5 0 10-.7.71l2.21 2.22a.5.5 0 00.71 0L15.14 1.35a.5.5 0 00-.07-.7zM10.7 1.6l-.5.6L5.27 7.83 4.4 6.96a.5.5 0 10-.7.71l1.22 1.21a.5.5 0 00.71 0l5.66-6.55-.6-.73z"/></svg>'
};

window.Media = Media;
window.Icons = Icons;
