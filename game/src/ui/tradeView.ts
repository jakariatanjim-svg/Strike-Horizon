import { findGun } from '../data/guns';
import type { Friend } from '../friends/store';
import { el } from '../match/merchantPanel';
import type { Envelope } from '../online/signaling';
import {
  applyTrade,
  confirmTrade,
  setOffer,
  startTrade,
  type TradeOffer,
  type TradeState,
} from '../trade/trade';
import type { SaveData } from '../save/format';
import { takaLabel } from './taka';

/**
 * Live trade between two friends. Each side edits its own offer and sends it.
 * The other side keeps a copy and must confirm the same offer. When both
 * confirm, each side applies its own part of the trade to its own save.
 * Messages are not signed yet, so a trade relies on the friend being who they say.
 */

export interface TradeViewOptions {
  myId: string;
  getSave(): SaveData;
  send(friendId: string, t: string, body: unknown): void;
  /** Called with this side's new save once the trade is applied. */
  onApplied(save: SaveData): void;
}

const MAX_ITEMS = 200;

function parseOffer(body: unknown): TradeOffer | null {
  if (typeof body !== 'object' || body === null) return null;
  const { taka, items } = body as { taka?: unknown; items?: unknown };
  if (typeof taka !== 'number' || !Number.isSafeInteger(taka) || taka < 0) return null;
  if (!Array.isArray(items) || items.length > MAX_ITEMS) return null;
  if (!items.every((item) => typeof item === 'string')) return null;
  return { taka, items: [...(items as string[])] };
}

function sameOffer(a: TradeOffer, b: TradeOffer): boolean {
  if (a.taka !== b.taka || a.items.length !== b.items.length) return false;
  const left = [...a.items].sort();
  const right = [...b.items].sort();
  return left.every((item, index) => item === right[index]);
}

export class TradeView {
  private state: TradeState | null = null;
  private friend: Friend | null = null;
  private selected = new Set<number>();
  private offerTaka = 0;
  private message = '';
  private done = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly options: TradeViewOptions,
  ) {
    root.hidden = true;
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(friend: Friend, friends: readonly Friend[]): void {
    const save = this.options.getSave();
    try {
      // The friend's side starts empty. Its real save stays on their device.
      this.state = startTrade(
        friends,
        { playerId: this.options.myId, save },
        { playerId: friend.id, save: { ...save, stash: [], taka: 0 } },
      );
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'Trade could not start.';
      return;
    }
    this.friend = friend;
    this.selected = new Set();
    this.offerTaka = 0;
    this.message = '';
    this.done = false;
    this.root.hidden = false;
    this.render();
  }

  /** Handles one trade message from the signaling channel. */
  handle(env: Envelope): void {
    if (!this.state || !this.friend || this.done || env.from !== this.friend.id) return;
    if (env.t === 'trade-close') {
      this.finish('Your friend left the trade.');
      return;
    }
    const offer = parseOffer(env.body);
    if (!offer) return;
    if (env.t === 'trade-offer') {
      this.takeFriendOffer(offer);
    } else if (env.t === 'trade-confirm') {
      if (!sameOffer(offer, this.state.b.offer)) {
        this.message = 'Your friend confirmed an offer you do not see. Ask them to confirm again.';
      } else {
        this.state = confirmTrade(this.state, this.friend.id);
        this.finishIfBothConfirmed();
      }
    }
    this.render();
  }

  /** Closes the panel. An open trade is cancelled for the friend too. */
  close(): void {
    if (this.friend && this.state && !this.done) {
      this.options.send(this.friend.id, 'trade-close', {});
    }
    this.state = null;
    this.friend = null;
    this.done = false;
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private takeFriendOffer(offer: TradeOffer): void {
    if (!this.state || !this.friend) return;
    // Give the friend's side a save that holds exactly what they offer, so the
    // rules check it the same way they check a real save.
    const withSave: TradeState = {
      ...this.state,
      b: { ...this.state.b, save: { ...this.state.b.save, stash: [...offer.items], taka: offer.taka } },
    };
    try {
      this.state = setOffer(withSave, this.friend.id, offer);
      this.message = 'Your friend changed the offer. Both sides confirm again.';
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'The offer was refused.';
    }
  }

  private myOffer(): TradeOffer {
    const stash = this.state ? this.state.a.save.stash : [];
    const items = [...this.selected].sort((x, y) => x - y).map((index) => stash[index]).filter((item) => item !== undefined);
    return { taka: this.offerTaka, items };
  }

  private submitOffer(): void {
    if (!this.state || !this.friend || this.done) return;
    try {
      this.state = setOffer(this.state, this.options.myId, this.myOffer());
      this.options.send(this.friend.id, 'trade-offer', this.state.a.offer);
      this.message = 'Offer sent. Both sides must confirm again.';
    } catch (error) {
      this.message = error instanceof Error ? error.message : 'The offer was refused.';
    }
    this.render();
  }

  private confirm(): void {
    if (!this.state || !this.friend || this.done) return;
    this.state = confirmTrade(this.state, this.options.myId);
    this.options.send(this.friend.id, 'trade-confirm', this.state.a.offer);
    this.message = 'You confirmed. Waiting for your friend.';
    this.finishIfBothConfirmed();
    this.render();
  }

  private finishIfBothConfirmed(): void {
    if (!this.state || !this.state.a.confirmed || !this.state.b.confirmed) return;
    try {
      const applied = applyTrade(this.state);
      this.options.onApplied(applied.a);
      this.finish('Trade complete. Your stash and TAKA are updated.');
    } catch (error) {
      this.finish(error instanceof Error ? error.message : 'The trade could not be applied.');
    }
  }

  private finish(text: string): void {
    this.done = true;
    this.message = text;
    this.render();
  }

  private render(): void {
    if (!this.state || !this.friend) return;
    const state = this.state;
    const friend = this.friend;
    const card = el('div', 'merchant-card');
    card.append(el('h2', '', `Trade with ${friend.name}`));

    card.append(el('h3', '', 'Your offer'));
    const taka = el('input');
    taka.type = 'number';
    taka.min = '0';
    taka.max = String(state.a.save.taka);
    taka.value = String(this.offerTaka);
    taka.disabled = this.done;
    taka.addEventListener('change', () => {
      const value = Math.floor(Number(taka.value));
      this.offerTaka = Number.isFinite(value) ? Math.max(0, Math.min(value, state.a.save.taka)) : 0;
      this.submitOffer();
    });
    const takaRow = el('div', 'row');
    takaRow.append(el('span', '', 'TAKA'), taka);
    card.append(takaRow);

    const stash = state.a.save.stash;
    if (stash.length === 0) card.append(el('p', 'muted', 'Your stash is empty.'));
    stash.forEach((id, index) => {
      const row = el('div', 'row');
      const label = el('label', 'keep');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = this.selected.has(index);
      box.disabled = this.done;
      box.addEventListener('change', () => {
        if (box.checked) this.selected.add(index);
        else this.selected.delete(index);
        this.submitOffer();
      });
      label.append(box, ` ${findGun(id)?.name ?? id}`);
      row.append(label);
      card.append(row);
    });

    card.append(el('h3', '', `${friend.name}'s offer`));
    const friendOffer = state.b.offer;
    const friendNames = friendOffer.items.map((id) => findGun(id)?.name ?? id);
    card.append(
      el(
        'p',
        'muted',
        `${takaLabel(friendOffer.taka)}${friendNames.length ? ` and ${friendNames.join(', ')}` : ''}`,
      ),
    );

    const actions = el('div', 'actions');
    const confirm = el('button', 'primary', state.a.confirmed ? 'Confirmed' : 'Confirm');
    confirm.type = 'button';
    confirm.disabled = this.done || state.a.confirmed;
    confirm.addEventListener('click', () => this.confirm());
    const close = el('button', '', this.done ? 'Close' : 'Cancel trade');
    close.type = 'button';
    close.addEventListener('click', () => this.close());
    actions.append(confirm, close);
    card.append(actions);

    if (this.message) card.append(el('p', 'message', this.message));
    this.root.replaceChildren(card);
  }
}
