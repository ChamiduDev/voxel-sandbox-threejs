/**
 * OS & mobile device detection + fullscreen/landscape helper + dedicated touch controls.
 */

export function detectDeviceOS() {
  const ua = navigator.userAgent || '';
  const platform = navigator.userAgentData?.platform || navigator.platform || '';
  const maxTouch = navigator.maxTouchPoints || 0;

  if (/android/i.test(ua)) return 'android';
  if (/iphone|ipod/i.test(ua)) return 'ios';
  if (/ipad/i.test(ua) || (platform === 'MacIntel' && maxTouch > 1)) return 'ipados';
  if (/win/i.test(platform) || /windows/i.test(ua)) return 'windows';
  if (/mac/i.test(platform) || /macintosh/i.test(ua)) return 'macos';
  if (/linux/i.test(platform) || /linux/i.test(ua)) return 'linux';
  return 'unknown';
}

export function isMobileDevice() {
  const os = detectDeviceOS();
  if (os === 'android' || os === 'ios' || os === 'ipados') return true;
  const coarse = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  return Boolean(coarse && (navigator.maxTouchPoints || 0) > 0);
}

export class TouchControls {
  constructor({
    input,
    player,
    interaction,
    onToggleCraft,
    onInteractNpc,
    onToggleMenu,
    onToggleCamera
  }) {
    this.input = input;
    this.player = player;
    this.interaction = interaction;
    this.onToggleCraft = onToggleCraft;
    this.onInteractNpc = onInteractNpc;
    this.onToggleMenu = onToggleMenu;
    this.onToggleCamera = onToggleCamera;

    this.os = detectDeviceOS();
    this.isMobile = isMobileDevice();
    this.visible = false;

    this._joyTouchId = null;
    this._joyCenter = { x: 0, y: 0 };
    this._lookTouchId = null;
    this._lookLast = { x: 0, y: 0 };

    this._buildUI();
  }

  async requestFullscreenAndLandscape() {
    if (!this.isMobile) return false;
    const el = document.documentElement;
    let fsApproved = Boolean(document.fullscreenElement || document.webkitFullscreenElement);

    if (!fsApproved) {
      try {
        if (el.requestFullscreen) {
          await el.requestFullscreen({ navigationUI: 'hide' });
          fsApproved = true;
        } else if (el.webkitRequestFullscreen) {
          el.webkitRequestFullscreen();
          fsApproved = true;
        }
      } catch {
        fsApproved = false;
      }
    }

    if (fsApproved && screen.orientation && typeof screen.orientation.lock === 'function') {
      try {
        await screen.orientation.lock('landscape');
      } catch {
        // iOS Safari or browsers that disallow orientation.lock will fall back to rotate hint
      }
    }

    this._updateRotateHint();
    return fsApproved;
  }

  _updateRotateHint() {
    if (!this.rotateHint) return;
    const portrait = this.isMobile && window.innerHeight > window.innerWidth;
    this.rotateHint.style.display = this.visible && portrait ? 'flex' : 'none';
  }

  _buildUI() {
    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    this.root.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:850',
      'display:none', 'user-select:none', '-webkit-user-select:none', 'touch-action:none'
    ].join(';');

    // Look pad covering the right half of the screen behind buttons
    this.lookPad = document.createElement('div');
    this.lookPad.style.cssText = [
      'position:absolute', 'top:0', 'right:0', 'width:62%', 'height:100%',
      'pointer-events:auto', 'touch-action:none'
    ].join(';');
    this.root.appendChild(this.lookPad);

    // Left virtual joystick
    this.joyBase = document.createElement('div');
    this.joyBase.style.cssText = [
      'position:absolute', 'left:24px', 'bottom:26px', 'width:124px', 'height:124px',
      'border-radius:50%', 'background:rgba(15,23,42,0.42)',
      'border:2px solid rgba(255,255,255,0.28)', 'pointer-events:auto', 'touch-action:none',
      'display:flex', 'align-items:center', 'justify-content:center', 'backdrop-filter:blur(4px)'
    ].join(';');

    this.joyKnob = document.createElement('div');
    this.joyKnob.style.cssText = [
      'width:50px', 'height:50px', 'border-radius:50%',
      'background:rgba(255,255,255,0.72)', 'box-shadow:0 4px 12px rgba(0,0,0,0.35)',
      'transform:translate(0px, 0px)', 'pointer-events:none'
    ].join(';');
    this.joyBase.appendChild(this.joyKnob);
    this.root.appendChild(this.joyBase);

    // Top-right utility bar (Fullscreen, Craft, Camera, Menu)
    const topBar = document.createElement('div');
    topBar.style.cssText = [
      'position:absolute', 'top:14px', 'right:14px', 'display:flex', 'gap:8px', 'pointer-events:auto'
    ].join(';');

    const mkSmallBtn = (label, onTap) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        'padding:8px 11px', 'border-radius:8px', 'border:1px solid rgba(255,255,255,0.25)',
        'background:rgba(15,23,42,0.62)', 'color:#f8fafc', 'font-size:12px', 'font-weight:700',
        'touch-action:none', 'backdrop-filter:blur(4px)'
      ].join(';');
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        onTap();
      }, { passive: false });
      return b;
    };

    topBar.append(
      mkSmallBtn('FS', () => { void this.requestFullscreenAndLandscape(); }),
      mkSmallBtn('Craft', () => this.onToggleCraft?.()),
      mkSmallBtn('Cam', () => this.onToggleCamera?.()),
      mkSmallBtn('Menu', () => this.onToggleMenu?.())
    );
    this.root.appendChild(topBar);

    // Bottom-right action buttons (Mine, Use/Place, Jump, NPC Talk)
    const actionCluster = document.createElement('div');
    actionCluster.style.cssText = [
      'position:absolute', 'right:20px', 'bottom:24px', 'width:184px', 'height:148px',
      'pointer-events:none'
    ].join(';');

    const mkActionBtn = (label, right, bottom, size, bg, onStart, onEnd) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        `position:absolute`, `right:${right}px`, `bottom:${bottom}px`,
        `width:${size}px`, `height:${size}px`, 'border-radius:50%',
        `background:${bg}`, 'border:2px solid rgba(255,255,255,0.35)',
        'color:#fff', 'font-size:12px', 'font-weight:800', 'letter-spacing:0.4px',
        'pointer-events:auto', 'touch-action:none', 'box-shadow:0 6px 16px rgba(0,0,0,0.35)'
      ].join(';');
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.style.transform = 'scale(0.92)';
        onStart?.();
      }, { passive: false });
      const endFn = (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.style.transform = 'scale(1)';
        onEnd?.();
      };
      b.addEventListener('touchend', endFn, { passive: false });
      b.addEventListener('touchcancel', endFn, { passive: false });
      return b;
    };

    this.jumpBtn = mkActionBtn(
      'JUMP', 4, 82, 62, 'rgba(34,197,94,0.62)',
      () => { this.input.jump = true; if (this.player.godMode) this.input.ascend = true; },
      () => { this.input.jump = false; this.input.ascend = false; }
    );
    this.mineBtn = mkActionBtn(
      'MINE', 76, 8, 66, 'rgba(239,68,68,0.62)',
      () => this.interaction.setLeftDown(true),
      () => this.interaction.setLeftDown(false)
    );
    this.useBtn = mkActionBtn(
      'USE', 4, 8, 64, 'rgba(59,130,246,0.65)',
      () => this.interaction.requestPlace(),
      null
    );
    this.talkBtn = mkActionBtn(
      'TALK', 86, 86, 52, 'rgba(245,158,11,0.85)',
      () => this.onInteractNpc?.(),
      null
    );
    this.talkBtn.style.display = 'none';

    actionCluster.append(this.jumpBtn, this.mineBtn, this.useBtn, this.talkBtn);
    this.root.appendChild(actionCluster);

    // Portrait rotate hint (shown when OS doesn't support orientation.lock or before fullscreen)
    this.rotateHint = document.createElement('div');
    this.rotateHint.style.cssText = [
      'position:absolute', 'top:14px', 'left:50%', 'transform:translateX(-50%)',
      'background:rgba(15,23,42,0.82)', 'color:#fde68a', 'padding:6px 12px',
      'border-radius:999px', 'font-size:12px', 'font-weight:600', 'display:none',
      'align-items:center', 'gap:6px', 'border:1px solid rgba(251,191,36,0.4)'
    ].join(';');
    this.rotateHint.textContent = 'Rotate to Landscape & tap FS for best experience';
    this.root.appendChild(this.rotateHint);

    document.body.appendChild(this.root);
    this._bindTouchEvents();
  }

  _bindTouchEvents() {
    const maxRadius = 42;

    const updateJoystick = (clientX, clientY) => {
      const dx = clientX - this._joyCenter.x;
      const dy = clientY - this._joyCenter.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxRadius, dist);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clamped;
      const ky = Math.sin(ang) * clamped;
      this.joyKnob.style.transform = `translate(${kx}px, ${ky}px)`;

      const nx = dist > 8 ? kx / maxRadius : 0;
      const ny = dist > 8 ? ky / maxRadius : 0;
      this.input.forward = ny < -0.25;
      this.input.back = ny > 0.25;
      this.input.left = nx < -0.25;
      this.input.right = nx > 0.25;
      this.input.sprint = dist > maxRadius * 0.85;
    };

    const resetJoystick = () => {
      this._joyTouchId = null;
      this.joyKnob.style.transform = 'translate(0px, 0px)';
      this.input.forward = false;
      this.input.back = false;
      this.input.left = false;
      this.input.right = false;
      this.input.sprint = false;
    };

    this.joyBase.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this._joyTouchId !== null) return;
      const t = e.changedTouches[0];
      const rect = this.joyBase.getBoundingClientRect();
      this._joyTouchId = t.identifier;
      this._joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      updateJoystick(t.clientX, t.clientY);
    }, { passive: false });

    this.joyBase.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          updateJoystick(t.clientX, t.clientY);
          break;
        }
      }
    }, { passive: false });

    this.joyBase.addEventListener('touchend', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          resetJoystick();
          break;
        }
      }
    });
    this.joyBase.addEventListener('touchcancel', resetJoystick);

    this.lookPad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this._lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this._lookTouchId = t.identifier;
      this._lookLast = { x: t.clientX, y: t.clientY };
    }, { passive: false });

    this.lookPad.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) {
        if (t.identifier !== this._lookTouchId) continue;
        const dx = t.clientX - this._lookLast.x;
        const dy = t.clientY - this._lookLast.y;
        this._lookLast = { x: t.clientX, y: t.clientY };

        const sens = 0.0052;
        this.player.cameraYaw -= dx * sens;
        this.player.cameraPitch -= dy * sens;
        const lim = Math.PI / 2 - 0.02;
        this.player.cameraPitch = Math.max(-lim, Math.min(lim, this.player.cameraPitch));
        if (!this.player.thirdPerson) {
          this.player.yaw = this.player.cameraYaw;
          this.player.pitch = this.player.cameraPitch;
        }
        break;
      }
    }, { passive: false });

    const endLook = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._lookTouchId) {
          this._lookTouchId = null;
          break;
        }
      }
    };
    this.lookPad.addEventListener('touchend', endLook);
    this.lookPad.addEventListener('touchcancel', endLook);

    window.addEventListener('resize', () => this._updateRotateHint());
    window.addEventListener('orientationchange', () => this._updateRotateHint());
  }

  setVisible(visible, nearbyNpc = false) {
    if (!this.isMobile) {
      this.root.style.display = 'none';
      return;
    }
    this.visible = Boolean(visible);
    this.root.style.display = this.visible ? 'block' : 'none';
    this.talkBtn.style.display = this.visible && nearbyNpc ? 'block' : 'none';
    this._updateRotateHint();
  }
}
