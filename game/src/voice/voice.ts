import { ONLINE, type ModeId } from '../data/config';
import type { GroundPoint } from '../match/match';
import { gathered, trimSdp } from '../online/mesh';
import { topicFor, type Signaling, type Envelope } from '../online/signaling';
import { canHear, type VoiceSide } from './policy';

/**
 * Voice chat over WebRTC audio. Every pair of party members has one audio
 * connection. The side with the smaller id makes the offer, so the two sides
 * never offer at the same time. Opus is the default WebRTC audio codec.
 *
 * Who hears whom is decided by canHear() in policy.ts. A sender that is not
 * allowed to be heard by a peer gets no track for that peer (replaceTrack
 * with null). Local mute only changes playback on this device.
 */

export interface VoicePeer {
  id: string;
  team: string | null;
  position: GroundPoint;
}

interface Link {
  remoteId: string;
  initiator: boolean;
  pc: RTCPeerConnection;
  sender: RTCRtpSender;
  audio: HTMLAudioElement;
}

export class VoiceRoom {
  private mode: ModeId = 'solo';
  private self: VoicePeer | null = null;
  private peers: VoicePeer[] = [];
  private micTrack: MediaStreamTrack | null = null;
  private micOn = false;
  private allOn = false;
  private readonly muted = new Set<string>();
  private readonly links = new Map<string, Link>();

  constructor(
    private readonly localId: string,
    private readonly signal: Signaling,
    private readonly onChange: () => void,
  ) {}

  get state(): { micOn: boolean; allOn: boolean; muted: string[] } {
    return { micOn: this.micOn, allOn: this.allOn, muted: [...this.muted] };
  }

  /** Brings the connections in line with the party. Pass null to close everything. */
  sync(mode: ModeId, self: VoicePeer | null, peers: VoicePeer[]): void {
    this.mode = mode;
    this.self = self;
    this.peers = peers;
    if (!self || mode === 'solo') {
      this.closeAll();
      return;
    }
    const wanted = new Set(peers.map((peer) => peer.id));
    for (const remoteId of [...this.links.keys()]) {
      if (!wanted.has(remoteId)) this.closeLink(remoteId);
    }
    for (const peer of peers) {
      if (!this.links.has(peer.id)) this.openLink(peer.id);
    }
    this.applyGate();
  }

  /** Turns the microphone on or off. Returns an error text when the device refuses. */
  async setMic(on: boolean): Promise<string | null> {
    if (!on) {
      this.micTrack?.stop();
      this.micTrack = null;
      this.micOn = false;
      this.applyGate();
      this.onChange();
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      this.micTrack = stream.getAudioTracks()[0] ?? null;
      if (!this.micTrack) return 'No microphone was found.';
      this.micOn = true;
      this.applyGate();
      this.onChange();
      return null;
    } catch {
      return 'The microphone is blocked. Allow it in the browser and try again.';
    }
  }

  /** The "All" button: teammates always hear, and this turns on enemies hearing too. */
  setAll(on: boolean): void {
    this.allOn = on;
    this.applyGate();
    this.onChange();
  }

  /** Local mute for one player. Only this device stops hearing them. */
  setMuted(peer: string, on: boolean): void {
    if (on) this.muted.add(peer);
    else this.muted.delete(peer);
    const link = this.links.get(peer);
    if (link) link.audio.muted = on;
    this.onChange();
  }

  /** Handles an offer or answer that arrived through signaling. */
  async handle(env: Envelope): Promise<void> {
    const sdp = sdpOf(env.body);
    if (!sdp || !this.peers.some((peer) => peer.id === env.from)) return;
    const link = this.links.get(env.from) ?? this.openLink(env.from, false);
    try {
      if (env.t === 'voice-offer') {
        await link.pc.setRemoteDescription({ type: 'offer', sdp });
        await link.pc.setLocalDescription(await link.pc.createAnswer());
        await gathered(link.pc);
        await this.publish(env.from, 'voice-answer', link.pc.localDescription?.sdp ?? '');
      } else if (env.t === 'voice-answer' && link.pc.signalingState === 'have-local-offer') {
        await link.pc.setRemoteDescription({ type: 'answer', sdp });
      }
    } catch {
      this.closeLink(env.from);
    }
  }

  closeAll(): void {
    for (const remoteId of [...this.links.keys()]) this.closeLink(remoteId);
    this.micTrack?.stop();
    this.micTrack = null;
    this.micOn = false;
  }

  private openLink(remoteId: string, forceInitiator?: boolean): Link {
    const pc = new RTCPeerConnection({ iceServers: [{ urls: [...ONLINE.stunUrls] }] });
    const transceiver = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.muted.has(remoteId);
    pc.ontrack = (event) => {
      audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
      void audio.play().catch(() => undefined);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') this.closeLink(remoteId);
    };
    const link: Link = {
      remoteId,
      initiator: forceInitiator ?? this.localId < remoteId,
      pc,
      sender: transceiver.sender,
      audio,
    };
    this.links.set(remoteId, link);
    if (link.initiator) void this.offer(link);
    return link;
  }

  private async offer(link: Link): Promise<void> {
    try {
      await link.pc.setLocalDescription(await link.pc.createOffer());
      await gathered(link.pc);
      await this.publish(link.remoteId, 'voice-offer', link.pc.localDescription?.sdp ?? '');
    } catch {
      this.closeLink(link.remoteId);
    }
  }

  private async publish(to: string, t: string, sdp: string): Promise<void> {
    await this.signal.publish(topicFor('player', to), {
      v: 1,
      t,
      from: this.localId,
      body: { sdp: trimSdp(sdp) },
    });
  }

  private closeLink(remoteId: string): void {
    const link = this.links.get(remoteId);
    if (!link) return;
    link.pc.close();
    link.audio.pause();
    link.audio.srcObject = null;
    this.links.delete(remoteId);
  }

  /** Each sender gets the microphone only for peers who are allowed to hear it. */
  private applyGate(): void {
    if (!this.self) return;
    const speaker = this.side(this.self.id, this.self.team, this.self.position, false);
    speaker.micOn = this.micOn;
    speaker.broadcastAll = this.allOn;
    for (const link of this.links.values()) {
      const peer = this.peers.find((entry) => entry.id === link.remoteId);
      if (!peer) continue;
      const listener = this.side(peer.id, peer.team, peer.position, false);
      const allowed = this.micTrack !== null && canHear(this.mode, speaker, listener);
      void link.sender.replaceTrack(allowed ? this.micTrack : null).catch(() => undefined);
    }
  }

  private side(id: string, team: string | null, position: GroundPoint, micOn: boolean): VoiceSide {
    return { id, team, position, micOn, broadcastAll: false, muted: new Set() };
  }
}

function sdpOf(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const sdp = (body as { sdp?: unknown }).sdp;
  return typeof sdp === 'string' ? sdp : null;
}

