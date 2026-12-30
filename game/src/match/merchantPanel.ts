import { GUNS, findGun, type GunDef } from '../data/guns';
import { GUN_PRICES, sellValue } from '../data/prices';
import type { SaveData } from '../save/format';
import { takaLabel } from '../ui/taka';

/**
 * The merchant panel shown at extraction. It only draws and reports clicks;
 * the match decides what a buy or a settle does to the save.
 */

export interface PanelHandlers {
  onBuy(gunId: string): void;
  onLeave(keep: readonly string[]): void;
  onClose(): void;
}

const BIG_GUNS: readonly GunDef[] = GUNS.filter((gun) => gun.slot === 'big');

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export class MerchantPanel {
  private save: SaveData | null = null;
  private loot: readonly string[] = [];
  private keep = new Set<string>();
  private canClose = true;
  private note = '';
  private message = '';
  private handlers: PanelHandlers | null = null;

  constructor(private readonly root: HTMLElement) {
    root.hidden = true;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(
    save: SaveData,
    loot: readonly string[],
    canClose: boolean,
    note: string,
    handlers: PanelHandlers,
  ): void {
    this.save = save;
    this.loot = [...loot];
    this.keep = new Set();
    this.canClose = canClose;
    this.note = note;
    this.message = '';
    this.handlers = handlers;
    this.root.hidden = false;
    this.render();
  }

  refresh(save: SaveData): void {
    this.save = save;
    this.render();
  }

  setMessage(text: string): void {
    this.message = text;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
    this.handlers = null;
    this.save = null;
  }

  private render(): void {
    const save = this.save;
    const handlers = this.handlers;
    if (!save || !handlers) return;

    const card = el('div', 'merchant-card');
    card.append(el('h2', '', 'Merchant'), el('p', 'muted', this.note), el('p', 'balance', takaLabel(save.taka)));

    card.append(el('h3', '', 'Your loot'));
    if (this.loot.length === 0) card.append(el('p', 'muted', 'Nothing picked up yet.'));
    let sold = 0;
    for (const id of this.loot) {
      const gun = findGun(id);
      const row = el('div', 'row');
      row.append(el('span', '', gun ? gun.name : id));
      if (gun && gun.slot !== 'big') {
        const label = el('label', 'keep');
        const box = el('input');
        box.type = 'checkbox';
        box.checked = this.keep.has(id);
        box.addEventListener('change', () => {
          if (box.checked) this.keep.add(id);
          else this.keep.delete(id);
          this.render();
        });
        label.append(box, ' Keep');
        row.append(label);
        if (!this.keep.has(id)) sold += sellValue(id);
      } else {
        row.append(el('span', 'muted', `Sold for ${takaLabel(sellValue(id))}`));
        sold += sellValue(id);
      }
      card.append(row);
    }
    card.append(el('p', 'muted', `Sold value: ${takaLabel(sold)}`));

    card.append(el('h3', '', 'Buy big guns'));
    const list = el('div', 'list');
    for (const gun of BIG_GUNS) {
      const price = GUN_PRICES[gun.id];
      const row = el('div', 'row');
      row.append(el('span', '', gun.name), el('span', 'muted', price === undefined ? '-' : takaLabel(price)));
      const buy = el('button', '', 'Buy');
      buy.type = 'button';
      buy.disabled = price === undefined || save.taka < price;
      buy.addEventListener('click', () => handlers.onBuy(gun.id));
      row.append(buy);
      list.append(row);
    }
    card.append(list);

    const actions = el('div', 'actions');
    if (this.canClose) {
      const back = el('button', '', 'Back to the field');
      back.type = 'button';
      back.addEventListener('click', () => {
        handlers.onClose();
        this.close();
      });
      actions.append(back);
    }
    const leave = el('button', 'primary', 'Leave match');
    leave.type = 'button';
    leave.addEventListener('click', () => handlers.onLeave([...this.keep]));
    actions.append(leave);
    card.append(actions);

    if (this.message) card.append(el('p', 'message', this.message));
    this.root.replaceChildren(card);
  }
}
