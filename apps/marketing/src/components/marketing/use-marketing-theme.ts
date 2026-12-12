"use client"
import { useEffect, useState } from "react"

const THEME_KEY = "ewatrade-marketing-theme"

/** Saved light/dark choice, else the system theme (shared by home and /domains). */
export function useMarketingTheme() {
  const [theme, setTheme] = useState<"light" | "dark">()
  const [systemDark, setSystemDark] = useState(false)
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)")
    const syncSystem = () => setSystemDark(media.matches)
    const syncSaved = () => {
      try {
        const saved = localStorage.getItem(THEME_KEY)
        setTheme(saved === "light" || saved === "dark" ? saved : undefined)
      } catch {}
    }
    syncSystem()
    syncSaved()
    media.addEventListener("change", syncSystem)
    window.addEventListener("storage", syncSaved)
    return () => {
      media.removeEventListener("change", syncSystem)
      window.removeEventListener("storage", syncSaved)
    }
  }, [])
  const dark = theme ? theme === "dark" : systemDark
  function toggleTheme() {
    const next = dark ? "light" : "dark"
    setTheme(next)
    try {
      localStorage.setItem(THEME_KEY, next)
    } catch {}
  }
  return { dark, toggleTheme }
}
