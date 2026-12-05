import { cn } from "@/utils"
import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { CSSProperties, ReactNode } from "react"

/** The files the previews need; owner preview URLs for candidates. */
export type LogoPreviewSource = {
  layout: "mark" | "wordmark"
  previewSrc: string
  markPreviewSrc: string
  faviconPreviewSrc: string
  appleTouchPreviewSrc: string
}

/** Checkerboard behind transparent artwork, so the cut-out is visible. */
export const checkerboard: CSSProperties = {
  backgroundColor: "#ffffff",
  backgroundImage:
    "linear-gradient(45deg,#eef0f4 25%,transparent 25%),linear-gradient(-45deg,#eef0f4 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#eef0f4 75%),linear-gradient(-45deg,transparent 75%,#eef0f4 75%)",
  backgroundSize: "12px 12px",
  backgroundPosition: "0 0,0 6px,6px -6px,-6px 0",
}

export function businessInitials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
  const initials =
    words.length >= 2
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : (words[0]?.slice(0, 2) ?? "")
  return initials.toUpperCase() || "?"
}

/** The initials block websites and tabs show until a logo is added. */
export function InitialsMark({
  name,
  size,
  className,
}: {
  name: string
  size: number
  className?: string
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-[22%] bg-[#e4e8f2] font-bold text-[#1d2a4d]",
        className,
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {businessInitials(name)}
    </span>
  )
}

function Mark({
  logo,
  name,
  size,
  src,
}: {
  logo: LogoPreviewSource | null
  name: string
  size: number
  src: (logo: LogoPreviewSource) => string
}) {
  if (!logo) return <InitialsMark name={name} size={size} />
  return (
    <img
      src={src(logo)}
      alt=""
      width={size}
      height={size}
      className="shrink-0 object-contain"
      style={{ width: size, height: size }}
    />
  )
}

function PreviewCard({
  title,
  children,
}: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 content-start gap-2 rounded-xl border border-border bg-background p-2.5">
      <div className="text-xs font-semibold text-muted-foreground">{title}</div>
      {children}
    </div>
  )
}

/** Four places the logo shows, drawn from the real derived files. */
export function LogoPreviews({
  logo,
  businessName,
  websiteHost,
  storeLabel,
}: {
  logo: LogoPreviewSource | null
  businessName: string
  websiteHost: string
  storeLabel: string
}) {
  const shortName = businessName.split(/\s+/)[0]?.slice(0, 12) ?? businessName
  return (
    <div className="grid grid-cols-2 gap-2.5">
      <PreviewCard title="Browser tab">
        <div className="flex min-w-0 items-center gap-1.5 rounded-t-lg bg-muted px-2 py-1.5 text-xs">
          <Mark
            logo={logo}
            name={businessName}
            size={16}
            src={(l) => l.faviconPreviewSrc}
          />
          <span className="min-w-0 flex-1 truncate">{businessName}</span>
          <HugeiconsIcon
            icon={Cancel01Icon}
            className="size-3 text-muted-foreground"
          />
        </div>
        <div className="truncate rounded-full border border-border px-2 py-0.5 text-[11px] text-muted-foreground">
          {websiteHost}
        </div>
      </PreviewCard>
      <PreviewCard title="Your website">
        <div className="flex min-w-0 items-center justify-between gap-1.5 border-b border-border pb-1.5">
          <span className="flex min-w-0 items-center gap-1.5 text-[13px]">
            {logo?.layout === "wordmark" ? (
              <img
                src={logo.previewSrc}
                alt={businessName}
                className="h-7 max-w-[120px] object-contain object-left"
              />
            ) : (
              <>
                <Mark
                  logo={logo}
                  name={businessName}
                  size={28}
                  src={(l) => l.markPreviewSrc}
                />
                <b className="truncate">{businessName}</b>
              </>
            )}
          </span>
        </div>
        <span className="text-xs text-muted-foreground">Shop · About</span>
      </PreviewCard>
      <PreviewCard title="Dashboard">
        <div className="flex min-w-0 items-center gap-2 text-[13px]">
          <span className="grid size-8 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-white">
            <Mark
              logo={logo}
              name={businessName}
              size={logo ? 28 : 32}
              src={(l) => l.markPreviewSrc}
            />
          </span>
          <div className="min-w-0">
            <b className="block truncate">{businessName}</b>
            <div className="truncate text-xs text-muted-foreground">
              {storeLabel}
            </div>
          </div>
        </div>
      </PreviewCard>
      <PreviewCard title="Phone home screen">
        <div className="grid justify-items-center gap-1 rounded-[10px] bg-[linear-gradient(160deg,#5b6b8c,#283149)] p-2 text-white">
          <span className="grid size-14 place-items-center overflow-hidden rounded-[14px] bg-white">
            <Mark
              logo={logo}
              name={businessName}
              size={56}
              src={(l) => l.appleTouchPreviewSrc}
            />
          </span>
          <span className="max-w-full truncate text-xs">{shortName}</span>
        </div>
      </PreviewCard>
    </div>
  )
}

export function LogoThumb({
  src,
  alt,
  size,
  className,
}: {
  src: string
  alt: string
  size: number
  className?: string
}) {
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center overflow-hidden rounded-xl border border-border",
        className,
      )}
      style={{ ...checkerboard, width: size, height: size }}
    >
      <img
        src={src}
        alt={alt}
        className="max-h-[80%] max-w-[80%] object-contain"
      />
    </span>
  )
}
