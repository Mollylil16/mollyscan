"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { api, ApiClientError } from "./api";

export type Resource<T> = {
  data: T | undefined;
  error: ApiClientError | null;
  loading: boolean;
  /** relance la requête ; `silent` garde les données affichées pendant le rechargement */
  reload: (silent?: boolean) => Promise<void>;
  setData: (updater: (prev: T | undefined) => T | undefined) => void;
};

/** Petit chargeur de données (GET) avec gestion d'erreur et rechargement manuel. */
export function useApi<T>(path: string | null): Resource<T> {
  const [state, setState] = useState<{ key: string | null; data: T | undefined; error: ApiClientError | null; loading: boolean }>({
    key: path,
    data: undefined,
    error: null,
    loading: path !== null,
  });
  const seq = useRef(0);

  const load = useCallback(
    async (silent = false) => {
      if (!path) return;
      const id = ++seq.current;
      if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
      try {
        const data = await api<T>(path);
        if (id === seq.current) setState({ key: path, data, error: null, loading: false });
      } catch (e) {
        if (id !== seq.current) return;
        const err = e instanceof ApiClientError ? e : new ApiClientError(0, "unknown", "Une erreur est survenue.");
        setState((s) => ({ ...s, error: err, loading: false }));
      }
    },
    [path],
  );

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    const id = ++seq.current;
    api<T>(path)
      .then((data) => {
        if (!cancelled && id === seq.current) setState({ key: path, data, error: null, loading: false });
      })
      .catch((e) => {
        if (cancelled || id !== seq.current) return;
        const err = e instanceof ApiClientError ? e : new ApiClientError(0, "unknown", "Une erreur est survenue.");
        setState((s) => ({ ...s, error: err, loading: false }));
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  const setData = useCallback((updater: (prev: T | undefined) => T | undefined) => {
    setState((s) => ({ ...s, data: updater(s.data) }));
  }, []);

  const stale = state.key !== path;
  return {
    data: stale ? undefined : state.data,
    error: stale ? null : state.error,
    loading: stale ? path !== null : state.loading,
    reload: load,
    setData,
  };
}

function subscribeVisibility(cb: () => void) {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
}

/** true quand l'onglet est visible (false côté serveur). */
export function usePageVisible(): boolean {
  return useSyncExternalStore(
    subscribeVisibility,
    () => document.visibilityState === "visible",
    () => false,
  );
}

/** Appelle `fn` toutes les `ms` millisecondes, uniquement quand l'onglet est visible. */
export function useVisiblePolling(fn: () => void, ms: number, enabled = true) {
  const visible = usePageVisible();
  const ref = useRef(fn);
  useEffect(() => {
    ref.current = fn;
  });
  useEffect(() => {
    if (!enabled || !visible) return;
    const t = setInterval(() => ref.current(), ms);
    return () => clearInterval(t);
  }, [ms, enabled, visible]);
}

function subscribeOnline(cb: () => void) {
  window.addEventListener("online", cb);
  window.addEventListener("offline", cb);
  return () => {
    window.removeEventListener("online", cb);
    window.removeEventListener("offline", cb);
  };
}

export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

function subscribeNoop() {
  return () => {};
}

/** true une fois hydraté côté client (évite les écarts serveur/client pour les API navigateur). */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
}
