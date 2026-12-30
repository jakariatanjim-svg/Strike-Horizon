import { ONLINE } from '../data/config';

/** One message on the wire. Every field is checked again on arrival. */
export interface Envelope {
  v: 1;
  /** Message type, such as "join", "offer" or "friend-request". */
  t: string;
  /** Sender's player id. */
  from: string;
  body?: unknown;
}

export interface Arrival {
  env: Envelope;
  /** Service message id, used to drop repeats. */
  id: string;
  /** Unix seconds, set by the service. */
  time: number;
}

/** A topic is a room (by room code) or a player (by player id). */
export type Channel = 'room' | 'player';

/** Stay well under the service's 4,096-byte message limit. */
const MAX_BYTES = 3800;
const MAX_REMEMBERED = 1000;

export function topicFor(channel: Channel, id: string): string {
  return `${ONLINE.topicPrefix}-${channel === 'room' ? 'r' : 'p'}-${id}`;
}

export function isEnvelope(value: unknown): value is Envelope {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Partial<Envelope>;
  return candidate.v === 1 && typeof candidate.t === 'string' && typeof candidate.from === 'string';
}

/**
 * Publishes and reads short messages through ntfy.sh, a free public service
 * with no account. Messages are read with server-sent events.
 */
export class Signaling {
  private readonly sources = new Map<string, EventSource>();
  private readonly seen = new Set<string>();

  constructor(private readonly onArrival: (arrival: Arrival) => void) {}

  /** Starts reading a topic. `since` replays cached messages, such as "1h". */
  listen(topic: string, since?: string): void {
    if (this.sources.has(topic)) return;
    const query = since ? `?since=${encodeURIComponent(since)}` : '';
    const source = new EventSource(`${ONLINE.signalingBase}/${topic}/sse${query}`);
    source.addEventListener('message', (event: MessageEvent<string>) => this.receive(event.data));
    this.sources.set(topic, source);
  }

  stop(topic: string): void {
    this.sources.get(topic)?.close();
    this.sources.delete(topic);
  }

  async publish(topic: string, env: Envelope): Promise<void> {
    const body = JSON.stringify(env);
    if (new TextEncoder().encode(body).length > MAX_BYTES) {
      throw new Error('Message is too large for the signaling service');
    }
    const response = await fetch(`${ONLINE.signalingBase}/${topic}`, { method: 'POST', body });
    if (!response.ok) throw new Error(`Signaling service answered ${response.status}`);
  }

  close(): void {
    this.sources.forEach((source) => source.close());
    this.sources.clear();
  }

  private receive(data: string): void {
    let frame: { id?: unknown; time?: unknown; event?: unknown; message?: unknown };
    try {
      frame = JSON.parse(data);
    } catch {
      return;
    }
    if (frame.event !== 'message' || typeof frame.message !== 'string') return;
    const id = typeof frame.id === 'string' ? frame.id : '';
    if (!id || this.seen.has(id)) return;
    this.seen.add(id);
    if (this.seen.size > MAX_REMEMBERED) this.seen.clear();

    let env: unknown;
    try {
      env = JSON.parse(frame.message);
    } catch {
      return;
    }
    if (!isEnvelope(env)) return;
    this.onArrival({ env, id, time: typeof frame.time === 'number' ? frame.time : 0 });
  }
}
