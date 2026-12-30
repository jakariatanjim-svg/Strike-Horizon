import { ONLINE } from '../data/config';
import { Signaling, topicFor, type Envelope } from './signaling';

/** How a link reached its peer. The ladder tries direct first, then TURN. */
export type Path = 'direct' | 'turn';

export interface MeshHandlers {
  open(peer: string, path: Path): void;
  message(peer: string, data: unknown): void;
  /** `wasOpen` is false when the link never came up. */
  closed(peer: string, wasOpen: boolean): void;
}

const LADDER: readonly Path[] = ['direct', 'turn'];
const GATHER_MS = 4000;

interface Link {
  peer: string;
  initiator: boolean;
  pc: RTCPeerConnection | null;
  channel: RTCDataChannel | null;
  rung: number;
  open: boolean;
  dead: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
}

/**
 * WebRTC data links, one per peer, in a star: members connect to the host, and
 * the joining side always makes the offer. Each link tries the ladder in order.
 * A failed attempt is retried at the next rung, and the link is closed after the last.
 */
export class Mesh {
  private readonly links = new Map<string, Link>();

  constructor(
    private readonly localId: string,
    private readonly signal: Signaling,
    private readonly handlers: MeshHandlers,
  ) {}

  /** Starts a link to a peer. This side makes the offer. */
  connect(peer: string): void {
    this.drop(peer);
    const link: Link = { peer, initiator: true, pc: null, channel: null, rung: 0, open: false, dead: false, timer: undefined };
    this.links.set(peer, link);
    void this.attempt(link);
  }

  /** Answers an offer from a peer. */
  async accept(env: Envelope, path: Path): Promise<void> {
    this.drop(env.from);
    const link: Link = { peer: env.from, initiator: false, pc: null, channel: null, rung: 0, open: false, dead: false, timer: undefined };
    this.links.set(env.from, link);
    try {
      const pc = await this.peerConnection(path);
      link.pc = pc;
      pc.ondatachannel = (event) => this.bind(link, event.channel, path);
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') this.close(link, true);
      };
      const offer = offerSdp(env.body);
      if (!offer) throw new Error('Offer has no SDP');
      await pc.setRemoteDescription({ type: 'offer', sdp: offer });
      await pc.setLocalDescription(await pc.createAnswer());
      await gathered(pc);
      await this.signal.publish(topicFor('player', env.from), {
        v: 1,
        t: 'answer',
        from: this.localId,
        body: { sdp: trimSdp(pc.localDescription?.sdp ?? '') },
      });
    } catch {
      this.close(link, false);
    }
  }

  /** Applies the answer to one of our offers. */
  async takeAnswer(env: Envelope): Promise<void> {
    const link = this.links.get(env.from);
    const sdp = offerSdp(env.body);
    if (!link?.pc || !sdp || link.pc.remoteDescription) return;
    try {
      await link.pc.setRemoteDescription({ type: 'answer', sdp });
    } catch {
      this.fail(link);
    }
  }

  send(peer: string, data: unknown): boolean {
    const channel = this.links.get(peer)?.channel;
    if (!channel || channel.readyState !== 'open') return false;
    channel.send(JSON.stringify(data));
    return true;
  }

  isOpen(peer: string): boolean {
    return this.links.get(peer)?.open === true;
  }

  /** Closes a link without telling the handlers. Used on a voluntary leave. */
  drop(peer: string): void {
    const link = this.links.get(peer);
    if (!link) return;
    link.dead = true;
    this.teardown(link);
    this.links.delete(peer);
  }

  dropAll(): void {
    [...this.links.keys()].forEach((peer) => this.drop(peer));
  }

  private async attempt(link: Link): Promise<void> {
    if (link.dead) return;
    const path = LADDER[link.rung];
    this.teardown(link);
    try {
      const pc = await this.peerConnection(path);
      link.pc = pc;
      const channel = pc.createDataChannel('game', { ordered: true });
      this.bind(link, channel, path);
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') this.fail(link);
      };
      await pc.setLocalDescription(await pc.createOffer());
      await gathered(pc);
      await this.signal.publish(topicFor('player', link.peer), {
        v: 1,
        t: 'offer',
        from: this.localId,
        body: { sdp: trimSdp(pc.localDescription?.sdp ?? ''), ice: path },
      });
      link.timer = setTimeout(() => {
        if (!link.open) this.fail(link);
      }, ONLINE.attemptMs);
    } catch {
      this.fail(link);
    }
  }

  private fail(link: Link): void {
    if (link.dead || link.open) return;
    this.teardown(link);
    if (link.initiator && link.rung + 1 < LADDER.length) {
      link.rung += 1;
      void this.attempt(link);
      return;
    }
    this.close(link, false);
  }

  private close(link: Link, wasOpen: boolean): void {
    if (link.dead) return;
    link.dead = true;
    this.teardown(link);
    this.links.delete(link.peer);
    this.handlers.closed(link.peer, wasOpen);
  }

  private bind(link: Link, channel: RTCDataChannel, path: Path): void {
    link.channel = channel;
    channel.onopen = () => {
      if (link.dead) return;
      link.open = true;
      clearTimeout(link.timer);
      this.handlers.open(link.peer, path);
    };
    channel.onmessage = (event: MessageEvent<string>) => {
      try {
        this.handlers.message(link.peer, JSON.parse(event.data));
      } catch {
        // A message that is not JSON is ignored.
      }
    };
    channel.onclose = () => {
      if (link.dead) return;
      if (link.open) this.close(link, true);
      else if (link.initiator) this.fail(link);
      else this.close(link, false);
    };
  }

  private teardown(link: Link): void {
    clearTimeout(link.timer);
    link.timer = undefined;
    link.channel?.close();
    link.pc?.close();
    link.channel = null;
    link.pc = null;
    link.open = false;
  }

  private async peerConnection(path: Path): Promise<RTCPeerConnection> {
    const iceServers: RTCIceServer[] = [{ urls: [...ONLINE.stunUrls] }];
    if (path === 'turn') iceServers.push(await turnCredentials(this.localId));
    return new RTCPeerConnection({ iceServers, iceTransportPolicy: path === 'turn' ? 'relay' : 'all' });
  }
}

/**
 * TURN REST credentials for the Open Relay shared secret: the username carries an
 * expiry time, and the password is an HMAC-SHA1 of the username under the secret.
 */
async function turnCredentials(localId: string): Promise<RTCIceServer> {
  const expiry = Math.floor(Date.now() / 1000) + ONLINE.turnCredentialSeconds;
  const username = `${expiry}:${localId}`;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(ONLINE.turnSecret),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(username)));
  let binary = '';
  signature.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return { urls: [...ONLINE.turnUrls], username, credential: btoa(binary) };
}

/** Waits until the candidates are gathered, so one message holds the whole SDP. */
export function gathered(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    const finish = (): void => {
      pc.removeEventListener('icegatheringstatechange', check);
      resolve();
    };
    const check = (): void => {
      if (pc.iceGatheringState === 'complete') finish();
    };
    pc.addEventListener('icegatheringstatechange', check);
    setTimeout(finish, GATHER_MS);
  });
}

/** Drops TCP candidates to keep the message small. UDP and TURN candidates remain. */
export function trimSdp(sdp: string): string {
  return sdp
    .split('\r\n')
    .filter((line) => !(line.startsWith('a=candidate:') && /\stcp\s/i.test(line)))
    .join('\r\n');
}

function offerSdp(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const sdp = (body as { sdp?: unknown }).sdp;
  return typeof sdp === 'string' ? sdp : null;
}
