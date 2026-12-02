"use client";

import { useEffect } from "react";

const CACHE = "forme-audio-v1";

export function audioCacheUrl(sessionId: string): string {
  return `/api/sessions/${sessionId}/audio`;
}

export async function audioIsCached(sessionId: string): Promise<boolean> {
  if (typeof caches === "undefined") return false;
  const cache = await caches.open(CACHE);
  const hit = await cache.match(audioCacheUrl(sessionId));
  return Boolean(hit);
}

export async function cacheSessionAudio(sessionId: string): Promise<boolean> {
  const url = audioCacheUrl(sessionId);
  const response = await fetch(url, { credentials: "include" });
  if (!response.ok) return false;
  if (typeof caches === "undefined") return false;
  const cache = await caches.open(CACHE);
  await cache.put(url, response);
  const worker = navigator.serviceWorker?.controller;
  worker?.postMessage({ type: "CACHE_AUDIO", url });
  return true;
}

export async function dropCachedAudio(sessionId: string): Promise<void> {
  const url = audioCacheUrl(sessionId);
  if (typeof caches !== "undefined") {
    const cache = await caches.open(CACHE);
    await cache.delete(url);
  }
  navigator.serviceWorker?.controller?.postMessage({ type: "DELETE_AUDIO", url });
}

export function AudioCacheRegistrar() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js");
  }, []);
  return null;
}
