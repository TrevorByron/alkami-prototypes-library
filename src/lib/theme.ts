import { useEffect, useState } from "react";

// Light or dark, saved per browser. With nothing saved the page follows the
// system setting. index.html applies the same rule before first paint so the
// page never flashes the wrong theme; keep the key in sync with it.
export type Theme = "light" | "dark";
const themeKey = "pim:theme";

function savedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(themeKey);
    return value === "light" || value === "dark" ? value : null;
  } catch { return null; }
}

function systemTheme(): Theme {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function apply(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => savedTheme() ?? systemTheme());

  useEffect(() => { apply(theme); }, [theme]);

  // Follow system changes until the member picks a theme themselves.
  useEffect(() => {
    const media = window.matchMedia?.("(prefers-color-scheme: dark)");
    if (!media) return;
    const onChange = () => { if (!savedTheme()) setTheme(systemTheme()); };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    try { localStorage.setItem(themeKey, next); } catch { /* not remembered */ }
    setTheme(next);
  };
  return [theme, toggle];
}
