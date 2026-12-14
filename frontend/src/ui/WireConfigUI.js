import { WIRE_MODE_GROUPS, WIRE_MODE_LABELS } from '../../../engine/src/world/WireModes.js';

export class WireConfigUI {
  constructor({ world, gameClient, hud, onOpenChange }) {
    this.world = world;
    this.gameClient = gameClient;
    this.hud = hud;
    this.onOpenChange = onOpenChange || null;
    this.isOpen = false;
    this.target = null;

    this.overlay = document.createElement('div');
    this.overlay.id = 'wire-config-overlay';
    this.overlay.className = 'mc-modal-backdrop hidden';

    const groupsHtml = WIRE_MODE_GROUPS.map((group) => {
      const buttonsHtml = group.modes
        .map(
          (mode) =>
            `<button class="mc-btn wire-mode-btn" type="button" data-mode="${mode}" style="font-size:11px;padding:6px 8px;text-align:left;">${WIRE_MODE_LABELS[mode] || mode}</button>`
        )
        .join('');
      return `
        <div style="display:flex;flex-direction:column;gap:4px;">
          <div style="font-size:11px;font-weight:bold;color:#3f3f3f;text-transform:uppercase;">${group.title}</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(145px,1fr));gap:6px;">
            ${buttonsHtml}
          </div>
        </div>
      `;
    }).join('');

    this.overlay.innerHTML = `
      <div class="mc-window" style="width:min(540px,94vw);max-height:86vh;display:flex;flex-direction:column;">
        <div class="mc-header">
          <span>WIRE DIRECTION &amp; SHAPE</span>
          <button class="mc-close-btn" id="wire-close-btn">✕</button>
        </div>
        <div class="mc-body" style="display:flex;flex-direction:column;gap:12px;padding:12px;overflow-y:auto;">
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:11px;color:#3f3f3f;">
            <span id="wire-coords">Wire @ 0, 0, 0</span>
            <span id="wire-current">Current: x</span>
          </div>
          ${groupsHtml}
        </div>
      </div>
    `;
    document.body.appendChild(this.overlay);

    this.coordsEl = this.overlay.querySelector('#wire-coords');
    this.currentEl = this.overlay.querySelector('#wire-current');
    this.modeButtons = Array.from(this.overlay.querySelectorAll('.wire-mode-btn'));

    this.overlay.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.target === this.overlay) this.close();
    });
    this.overlay.querySelector('#wire-close-btn').addEventListener('click', () => this.close());
    for (const btn of this.modeButtons) {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-mode');
        if (mode) this.selectMode(mode);
      });
    }
  }

  open(x, y, z) {
    this.target = { x, y, z };
    const key = `${x},${y},${z}`;
    const current = this.world.wireAxes.get(key) || 'x';

    this.coordsEl.textContent = `Wire @ ${x}, ${y}, ${z}`;
    this.currentEl.textContent = `Current: ${WIRE_MODE_LABELS[current] || current}`;
    for (const btn of this.modeButtons) {
      const isActive = btn.getAttribute('data-mode') === current;
      btn.classList.toggle('primary', isActive);
    }

    this.isOpen = true;
    this.overlay.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.onOpenChange) this.onOpenChange(true);
  }

  selectMode(mode) {
    if (!this.target) return;
    const { x, y, z } = this.target;
    const applied = this.world.setWireAxis(x, y, z, mode);
    if (!applied) return;
    if (this.gameClient && typeof this.gameClient.sendWireAxis === 'function') {
      this.gameClient.sendWireAxis(x, y, z, applied);
    }
    this.hud?.showToast(`Wire Shape: ${WIRE_MODE_LABELS[applied] || applied}`, 1.4);
    this.close();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlay.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }
}
