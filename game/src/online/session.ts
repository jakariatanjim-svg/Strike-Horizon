import { MODES, ONLINE, type ModeId } from '../data/config';
import { addFriend, isValidFriendId, loadFriends, saveProfileName, type Friend, type Profile } from '../friends/store';
import { newRoomCode, normalizeRoomCode } from '../party/roomCode';
import {
  changeMode,
  createParty,
  hostId,
  join,
  leave,
  start,
  swapSlots,
  type PartyError,
  type PartyState,
} from '../party/party';
import { partyAllowed, teamOfSlot } from '../party/rules';
import { VoiceRoom } from '../voice/voice';
import { Mesh, type Path } from './mesh';
import { Signaling, topicFor, type Arrival, type Envelope } from './signaling';

export type Role = 'idle' | 'joining' | 'host' | 'member';

export interface Invite {
  code: string;
  from: string;
  fromName: string;
}

export interface SwapAsk {
  requester: string;
  requesterName: string;
}

export interface View {
  profile: Profile;
  role: Role;
  party: PartyState | null;
  notice: string | null;
  /** Player ids with a live link to this device. */
  connected: string[];
  swapAsk: SwapAsk | null;
  /** The player this device has asked to switch places with. */
  swapWaiting: string | null;
  friends: Friend[];
  requests: Friend[];
  invites: Invite[];
  voice: { micOn: boolean; allOn: boolean; muted: string[] };
}

/** Messages older than this are old offers or answers, and they are ignored. */
const FRESH_SECONDS = 120;
const JOIN_FRESH_SECONDS = 60;

const ERROR_TEXT: Record<PartyError, string> = {
  full: 'Full. This party cannot fit in the selected mode.',
  started: 'The match has already started.',
  duplicate: 'You are already in this party.',
  solo: 'Solo has no party.',
  'unknown-member': 'That player is not in the party.',
  'same-member': 'Choose a different player.',
};

/**
 * Party and friend logic for one device. The host keeps the authoritative party
 * state and sends it to every member over WebRTC. Members never change the
 * state themselves. They ask the host, and the host decides.
 */
export class Session {
  private profile: Profile;
  private friends: Friend[];
  private requests: Friend[] = [];
  private invites: Invite[] = [];
  private role: Role = 'idle';
  private party: PartyState | null = null;
  private roomCode: string | null = null;
  private notice: string | null = null;
  private readonly connected = new Set<string>();
  private swapAsk: SwapAsk | null = null;
  private swapWaiting: string | null = null;
  /** Host side: target id to the requester waiting for that target's answer. */
  private readonly pendingSwaps = new Map<string, string>();
  private readonly seats = new Map<string, ReturnType<typeof setTimeout>>();
  private joinTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly signal: Signaling;
  private readonly mesh: Mesh;
  readonly voice: VoiceRoom;

  constructor(
    profile: Profile,
    private readonly onChange: () => void,
  ) {
    this.profile = profile;
    this.friends = loadFriends();
    this.signal = new Signaling((arrival) => this.onArrival(arrival));
    this.mesh = new Mesh(profile.id, this.signal, {
      open: (peer, path) => this.onLinkOpen(peer, path),
      message: (peer, data) => this.onLinkMessage(peer, data),
      closed: (peer, wasOpen) => this.onLinkClosed(peer, wasOpen),
    });
    this.voice = new VoiceRoom(profile.id, this.signal, () => this.emit());
    this.signal.listen(topicFor('player', profile.id), '1h');
  }

  view(): View {
    return {
      profile: this.profile,
      role: this.role,
      party: this.party,
      notice: this.notice,
      connected: [...this.connected],
      swapAsk: this.swapAsk,
      swapWaiting: this.swapWaiting,
      friends: this.friends,
      requests: this.requests,
      invites: this.invites,
      voice: this.voice.state,
    };
  }

  setName(name: string): void {
    this.profile = saveProfileName(this.profile, name);
    this.emit();
  }

  createParty(mode: ModeId): void {
    if (this.role !== 'idle') return this.say('Leave the current party first.');
    if (!partyAllowed(mode)) return this.say('Solo has no party.');
    const code = newRoomCode();
    this.roomCode = code;
    this.party = createParty(code, mode, this.me());
    this.role = 'host';
    this.signal.listen(topicFor('room', code));
    this.say(`Party ${code} is open. Share the code or invite a friend.`);
  }

  /** Asks the host of a party to let this player in. The host answers with the party state. */
  async joinParty(input: string): Promise<void> {
    if (this.role !== 'idle') return this.say('Leave the current party first.');
    const code = normalizeRoomCode(input);
    if (!code) return this.say('That code is not valid. Codes have six characters.');
    this.roomCode = code;
    this.role = 'joining';
    this.signal.listen(topicFor('room', code));
    try {
      await this.signal.publish(topicFor('room', code), {
        v: 1,
        t: 'join',
        from: this.profile.id,
        body: { name: this.profile.name },
      });
    } catch {
      return this.reset('Could not reach the party service. Try again.');
    }
    this.say('Asking the host to let you in...');
    this.joinTimer = setTimeout(() => {
      if (this.role === 'joining' && !this.party) this.reset('No answer from that party. Check the code.');
    }, ONLINE.joinSeatMs);
    this.emit();
  }

  leaveParty(): void {
    const host = this.party ? hostId(this.party) : undefined;
    // Say goodbye before reset closes the links.
    if (this.role === 'host') {
      this.connected.forEach((peer) => this.mesh.send(peer, { t: 'bye' }));
    } else if (host && this.role === 'member') {
      this.mesh.send(host, { t: 'bye' });
    }
    this.reset(null);
  }

  /** Host only: changes the mode before the match starts. */
  setMode(mode: ModeId): void {
    if (!this.party || this.role !== 'host') return;
    const outcome = changeMode(this.party, mode);
    if (!outcome.ok) return this.say(ERROR_TEXT[outcome.error]);
    this.party = outcome.state;
    this.broadcast();
    this.emit();
  }

  /** Host only: starts the match. Teams are random, and bots fill the empty slots. */
  startMatch(): void {
    if (!this.party || this.role !== 'host') return;
    const outcome = start(this.party);
    if (!outcome.ok) return this.say(ERROR_TEXT[outcome.error]);
    this.party = outcome.state;
    this.broadcast();
    this.say('The match is set. Teams are random and bots fill the empty places.');
  }

  /** Asks to switch places with another player. The other player must accept. */
  requestSwap(target: string): void {
    if (!this.party || this.role === 'idle' || this.role === 'joining') return;
    if (target === this.profile.id) return;
    this.swapWaiting = target;
    if (this.role === 'host') {
      this.pendingSwaps.set(target, this.profile.id);
      this.mesh.send(target, { t: 'swap-ask', requester: this.profile.id, requesterName: this.profile.name });
    } else {
      const host = hostId(this.party);
      if (host) this.mesh.send(host, { t: 'swap-request', target });
    }
    this.emit();
  }

  respondSwap(accept: boolean): void {
    const ask = this.swapAsk;
    if (!ask) return;
    this.swapAsk = null;
    if (this.role === 'host') {
      this.pendingSwaps.delete(this.profile.id);
      if (accept && this.party) this.applySwap(ask.requester, this.profile.id);
      else this.emit();
      return;
    }
    const host = this.party ? hostId(this.party) : undefined;
    if (host) this.mesh.send(host, { t: 'swap-answer', requester: ask.requester, accept });
    this.emit();
  }

  async toggleMic(): Promise<void> {
    const error = await this.voice.setMic(!this.voice.state.micOn);
    if (error) this.say(error);
  }

  toggleAll(): void {
    this.voice.setAll(!this.voice.state.allOn);
  }

  /** Local mute only: this device stops playing that player. */
  toggleMute(id: string): void {
    this.voice.setMuted(id, !this.voice.state.muted.includes(id));
  }

  addFriendById(id: string): void {
    const friendId = id.trim().toLowerCase();
    if (!isValidFriendId(friendId)) return this.say('That friend code is not valid.');
    if (friendId === this.profile.id) return this.say('That is your own code.');
    void this.sendTo(friendId, 'friend-request', { name: this.profile.name }).then((sent) =>
      this.say(sent ? 'Friend request sent.' : 'Could not send the request. Try again.'),
    );
  }

  acceptRequest(id: string): void {
    const request = this.requests.find((item) => item.id === id);
    if (!request) return;
    this.requests = this.requests.filter((item) => item.id !== id);
    this.friends = addFriend(this.friends, request);
    void this.sendTo(id, 'friend-accept', { name: this.profile.name });
    this.say(`${request.name} is now your friend.`);
  }

  /** Sends a party code to a friend. Needs a party open or joined. */
  inviteFriend(id: string): void {
    if (!this.roomCode) return this.say('Open or join a party first.');
    void this.sendTo(id, 'party-invite', { code: this.roomCode, name: this.profile.name }).then((sent) =>
      this.say(sent ? 'Invite sent.' : 'Could not send the invite. Try again.'),
    );
  }

  private tradeHandler: ((env: Envelope) => void) | null = null;

  /** Receives trade messages from friends. Only one trade view listens at a time. */
  onTrade(handler: ((env: Envelope) => void) | null): void {
    this.tradeHandler = handler;
  }

  /** Sends one trade message to a friend over the signaling channel. */
  sendTrade(friendId: string, t: string, body: unknown): void {
    void this.sendTo(friendId, t, body);
  }

  private me(): { id: string; name: string } {
    return { id: this.profile.id, name: this.profile.name };
  }

  private say(text: string | null): void {
    this.notice = text;
    this.emit();
  }

  private emit(): void {
    this.syncVoice();
    this.onChange();
  }

  /** Keeps voice links in line with the party. Solo and no party means no links. */
  private syncVoice(): void {
    const party = this.party;
    if (!party || this.role === 'idle' || this.role === 'joining') {
      this.voice.sync('solo', null, []);
      return;
    }
    const lineup = party.lineup ?? [];
    const teamOf = (id: string): string | null => {
      const slot = lineup.indexOf(id);
      return slot < 0 ? null : teamOfSlot(party.mode, slot);
    };
    // Positions come from the match. In the lobby every player sits at the origin.
    const origin = { x: 0, z: 0 };
    const self = { id: this.profile.id, team: teamOf(this.profile.id), position: origin };
    const peers = party.members
      .filter((member) => member.id !== this.profile.id)
      .map((member) => ({ id: member.id, team: teamOf(member.id), position: origin }));
    this.voice.sync(party.mode, self, peers);
  }

  private reset(notice: string | null): void {
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = undefined;
    this.seats.forEach((timer) => clearTimeout(timer));
    this.seats.clear();
    if (this.roomCode) this.signal.stop(topicFor('room', this.roomCode));
    this.roomCode = null;
    this.party = null;
    this.role = 'idle';
    this.connected.clear();
    this.swapAsk = null;
    this.swapWaiting = null;
    this.pendingSwaps.clear();
    this.mesh.dropAll();
    this.notice = notice;
    this.emit();
  }

  private async sendTo(id: string, t: string, body: unknown): Promise<boolean> {
    try {
      await this.signal.publish(topicFor('player', id), { v: 1, t, from: this.profile.id, body });
      return true;
    } catch {
      return false;
    }
  }

  private onArrival({ env, time }: Arrival): void {
    const age = Date.now() / 1000 - time;
    switch (env.t) {
      case 'join':
        if (this.role === 'host' && age <= JOIN_FRESH_SECONDS) this.onJoinRequest(env);
        return;
      case 'join-ok':
        this.onJoinAnswer(env);
        return;
      case 'offer':
        if (age <= FRESH_SECONDS && this.party?.members.some((member) => member.id === env.from)) {
          void this.mesh.accept(env, pathOf(env.body));
        }
        return;
      case 'answer':
        if (age <= FRESH_SECONDS) void this.mesh.takeAnswer(env);
        return;
      case 'friend-request':
        this.onFriendRequest(env);
        return;
      case 'friend-accept':
        this.onFriendAccept(env);
        return;
      case 'party-invite':
        this.onInvite(env);
        return;
      case 'trade-offer':
      case 'trade-confirm':
      case 'trade-close':
        if (age <= FRESH_SECONDS && this.tradeHandler) this.tradeHandler(env);
        return;
      case 'voice-offer':
      case 'voice-answer':
        if (age <= FRESH_SECONDS) void this.voice.handle(env);
        return;
      default:
        return;
    }
  }

  private onJoinRequest(env: Envelope): void {
    if (!this.party) return;
    const name = text(field(env.body, 'name'), 'Player');
    const outcome = join(this.party, env.from, name);
    if (!outcome.ok) {
      void this.sendTo(env.from, 'join-ok', { ok: false, error: outcome.error });
      return;
    }
    this.party = outcome.state;
    void this.sendTo(env.from, 'join-ok', { ok: true, state: this.party });
    this.seat(env.from);
    this.broadcast();
    this.emit();
  }

  private onJoinAnswer(env: Envelope): void {
    if (this.role !== 'joining' || this.party) return;
    const body = env.body;
    if (typeof body !== 'object' || body === null) return;
    const answer = body as { ok?: unknown; state?: unknown; error?: unknown };
    if (answer.ok !== true) {
      const error = answer.error as PartyError | undefined;
      return this.reset(error && ERROR_TEXT[error] ? ERROR_TEXT[error] : 'The party could not take you.');
    }
    if (!isPartyState(answer.state) || answer.state.code !== this.roomCode) return;
    if (this.joinTimer) clearTimeout(this.joinTimer);
    this.joinTimer = undefined;
    this.party = answer.state;
    const host = hostId(answer.state);
    if (!host) return this.reset('That party has no host.');
    this.say('Connecting to the host...');
    this.mesh.connect(host);
  }

  private onFriendRequest(env: Envelope): void {
    const name = text(field(env.body, 'name'), 'Player');
    const known = this.friends.some((friend) => friend.id === env.from);
    if (known || this.requests.some((item) => item.id === env.from)) return this.emit();
    this.requests = [...this.requests, { id: env.from, name }];
    this.say(`${name} sent you a friend request.`);
  }

  private onFriendAccept(env: Envelope): void {
    const name = text(field(env.body, 'name'), 'Player');
    this.friends = addFriend(this.friends, { id: env.from, name });
    this.say(`${name} accepted your friend request.`);
  }

  private onInvite(env: Envelope): void {
    const code = normalizeRoomCode(text(field(env.body, 'code')));
    if (!code) return;
    const fromName = text(field(env.body, 'name'), 'A friend');
    if (this.invites.some((item) => item.code === code && item.from === env.from)) return;
    this.invites = [{ code, from: env.from, fromName }, ...this.invites].slice(0, 20);
    this.say(`${fromName} invited you to party ${code}.`);
  }

  private onLinkOpen(peer: string, _path: Path): void {
    this.connected.add(peer);
    if (this.role === 'host') {
      const timer = this.seats.get(peer);
      if (timer) clearTimeout(timer);
      this.seats.delete(peer);
      if (this.party) this.mesh.send(peer, { t: 'state', state: this.party });
    } else if (this.role === 'joining' && this.party && peer === hostId(this.party)) {
      this.role = 'member';
      this.say(`Joined party ${this.party.code}.`);
    }
    this.emit();
  }

  private onLinkMessage(peer: string, data: unknown): void {
    if (typeof data !== 'object' || data === null) return;
    const message = data as { t?: unknown; [key: string]: unknown };
    if (this.role === 'host') this.onHostMessage(peer, message);
    else this.onMemberMessage(peer, message);
  }

  private onHostMessage(peer: string, message: { t?: unknown; [key: string]: unknown }): void {
    if (!this.party) return;
    switch (message.t) {
      case 'bye':
        this.removeMember(peer);
        return;
      case 'swap-request': {
        const target = text(message.target);
        const requester = this.party.members.find((member) => member.id === peer);
        if (!requester || !this.party.members.some((member) => member.id === target) || target === peer) return;
        this.pendingSwaps.set(target, peer);
        if (target === this.profile.id) {
          this.swapAsk = { requester: peer, requesterName: requester.name };
          this.emit();
        } else {
          this.mesh.send(target, { t: 'swap-ask', requester: peer, requesterName: requester.name });
        }
        return;
      }
      case 'swap-answer': {
        const requester = this.pendingSwaps.get(peer);
        this.pendingSwaps.delete(peer);
        if (requester && message.accept === true) this.applySwap(requester, peer);
        return;
      }
      default:
        return;
    }
  }

  private onMemberMessage(peer: string, message: { t?: unknown; [key: string]: unknown }): void {
    if (!this.party || peer !== hostId(this.party)) return;
    switch (message.t) {
      case 'state':
        if (!isPartyState(message.state)) return;
        this.party = message.state;
        this.swapWaiting = null;
        if (!this.party.members.some((member) => member.id === this.profile.id)) {
          return this.reset('You are no longer in that party.');
        }
        this.emit();
        return;
      case 'swap-ask': {
        const requester = text(message.requester);
        if (requester) this.swapAsk = { requester, requesterName: text(message.requesterName, 'A player') };
        this.emit();
        return;
      }
      case 'bye':
        this.hostGone();
        return;
      default:
        return;
    }
  }

  private onLinkClosed(peer: string, wasOpen: boolean): void {
    this.connected.delete(peer);
    if (this.role === 'host') {
      this.removeMember(peer);
      return;
    }
    if (!this.party || peer !== hostId(this.party)) {
      this.emit();
      return;
    }
    if (this.role === 'joining' && !wasOpen) {
      return this.reset('Could not connect to the host. Try again.');
    }
    this.hostGone();
  }

  /** The host left or dropped. The next member in join order takes over. */
  private hostGone(): void {
    if (!this.party) return;
    const previous = hostId(this.party);
    if (!previous) return this.reset(null);
    this.mesh.drop(previous);
    this.connected.delete(previous);
    const next = leave(this.party, previous);
    if (next.members.length === 0) return this.reset(null);
    this.party = next;
    const newHost = hostId(next);
    if (!newHost) return this.reset(null);
    if (newHost === this.profile.id) {
      this.role = 'host';
      this.say('The host left. You are the host now.');
      next.members.forEach((member) => {
        if (member.id !== this.profile.id) this.seat(member.id);
      });
      this.broadcast();
    } else {
      this.role = 'member';
      this.say('The host left. Reconnecting to the new host.');
      this.mesh.connect(newHost);
    }
    this.emit();
  }

  private removeMember(id: string): void {
    if (!this.party || !this.party.members.some((member) => member.id === id)) return;
    const timer = this.seats.get(id);
    if (timer) clearTimeout(timer);
    this.seats.delete(id);
    this.party = leave(this.party, id);
    this.broadcast();
    this.emit();
  }

  /** Gives a joining player a short time to connect, then frees the place. */
  private seat(id: string): void {
    const timer = setTimeout(() => {
      this.seats.delete(id);
      if (!this.connected.has(id)) this.removeMember(id);
    }, ONLINE.joinSeatMs);
    this.seats.set(id, timer);
  }

  private applySwap(first: string, second: string): void {
    if (!this.party) return;
    const outcome = swapSlots(this.party, first, second);
    if (!outcome.ok) return this.say(ERROR_TEXT[outcome.error]);
    this.party = outcome.state;
    this.broadcast();
    this.emit();
  }

  private broadcast(): void {
    if (!this.party) return;
    const payload = { t: 'state', state: this.party };
    this.party.members.forEach((member) => {
      if (member.id !== this.profile.id) this.mesh.send(member.id, payload);
    });
  }
}

function field(body: unknown, key: string): unknown {
  return typeof body === 'object' && body !== null ? (body as Record<string, unknown>)[key] : undefined;
}

function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function pathOf(body: unknown): Path {
  return field(body, 'ice') === 'turn' ? 'turn' : 'direct';
}

function isPartyState(value: unknown): value is PartyState {
  if (typeof value !== 'object' || value === null) return false;
  const state = value as Partial<PartyState>;
  return (
    typeof state.code === 'string' &&
    typeof state.mode === 'string' &&
    state.mode in MODES &&
    Array.isArray(state.members) &&
    typeof state.started === 'boolean'
  );
}
