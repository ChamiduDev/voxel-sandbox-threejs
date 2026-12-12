/**
 * OS & mobile device detection + fullscreen/landscape helper + dedicated touch controls.
 */

const TOUCH_SENS_KEY = 'voxel_touch_sens';

export function getTouchSensitivity() {
  try {
    const v = parseFloat(localStorage.getItem(TOUCH_SENS_KEY));
    if (Number.isFinite(v) && v >= 0.3 && v <= 3.0) return v;
  } catch {
    // ignore storage errors
  }
  return 1.0;
}

export function setTouchSensitivity(val) {
  const clamped = Math.max(0.3, Math.min(3.0, Number(val) || 1.0));
  try {
    localStorage.setItem(TOUCH_SENS_KEY, String(clamped));
  } catch {
    // ignore storage errors
  }
  return clamped;
}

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
    onToggleCamera,
    onToggleTorch
  }) {
    this.input = input;
    this.player = player;
    this.interaction = interaction;
    this.onToggleCraft = onToggleCraft;
    this.onInteractNpc = onInteractNpc;
    this.onToggleMenu = onToggleMenu;
    this.onToggleCamera = onToggleCamera;
    this.onToggleTorch = onToggleTorch;

    this.os = detectDeviceOS();
    this.isMobile = isMobileDevice();
    this.visible = false;

    this._joyTouchId = null;
    this._joyCenter = { x: 0, y: 0 };
    this._lookTouchId = null;
    this._lookLast = { x: 0, y: 0 };

    // Cached UI state to avoid per-frame DOM writes
    this._lastVisible = null;
    this._lastNearbyNpc = null;
    this._lastGodMode = null;
    this._lastPortrait = null;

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
    if (portrait === this._lastPortrait && this._lastVisible === this.visible) return;
    this._lastPortrait = portrait;
    this.rotateHint.style.display = this.visible && portrait ? 'flex' : 'none';
  }

  _buildUI() {
    this.root = document.createElement('div');
    this.root.id = 'touch-controls';
    // z-index: 8 sits above canvas (0) & crosshair (5), but BELOW hotbar (10) & modals (20+)
    this.root.style.cssText = [
      'position:fixed', 'inset:0', 'pointer-events:none', 'z-index:8',
      'display:none', 'user-select:none', '-webkit-user-select:none',
      '-webkit-touch-callout:none', 'touch-action:none'
    ].join(';');

    // Look pad covering the right side behind buttons & hotbar
    this.lookPad = document.createElement('div');
    this.lookPad.style.cssText = [
      'position:absolute', 'top:0', 'right:0', 'width:58%', 'height:100%',
      'pointer-events:auto', 'touch-action:none', 'z-index:1'
    ].join(';');
    this.root.appendChild(this.lookPad);

    // Generous left movement zone (floating joystick activates anywhere here)
    this.joyZone = document.createElement('div');
    this.joyZone.style.cssText = [
      'position:absolute', 'left:0', 'bottom:0', 'width:42%', 'height:68%',
      'pointer-events:auto', 'touch-action:none', 'z-index:2'
    ].join(';');
    this.root.appendChild(this.joyZone);

    // Virtual joystick ring (no backdrop-filter to avoid mobile WebGL compositor lag)
    this.joyBase = document.createElement('div');
    this.joyBase.style.cssText = [
      'position:absolute',
      'left:calc(20px + env(safe-area-inset-left, 0px))',
      'bottom:calc(24px + env(safe-area-inset-bottom, 0px))',
      'width:116px', 'height:116px',
      'border-radius:50%', 'background:rgba(15,23,42,0.45)',
      'border:2px solid rgba(255,255,255,0.32)', 'pointer-events:none',
      'display:flex', 'align-items:center', 'justify-content:center',
      'transition:opacity 0.15s'
    ].join(';');

    this.joyKnob = document.createElement('div');
    this.joyKnob.style.cssText = [
      'width:46px', 'height:46px', 'border-radius:50%',
      'background:rgba(255,255,255,0.78)', 'box-shadow:0 3px 10px rgba(0,0,0,0.4)',
      'transform:translate3d(0px, 0px, 0)', 'pointer-events:none',
      'will-change:transform'
    ].join(';');
    this.joyBase.appendChild(this.joyKnob);
    this.root.appendChild(this.joyBase);

    // Top-left compact utility bar (keeps top-right clear for Clock & Weather)
    const topBar = document.createElement('div');
    topBar.style.cssText = [
      'position:absolute',
      'top:calc(10px + env(safe-area-inset-top, 0px))',
      'left:calc(10px + env(safe-area-inset-left, 0px))',
      'display:flex', 'flex-wrap:wrap', 'gap:6px',
      'pointer-events:auto', 'z-index:4', 'max-width:56vw'
    ].join(';');

    const mkSmallBtn = (label, onTap) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        'min-height:36px', 'padding:6px 11px', 'border-radius:8px',
        'border:1px solid rgba(255,255,255,0.28)',
        'background:rgba(15,23,42,0.68)', 'color:#f8fafc',
        'font-family:inherit', 'font-size:12px', 'font-weight:700',
        'touch-action:none', 'cursor:pointer'
      ].join(';');
      b.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        b.style.background = 'rgba(51,65,85,0.85)';
        onTap();
      }, { passive: false });
      b.addEventListener('touchend', (e) => {
        e.preventDefault();
        b.style.background = 'rgba(15,23,42,0.68)';
      }, { passive: false });
      return b;
    };

    topBar.append(
      mkSmallBtn('Menu', () => this.onToggleMenu?.()),
      mkSmallBtn('Craft', () => this.onToggleCraft?.()),
      mkSmallBtn('Cam', () => this.onToggleCamera?.()),
      mkSmallBtn('Torch', () => this.onToggleTorch?.()),
      mkSmallBtn('FS', () => { void this.requestFullscreenAndLandscape(); })
    );
    this.root.appendChild(topBar);

    // Bottom-right action cluster (ergonomic thumb arc)
    const actionCluster = document.createElement('div');
    actionCluster.style.cssText = [
      'position:absolute',
      'right:calc(14px + env(safe-area-inset-right, 0px))',
      'bottom:calc(20px + env(safe-area-inset-bottom, 0px))',
      'width:168px', 'height:152px',
      'pointer-events:none', 'z-index:3'
    ].join(';');

    const mkActionBtn = (label, right, bottom, size, bg, onStart, onEnd) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = [
        'position:absolute', `right:${right}px`, `bottom:${bottom}px`,
        `width:${size}px`, `height:${size}px`, 'border-radius:50%',
        `background:${bg}`, 'border:2px solid rgba(255,255,255,0.38)',
        'color:#fff', 'font-family:inherit', 'font-size:11px', 'font-weight:800',
        'letter-spacing:0.4px', 'pointer-events:auto', 'touch-action:none',
        'box-shadow:0 4px 12px rgba(0,0,0,0.4)'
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
      'JUMP', 4, 80, 58, 'rgba(34,197,94,0.68)',
      () => {
        this.input.jump = true;
        if (this.player.godMode) this.input.ascend = true;
      },
      () => {
        this.input.jump = false;
        this.input.ascend = false;
      }
    );
    this.mineBtn = mkActionBtn(
      'MINE', 74, 8, 64, 'rgba(239,68,68,0.68)',
      () => this.interaction.setLeftDown(true),
      () => this.interaction.setLeftDown(false)
    );
    this.useBtn = mkActionBtn(
      'USE', 4, 8, 62, 'rgba(59,130,246,0.72)',
      () => this.interaction.requestPlace(),
      null
    );
    this.talkBtn = mkActionBtn(
      'TALK', 82, 82, 52, 'rgba(245,158,11,0.88)',
      () => this.onInteractNpc?.(),
      null
    );
    this.talkBtn.style.display = 'none';

    this.descendBtn = mkActionBtn(
      'DOWN', 124, 142, 46, 'rgba(139,92,246,0.78)',
      () => { this.input.descend = true; },
      () => { this.input.descend = false; }
    );
    this.descendBtn.style.display = 'none';

    actionCluster.append(this.jumpBtn, this.mineBtn, this.useBtn, this.talkBtn, this.descendBtn);
    this.root.appendChild(actionCluster);

    // Portrait rotate hint
    this.rotateHint = document.createElement('div');
    this.rotateHint.style.cssText = [
      'position:absolute', 'top:54px', 'left:50%', 'transform:translateX(-50%)',
      'background:rgba(15,23,42,0.88)', 'color:#fde68a', 'padding:5px 12px',
      'border-radius:999px', 'font-size:11px', 'font-weight:600', 'display:none',
      'align-items:center', 'gap:6px', 'border:1px solid rgba(251,191,36,0.45)',
      'white-space:nowrap', 'z-index:4'
    ].join(';');
    this.rotateHint.textContent = 'Rotate to Landscape for best controls';
    this.root.appendChild(this.rotateHint);

    document.body.appendChild(this.root);
    this._bindTouchEvents();
  }

  _resetJoystick() {
    this._joyTouchId = null;
    this.joyBase.style.left = 'calc(20px + env(safe-area-inset-left, 0px))';
    this.joyBase.style.bottom = 'calc(24px + env(safe-area-inset-bottom, 0px))';
    this.joyBase.style.top = '';
    this.joyKnob.style.transform = 'translate3d(0px, 0px, 0)';
    this.joyKnob.style.background = 'rgba(255,255,255,0.78)';
    this.input.moveX = 0;
    this.input.moveY = 0;
    this.input.forward = false;
    this.input.back = false;
    this.input.left = false;
    this.input.right = false;
    this.input.sprint = false;
  }

  _resetAllInputs() {
    this._resetJoystick();
    this._lookTouchId = null;
    this.input.jump = false;
    this.input.ascend = false;
    this.input.descend = false;
    this.interaction.setLeftDown(false);
  }

  _bindTouchEvents() {
    const maxRadius = 40;
    const baseHalf = 58;

    const updateJoystick = (clientX, clientY) => {
      const dx = clientX - this._joyCenter.x;
      const dy = clientY - this._joyCenter.y;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(maxRadius, dist);
      const ang = Math.atan2(dy, dx);
      const kx = Math.cos(ang) * clamped;
      const ky = Math.sin(ang) * clamped;
      this.joyKnob.style.transform = `translate3d(${kx.toFixed(1)}px, ${ky.toFixed(1)}px, 0)`;

      const deadzone = 6;
      const nx = dist > deadzone ? kx / maxRadius : 0;
      const ny = dist > deadzone ? ky / maxRadius : 0;

      // Smooth analog axes (+X = right, +Y = forward)
      this.input.moveX = nx;
      this.input.moveY = -ny;
      this.input.forward = ny < -0.25;
      this.input.back = ny > 0.25;
      this.input.left = nx < -0.25;
      this.input.right = nx > 0.25;
      const sprinting = dist > maxRadius * 0.82;
      this.input.sprint = sprinting;
      this.joyKnob.style.background = sprinting
        ? 'rgba(134,239,172,0.92)'
        : 'rgba(255,255,255,0.78)';
    };

    this.joyZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this._joyTouchId !== null) return;
      const t = e.changedTouches[0];
      this._joyTouchId = t.identifier;

      // Float joystick to touch position (clamped inside comfortable screen bounds)
      const cx = Math.max(baseHalf + 8, Math.min(window.innerWidth * 0.38, t.clientX));
      const cy = Math.max(window.innerHeight * 0.35, Math.min(window.innerHeight - baseHalf - 8, t.clientY));
      this._joyCenter = { x: cx, y: cy };

      this.joyBase.style.left = `${cx - baseHalf}px`;
      this.joyBase.style.top = `${cy - baseHalf}px`;
      this.joyBase.style.bottom = 'auto';

      updateJoystick(t.clientX, t.clientY);
    }, { passive: false });

    this.lookPad.addEventListener('touchstart', (e) => {
      e.preventDefault();
      if (this._lookTouchId !== null) return;
      const t = e.changedTouches[0];
      this._lookTouchId = t.identifier;
      this._lookLast = { x: t.clientX, y: t.clientY };
    }, { passive: false });

    // Track move/end on window so fingers dragging outside initial zone never get stuck
    window.addEventListener('touchmove', (e) => {
      if (!this.visible) return;
      if (this._joyTouchId === null && this._lookTouchId === null) return;

      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          e.preventDefault();
          updateJoystick(t.clientX, t.clientY);
        } else if (t.identifier === this._lookTouchId) {
          e.preventDefault();
          const dx = t.clientX - this._lookLast.x;
          const dy = t.clientY - this._lookLast.y;
          this._lookLast = { x: t.clientX, y: t.clientY };

          const sens = 0.0062 * getTouchSensitivity();
          this.player.cameraYaw -= dx * sens;
          this.player.cameraPitch -= dy * sens;
          const lim = Math.PI / 2 - 0.02;
          this.player.cameraPitch = Math.max(-lim, Math.min(lim, this.player.cameraPitch));
          if (!this.player.thirdPerson) {
            this.player.yaw = this.player.cameraYaw;
            this.player.pitch = this.player.cameraPitch;
          }
        }
      }
    }, { passive: false });

    const onTouchEndOrCancel = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this._joyTouchId) {
          this._resetJoystick();
        } else if (t.identifier === this._lookTouchId) {
          this._lookTouchId = null;
        }
      }
    };
    window.addEventListener('touchend', onTouchEndOrCancel, { passive: true });
    window.addEventListener('touchcancel', onTouchEndOrCancel, { passive: true });

    window.addEventListener('resize', () => this._updateRotateHint());
    window.addEventListener('orientationchange', () => this._updateRotateHint());
  }

  setVisible(visible, nearbyNpc = false) {
    if (!this.isMobile) {
      if (this._lastVisible !== false) {
        this._lastVisible = false;
        this.root.style.display = 'none';
      }
      return;
    }

    const nextVisible = Boolean(visible);
    const nextNpc = Boolean(nearbyNpc);
    const nextGod = Boolean(this.player?.godMode);

    if (nextVisible !== this._lastVisible) {
      this._lastVisible = nextVisible;
      this.visible = nextVisible;
      this.root.style.display = nextVisible ? 'block' : 'none';
      if (!nextVisible) {
        this._resetAllInputs();
      }
      this._updateRotateHint();
    }

    if (nextVisible && nextNpc !== this._lastNearbyNpc) {
      this._lastNearbyNpc = nextNpc;
      this.talkBtn.style.display = nextNpc ? 'block' : 'none';
    }

    if (nextVisible && nextGod !== this._lastGodMode) {
      this._lastGodMode = nextGod;
      this.descendBtn.style.display = nextGod ? 'block' : 'none';
    }
  }
}
