import { CRATE_PRICE_TAKA, CRATE_RATES } from '../data/config';
import { GUNS } from '../data/guns';
import { el } from '../match/merchantPanel';
import { rollCrateTier } from '../match/crate';
import { spendTaka, type SaveData } from '../save/format';
import { takaLabel } from './taka';

/**
 * Crate opening. The price, the odds and the contents are TEMP. The odds come
 * from config, and the reward is a random pistol or melee weapon for now.
 */

export interface CrateViewOptions {
  /** Writes the new save. Resolves only when the write succeeded. */
  write(save: SaveData): Promise<void>;
  /** Called after the save was written, so the rest of the app sees the new balance. */
  onSaved(save: SaveData): void;
}

export class CrateView {
  private save: SaveData | null = null;
  private result = '';

  constructor(
    private readonly root: HTMLElement,
    private readonly options: CrateViewOptions,
  ) {
    root.hidden = true;
  }

  open(save: SaveData): void {
    this.save = save;
    this.result = '';
    this.root.hidden = false;
    this.render();
  }

  close(): void {
    this.root.hidden = true;
    this.root.replaceChildren();
    this.save = null;
  }

  private async openCrate(): Promise<void> {
    const save = this.save;
    if (!save) return;
    if (save.taka < CRATE_PRICE_TAKA) {
      this.result = 'Not enough TAKA for a crate.';
      this.render();
      return;
    }
    const tier = CRATE_RATES[rollCrateTier()];
    const pool = GUNS.filter((gun) => gun.slot !== 'big');
    const gun = pool[Math.floor(Math.random() * pool.length)];
    const paid = spendTaka(save, CRATE_PRICE_TAKA);
    const next: SaveData = { ...paid, owned: [...paid.owned, gun.id], stash: [...paid.stash, gun.id] };
    try {
      await this.options.write(next);
    } catch (error) {
      this.result = `Could not save: ${error instanceof Error ? error.message : 'unknown error'}`;
      this.render();
      return;
    }
    this.save = next;
    this.options.onSaved(next);
    this.result = `${tier.name} crate: you got ${gun.name}. It is in your stash.`;
    this.render();
  }

  private render(): void {
    const save = this.save;
    if (!save) return;
    const card = el('div', 'merchant-card');
    card.append(
      el('h2', '', 'Crate'),
      el('p', 'muted', `Price ${takaLabel(CRATE_PRICE_TAKA)} (TEMP). Each crate gives one item (TEMP).`),
      el('p', 'balance', takaLabel(save.taka)),
      el('h3', '', 'Odds'),
    );
    for (const tier of CRATE_RATES) {
      const row = el('div', 'row');
      row.append(el('span', '', tier.name), el('span', 'muted', `${tier.percent} %`));
      card.append(row);
    }
    const actions = el('div', 'actions');
    const open = el('button', 'primary', 'Open crate');
    open.type = 'button';
    open.disabled = save.taka < CRATE_PRICE_TAKA;
    open.addEventListener('click', () => void this.openCrate());
    const close = el('button', '', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    actions.append(open, close);
    card.append(actions);
    if (this.result) card.append(el('p', 'message', this.result));
    this.root.replaceChildren(card);
  }
}
