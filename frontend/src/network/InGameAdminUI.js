export class InGameAdminUI {
  constructor({ root, player, hud, gameClient, onOpenChange }) {
    this.root = root;
    this.player = player;
    this.hud = hud;
    this.gameClient = gameClient;
    this.onOpenChange = onOpenChange;
    this.isOpen = false;
    this.players = [];

    this.gameClient.onOnlinePlayersUpdate = (list) => {
      this.players = list || [];
      if (this.isOpen) this.renderPlayers();
    };
  }

  findSafeAdjacentSpot(tx, ty, tz) {
    const world = this.gameClient.world;
    const dirs = [
      [2, 0], [-2, 0], [0, 2], [0, -2],
      [2, 2], [-2, 2], [2, -2], [-2, -2],
      [3, 0], [-3, 0], [0, 3], [0, -3],
    ];
    for (const [dx, dz] of dirs) {
      const cx = Math.floor(tx + dx) + 0.5;
      const cz = Math.floor(tz + dz) + 0.5;
      const bx = Math.floor(cx);
      const bz = Math.floor(cz);
      for (let dy = -2; dy <= 4; dy++) {
        const by = Math.floor(ty) + dy;
        if (by < 1 || by > 45) continue;
        if (
          world.isSolid(bx, by - 1, bz) &&
          !world.isSolid(bx, by, bz) &&
          !world.isSolid(bx, by + 1, bz)
        ) {
          return { x: cx, y: by + 0.1, z: cz };
        }
      }
    }
    return { x: tx + 2, y: ty, z: tz };
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    if (this.gameClient.connected && !this.gameClient.isAdminOrOwner()) {
      this.hud.showToast('In-Game Admin Menu: Admin or Owner role required', 1.8);
      return;
    }
    this.isOpen = true;
    this.root.classList.remove('hidden');
    if (this.gameClient.connected) {
      this.gameClient.requestOnlinePlayers();
    }
    this.render();
    if (this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    this.isOpen = false;
    this.root.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }

  renderPlayers() {
    const sel = this.root.querySelector('#iga-player-select');
    if (!sel) return;
    const prev = sel.value;
    const myId = this.gameClient.user?.id;
    const others = this.players.filter((p) => p.id !== myId);
    if (others.length === 0) {
      sel.innerHTML = `<option value="">No other online players</option>`;
      return;
    }
    sel.innerHTML = others
      .map(
        (p) =>
          `<option value="${p.id}">${p.displayName} (${p.x.toFixed(0)}, ${p.y.toFixed(0)}, ${p.z.toFixed(0)})</option>`
      )
      .join('');
    if (prev && others.some((p) => p.id === prev)) sel.value = prev;
  }

  render() {
    const px = this.player.position.x.toFixed(1);
    const py = this.player.position.y.toFixed(1);
    const pz = this.player.position.z.toFixed(1);

    this.root.innerHTML = `
      <div style="
        width: 440px; max-width: 94vw; padding: 18px 20px;
        background: rgba(10, 16, 26, 0.94); border: 2px solid rgba(251, 191, 36, 0.55);
        border-radius: 6px; color: #e2e8f0; font-size: 13px; text-align: left;
      ">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <strong style="color:#fde047; letter-spacing:1px;">IN-GAME ADMIN MENU (F8)</strong>
          <button id="iga-close" class="hud-btn" style="padding:3px 9px;">CLOSE</button>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
          <button id="iga-god" class="hud-btn" style="border-color:${this.player.godMode ? '#4ade80' : 'rgba(255,255,255,0.24)'}">
            God Mode: ${this.player.godMode ? 'ON' : 'OFF'}
          </button>
          <button id="iga-immune" class="hud-btn" style="border-color:${this.player.immuneMode ? '#60a5fa' : 'rgba(255,255,255,0.24)'}">
            Immune: ${this.player.immuneMode ? 'ON' : 'OFF'}
          </button>
        </div>

        <button id="iga-clear-inv" class="hud-btn" style="width:100%; margin-bottom:14px; border-color:#f87171; color:#fecaca;">
          EMPTY INVENTORY
        </button>

        <div style="border-top:1px solid rgba(255,255,255,0.14); padding-top:10px; margin-bottom:12px;">
          <div style="font-size:11px; color:#94a3b8; margin-bottom:6px;">TELEPORT TO LOCATION (X / Y / Z)</div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-bottom:8px;">
            <input id="iga-x" type="number" step="0.5" value="${px}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <input id="iga-y" type="number" step="0.5" value="${py}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <input id="iga-z" type="number" step="0.5" value="${pz}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
          </div>
          <button id="iga-tp-loc" class="hud-btn" style="width:100%;">TELEPORT TO LOCATION</button>
        </div>

        <div style="border-top:1px solid rgba(255,255,255,0.14); padding-top:10px;">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
            <span style="font-size:11px; color:#94a3b8;">PLAYER TELEPORT CONTROLS</span>
            <button id="iga-refresh-players" class="hud-btn" style="padding:2px 6px; font-size:10px;">Refresh</button>
          </div>
          <select id="iga-player-select" style="width:100%; padding:6px; margin-bottom:8px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;"></select>
          <div style="display:flex; flex-direction:column; gap:6px;">
            <button id="iga-tp-to-player" class="hud-btn">TELEPORT TO SELECTED PLAYER</button>
            <button id="iga-tp-player-here" class="hud-btn">TELEPORT SELECTED PLAYER TO YOU</button>
            <button id="iga-tp-player-loc" class="hud-btn">TELEPORT SELECTED PLAYER TO X/Y/Z</button>
          </div>
        </div>
      </div>
    `;

    this.renderPlayers();

    this.root.querySelector('#iga-close').addEventListener('click', () => this.close());
    this.root.querySelector('#iga-god').addEventListener('click', () => {
      this.player.toggleGodMode();
      this.render();
    });
    this.root.querySelector('#iga-immune').addEventListener('click', () => {
      this.player.toggleImmuneMode();
      this.render();
    });
    this.root.querySelector('#iga-clear-inv').addEventListener('click', () => {
      this.hud.importInventory({ entries: [], hotbarSlots: new Array(10).fill(null), selectedSlot: 0 });
      this.player.setHeldItem(null);
      this.hud.showToast('Inventory emptied', 1.4);
    });

    const getCoords = () => ({
      x: Number(this.root.querySelector('#iga-x').value) || 0,
      y: Number(this.root.querySelector('#iga-y').value) || 30,
      z: Number(this.root.querySelector('#iga-z').value) || 0,
    });

    this.root.querySelector('#iga-tp-loc').addEventListener('click', () => {
      const { x, y, z } = getCoords();
      this.gameClient.teleportSelf(x, y, z);
    });

    this.root.querySelector('#iga-refresh-players').addEventListener('click', () => {
      this.gameClient.requestOnlinePlayers();
    });

    const getSelectedPlayer = () => {
      const id = this.root.querySelector('#iga-player-select').value;
      return this.players.find((p) => p.id === id) || null;
    };

    this.root.querySelector('#iga-tp-to-player').addEventListener('click', () => {
      const target = getSelectedPlayer();
      if (!target) return;
      const spot = this.findSafeAdjacentSpot(target.x, target.y, target.z);
      this.gameClient.teleportSelf(spot.x, spot.y, spot.z);
    });

    this.root.querySelector('#iga-tp-player-here').addEventListener('click', () => {
      const target = getSelectedPlayer();
      if (!target) return;
      const spot = this.findSafeAdjacentSpot(
        this.player.position.x,
        this.player.position.y,
        this.player.position.z
      );
      this.gameClient.teleportPlayer(target.id, spot.x, spot.y, spot.z);
      this.hud.showToast(`Teleported ${target.displayName} nearby`, 1.6);
    });

    this.root.querySelector('#iga-tp-player-loc').addEventListener('click', () => {
      const target = getSelectedPlayer();
      if (!target) return;
      const { x, y, z } = getCoords();
      this.gameClient.teleportPlayer(target.id, x, y, z);
      this.hud.showToast(`Teleported ${target.displayName} to ${x}, ${y}, ${z}`, 1.6);
    });
  }
}
