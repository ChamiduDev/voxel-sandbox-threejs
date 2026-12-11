export class AuthAndMapUI {
  constructor({ container, gameClient, onEnterMap }) {
    this.container = container;
    this.gameClient = gameClient;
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
        await this.showMapLobby();
      }
    } else {
      this.showLogin();
    }
  }

  render() {
    this.container.innerHTML = `
      <div id="mp-panel" style="
        margin-top: 18px; padding: 16px 20px; width: 420px; max-width: 92vw;
        background: rgba(12, 18, 26, 0.85); border: 2px solid rgba(255,255,255,0.25);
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
    this.statusEl.textContent = 'SIGN IN WITH GOOGLE';
    this.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px; align-items:center;">
        <div id="google-btn-slot"></div>
      </div>
    `;

    this.initGoogleSignIn();
  }

  initGoogleSignIn() {
    const slot = this.bodyEl.querySelector('#google-btn-slot');
    if (!this.googleClientId) {
      slot.innerHTML = `<div style="color:#fbbf24; font-size:12px;">Set VITE_GOOGLE_CLIENT_ID in frontend/.env to enable Google Sign-In button.</div>`;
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
            if (res.needsCharacterSetup) {
              this.showCharacterSetup();
            } else {
              await this.showMapLobby();
            }
          } catch (err) {
            this.setError(err.message);
          }
        },
      });
      window.google.accounts.id.renderButton(slot, { theme: 'filled_black', size: 'large', width: 370 });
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
    this.statusEl.textContent = 'SIGNUP SUCCESS — CHARACTER CREATION';

    this.bodyEl.innerHTML = `
      <form id="char-form" style="display:flex; flex-direction:column; gap:8px;">
        <label>Display Name:
          <input id="char-name" type="text" required minlength="2" maxlength="32"
            value="${user?.displayName || ''}" placeholder="Steve"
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

    const form = this.bodyEl.querySelector('#char-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      this.setError('');
      try {
        await this.gameClient.saveCharacter(
          this.bodyEl.querySelector('#char-name').value,
          {
            skinColor: this.bodyEl.querySelector('#char-skin').value,
            shirtColor: this.bodyEl.querySelector('#char-shirt').value,
            pantsColor: this.bodyEl.querySelector('#char-pants').value,
            hairColor: this.bodyEl.querySelector('#char-hair').value,
            bodyScale: 1.0,
          }
        );
        await this.showMapLobby();
      } catch (err) {
        this.setError(err.message);
      }
    });
  }

  async showMapLobby() {
    this.setError('');
    const user = this.gameClient.user;
    this.statusEl.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center;">
        <span>PLAYER: ${user?.displayName || user?.email}</span>
        <div>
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

    let maps = [];
    try {
      maps = await this.gameClient.listMaps();
    } catch (err) {
      this.setError(err.message);
    }

    const mapListHtml = maps.length
      ? maps
          .map((m) => {
            const codeBadge = m.passcode
              ? `<div style="font-size:11px; color:#94a3b8;">Passcode: <strong style="color:#fde047;">${m.passcode}</strong></div>`
              : `<div style="font-size:11px; color:#94a3b8;">${m.joined ? 'Unlocked' : 'Passcode required'}</div>`;
            const actionHtml = m.joined
              ? `<button class="hud-btn join-existing-btn" data-id="${m.id}" data-name="${m.name}">PLAY</button>`
              : `<div style="display:flex; gap:4px;">
                   <input class="row-pass-input" data-id="${m.id}" type="text" placeholder="Code"
                     style="width:74px; padding:4px 6px; background:#020617; border:1px solid #475569; color:#fff; font-family:inherit; font-size:11px; text-transform:uppercase;" />
                   <button class="hud-btn join-locked-btn" data-id="${m.id}">JOIN</button>
                 </div>`;
            return `
          <div style="display:flex; justify-content:space-between; align-items:center; padding:6px; background:#0f172a; border:1px solid #334155; border-radius:4px;">
            <div>
              <div style="font-weight:bold;">${m.name}</div>
              ${codeBadge}
            </div>
            <div>${actionHtml}</div>
          </div>`;
          })
          .join('')
      : `<div style="color:#94a3b8; font-size:12px;">No maps yet. Create one or join by passcode.</div>`;

    this.bodyEl.innerHTML = `
      <div style="display:flex; flex-direction:column; gap:10px;">
        <div style="display:flex; gap:6px;">
          <input id="new-map-name" type="text" placeholder="New Map Name"
            style="flex:1; padding:6px 8px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
          <input id="new-map-passcode" type="text" placeholder="Passcode" maxlength="16"
            style="width:96px; padding:6px 8px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit; text-transform:uppercase;" />
          <button id="create-map-btn" class="hud-btn">CREATE MAP</button>
        </div>
        <div style="display:flex; gap:6px;">
          <input id="join-passcode" type="text" placeholder="Enter Passcode"
            style="flex:1; padding:6px 8px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit; text-transform:uppercase;" />
          <button id="join-pass-btn" class="hud-btn">JOIN BY CODE</button>
        </div>
        <div style="max-height:140px; overflow-y:auto; display:flex; flex-direction:column; gap:6px;">
          ${mapListHtml}
        </div>
      </div>
    `;

    this.bodyEl.querySelector('#create-map-btn').addEventListener('click', async () => {
      this.setError('');
      try {
        const name = this.bodyEl.querySelector('#new-map-name').value || 'My World';
        const passcode = this.bodyEl.querySelector('#new-map-passcode').value || '';
        const map = await this.gameClient.createMap(name, passcode);
        await this.enterAndHide(map);
      } catch (err) {
        this.setError(err.message);
      }
    });

    this.bodyEl.querySelector('#join-pass-btn').addEventListener('click', async () => {
      this.setError('');
      try {
        const code = this.bodyEl.querySelector('#join-passcode').value;
        const map = await this.gameClient.joinMapByPasscode(code);
        await this.enterAndHide(map);
      } catch (err) {
        this.setError(err.message);
      }
    });

    for (const btn of this.bodyEl.querySelectorAll('.join-existing-btn')) {
      btn.addEventListener('click', async () => {
        this.setError('');
        try {
          await this.enterAndHide({
            id: btn.dataset.id,
            name: btn.dataset.name,
          });
        } catch (err) {
          this.setError(err.message);
        }
      });
    }

    for (const btn of this.bodyEl.querySelectorAll('.join-locked-btn')) {
      btn.addEventListener('click', async () => {
        this.setError('');
        try {
          const input = this.bodyEl.querySelector(`.row-pass-input[data-id="${btn.dataset.id}"]`);
          const code = input ? input.value : '';
          const map = await this.gameClient.joinMapByPasscode(code);
          await this.enterAndHide(map);
        } catch (err) {
          this.setError(err.message);
        }
      });
    }
  }

  async enterAndHide(map) {
    await this.gameClient.enterMap(map);
    if (this.onEnterMap) this.onEnterMap(map);
  }
}
