"use client"

import { findRetailOpsPlan } from "@ewatrade/db/subscription-plans"

import { getStorefrontDomain } from "@ewatrade/utils"
import {
  BUSINESS_TYPE_GROUPS,
  findBusinessType,
} from "@ewatrade/utils/business-types"
import { type ReactNode, useEffect, useState } from "react"
import { getMarketingUrl } from "../../lib/signup-navigation"
import { OwnerBusinessAvatar, OwnerSignupIcon } from "./owner-signup-artwork"
import "../../styles/owner-signup-reference.css"

const freeItems = findRetailOpsPlan("free")?.limits.storefrontItems
const storefrontDomain = getStorefrontDomain(
  process.env.NEXT_PUBLIC_PLATFORM_DOMAIN ?? "ewatrade.com",
)

export function OwnerSignupFrame({
  children,
  wide = false,
  rail,
  name,
  slug,
  description,
  typeKeys = [],
  otherType,
  address,
  operatingModel,
  planId = "starter",
  step = "account",
  domain,
}: {
  children: ReactNode
  wide?: boolean
  rail?: ReactNode
  name?: string
  slug?: string
  description?: string
  typeKeys?: string[]
  otherType?: string
  address?: string
  operatingModel?: string
  planId?: string
  step?: "account" | "code" | "type" | "group" | "store" | "home"
  /** Domain-first signup: the name they picked on the marketing site. */
  domain?: string | null
}) {
  const [theme, setTheme] = useState<"dark" | "light">("light")
  useEffect(() => {
    // Follow the app's Appearance (next-themes class on <html>); without one,
    // follow the device.
    const root = document.documentElement
    const media = matchMedia("(prefers-color-scheme: dark)")
    const update = () =>
      setTheme(
        root.classList.contains("dark")
          ? "dark"
          : root.classList.contains("light")
            ? "light"
            : media.matches
              ? "dark"
              : "light",
      )
    update()
    media.addEventListener("change", update)
    const observer = new MutationObserver(update)
    observer.observe(root, { attributes: true, attributeFilter: ["class"] })
    return () => {
      media.removeEventListener("change", update)
      observer.disconnect()
    }
  }, [])
  const at =
    step === "account" || step === "code"
      ? 0
      : step === "type" || step === "group"
        ? 1
        : 2
  const businessType = findBusinessType(typeKeys[0])
  const tone = BUSINESS_TYPE_GROUPS.find(
    (group) => group.key === businessType?.group,
  )?.tone
  const examples =
    businessType && businessType.key !== "other"
      ? businessType.examples.split(/,\s*/).slice(0, 3)
      : ["Your first item", "Another item", "One more"]
  const upgraded = planId === "growth" || planId === "pro"
  return (
    <div className="owner-ref-win" data-theme={theme}>
      <div className={`owner-ref-app${wide ? " owner-ref-wide" : ""}`}>
        <section className="owner-ref-formpane" aria-label="Sign up">
          <header className="owner-ref-fp-head">
            <a href={getMarketingUrl()} aria-label="EwaTrade home">
              <img
                className="owner-ref-logo"
                src={`/brand/ewatrade-logo-precision-rise-v1-${theme === "dark" ? "reverse" : "mono"}.svg`}
                alt="ẸwáTrade"
              />
            </a>
            {(!step || step === "account" || step === "code") && (
              <span className="owner-ref-fp-signin">
                Already have an account?{" "}
                <a className="owner-ref-lnk" href="/login">
                  Sign in
                </a>
              </span>
            )}
          </header>
          <div
            className={`owner-ref-fp-scroll${wide || step === "store" ? " owner-ref-with-footer" : ""}`}
          >
            <div className="owner-ref-fp-inner">
              {step !== "home" && (
                <nav className="owner-ref-prog" aria-label="Signup progress">
                  {["Account", "Business type", "Store"].map((label, index) => (
                    <span
                      className={
                        index < at
                          ? "owner-ref-done"
                          : index === at
                            ? "owner-ref-on"
                            : ""
                      }
                      key={label}
                      aria-current={index === at ? "step" : undefined}
                    >
                      <i>{index < at ? "✓" : index + 1}</i>
                      {label}
                    </span>
                  ))}
                </nav>
              )}
              {domain && step !== "home" && (
                <p className="owner-ref-domain-note">
                  <OwnerSignupIcon name="lock" />
                  <span>
                    Your domain: <b>{domain}</b>
                  </span>
                </p>
              )}
              {children}
            </div>
          </div>
        </section>
        <aside
          className={`owner-ref-greenpane${wide ? " owner-ref-rail" : ""}`}
          aria-label={wide ? "Your setup" : "Your store preview"}
        >
          <img
            className="owner-ref-gp-mark"
            src="/brand/ewatrade-mark-precision-rise-v1-reverse.svg"
            alt=""
          />
          {wide ? (
            rail
          ) : (
            <>
              <span className="owner-ref-gp-pill">
                <OwnerSignupIcon name="store" />
                Free store link
              </span>
              <p className="owner-ref-gp-label">Your store, as you build it</p>
              <div className="owner-ref-sf" aria-label="Store page preview">
                <div className="owner-ref-sf-bar">
                  <i />
                  <i />
                  <i />
                  <span className="owner-ref-sf-url">
                    <OwnerSignupIcon name="lock" />
                    <span>
                      <b>{slug || "your-business"}</b>.{storefrontDomain}
                    </span>
                  </span>
                </div>
                <div className="owner-ref-sf-body">
                  <div className="owner-ref-sf-head">
                    <OwnerBusinessAvatar
                      typeKey={typeKeys[0]}
                      name={name}
                      size={46}
                    />
                    <div>
                      <b>{name?.trim() || "Your business"}</b>
                      <small>
                        {address || "Location not added"}
                        {operatingModel
                          ? ` · ${operatingModel === "products" ? "I sell" : operatingModel === "services" ? "I offer services" : "I sell and offer services"}`
                          : ""}
                      </small>
                    </div>
                    <span className="owner-ref-sf-msg">
                      <OwnerSignupIcon name="lock" />
                      Message us
                    </span>
                  </div>
                  <p className="owner-ref-sf-about">
                    {description?.trim() || (
                      <span className="owner-ref-skel">
                        About this store shows here.
                      </span>
                    )}
                  </p>
                  {typeKeys.length > 0 && (
                    <div className="owner-ref-sf-tags">
                      {typeKeys.map((key) => (
                        <span key={key}>
                          {key === "other" && otherType
                            ? otherType
                            : findBusinessType(key)?.label}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="owner-ref-sf-items">
                    {examples.map((example) => (
                      <div className="owner-ref-sf-item" key={example}>
                        <div
                          className="owner-ref-ph"
                          style={{
                            background: tone ? `var(--x-${tone})` : undefined,
                          }}
                        >
                          <OwnerBusinessAvatar
                            typeKey={typeKeys[0]}
                            size={44}
                          />
                        </div>
                        <b>
                          {example[0]?.toUpperCase()}
                          {example.slice(1)}
                        </b>
                        <small>Add a price</small>
                      </div>
                    ))}
                    <div className="owner-ref-sf-item owner-ref-locked">
                      <OwnerSignupIcon name="plus" />
                      <span>
                        {upgraded
                          ? "All your other items show too"
                          : freeItems
                            ? `Up to ${freeItems} items on Free`
                            : "Add more items"}
                      </span>
                    </div>
                  </div>
                  <div className="owner-ref-sf-note">
                    Sample items · your real items replace these.
                  </div>
                </div>
              </div>
              <p className="owner-ref-gp-cap">
                Share your link once you publish.{" "}
                {upgraded
                  ? "Your plan can show all your items."
                  : freeItems
                    ? `Free shows up to ${freeItems} items.`
                    : "Your plan sets how many items appear."}
              </p>
            </>
          )}
        </aside>
      </div>
    </div>
  )
}
