export type CachedSession = {
  id: string;
  title: string;
  durationSec: number;
  createdAt: string;
  savedAt: string | null;
  downloadedAt: string | null;
  playPositionSec: number;
  audioUrl: string | null;
  audioBytes: number | null;
  available: boolean;
};

export type CachedSessionList = {
  paid: boolean;
  items: CachedSession[];
  nextCursor: string | null;
};

const lists = new Map<string, CachedSessionList>();

export function readSessionList(segment: string): CachedSessionList | null {
  return lists.get(segment) ?? null;
}

export function writeSessionList(segment: string, list: CachedSessionList): void {
  lists.set(segment, list);
}
