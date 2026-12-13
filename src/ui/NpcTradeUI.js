import { COBBLESTONE, WOOD } from '../world/World.js';
import {
  FOOD_BERRIES,
  FOOD_COOKED_MEAT,
  ITEM_TORCH,
  TOOL_STONE_PICKAXE
} from '../items/Items.js';

export const NPC_TRADES = [
  {
    id: 'berries_to_meat',
    title: 'Cooked Meat',
    cost: { item: FOOD_BERRIES, count: 4, label: '4 Wild Berries' },
    reward: { item: FOOD_COOKED_MEAT, count: 1, label: '1 Cooked Meat' }
  },
  {
    id: 'wood_to_torches',
    title: 'Torches',
    cost: { item: WOOD, count: 3, label: '3 Wood' },
    reward: { item: ITEM_TORCH, count: 4, label: '4 Torches' }
  },
  {
    id: 'cobble_to_pickaxe',
    title: 'Stone Pickaxe',
    cost: { item: COBBLESTONE, count: 6, label: '6 Cobblestone' },
    reward: { item: TOOL_STONE_PICKAXE, count: 1, label: '1 Stone Pickaxe' }
  }
];

export class NpcTradeUI {
  constructor({ hud, onTrade }) {
    this.hud = hud;
    this.onTrade = onTrade;
    this.isOpen = false;
    this.activeNpc = null;

    this.overlay = document.createElement('div');
    this.overlay.style.cssText = [
      'position:fixed', 'inset:0', 'display:none', 'align-items:center', 'justify-content:center',
      'background:rgba(8,12,18,0.6)', 'z-index:1200', 'font-family:system-ui,sans-serif', 'color:#f1f5f9'
    ].join(';');

    this.panel = document.createElement('div');
    this.panel.style.cssText = [
      'width:min(420px,92vw)', 'background:#161c26', 'border:1px solid rgba(255,255,255,0.16)',
      'border-radius:12px', 'padding:18px', 'box-shadow:0 18px 40px rgba(0,0,0,0.45)'
    ].join(';');

    this.overlay.appendChild(this.panel);
    document.body.appendChild(this.overlay);
  }

  open(npc) {
    this.activeNpc = npc;
    this.isOpen = true;
    this.overlay.style.display = 'flex';
    if (document.pointerLockElement) document.exitPointerLock();
    this.render();
  }

  close() {
    this.isOpen = false;
    this.activeNpc = null;
    this.overlay.style.display = 'none';
  }

  render() {
    const role = this.activeNpc?.variant === 'scout' ? 'Forest Scout' : 'Village Trader';
    this.panel.innerHTML = '';

    const header = document.createElement('div');
    header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;';
    const title = document.createElement('h3');
    title.textContent = role;
    title.style.margin = '0';
    const closeBtn = document.createElement('button');
    closeBtn.textContent = 'Close (E)';
    closeBtn.style.cssText = 'background:#2a3444;color:#fff;border:none;border-radius:6px;padding:6px 10px;cursor:pointer;';
    closeBtn.onclick = () => this.close();
    header.append(title, closeBtn);

    const greet = document.createElement('p');
    greet.textContent = '"Safe travels! Trade supplies with me before nightfall."';
    greet.style.cssText = 'margin:0 0 14px;font-size:13px;color:#cbd5e1;font-style:italic;';

    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-direction:column;gap:8px;';

    for (const offer of NPC_TRADES) {
      const canAfford = this.hud.hasItem(offer.cost.item, offer.cost.count);
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:10px;background:#1f2735;border-radius:8px;';
      const info = document.createElement('div');
      info.innerHTML = `<div style="font-weight:600;font-size:14px">${offer.reward.label}</div><div style="font-size:12px;color:#94a3b8">Cost: ${offer.cost.label}</div>`;
      const btn = document.createElement('button');
      btn.textContent = 'Trade';
      btn.disabled = !canAfford;
      btn.style.cssText = `padding:6px 12px;border:none;border-radius:6px;font-weight:600;cursor:${canAfford ? 'pointer' : 'not-allowed'};background:${canAfford ? '#3b82f6' : '#334155'};color:#fff;`;
      btn.onclick = () => {
        if (!this.hud.hasItem(offer.cost.item, offer.cost.count)) return;
        this.hud.addItem(offer.cost.item, -offer.cost.count);
        this.hud.addItem(offer.reward.item, offer.reward.count);
        if (this.onTrade && this.activeNpc) this.onTrade(this.activeNpc, offer);
        this.render();
      };
      row.append(info, btn);
      list.appendChild(row);
    }

    this.panel.append(header, greet, list);
  }
}
