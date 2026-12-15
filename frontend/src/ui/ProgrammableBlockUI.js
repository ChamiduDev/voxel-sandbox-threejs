export class ProgrammableBlockUI {
  constructor({ world, gameClient, hud, onOpenChange }) {
    this.world = world;
    this.gameClient = gameClient;
    this.hud = hud;
    this.onOpenChange = onOpenChange || null;
    this.isOpen = false;
    this.target = null;

    this.overlay = document.createElement('div');
    this.overlay.id = 'programmable-overlay';
    this.overlay.className = 'mc-modal-backdrop hidden';
    this.overlay.innerHTML = `
      <div class="mc-window" style="width:min(420px,92vw);">
        <div class="mc-header">
          <span>PROGRAMMABLE GATE</span>
          <button class="mc-close-btn" id="prog-close-btn">✕</button>
        </div>
        <div class="mc-body" style="display:flex;flex-direction:column;gap:10px;padding:12px;">
          <div style="font-size:11px;color:#3f3f3f;" id="prog-coords">XYZ: 0, 0, 0</div>
          <label class="prog-field">
            <span>Mode</span>
            <select id="prog-mode" class="mc-select">
              <option value="clock">Clock / Timer Pulse</option>
              <option value="gate">Logic Gate (Input → Output)</option>
              <option value="manual">Manual Toggle</option>
            </select>
          </label>
          <label class="prog-field" id="prog-interval-wrap">
            <span>Pulse Interval (ms)</span>
            <input id="prog-interval" type="number" min="250" max="30000" step="250" value="1000" class="mc-input" />
          </label>
          <label class="prog-field" id="prog-gate-wrap" style="display:none;">
            <span>Gate Logic</span>
            <select id="prog-gate" class="mc-select">
              <option value="OR">Repeater / Pass (OR)</option>
              <option value="AND">All Inputs (AND)</option>
              <option value="NOT">Inverter (NOT)</option>
              <option value="XOR">Toggle / Odd (XOR)</option>
            </select>
          </label>
          <label class="prog-field" id="prog-dir-wrap" style="display:none;">
            <span>Output Direction</span>
            <select id="prog-outdir" class="mc-select">
              <option value="+x">+X (East)</option>
              <option value="-x">-X (West)</option>
              <option value="+z">+Z (South)</option>
              <option value="-z">-Z (North)</option>
              <option value="+y">+Y (Up)</option>
              <option value="-y">-Y (Down)</option>
            </select>
          </label>
          <label class="prog-field">
            <span>Output State</span>
            <button id="prog-toggle-out" class="mc-btn" type="button">OFF</button>
          </label>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:6px;">
            <button id="prog-save-btn" class="mc-btn primary" type="button">Apply &amp; Pulse</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(this.overlay);

    this.modeEl = this.overlay.querySelector('#prog-mode');
    this.intervalEl = this.overlay.querySelector('#prog-interval');
    this.intervalWrap = this.overlay.querySelector('#prog-interval-wrap');
    this.gateEl = this.overlay.querySelector('#prog-gate');
    this.gateWrap = this.overlay.querySelector('#prog-gate-wrap');
    this.outDirEl = this.overlay.querySelector('#prog-outdir');
    this.dirWrap = this.overlay.querySelector('#prog-dir-wrap');
    this.toggleOutBtn = this.overlay.querySelector('#prog-toggle-out');
    this.coordsEl = this.overlay.querySelector('#prog-coords');
    this.outputOn = false;

    this.overlay.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.target === this.overlay) this.close();
    });
    this.overlay.querySelector('#prog-close-btn').addEventListener('click', () => this.close());
    this.modeEl.addEventListener('change', () => this.syncFieldVisibility());
    this.toggleOutBtn.addEventListener('click', () => {
      this.outputOn = !this.outputOn;
      this.toggleOutBtn.textContent = this.outputOn ? 'ON (POWERED)' : 'OFF';
    });
    this.overlay.querySelector('#prog-save-btn').addEventListener('click', () => this.save());
  }

  syncFieldVisibility() {
    const mode = this.modeEl.value;
    this.intervalWrap.style.display = mode === 'clock' ? 'flex' : 'none';
    this.gateWrap.style.display = mode === 'gate' ? 'flex' : 'none';
    this.dirWrap.style.display = mode === 'gate' ? 'flex' : 'none';
  }

  open(x, y, z) {
    this.target = { x, y, z };
    const key = `${x},${y},${z}`;
    const existing = this.world.programmableConfigs.get(key) || {
      mode: 'clock',
      intervalMs: 1000,
      gateType: 'OR',
      outputOn: false
    };
    this.modeEl.value = existing.mode || 'clock';
    this.intervalEl.value = String(existing.intervalMs || 1000);
    this.gateEl.value = existing.gateType || 'OR';
    this.outDirEl.value = existing.outDir || '+x';
    this.outputOn = Boolean(existing.outputOn);
    this.toggleOutBtn.textContent = this.outputOn ? 'ON (POWERED)' : 'OFF';
    this.coordsEl.textContent = `Block @ ${x}, ${y}, ${z}`;
    this.syncFieldVisibility();

    this.isOpen = true;
    this.overlay.classList.remove('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
    if (this.onOpenChange) this.onOpenChange(true);
  }

  save() {
    if (!this.target) return;
    const { x, y, z } = this.target;
    const key = `${x},${y},${z}`;
    const cfg = {
      x,
      y,
      z,
      mode: this.modeEl.value,
      intervalMs: Math.max(250, Math.min(30000, Number(this.intervalEl.value) || 1000)),
      gateType: this.gateEl.value,
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: this.outputOn,
      outDir: this.outDirEl.value || '+x'
    };
    this.world.programmableConfigs.set(key, cfg);
    this.world.updateRedstoneNetwork(x, y, z);
    if (this.gameClient && typeof this.gameClient.sendProgrammableUpdate === 'function') {
      this.gameClient.sendProgrammableUpdate(cfg);
    }
    this.hud?.showToast('Programmable Gate updated', 1.4);
    this.close();
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlay.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }
}
