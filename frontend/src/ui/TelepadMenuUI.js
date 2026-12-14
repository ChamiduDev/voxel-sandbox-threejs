export class TelepadMenuUI {
  constructor({ world, hud, getPlayerId, getKnownPlayers, onTeleport, onUpdateBed, onOpenChange }) {
    this.world = world;
    this.hud = hud;
    this.getPlayerId = getPlayerId;
    this.getKnownPlayers = getKnownPlayers || (() => []);
    this.onTeleport = onTeleport;
    this.onUpdateBed = onUpdateBed;
    this.onOpenChange = onOpenChange || null;

    this.isOpen = false;
    this.mode = 'telepad'; // 'telepad' | 'actions'
    this.contextBedId = null;
    this.selectedIndex = 0;
    this.filteredBeds = [];

    this._buildDom();
  }

  _buildDom() {
    this.overlayEl = document.createElement('div');
    this.overlayEl.id = 'telepad-overlay';
    this.overlayEl.className = 'hidden';

    this.panelEl = document.createElement('div');
    this.panelEl.id = 'telepad-panel';

    // Header
    const header = document.createElement('div');
    header.className = 'tp-header';
    this.titleEl = document.createElement('h2');
    this.titleEl.textContent = 'BED TELEPAD';
    this.closeBtn = document.createElement('button');
    this.closeBtn.className = 'tp-close-btn';
    this.closeBtn.textContent = 'CLOSE (ESC)';
    this.closeBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    header.appendChild(this.titleEl);
    header.appendChild(this.closeBtn);
    this.panelEl.appendChild(header);

    // Actions bar (visible in 'actions' mode)
    this.actionsBarEl = document.createElement('div');
    this.actionsBarEl.className = 'tp-actions-bar hidden';
    const tpActionBtn = document.createElement('button');
    tpActionBtn.className = 'tp-action-tab active';
    tpActionBtn.textContent = '⚡ Teleport';
    this.actionsBarEl.appendChild(tpActionBtn);
    this.panelEl.appendChild(this.actionsBarEl);

    // Manage current bed section (visible when original owner opens E on a bed)
    this.manageEl = document.createElement('div');
    this.manageEl.className = 'tp-manage hidden';

    const manageTitle = document.createElement('div');
    manageTitle.className = 'tp-section-title';
    manageTitle.textContent = 'MANAGE THIS BED (ORIGINAL OWNER)';
    this.manageEl.appendChild(manageTitle);

    const nameRow = document.createElement('div');
    nameRow.className = 'tp-name-row';
    this.nameInput = document.createElement('input');
    this.nameInput.type = 'text';
    this.nameInput.maxLength = 32;
    this.nameInput.placeholder = 'Enter bed name...';
    this.saveNameBtn = document.createElement('button');
    this.saveNameBtn.className = 'tp-btn';
    this.saveNameBtn.textContent = 'Save Name';
    this.saveNameBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this._saveBedName();
    });
    nameRow.appendChild(this.nameInput);
    nameRow.appendChild(this.saveNameBtn);
    this.manageEl.appendChild(nameRow);

    const ownersLabel = document.createElement('div');
    ownersLabel.className = 'tp-owners-label';
    ownersLabel.textContent = 'Allowed Owners (can teleport here):';
    this.manageEl.appendChild(ownersLabel);

    this.ownersListEl = document.createElement('div');
    this.ownersListEl.className = 'tp-owners-list';
    this.manageEl.appendChild(this.ownersListEl);

    this.panelEl.appendChild(this.manageEl);

    // Search bar
    const searchRow = document.createElement('div');
    searchRow.className = 'tp-search-row';
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.placeholder = 'Search beds by name or XYZ... (W/S or ↑/↓, Enter to teleport)';
    this.searchInput.addEventListener('input', () => {
      this.selectedIndex = 0;
      this.renderBedList();
    });
    searchRow.appendChild(this.searchInput);
    this.panelEl.appendChild(searchRow);

    // Bed list
    this.listEl = document.createElement('div');
    this.listEl.className = 'tp-bed-list';
    this.panelEl.appendChild(this.listEl);

    // Footer hint
    const footer = document.createElement('div');
    footer.className = 'tp-footer-hint';
    footer.textContent = '[W/S] or [↑/↓] Select · [Enter] or Click to Teleport · [Esc] Close';
    this.panelEl.appendChild(footer);

    this.overlayEl.appendChild(this.panelEl);
    this.overlayEl.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.target === this.overlayEl) this.close();
    });

    document.body.appendChild(this.overlayEl);
  }

  _saveBedName() {
    if (!this.contextBedId) return;
    const bed = this.world.beds.get(this.contextBedId);
    if (!bed || bed.originalOwnerId !== this.getPlayerId()) return;
    const nextName = this.nameInput.value.trim();
    if (!nextName) return;
    const updated = { ...bed, name: nextName };
    this.world.setBedRecord(updated);
    if (this.onUpdateBed) this.onUpdateBed(updated);
    if (this.hud) this.hud.showToast(`Renamed bed to "${nextName}"`, 1.8);
    this.renderBedList();
  }

  _toggleBedOwner(targetPlayerId) {
    if (!this.contextBedId) return;
    const bed = this.world.beds.get(this.contextBedId);
    if (!bed || bed.originalOwnerId !== this.getPlayerId()) return;
    if (targetPlayerId === bed.originalOwnerId) return;

    const owners = new Set(Array.isArray(bed.owners) ? bed.owners : [bed.originalOwnerId]);
    if (owners.has(targetPlayerId)) owners.delete(targetPlayerId);
    else owners.add(targetPlayerId);
    owners.add(bed.originalOwnerId);

    const updated = { ...bed, owners: Array.from(owners) };
    this.world.setBedRecord(updated);
    if (this.onUpdateBed) this.onUpdateBed(updated);
    this.renderManageSection();
    this.renderBedList();
  }

  renderManageSection() {
    const playerId = this.getPlayerId();
    const bed = this.contextBedId ? this.world.beds.get(this.contextBedId) : null;
    if (this.mode !== 'telepad' || !bed || bed.originalOwnerId !== playerId) {
      this.manageEl.classList.add('hidden');
      return;
    }

    this.manageEl.classList.remove('hidden');
    if (document.activeElement !== this.nameInput) {
      this.nameInput.value = bed.name || '';
    }

    this.ownersListEl.innerHTML = '';
    const knownPlayers = this.getKnownPlayers();
    const playerMap = new Map();
    for (const p of knownPlayers) {
      if (p && p.id) playerMap.set(p.id, p.name || p.id);
    }
    for (const oid of bed.owners || []) {
      if (!playerMap.has(oid)) {
        playerMap.set(oid, oid === bed.originalOwnerId ? (bed.originalOwnerName || 'You') : oid);
      }
    }

    for (const [pid, pname] of playerMap.entries()) {
      const isOrig = pid === bed.originalOwnerId;
      const isAllowed = isOrig || (bed.owners || []).includes(pid);
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `tp-owner-chip${isAllowed ? ' allowed' : ''}${isOrig ? ' original' : ''}`;
      chip.textContent = isOrig ? `★ ${pname} (Original)` : `${isAllowed ? '✓' : '+'} ${pname}`;
      chip.disabled = isOrig;
      if (!isOrig) {
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          this._toggleBedOwner(pid);
        });
      }
      this.ownersListEl.appendChild(chip);
    }
  }

  renderBedList() {
    const playerId = this.getPlayerId();
    const query = (this.searchInput.value || '').trim().toLowerCase();
    const owned = this.world.getOwnedBeds(playerId);

    this.filteredBeds = owned.filter((b) => {
      if (!query) return true;
      const coords = `${b.x} ${b.y} ${b.z}`;
      return (
        (b.name || '').toLowerCase().includes(query) ||
        (b.originalOwnerName || '').toLowerCase().includes(query) ||
        coords.includes(query)
      );
    });

    if (this.selectedIndex >= this.filteredBeds.length) {
      this.selectedIndex = Math.max(0, this.filteredBeds.length - 1);
    }

    this.listEl.innerHTML = '';
    if (this.filteredBeds.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'tp-empty';
      empty.textContent = owned.length === 0
        ? 'No beds owned yet. Craft and place a 4×3×1 Bed Telepad!'
        : 'No beds match your search.';
      this.listEl.appendChild(empty);
      return;
    }

    this.filteredBeds.forEach((bed, idx) => {
      const row = document.createElement('div');
      row.className = `tp-bed-row${idx === this.selectedIndex ? ' selected' : ''}`;
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        this.selectedIndex = idx;
        this.teleportToBed(bed);
      });

      const info = document.createElement('div');
      info.className = 'tp-bed-info';
      const name = document.createElement('div');
      name.className = 'tp-bed-name';
      const isOrig = bed.originalOwnerId === playerId;
      name.textContent = bed.name || `Bed (${bed.x}, ${bed.z})`;
      const meta = document.createElement('div');
      meta.className = 'tp-bed-meta';
      meta.textContent = `XYZ: ${bed.x}, ${bed.y}, ${bed.z} · ${isOrig ? 'Original Owner' : `Shared by ${bed.originalOwnerName}`}`;
      info.appendChild(name);
      info.appendChild(meta);

      const tpBtn = document.createElement('button');
      tpBtn.type = 'button';
      tpBtn.className = 'tp-btn';
      tpBtn.textContent = 'TELEPORT';
      tpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.teleportToBed(bed);
      });

      row.appendChild(info);
      row.appendChild(tpBtn);
      this.listEl.appendChild(row);
    });

    const selectedRow = this.listEl.children[this.selectedIndex];
    if (selectedRow && selectedRow.scrollIntoView) {
      selectedRow.scrollIntoView({ block: 'nearest' });
    }
  }

  teleportToBed(bed) {
    if (!bed) return;
    this.close();
    if (this.onTeleport) this.onTeleport(bed);
  }

  handleKeyDown(e) {
    if (!this.isOpen) return false;

    const activeTag = document.activeElement?.tagName;
    const typingInInput = activeTag === 'INPUT' || activeTag === 'TEXTAREA';

    if (e.code === 'Escape') {
      e.preventDefault();
      this.close();
      return true;
    }

    if (e.code === 'Enter') {
      if (document.activeElement === this.nameInput) {
        e.preventDefault();
        this._saveBedName();
        return true;
      }
      if (this.filteredBeds.length > 0) {
        e.preventDefault();
        const bed = this.filteredBeds[this.selectedIndex] || this.filteredBeds[0];
        this.teleportToBed(bed);
        return true;
      }
    }

    const moveUp = e.code === 'ArrowUp' || (!typingInInput && e.code === 'KeyW');
    const moveDown = e.code === 'ArrowDown' || (!typingInInput && e.code === 'KeyS');

    if (moveUp) {
      e.preventDefault();
      if (this.filteredBeds.length > 0) {
        this.selectedIndex = (this.selectedIndex - 1 + this.filteredBeds.length) % this.filteredBeds.length;
        this.renderBedList();
      }
      return true;
    }

    if (moveDown) {
      e.preventDefault();
      if (this.filteredBeds.length > 0) {
        this.selectedIndex = (this.selectedIndex + 1) % this.filteredBeds.length;
        this.renderBedList();
      }
      return true;
    }

    return false;
  }

  openTelepad(bed = null) {
    this.mode = 'telepad';
    this.contextBedId = bed ? bed.id : null;
    this.selectedIndex = 0;
    this.searchInput.value = '';
    this.titleEl.textContent = bed ? `TELEPAD — ${bed.name}` : 'BED TELEPAD';
    this.actionsBarEl.classList.add('hidden');
    this.renderManageSection();
    this.renderBedList();
    this._show();
  }

  openActions() {
    this.mode = 'actions';
    this.contextBedId = null;
    this.selectedIndex = 0;
    this.searchInput.value = '';
    this.titleEl.textContent = 'PLAYER ACTIONS';
    this.actionsBarEl.classList.remove('hidden');
    this.manageEl.classList.add('hidden');
    this.renderBedList();
    this._show();
  }

  _show() {
    const wasOpen = this.isOpen;
    this.isOpen = true;
    this.overlayEl.classList.remove('hidden');
    if (!wasOpen && this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.overlayEl.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }
}
