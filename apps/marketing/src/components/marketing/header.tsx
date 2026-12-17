"use client"

import { Icon } from "@/components/marketing/icon"
import { useLagoonTheme } from "@/components/marketing/theme"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { useEffect, useRef, useState } from "react"
import { Logo, type NavigationProps, SectionLinks } from "./header-links"
import "./header-links.css"

export function Header({
  home = false,
  startHref,
  loginHref,
  domainSearchEnabled,
}: NavigationProps) {
  const { dark, toggle } = useLagoonTheme()
  const [open, setOpen] = useState(false)
  const header = useRef<HTMLElement>(null)
  const menu = useRef<HTMLButtonElement>(null)
  const keyboardOpen = useRef(false)

  useEffect(() => {
    if (!open) return
    if (keyboardOpen.current)
      header.current?.querySelector<HTMLElement>("nav a")?.focus()
    function closeOnClick(event: MouseEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target))
        setOpen(false)
    }
    function closeOnFocus(event: FocusEvent) {
      if (
        event.target instanceof Node &&
        !header.current?.contains(event.target)
      )
        setOpen(false)
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false)
        menu.current?.focus()
      }
    }
    const desktop = window.matchMedia("(min-width: 1001px)")
    function closeMenu() {
      setOpen(false)
    }
    desktop.addEventListener("change", closeMenu)
    document.addEventListener("click", closeOnClick)
    document.addEventListener("focusin", closeOnFocus)
    document.addEventListener("keydown", closeOnEscape)
    return () => {
      desktop.removeEventListener("change", closeMenu)
      document.removeEventListener("click", closeOnClick)
      document.removeEventListener("focusin", closeOnFocus)
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [open])

  return (
    <header className="wrap" ref={header}>
      <Logo home={home} dark={dark} />
      <nav id="links" aria-label="Main" className={open ? "opened" : undefined}>
        <SectionLinks home={home} domainSearchEnabled={domainSearchEnabled} />
        <a
          className="compact"
          href={loginHref}
          {...marketingAttrs("login", "header")}
        >
          Sign in
        </a>
      </nav>
      <div className="buttons">
        <button
          type="button"
          id="theme"
          {...marketingAttrs("theme", "header")}
          aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          onClick={toggle}
        >
          <Icon name={dark ? "sun" : "moon"} size={21} />
        </button>
        <a
          className="signin"
          href={loginHref}
          {...marketingAttrs("login", "header")}
        >
          Sign in
        </a>
        <a
          className="cta"
          href={startHref}
          {...marketingAttrs(
            startHref === "/contact" ? "contact" : "signup",
            "header",
          )}
        >
          {startHref === "/contact" ? "Talk to us" : "Start free"}
        </a>
        <button
          type="button"
          id="menu"
          {...marketingAttrs(open ? "menu_close" : "menu_open", "header")}
          ref={menu}
          aria-controls="links"
          aria-expanded={open}
          aria-label="Menu"
          onClick={(event) => {
            keyboardOpen.current = event.detail === 0
            setOpen(!open)
          }}
        >
          <Icon name={open ? "x" : "list"} size={21} />
        </button>
      </div>
    </header>
  )
}
