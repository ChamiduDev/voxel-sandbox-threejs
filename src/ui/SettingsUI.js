import { getTouchSensitivity, setTouchSensitivity } from './TouchControls.js';

export class SettingsUI {
  constructor({ resources, hud, onMuteChange = null }) {
    this.resources = resources;
    this.hud = hud;
    this.onMuteChange = onMuteChange;
    this.isOpen = false;

    this.overlay = document.createElement('div');
    this.overlay.id = 'settings-modal';
    this.overlay.style.cssText = [
      'position:fixed', 'inset:0', 'display:none', 'align-items:center', 'justify-content:center',
      'background:rgba(6,10,16,0.72)', 'z-index:1500', 'font-family:system-ui,sans-serif', 'color:#f1f5f9'
    ].join(';');

    this.panel = document.createElement('div');
    this.panel.style.cssText = [
      'width:min(400px,92vw)', 'background:#161c26', 'border:1px solid rgba(255,255,255,0.18)',
      'border-radius:12px', 'padding:20px', 'box-shadow:0 20px 44px rgba(0,0,0,0.5)'
    ].join(';');

    this.overlay.appendChild(this.panel);
    document.body.appendChild(this.overlay);

    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.close();
    });
  }

  open() {
    this.isOpen = true;
    this.overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
    this.render();
  }

  close() {
    this.isOpen = false;
    this.overlay.style.display = 'none';
  }

  render() {
    const vols = this.resources.getVolumes();
    const touchSensPct = Math.round(getTouchSensitivity() * 100);
    const muted = Boolean(vols.muted);
    this.panel.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;">
        <h3 style="margin:0;font-size:18px;letter-spacing:0.5px;">SETTINGS</h3>
        <button id="settings-close-x" style="background:#2a3444;color:#fff;border:none;border-radius:6px;padding:5px 10px;cursor:pointer;">Close</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 10px;background:rgba(255,255,255,0.05);border-radius:8px;">
          <span style="font-size:13px;font-weight:600;">Game Audio</span>
          <button id="settings-mute-btn" style="padding:5px 12px;border:1px solid ${muted ? '#f87171' : '#4ade80'};border-radius:6px;background:${muted ? 'rgba(248,113,113,0.18)' : 'rgba(74,222,128,0.18)'};color:${muted ? '#fecaca' : '#bbf7d0'};font-weight:700;cursor:pointer;">
            ${muted ? 'MUTED (Click to Unmute)' : 'SOUND ON (Click to Mute)'}
          </button>
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
            <span>Touch Look Sensitivity</span>
            <span id="val-touch-sens">${touchSensPct}%</span>
          </div>
          <input id="sl-touch-sens" type="range" min="40" max="250" value="${touchSensPct}" style="width:100%;" />
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
            <span>Master Volume</span>
            <span id="val-master">${Math.round(vols.masterVolume * 100)}%</span>
          </div>
          <input id="sl-master" type="range" min="0" max="100" value="${Math.round(vols.masterVolume * 100)}" style="width:100%;" />
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
            <span>SFX &amp; Ambience</span>
            <span id="val-sfx">${Math.round(vols.sfxVolume * 100)}%</span>
          </div>
          <input id="sl-sfx" type="range" min="0" max="100" value="${Math.round(vols.sfxVolume * 100)}" style="width:100%;" />
        </div>
        <div>
          <div style="display:flex;justify-content:space-between;font-size:13px;margin-bottom:4px;">
            <span>Music Volume</span>
            <span id="val-music">${Math.round(vols.musicVolume * 100)}%</span>
          </div>
          <input id="sl-music" type="range" min="0" max="100" value="${Math.round(vols.musicVolume * 100)}" style="width:100%;" />
        </div>
        <button id="settings-save-btn" style="margin-top:6px;padding:10px;border:none;border-radius:8px;background:#3b82f6;color:#fff;font-weight:700;cursor:pointer;">
          Save Settings
        </button>
      </div>
    `;

    const slTouchSens = this.panel.querySelector('#sl-touch-sens');
    const valTouchSens = this.panel.querySelector('#val-touch-sens');
    const slMaster = this.panel.querySelector('#sl-master');
    const slSfx = this.panel.querySelector('#sl-sfx');
    const slMusic = this.panel.querySelector('#sl-music');
    const valMaster = this.panel.querySelector('#val-master');
    const valSfx = this.panel.querySelector('#val-sfx');
    const valMusic = this.panel.querySelector('#val-music');
    const muteBtn = this.panel.querySelector('#settings-mute-btn');

    muteBtn.addEventListener('click', () => {
      const nextMuted = this.resources.toggleMute();
      if (this.onMuteChange) this.onMuteChange(nextMuted);
      this.render();
    });

    slTouchSens.addEventListener('input', () => {
      valTouchSens.textContent = `${slTouchSens.value}%`;
      setTouchSensitivity(Number(slTouchSens.value) / 100);
    });

    const applyLive = () => {
      const next = {
        masterVolume: Number(slMaster.value) / 100,
        sfxVolume: Number(slSfx.value) / 100,
        musicVolume: Number(slMusic.value) / 100,
      };
      valMaster.textContent = `${slMaster.value}%`;
      valSfx.textContent = `${slSfx.value}%`;
      valMusic.textContent = `${slMusic.value}%`;
      this.resources.setVolumes(next);
      return next;
    };

    slMaster.addEventListener('input', applyLive);
    slSfx.addEventListener('input', applyLive);
    slMusic.addEventListener('input', applyLive);

    this.panel.querySelector('#settings-close-x').addEventListener('click', () => this.close());
    this.panel.querySelector('#settings-save-btn').addEventListener('click', () => {
      applyLive();
      this.hud?.showToast('Settings saved', 1.6);
      this.close();
    });
  }
}
