import { MODES, type ModeId } from '../data/config';
import type { Friend } from '../friends/store';
import type { Session, View } from '../online/session';
import { slotList, type PartyState } from '../party/party';
import { hasTeams, teamOfSlot } from '../party/rules';

/** Modes a party can queue for. Solo is offline, so it is not listed. */
const ONLINE_MODES: readonly ModeId[] = ['duo', 'squad', 'ffa'];

type Child = Node | string | null | false;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  children: Child | Child[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  Object.entries(attrs).forEach(([name, value]) => node.setAttribute(name, value));
  (Array.isArray(children) ? children : [children]).forEach((child) => {
    if (child) node.append(child);
  });
  return node;
}

function button(label: string, onClick: () => void, disabled = false): HTMLButtonElement {
  const node = el('button', { type: 'button' }, label);
  node.disabled = disabled;
  node.addEventListener('click', onClick);
  return node;
}

function modeSelect(value: ModeId, disabled = false): HTMLSelectElement {
  const select = el('select', { 'aria-label': 'Mode' });
  ONLINE_MODES.forEach((mode) => {
    const option = el('option', { value: mode }, MODES[mode].label);
    option.selected = mode === value;
    select.append(option);
  });
  select.disabled = disabled;
  return select;
}

export interface LobbyOptions {
  openViewer(): void;
  startSolo(): void;
  startTraining(): void;
  openCrate(): void;
  openTrade(friend: Friend): void;
}

/**
 * Builds the lobby once, then redraws only the party and friend panels on each
 * change. Text inputs stay where they are, so typing is not lost. Returns the redraw function.
 */
export function mountLobby(root: HTMLElement, session: Session, options: LobbyOptions): () => void {
  const initial = session.view();

  const nameInput = el('input', { type: 'text', maxlength: '16', 'aria-label': 'Your name' });
  nameInput.value = initial.profile.name;
  const createMode = modeSelect('duo');
  const joinInput = el('input', { type: 'text', maxlength: '12', placeholder: 'Party code', 'aria-label': 'Party code' });
  const friendInput = el('input', { type: 'text', maxlength: '16', placeholder: 'Friend code', 'aria-label': 'Friend code' });
  const notice = el('p', { class: 'notice', role: 'status' });
  const partyBox = el('section', { class: 'panel', 'aria-label': 'Party' });
  const friendsBox = el('section', { class: 'panel', 'aria-label': 'Friends' });

  const friendCode = el('code', {}, initial.profile.id);

  root.replaceChildren(
    el('div', { class: 'lobby-inner' }, [
      el('header', { class: 'lobby-head' }, [
        el('h1', {}, 'Strike Horizon'),
        button('Gun viewer', options.openViewer),
      ]),
      el('section', { class: 'panel' }, [
        el('h2', {}, 'Play'),
        el('div', { class: 'row' }, [
          button('Solo match', options.startSolo),
          button('Training range', options.startTraining),
          button('Open crate', options.openCrate),
        ]),
      ]),
      el('section', { class: 'panel' }, [
        el('h2', {}, 'Profile'),
        el('div', { class: 'row' }, [
          nameInput,
          button('Save name', () => session.setName(nameInput.value)),
        ]),
        el('p', { class: 'muted' }, ['Your friend code: ', friendCode]),
      ]),
      el('section', { class: 'panel' }, [
        el('h2', {}, 'Start'),
        el('div', { class: 'row' }, [
          createMode,
          button('Create party', () => session.createParty(createMode.value as ModeId)),
        ]),
        el('div', { class: 'row' }, [
          joinInput,
          button('Join party', () => void session.joinParty(joinInput.value)),
        ]),
        notice,
      ]),
      partyBox,
      el('section', { class: 'panel' }, [
        el('h2', {}, 'Friends'),
        el('div', { class: 'row' }, [
          friendInput,
          button('Add friend', () => {
            session.addFriendById(friendInput.value);
            friendInput.value = '';
          }),
        ]),
        friendsBox,
      ]),
    ]),
  );

  const redraw = (): void => {
    const view = session.view();
    notice.textContent = view.notice ?? '';
    partyBox.replaceChildren(...partyPanel(view, session));
    friendsBox.replaceChildren(...friendsPanel(view, session, options));
  };
  redraw();
  return redraw;
}

function partyPanel(view: View, session: Session): Node[] {
  const heading = el('h2', {}, 'Party');
  const party = view.party;
  if (!party) {
    return [heading, el('p', { class: 'muted' }, 'No party yet. Create one, or join with a party code.')];
  }
  const amHost = view.role === 'host';
  const editable = amHost && !party.started;
  const select = modeSelect(party.mode, !editable);
  select.addEventListener('change', () => session.setMode(select.value as ModeId));

  const children: Node[] = [
    heading,
    el('div', { class: 'row' }, [
      el('span', { class: 'code' }, party.code),
      editable ? select : el('span', { class: 'muted' }, MODES[party.mode].label),
      editable ? button('Start match', () => session.startMatch()) : null,
      button('Leave party', () => session.leaveParty()),
    ]),
  ];
  if (view.swapAsk) {
    children.push(
      el('div', { class: 'ask' }, [
        el('span', {}, `${view.swapAsk.requesterName} wants to switch places with you.`),
        button('Accept', () => session.respondSwap(true)),
        button('Decline', () => session.respondSwap(false)),
      ]),
    );
  }
  children.push(el('ul', { class: 'slots' }, slotRows(view, party, session)));
  children.push(voiceRow(view, party, session));
  if (!party.started) {
    children.push(el('p', { class: 'muted' }, 'Teams are random when the match starts. Use Switch places to move.'));
  }
  return children;
}

function slotRows(view: View, party: PartyState, session: Session): Node[] {
  const me = view.profile.id;
  const host = party.members[0]?.id;
  const connected = new Set(view.connected);
  const lineup = party.lineup;
  const rows: Node[] = [];

  const occupants = lineup
    ? lineup.map((id) => (id ? party.members.find((member) => member.id === id) ?? null : null))
    : slotList(party);

  occupants.forEach((member, index) => {
    const team = teamOfSlot(party.mode, index);
    const label = team ? `Team ${team}` : `Slot ${index + 1}`;
    let who = 'Bot';
    if (member) {
      const tags: string[] = [];
      if (member.id === me) tags.push('you');
      if (member.id === host) tags.push('host');
      if (member.id !== me && !connected.has(member.id)) tags.push('connecting');
      who = tags.length ? `${member.name} (${tags.join(', ')})` : member.name;
    }
    const canSwap =
      member !== null &&
      member.id !== me &&
      !party.started &&
      (view.role === 'host' || view.role === 'member');
    const canMute = member !== null && member.id !== me;
    const row = el('li', { class: member?.id === me ? 'slot me' : 'slot' }, [
      el('span', { class: 'team' }, label),
      el('span', { class: 'who' }, who),
      canSwap && member
        ? button(
            view.swapWaiting === member.id ? 'Waiting...' : 'Switch places',
            () => session.requestSwap(member.id),
            view.swapWaiting === member.id,
          )
        : null,
      canMute && member
        ? button(
            view.voice.muted.includes(member.id) ? 'Unmute' : 'Mute',
            () => session.toggleMute(member.id),
          )
        : null,
    ]);
    rows.push(row);
  });
  return rows;
}

/** Mic and, in team modes, the All button. Only shown once the party exists. */
function voiceRow(view: View, party: PartyState, session: Session): Node {
  const micButton = button(view.voice.micOn ? 'Mic on' : 'Mic off', () => void session.toggleMic());
  const allButton = hasTeams(party.mode)
    ? button(view.voice.allOn ? 'All: on' : 'All: team only', () => session.toggleAll())
    : null;
  return el('div', { class: 'row' }, [micButton, allButton]);
}

function friendsPanel(view: View, session: Session, options: LobbyOptions): Node[] {
  const nodes: Node[] = [];
  if (view.invites.length) {
    nodes.push(el('h3', {}, 'Invites'));
    view.invites.forEach((invite) => {
      nodes.push(
        el('div', { class: 'row' }, [
          el('span', {}, `${invite.fromName} invited you to party ${invite.code}.`),
          button('Join', () => void session.joinParty(invite.code)),
        ]),
      );
    });
  }
  if (view.requests.length) {
    nodes.push(el('h3', {}, 'Requests'));
    view.requests.forEach((request) => {
      nodes.push(
        el('div', { class: 'row' }, [
          el('span', {}, request.name),
          button('Accept', () => session.acceptRequest(request.id)),
        ]),
      );
    });
  }
  nodes.push(el('h3', {}, 'Your friends'));
  if (view.friends.length === 0) {
    nodes.push(el('p', { class: 'muted' }, 'No friends yet. Add one with their friend code.'));
  }
  view.friends.forEach((friend) => {
    nodes.push(
      el('div', { class: 'row' }, [
        el('span', {}, friend.name),
        el('code', {}, friend.id),
        button('Invite', () => session.inviteFriend(friend.id), view.role === 'idle' || view.role === 'joining'),
        button('Trade', () => options.openTrade(friend)),
      ]),
    );
  });
  return nodes;
}
