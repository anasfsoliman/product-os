"use client";
import { useEffect, useState } from "react";
import { Sun, Moon, Monitor } from "lucide-react";
export type Theme = "light" | "dark" | "system";
export function ThemeControl() {
  const [theme, setTheme] = useState<Theme>("light");
  useEffect(() => {
    try {
      const stored = localStorage.getItem("product-os:theme");
      if (["light", "dark", "system"].includes(stored || ""))
        setTheme(stored as Theme);
    } catch {}
  }, []);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);
  return (
    <label className="theme-control">
      <span>
        {theme === "light" ? (
          <Sun size={15} />
        ) : theme === "dark" ? (
          <Moon size={15} />
        ) : (
          <Monitor size={15} />
        )}
        Theme
      </span>
      <select
        aria-label="Color theme"
        value={theme}
        onChange={(e) => {
          const value = e.target.value as Theme;
          setTheme(value);
          try {
            localStorage.setItem("product-os:theme", value);
          } catch {
            /* Preference remains usable in this tab. */
          }
        }}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
    </label>
  );
}
