"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AppTabs } from "@/components/app-tabs";
import { audioIsCached, cacheSessionAudio, dropCachedAudio } from "@/components/audio-cache";
import { useAuth } from "@/lib/auth-context";
import { readSessionList, writeSessionList, type CachedSession } from "@/lib/session-list-cache";
import styles from "@/app/library/library.module.css";

type Segment = "history" | "downloads" | "saved";

type Item = CachedSession;

const SEGMENTS: { id: Segment; label: string }[] = [
  { id: "history", label: "History" },
  { id: "downloads", label: "Downloads" },
  { id: "saved", label: "Favorite" },
];

function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${minutes} min`;
}

function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const minutes = Math.round((Date.now() - then) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function groupName(iso: string): "Today" | "Yesterday" | "This week" | "Earlier" {
  const date = new Date(iso);
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const diff = (start.getTime() - day.getTime()) / 86400000;
  if (diff < 1) return "Today";
  if (diff < 2) return "Yesterday";
  if (diff < 7) return "This week";
  return "Earlier";
}

export default function LibraryPage() {
  const router = useRouter();
  const { user, loading: authLoading } = useAuth();
  const opening = readSessionList("history");
  const knownOpening = (opening?.items.length ?? 0) > 0;
  const [segment, setSegment] = useState<Segment>("history");
  const [items, setItems] = useState<Item[]>(() => (knownOpening ? opening!.items : []));
  const [cursor, setCursor] = useState<string | null>(() => (knownOpening ? opening!.nextCursor : null));
  const [paid, setPaid] = useState(() => opening?.paid ?? true);
  const [loading, setLoading] = useState(!knownOpening);
  const [ready, setReady] = useState(knownOpening);
  const [failed, setFailed] = useState(false);
  const [cached, setCached] = useState<Record<string, boolean>>({});
  const [menuId, setMenuId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const loadingMore = useRef(false);
  const requestId = useRef(0);
  const hold = useRef<number | null>(null);
  const skipClick = useRef(false);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!authLoading && !user) {
      router.replace(`/auth/login?next=${encodeURIComponent("/app/library")}`);
    }
  }, [authLoading, user, router]);

  const load = useCallback(
    async (nextSegment: Segment, nextCursor: string | null, replace: boolean) => {
      if (!replace && loadingMore.current) return;
      const id = ++requestId.current;
      loadingMore.current = true;
      const known = (readSessionList(nextSegment)?.items.length ?? 0) > 0;
      if (replace && !known) {
        setLoading(true);
        setReady(false);
      }
      setFailed(false);
      try {
        const params = new URLSearchParams({ segment: nextSegment });
        if (nextCursor) params.set("cursor", nextCursor);
        const response = await fetch(`/api/sessions?${params.toString()}`);
        if (id !== requestId.current) return;
        if (!response.ok) throw new Error("load failed");
        const body = (await response.json()) as {
          paid: boolean;
          items: Item[];
          nextCursor: string | null;
        };
        if (id !== requestId.current) return;
        const list = { paid: body.paid, items: body.items, nextCursor: body.nextCursor };
        if (replace) writeSessionList(nextSegment, list);
        setPaid(body.paid);
        setCursor(body.nextCursor);
        setItems((current) => (replace ? body.items : [...current, ...body.items]));
        setReady(true);
        setLoading(false);
        const flags = await Promise.all(
          body.items.map(async (item) => [item.id, await audioIsCached(item.id)] as const),
        );
        if (id !== requestId.current) return;
        setCached((current) => {
          const next = replace ? {} : { ...current };
          for (const [id, hit] of flags) next[id] = hit;
          return next;
        });
      } catch (error) {
        if (id !== requestId.current) return;
        console.error("[library] load failed:", error);
        setFailed(true);
      } finally {
        if (id === requestId.current) {
          loadingMore.current = false;
          setLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const cached = readSessionList(segment);
    if (cached && cached.items.length > 0) {
      setItems(cached.items);
      setCursor(cached.nextCursor);
      setPaid(cached.paid);
      setReady(true);
      setLoading(false);
    } else {
      setItems([]);
      setCursor(null);
      setReady(false);
      setLoading(true);
    }
    void load(segment, null, true);
  }, [segment, load]);

  useEffect(() => {
    const node = sentinel.current;
    if (!node || !cursor) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        void load(segment, cursor, false);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [cursor, segment, load]);

  const groups = useMemo(() => {
    if (segment !== "history") return [];
    const order = ["Today", "Yesterday", "This week", "Earlier"] as const;
    return order
      .map((name) => ({
        name,
        items: items.filter((item) => groupName(item.createdAt) === name),
      }))
      .filter((group) => group.items.length > 0);
  }, [items, segment]);

  function openPlayer(id: string) {
    router.push(`/app/player?session=${id}`);
  }

  async function patch(id: string, body: Record<string, boolean | number>) {
    const response = await fetch(`/api/sessions/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error("update failed");
  }

  async function toggleSaved(item: Item) {
    const next = !item.savedAt;
    await patch(item.id, { saved: next });
    setItems((current) =>
      current
        .map((row) =>
          row.id === item.id ? { ...row, savedAt: next ? new Date().toISOString() : null } : row,
        )
        .filter((row) => segment !== "saved" || row.savedAt),
    );
    setMenuId(null);
  }

  async function toggleDownload(item: Item) {
    if (!paid) {
      setMenuId(null);
      setSegment("downloads");
      return;
    }
    if (item.downloadedAt) {
      await dropCachedAudio(item.id);
      await patch(item.id, { downloaded: false });
      setCached((current) => ({ ...current, [item.id]: false }));
      setItems((current) =>
        current
          .map((row) => (row.id === item.id ? { ...row, downloadedAt: null } : row))
          .filter((row) => segment !== "downloads" || row.downloadedAt),
      );
    } else {
      const ok = await cacheSessionAudio(item.id);
      if (!ok) return;
      await patch(item.id, { downloaded: true });
      setCached((current) => ({ ...current, [item.id]: true }));
      setItems((current) =>
        current.map((row) =>
          row.id === item.id ? { ...row, downloadedAt: new Date().toISOString() } : row,
        ),
      );
    }
    setMenuId(null);
  }

  async function removeSession(id: string) {
    await dropCachedAudio(id);
    const response = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
    if (!response.ok) return;
    setItems((current) => current.filter((row) => row.id !== id));
    setConfirmId(null);
    setMenuId(null);
  }

  async function regenerate(id: string) {
    const response = await fetch(`/api/sessions/${id}/regenerate`, { method: "POST" });
    if (!response.ok) return;
    setItems((current) =>
      current.map((row) =>
        row.id === id ? { ...row, available: true, audioUrl: `/api/sessions/${id}/audio` } : row,
      ),
    );
    setMenuId(null);
  }

  async function recache(item: Item) {
    const ok = await cacheSessionAudio(item.id);
    if (ok) setCached((current) => ({ ...current, [item.id]: true }));
  }

  function rowStatus(item: Item): string | null {
    if (!item.available) return "Unavailable";
    if (!item.downloadedAt) return null;
    return cached[item.id] ? "Available offline" : "Not on this device";
  }

  function onPointerDown(id: string) {
    skipClick.current = false;
    hold.current = window.setTimeout(() => {
      skipClick.current = true;
      setMenuId(id);
    }, 500);
  }

  function onPointerUp() {
    if (hold.current) window.clearTimeout(hold.current);
  }

  const menuItem = items.find((item) => item.id === menuId) ?? null;

  function renderRow(item: Item, timeIso: string) {
    const status = rowStatus(item);
    return (
      <div
        key={item.id}
        className={styles.row}
        onPointerDown={() => segment !== "downloads" && onPointerDown(item.id)}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
        onClick={() => {
          if (skipClick.current) {
            skipClick.current = false;
            return;
          }
          if (!item.available) return;
          if (item.downloadedAt && !cached[item.id]) {
            void recache(item);
            return;
          }
          openPlayer(item.id);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") openPlayer(item.id);
        }}
        role="button"
        tabIndex={0}
      >
        <div className={styles.rowText}>
          <p className={styles.title}>{item.title}</p>
          <p className={styles.meta}>
            {segment === "downloads"
              ? `${formatBytes(item.audioBytes)} · ${status ?? "Available offline"}`
              : `${relativeTime(timeIso)}${status ? ` · ${status}` : ""}`}
          </p>
        </div>
        <span className={styles.duration}>{formatDuration(item.durationSec)}</span>
        {segment === "downloads" ? (
          <button
            type="button"
            className={styles.remove}
            onClick={(event) => {
              event.stopPropagation();
              setConfirmId(item.id);
            }}
          >
            Delete
          </button>
        ) : !item.available ? (
          <button
            type="button"
            className={styles.remove}
            onClick={(event) => {
              event.stopPropagation();
              void regenerate(item.id);
            }}
          >
            Regenerate
          </button>
        ) : (
          <span className={styles.play} aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 12 12">
              <path d="M3.2 1.6v8.8L10.4 6z" fill="currentColor" />
            </svg>
          </span>
        )}
      </div>
    );
  }

  return (
    <div className={styles.page}>
      <div className={styles.column}>
      <button type="button" className={styles.back} aria-label="Back" onClick={() => router.push("/app")}>
        ←
      </button>
      <h1 className={styles.heading}>Library</h1>
      <div className={styles.switcher} role="group" aria-label="Library">
        {SEGMENTS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={styles.switch}
            aria-pressed={segment === item.id}
            onClick={() => setSegment(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {failed ? (
        <div>
          <p className={styles.note}>Couldn't load this.</p>
          <button type="button" className={styles.action} onClick={() => void load(segment, null, true)}>
            Retry
          </button>
        </div>
      ) : null}
      {ready && !loading && !failed && segment === "downloads" && !paid ? (
        <div>
          <p className={styles.note}>Offline listening is part of the paid plan.</p>
          <button type="button" className={styles.action} onClick={() => router.push("/subscription")}>
            Upgrade
          </button>
        </div>
      ) : null}
      {ready && !loading && !failed && segment === "history" && items.length === 0 ? (
        <div>
          <p className={styles.note}>Nothing here yet.</p>
          <button type="button" className={styles.action} onClick={() => router.push("/app")}>
            Create your first session
          </button>
        </div>
      ) : null}
      {ready && !loading && !failed && segment === "downloads" && paid && items.length === 0 ? (
        <p className={styles.note}>Downloads you keep will show up here.</p>
      ) : null}
      {ready && !loading && !failed && segment === "saved" && items.length === 0 ? (
        <p className={styles.note}>Tap the bookmark on any session to keep it here.</p>
      ) : null}
      {!failed && segment === "history"
        ? groups.map((group) => (
            <section key={group.name} className={styles.group}>
              <h2 className={styles.groupTitle}>{group.name}</h2>
              {group.items.map((item) => renderRow(item, item.createdAt))}
            </section>
          ))
        : null}
      {!failed && segment === "downloads" && paid
        ? items.map((item) => renderRow(item, item.downloadedAt ?? item.createdAt))
        : null}
      {!failed && segment === "saved"
        ? items.map((item) => renderRow(item, item.savedAt ?? item.createdAt))
        : null}
      <div ref={sentinel} />
      {menuItem ? (
        <div className={styles.menuRoot}>
          <button type="button" className={styles.menuBackdrop} aria-label="Close" onClick={() => setMenuId(null)} />
          <div className={styles.menu} role="menu">
            {segment === "history" ? (
              <button type="button" onClick={() => void toggleSaved(menuItem)}>
                {menuItem.savedAt ? "Remove from saved" : "Save"}
              </button>
            ) : (
              <button type="button" onClick={() => void toggleSaved(menuItem)}>
                Remove from saved
              </button>
            )}
            <button type="button" onClick={() => void toggleDownload(menuItem)}>
              {menuItem.downloadedAt ? "Remove download" : "Download"}
            </button>
            <button type="button" onClick={() => setConfirmId(menuItem.id)}>
              Delete
            </button>
            {segment === "history" ? (
              <button type="button" onClick={() => void regenerate(menuItem.id)}>
                Regenerate
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {confirmId ? (
        <div className={styles.confirm} role="dialog" aria-label="Delete session">
          <p>Delete this session?</p>
          <button type="button" onClick={() => void removeSession(confirmId)}>
            Delete
          </button>
          <button type="button" className={styles.cancel} onClick={() => setConfirmId(null)}>
            Cancel
          </button>
        </div>
      ) : null}
      </div>
      <AppTabs />
    </div>
  );
}
