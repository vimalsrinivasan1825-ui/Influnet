"use client";

/**
 * Admin lists, kept in this browser. A screen shows the saved copy at once,
 * asks the server only when the copy is older than FRESH_MS, and the server
 * answers "unchanged" without resending it (see adminJson).
 *
 * The saved rows hold names and contact details, so the copy is keyed to the
 * signed-in admin, expires after a day's work and is removed on sign-out.
 */
import * as React from "react";
import { apiFetch } from "@/lib/api-client";
import { createClient } from "@/lib/supabase/client";

const PREFIX = "influnet_admin_cache:";
const FRESH_MS = 30_000;
const KEEP_MS = 12 * 3600_000;
const CHANGED = "influnet-admin-changed";

export function clearAdminStore() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {
    // Storage blocked: there is nothing saved to remove.
  }
}

let watching = false;
function watchSignOut() {
  if (watching) return;
  watching = true;
  createClient().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_OUT") clearAdminStore();
  });
}

function read<T>(key: string): { at: number; data: T } | null {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return saved && Date.now() - saved.at < KEEP_MS ? saved : null;
  } catch {
    return null;
  }
}

/** After a decision or an edit: every admin screen asks again. */
export function adminDataChanged() {
  clearAdminStore();
  window.dispatchEvent(new Event(CHANGED));
}

/**
 * `keep`: while another page of the same list loads, go on showing this one.
 * `save: false`: for a search, which would leave a copy behind for every word typed.
 */
export function useAdminData<T>(path: string | null, { keep = false, save = true }: { keep?: boolean; save?: boolean } = {}) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState("");
  const [updatedAt, setUpdatedAt] = React.useState<number | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const current = React.useRef(path);
  React.useEffect(() => {
    current.current = path;
  }, [path]);

  const load = React.useCallback(
    async (force: boolean) => {
      if (!path) return;
      watchSignOut();
      const { data: auth } = await createClient().auth.getSession();
      // Another page was asked for meanwhile: that one does the work.
      if (current.current !== path) return;
      const key = `${PREFIX}${auth.session?.user.id ?? "none"}:${path}`;
      const saved = save ? read<T>(key) : null;
      if (saved) {
        setData(saved.data);
        setUpdatedAt(saved.at);
        if (!force && Date.now() - saved.at < FRESH_MS) {
          setRefreshing(false);
          return;
        }
      }
      setRefreshing(true);
      const res = await apiFetch<T>(path);
      if (current.current !== path) return;
      setRefreshing(false);
      if (!res.ok || !res.data) {
        setError(res.error || "Could not load this");
        return;
      }
      const at = Date.now();
      setError("");
      setData(res.data);
      setUpdatedAt(at);
      if (!save) return;
      try {
        localStorage.setItem(key, JSON.stringify({ at, data: res.data }));
      } catch {
        // Full or blocked: the screen still works, it just is not remembered.
      }
    },
    [path, save],
  );

  React.useEffect(() => {
    if (!keep) setData(null);
    setError("");
    void load(false);
    const changed = () => void load(true);
    const back = () => {
      if (document.visibilityState === "visible") void load(false);
    };
    window.addEventListener(CHANGED, changed);
    document.addEventListener("visibilitychange", back);
    return () => {
      window.removeEventListener(CHANGED, changed);
      document.removeEventListener("visibilitychange", back);
    };
  }, [load, keep]);

  return { data, error, loading: !data && !error, refreshing, updatedAt, reload: () => load(true) };
}
