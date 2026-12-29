"use client";

/**
 * Light / Dark for the admin console only. Light unless this browser chose Dark.
 *
 * The attributes go on <html>, not on the shell, so dialogs and toasts that are
 * portalled to <body> pick up the same colours. They are removed on the way out,
 * so creators and businesses never see any of it.
 */
import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";
import "./console.css";

type Theme = "light" | "dark";
const KEY = "influnet_admin_theme";
const CHANGED = "influnet-admin-theme";

function read(): Theme {
  try {
    return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

const useTheme = () => useSyncExternalStore(subscribe, read, () => "light" as Theme);

export function useAdminConsole(active: boolean) {
  const theme = useTheme();
  useEffect(() => {
    if (!active) return;
    const root = document.documentElement;
    root.dataset.console = theme;
    root.classList.toggle("dark", theme === "dark");
    return () => {
      delete root.dataset.console;
      root.classList.remove("dark");
    };
  }, [active, theme]);
}

export function ThemeButtons() {
  const theme = useTheme();
  const pick = (next: Theme) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked — the choice lasts until reload */
    }
    window.dispatchEvent(new Event(CHANGED));
  };
  return (
    <div className="console-theme" role="group" aria-label="Theme">
      {([["light", "Light", Sun], ["dark", "Dark", Moon]] as const).map(([value, label, Icon]) => (
        <button key={value} type="button" aria-pressed={theme === value} onClick={() => pick(value)} title={`${label} theme`}>
          <Icon className="size-3.5" />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
