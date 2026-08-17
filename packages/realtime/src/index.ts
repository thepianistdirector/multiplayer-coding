export interface RealtimeEnvelope<T = unknown> {
  v: 1;
  type: string;
  room: string;
  at: number;
  payload: T;
}

export interface RealtimeTransport {
  publish<T>(room: string, type: string, payload: T): Promise<void>;
  subscribe(room: string, handler: (event: RealtimeEnvelope) => void): () => void;
  presence(room: string): string[];
  join(room: string, userId: string): void;
  leave(room: string, userId: string): void;
}

export function createInProcessRealtime(): RealtimeTransport {
  const rooms = new Map<string, Set<(event: RealtimeEnvelope) => void>>();
  const presence = new Map<string, Set<string>>();
  return {
    async publish(room, type, payload) {
      const event: RealtimeEnvelope = { v: 1, type, room, at: Date.now(), payload };
      for (const handler of rooms.get(room) ?? []) handler(event);
    },
    subscribe(room, handler) {
      const set = rooms.get(room) ?? new Set();
      set.add(handler);
      rooms.set(room, set);
      return () => set.delete(handler);
    },
    presence(room) {
      return [...(presence.get(room) ?? [])];
    },
    join(room, userId) {
      const set = presence.get(room) ?? new Set();
      set.add(userId);
      presence.set(room, set);
    },
    leave(room, userId) {
      presence.get(room)?.delete(userId);
    },
  };
}
