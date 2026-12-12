export class AuthAndMapUI {
  constructor({ container, gameClient, player, onEnterMap }) {
    this.container = container;
    this.gameClient = gameClient;
    this.player = player;
    this.onEnterMap = onEnterMap;

    this.googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

    this.render();
    void this.restoreSession();
  }

  async restoreSession() {
    const user = await this.gameClient.fetchMe();
    if (user) {
      if (!user.profileCompleted) {
        this.showCharacterSetup();
      } else {
        this.showLobby();
      }
    } else {
      this.showLogin();
    }
  }

  render() {
    this.container.innerHTML = `
      <div id="mp-panel" style="
        margin-top: 18px; padding: 16px 20px; width: 440px; max-width: 92vw;
        background: rgba(12, 18, 26, 0.88); border: 2px solid rgba(255,255,255,0.25);
        border-radius: 6px; text-align: left; color: #e2e8f0; font-size: 13px;
      ">
        <div id="mp-status" style="margin-bottom: 10px; color: #93c5fd; font-weight: bold;"></div>
        <div id="mp-error" style="margin-bottom: 10px; color: #fca5a5; display: none;"></div>
        <div id="mp-body"></div>
      </div>
    `;
    this.statusEl = this.container.querySelector('#mp-status');
    this.errorEl = this.container.querySelector('#mp-error');
    this.bodyEl = this.container.querySelector('#mp-body');
  }

  setError(msg) {
    if (!msg) {
      this.errorEl.style.display = 'none';
      this.errorEl.textContent = '';
    } else {
      this.errorEl.style.display = 'block';
      this.errorEl.textContent = msg;
    }
  }

  showLogin() {
    this.setError('');
    this.statusEl.textContent = 'SIGN IN';
    this.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:12px;">
        <div id="google-btn-slot" style="display:flex; justify-content:center;"></div>
        <div style="border-top:1px solid rgba(255,255,255,0.14); padding-top:10px;">
          <div style="font-size:11px; color:#94a3b8; margin-bottom:6px;">OWNER LOGIN</div>
          <form id="auth-form" style="display:flex; flex-direction:column; gap:8px;">
            <input id="auth-username" type="text" required placeholder="Username"
              style="padding:7px 10px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <input id="auth-password" type="password" required placeholder="Password"
              style="padding:7px 10px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <button type="submit" id="login-submit-btn" class="hud-btn">SIGN IN WITH CREDENTIALS</button>
          </form>
        </div>
      </div>
    `;

    this.initGoogleSignIn();

    const userEl = this.bodyEl.querySelector('#auth-username');
    const passEl = this.bodyEl.querySelector('#auth-password');

    this.bodyEl.querySelector('#auth-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      this.setError('');
      try {
        const res = await this.gameClient.login(userEl.value, passEl.value);
        await this.gameClient.fetchMe();
        if (res.needsCharacterSetup) {
          this.showCharacterSetup();
        } else {
          this.showLobby();
        }
      } catch (err) {
        this.setError(err.message);
      }
    });
  }

  initGoogleSignIn() {
    const slot = this.bodyEl.querySelector('#google-btn-slot');
    if (!this.googleClientId) {
      slot.innerHTML = `<div style="color:#fbbf24; font-size:12px;">Set VITE_GOOGLE_CLIENT_ID in frontend/.env for Google Sign-In.</div>`;
      return;
    }

    const renderBtn = () => {
      if (!window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({
        client_id: this.googleClientId,
        callback: async (response) => {
          this.setError('');
          try {
            const res = await this.gameClient.loginWithGoogle(response.credential);
            await this.gameClient.fetchMe();
            if (res.needsCharacterSetup) {
              this.showCharacterSetup();
            } else {
              this.showLobby();
            }
          } catch (err) {
            this.setError(err.message);
          }
        },
      });
      window.google.accounts.id.renderButton(slot, { theme: 'filled_black', size: 'large', width: 380 });
    };

    if (window.google?.accounts?.id) {
      renderBtn();
    } else if (!document.getElementById('google-gsi-script')) {
      const script = document.createElement('script');
      script.id = 'google-gsi-script';
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = renderBtn;
      document.head.appendChild(script);
    }
  }

  showCharacterSetup() {
    this.setError('');
    const user = this.gameClient.user;
    const cfg = user?.characterConfig || {};
    this.statusEl.textContent = 'CHARACTER CREATION';

    this.bodyEl.innerHTML = `
      <form id="char-form" style="display:flex; flex-direction:column; gap:8px;">
        <label>Display Name:
          <input id="char-name" type="text" required minlength="2" maxlength="32"
            value="${user?.displayName || user?.username || ''}" placeholder="Steve"
            style="width:100%; margin-top:4px; padding:6px 8px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
        </label>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <label>Skin Color <input id="char-skin" type="color" value="${cfg.skinColor || '#f2c29b'}" /></label>
          <label>Shirt Color <input id="char-shirt" type="color" value="${cfg.shirtColor || '#3b82f6'}" /></label>
          <label>Pants Color <input id="char-pants" type="color" value="${cfg.pantsColor || '#1e3a8a'}" /></label>
          <label>Hair Color <input id="char-hair" type="color" value="${cfg.hairColor || '#4a2c18'}" /></label>
        </div>
        <button type="submit" class="hud-btn" style="margin-top:6px;">SAVE CHARACTER &amp; CONTINUE</button>
      </form>
    `;

    this.bodyEl.querySelector('#char-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      this.setError('');
      try {
        await this.gameClient.saveCharacter(this.bodyEl.querySelector('#char-name').value, {
          skinColor: this.bodyEl.querySelector('#char-skin').value,
          shirtColor: this.bodyEl.querySelector('#char-shirt').value,
          pantsColor: this.bodyEl.querySelector('#char-pants').value,
          hairColor: this.bodyEl.querySelector('#char-hair').value,
          bodyScale: 1.0,
        });
        this.showLobby();
      } catch (err) {
        this.setError(err.message);
      }
    });
  }

  showLobby() {
    this.setError('');
    const user = this.gameClient.user;
    const roleLabel = (user?.role || 'general').toUpperCase();
    const isPriv = this.gameClient.isAdminOrOwner();
    const isPaused = Boolean(this.gameClient.worldInfo?.paused);

    this.statusEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
        <span>${user?.displayName || user?.username} <em style="color:#fde047;">[${roleLabel}]</em></span>
        <div style="display:flex; gap:6px;">
          <button id="edit-char-btn" class="hud-btn" style="padding:3px 8px; font-size:11px;">Character</button>
          <button id="logout-btn" class="hud-btn" style="padding:3px 8px; font-size:11px;">Logout</button>
        </div>
      </div>
    `;

    this.statusEl.querySelector('#edit-char-btn').addEventListener('click', () => this.showCharacterSetup());
    this.statusEl.querySelector('#logout-btn').addEventListener('click', () => {
      this.gameClient.logout();
      this.showLogin();
    });

    this.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        <button id="play-server-btn" class="hud-btn" ${isPaused ? 'disabled' : ''} style="padding:10px; font-size:14px; border-color:${isPaused ? '#ef4444' : '#4ade80'}; color:${isPaused ? '#fca5a5' : '#dcfce7'}; opacity:${isPaused ? '0.7' : '1'};">
          ${isPaused ? 'SERVER PAUSED BY ADMIN' : 'ENTER SERVER WORLD'}
        </button>
        ${
          isPriv
            ? `<button id="open-admin-btn" class="hud-btn" style="padding:8px; border-color:#f59e0b; color:#fef3c7;">
                 ADMIN SETTINGS &amp; ROLES
               </button>`
            : `<div style="font-size:11px; color:#94a3b8;">Role: General Player (Ask Server Owner for Admin access)</div>`
        }
      </div>
    `;

    this.bodyEl.querySelector('#play-server-btn').addEventListener('click', async () => {
      this.setError('');
      try {
        await this.gameClient.enterServerWorld();
        if (this.onEnterMap) this.onEnterMap();
      } catch (err) {
        this.setError(err.message);
      }
    });

    const adminBtn = this.bodyEl.querySelector('#open-admin-btn');
    if (adminBtn) {
      adminBtn.addEventListener('click', () => void this.showAdminMenu());
    }
  }

  async showAdminMenu() {
    this.setError('');
    const isOwner = this.gameClient.isOwner();
    this.statusEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span style="color:#fde047;">ADMIN CONTROL PANEL</span>
        <button id="admin-back-btn" class="hud-btn" style="padding:3px 8px; font-size:11px;">BACK</button>
      </div>
    `;
    this.statusEl.querySelector('#admin-back-btn').addEventListener('click', () => this.showLobby());

    let env = { time: 0.28, weather: 'clear', timeFrozen: false, weatherFrozen: false };
    let players = [];
    try {
      [env, players] = await Promise.all([
        this.gameClient.getAdminSettings(),
        this.gameClient.getAdminPlayers(),
      ]);
    } catch (err) {
      this.setError(err.message);
    }

    const playerRows = players
      .map((p) => {
        const roleBadge = `<span style="color:${p.role === 'owner' ? '#fde047' : p.role === 'admin' ? '#60a5fa' : '#94a3b8'};">[${p.role.toUpperCase()}]</span>`;
        let actionBtn = '';
        if (isOwner && p.role !== 'owner') {
          const nextRole = p.role === 'admin' ? 'general' : 'admin';
          const btnLabel = p.role === 'admin' ? 'Demote to General' : 'Make Admin';
          actionBtn = `<button class="hud-btn role-toggle-btn" data-id="${p.id}" data-role="${nextRole}" style="padding:3px 7px; font-size:11px;">${btnLabel}</button>`;
        }
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:5px 8px; background:#0f172a; border:1px solid #334155; border-radius:4px;">
            <div>${p.displayName || p.username} ${roleBadge}</div>
            <div>${actionBtn}</div>
          </div>`;
      })
      .join('');

    const ws = env.worldStats;
    const mapSizeText = ws
      ? `${(ws.widthBlocks / 1000).toFixed(2)} km × ${(ws.depthBlocks / 1000).toFixed(2)} km (${ws.widthBlocks} × ${ws.depthBlocks} blocks) · Y: ${(ws.minY / 1000).toFixed(1)}km to +${(ws.maxY / 1000).toFixed(1)}km${ws.expandedChunks > 0 ? ` · Expanded: +${ws.expandedChunks} chunks` : ''}`
      : '8.19 km × 8.19 km · Y: -2.0km to +2.0km';

    this.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div style="padding:7px 10px; background:#0f172a; border:1px solid #334155; border-radius:4px; font-size:12px;">
          <div style="color:#94a3b8; font-size:11px;">MAP SIZE (ENDLESS)</div>
          <div style="color:#38bdf8; font-weight:600; margin-top:2px;">${mapSizeText}</div>
        </div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
          <button id="adm-freeze-time" class="hud-btn">Time Freeze: ${env.timeFrozen ? 'ON' : 'OFF'}</button>
          <button id="adm-freeze-weather" class="hud-btn">Weather Freeze: ${env.weatherFrozen ? 'ON' : 'OFF'}</button>
          <button id="adm-skip-time" class="hud-btn">Time Skip (+2h)</button>
          <button id="adm-cycle-weather" class="hud-btn">Weather: ${env.weather}</button>
        </div>
        <button id="adm-god-mode" class="hud-btn" style="border-color:#c084fc; color:#f3e8ff;">
          God Mode: ${this.player?.godMode ? 'ON' : 'OFF'}
        </button>
        <button id="adm-pause-server" class="hud-btn" style="border-color:${env.paused ? '#4ade80' : '#ef4444'}; color:${env.paused ? '#dcfce7' : '#fecaca'};">
          ${env.paused ? 'UNPAUSE SERVER' : 'PAUSE SERVER (Save &amp; Kick All)'}
        </button>
        ${isOwner ? `<button id="adm-reset-world" class="hud-btn" style="border-color:#dc2626; background:rgba(127,29,29,0.55); color:#fecaca;">
          DESTROY &amp; RECREATE WORLD (DB + Files)
        </button>` : ''}
        <div style="font-size:12px; color:#94a3b8; margin-top:4px;">
          Players ${isOwner ? '(Owner can assign Admin role)' : '(View only)'}:
        </div>
        <div style="max-height:140px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;">
          ${playerRows}
        </div>
      </div>
    `;

    this.bodyEl.querySelector('#adm-freeze-time').addEventListener('click', async () => {
      const updated = await this.gameClient.updateAdminSettings({ timeFrozen: !env.timeFrozen });
      env = updated;
      void this.showAdminMenu();
    });

    this.bodyEl.querySelector('#adm-freeze-weather').addEventListener('click', async () => {
      const updated = await this.gameClient.updateAdminSettings({ weatherFrozen: !env.weatherFrozen });
      env = updated;
      void this.showAdminMenu();
    });

    this.bodyEl.querySelector('#adm-skip-time').addEventListener('click', async () => {
      const updated = await this.gameClient.updateAdminSettings({ time: (env.time + 0.0833) % 1 });
      env = updated;
      void this.showAdminMenu();
    });

    this.bodyEl.querySelector('#adm-cycle-weather').addEventListener('click', async () => {
      const order = ['clear', 'rain', 'storm'];
      const next = order[(order.indexOf(env.weather) + 1) % order.length];
      const updated = await this.gameClient.updateAdminSettings({ weather: next });
      env = updated;
      void this.showAdminMenu();
    });

    const resetBtn = this.bodyEl.querySelector('#adm-reset-world');
    if (resetBtn) {
      resetBtn.addEventListener('click', async () => {
        if (!window.confirm('Destroy current world from DB and disk files and recreate a brand new world?')) return;
        resetBtn.disabled = true;
        resetBtn.textContent = 'RECREATING WORLD...';
        try {
          await this.gameClient.resetWorld();
          void this.showAdminMenu();
        } catch (err) {
          this.setError(err.message);
          resetBtn.disabled = false;
          resetBtn.textContent = 'DESTROY & RECREATE WORLD (DB + Files)';
        }
      });
    }

    this.bodyEl.querySelector('#adm-god-mode').addEventListener('click', () => {
      if (this.player && typeof this.player.toggleGodMode === 'function') {
        this.player.toggleGodMode();
        void this.showAdminMenu();
      }
    });

    this.bodyEl.querySelector('#adm-pause-server').addEventListener('click', async () => {
      const updated = await this.gameClient.updateAdminSettings({ paused: !env.paused });
      if (this.gameClient.worldInfo) this.gameClient.worldInfo.paused = Boolean(updated.paused);
      env = updated;
      void this.showAdminMenu();
    });

    for (const btn of this.bodyEl.querySelectorAll('.role-toggle-btn')) {
      btn.addEventListener('click', async () => {
        this.setError('');
        try {
          await this.gameClient.setPlayerRole(btn.dataset.id, btn.dataset.role);
          void this.showAdminMenu();
        } catch (err) {
          this.setError(err.message);
        }
      });
    }
  }
}
