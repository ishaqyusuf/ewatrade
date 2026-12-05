"use client"

import {
  SettingsHeader,
  SettingsPage,
} from "@/components/settings/settings-page"
import { useTRPC } from "@/trpc/client"
import { cn } from "@/utils"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import { Button, Spinner, Textarea, buttonVariants, toast } from "@ewatrade/ui"
import {
  AiMagicIcon,
  Camera01Icon,
  Download04Icon,
  ImageUpload01Icon,
  Tick02Icon,
} from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from "@tanstack/react-query"
import { useRouter } from "next/navigation"
import { type DragEvent, type ReactNode, useId, useRef, useState } from "react"
import {
  LOGO_PICK_ACCEPT,
  LogoFileError,
  prepareLogoFile,
  uploadLogoFile,
} from "./logo-file"
import {
  InitialsMark,
  LogoPreviews,
  LogoThumb,
  checkerboard,
} from "./logo-previews"

type LogoState = RouterOutputs["businessLogo"]["state"]
type LogoView = LogoState["candidates"][number]
type Style = "symbol" | "initials" | "badge" | "text"

const STYLES: { key: Style; label: string }[] = [
  { key: "symbol", label: "Symbol and name" },
  { key: "initials", label: "Initials" },
  { key: "badge", label: "Badge" },
  { key: "text", label: "Name only" },
]

type Uploaded = {
  backgroundRemoved: boolean
  logos: { variant: "original" | "cleaned"; logo: LogoView }[]
}

function Segmented({
  value,
  onChange,
}: {
  value: "ai" | "own"
  onChange: (value: "ai" | "own") => void
}) {
  return (
    <div
      role="tablist"
      aria-label="How to make your logo"
      className="inline-flex gap-0.5 rounded-[10px] bg-muted p-[3px]"
    >
      {(
        [
          ["ai", "Create with AI"],
          ["own", "Use my logo"],
        ] as const
      ).map(([key, label]) => (
        <button
          key={key}
          type="button"
          role="tab"
          aria-selected={value === key}
          onClick={() => onChange(key)}
          className={cn(
            "h-9 rounded-lg px-3.5 text-sm text-muted-foreground transition-colors",
            value === key &&
              "bg-background font-medium text-foreground shadow-[0_1px_2px_#0002]",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

function Swatches({ colors }: { colors: string[] }) {
  return (
    <span className="flex gap-1">
      {colors.map((color, index) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: two fixed slots
          key={index}
          className="block size-5 rounded-full border border-black/10"
          style={{ background: color }}
        />
      ))}
    </span>
  )
}

function IdeaTile({
  logo,
  selected,
  caption,
  onSelect,
  transparent,
}: {
  logo: LogoView
  selected: boolean
  caption?: string
  onSelect: () => void
  transparent?: boolean
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={caption ?? "Logo idea"}
      onClick={onSelect}
      className={cn(
        "relative grid aspect-square place-items-center rounded-xl border border-border bg-white p-2",
        selected && "outline-2 -outline-offset-2 outline-foreground",
      )}
      style={transparent ? checkerboard : undefined}
    >
      <img
        src={logo.previewSrc}
        alt=""
        className={cn(
          "max-h-[78%] max-w-[88%] object-contain",
          caption && "-mt-4",
        )}
      />
      {caption ? (
        <span className="absolute inset-x-0 bottom-1.5 text-center text-xs text-[#545c69]">
          {caption}
        </span>
      ) : null}
      {selected ? (
        <span className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
          <HugeiconsIcon icon={Tick02Icon} className="size-3.5" />
        </span>
      ) : null}
    </button>
  )
}

export function LogoStudio({
  websiteHost,
  storeLabel,
}: {
  websiteHost: string
  storeLabel: string
}) {
  const trpc = useTRPC()
  const client = useQueryClient()
  const router = useRouter()
  const { data } = useSuspenseQuery(trpc.businessLogo.state.queryOptions())
  const noteId = useId()
  const fileInput = useRef<HTMLInputElement>(null)
  const cameraInput = useRef<HTMLInputElement>(null)

  const [mode, setMode] = useState<"ai" | "own">(data.ai.offered ? "ai" : "own")
  const [note, setNote] = useState("")
  const [style, setStyle] = useState<Style>("symbol")
  const [paletteKey, setPaletteKey] = useState<string>("ai")
  const [custom, setCustom] = useState<[string, string]>(
    data.palettes[0]?.colors ?? ["#151b28", "#2747b4"],
  )
  const [ideas, setIdeas] = useState<LogoView[]>(() =>
    data.candidates.filter((logo) => logo.source === "AI").slice(0, 3),
  )
  const [uploaded, setUploaded] = useState<Uploaded | null>(null)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [pickedId, setPickedId] = useState<string | null>(null)

  const refresh = () =>
    Promise.allSettled([
      client.invalidateQueries({
        queryKey: trpc.businessLogo.state.queryKey(),
      }),
    ]).then(() => router.refresh())

  const generate = useMutation(trpc.businessLogo.generate.mutationOptions())
  const cleanUp = useMutation(trpc.businessLogo.cleanUp.mutationOptions())
  const activate = useMutation(trpc.businessLogo.activate.mutationOptions())
  const remove = useMutation(trpc.businessLogo.remove.mutationOptions())

  const working = generate.isPending || cleanUp.isPending
  const ownLogos = uploaded?.logos.map((entry) => entry.logo) ?? []
  const picked =
    [...ideas, ...ownLogos].find((logo) => logo.id === pickedId) ?? null
  const shown = picked ?? data.active
  const groupLabel = data.businessGroup?.label
  const selectedColors =
    paletteKey === "ai"
      ? null
      : paletteKey === "custom"
        ? custom
        : (data.palettes.find((p) => p.key === paletteKey)?.colors ?? null)

  function startIdeas() {
    setPickedId(null)
    generate.mutate(
      { description: note, style, colors: selectedColors },
      {
        onSuccess: (result) => {
          setIdeas(result.ideas)
          setPickedId(result.ideas[0]?.id ?? null)
          void client.invalidateQueries({
            queryKey: trpc.businessLogo.state.queryKey(),
          })
        },
        onError: (error) => toast.error(error.message),
      },
    )
  }

  async function takeFile(file: File | undefined) {
    if (!file) return
    setUploading(true)
    setPickedId(null)
    try {
      const prepared = await prepareLogoFile(file)
      const result = await uploadLogoFile<LogoView>(prepared)
      setUploaded(result)
      setPickedId(result.logos[0]?.logo.id ?? null)
    } catch (error) {
      toast.error(
        error instanceof LogoFileError
          ? error.message
          : "We couldn't upload that image. Try again.",
      )
    } finally {
      setUploading(false)
      if (fileInput.current) fileInput.current.value = ""
      if (cameraInput.current) cameraInput.current.value = ""
    }
  }

  function startCleanUp() {
    const original =
      uploaded?.logos.find((entry) => entry.variant === "original")?.logo ??
      picked
    if (!original) return
    setMode("ai")
    setIdeas([])
    setPickedId(null)
    cleanUp.mutate(
      { logoId: original.id },
      {
        onSuccess: (result) => {
          setIdeas([result.logo])
          setPickedId(result.logo.id)
          void client.invalidateQueries({
            queryKey: trpc.businessLogo.state.queryKey(),
          })
        },
        onError: (error) => {
          setMode("own")
          toast.error(error.message)
        },
      },
    )
  }

  function applyLogo() {
    if (!picked) return
    activate.mutate(
      { logoId: picked.id },
      {
        onSuccess: () => {
          toast.success("Logo saved. Your website and tab now show it.")
          setPickedId(null)
          setUploaded(null)
          void refresh()
        },
        onError: (error) => toast.error(error.message),
      },
    )
  }

  function removeLogo() {
    const previous = data.active?.id
    remove.mutate(undefined, {
      onSuccess: () => {
        toast("Logo removed. Your initials show instead.", {
          action: previous
            ? {
                label: "Undo",
                onClick: () =>
                  activate.mutate(
                    { logoId: previous },
                    { onSuccess: () => void refresh() },
                  ),
              }
            : undefined,
        })
        void refresh()
      },
      onError: (error) => toast.error(error.message),
    })
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault()
    setDragging(false)
    void takeFile(event.dataTransfer.files[0])
  }

  const requestsLeft = data.ai.requestsLeft
  const aiBlocked = !data.ai.offered || requestsLeft <= 0

  const current = data.active ? (
    <div className="flex flex-wrap items-center gap-3.5 rounded-[10px] border border-border bg-card px-4 py-3.5">
      <LogoThumb src={data.active.previewSrc} alt="Your logo" size={72} />
      <div className="min-w-0 flex-[1_1_180px]">
        <b className="text-sm">Your logo</b>
        <div className="text-sm text-muted-foreground">
          On your website, browser tab and dashboard.
        </div>
      </div>
      <div className="flex gap-2">
        <a
          href={data.active.public.src}
          download={`${data.businessName} logo.png`}
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <HugeiconsIcon icon={Download04Icon} />
          Download
        </a>
        <Button
          variant="ghost"
          size="sm"
          disabled={remove.isPending}
          onClick={removeLogo}
        >
          {remove.isPending ? "Removing…" : "Remove"}
        </Button>
      </div>
    </div>
  ) : (
    <div className="flex flex-wrap items-center gap-3.5 rounded-[10px] border border-border bg-card px-4 py-3.5">
      <InitialsMark name={data.businessName} size={64} />
      <div className="min-w-0 flex-[1_1_180px]">
        <b className="text-sm">No logo yet</b>
        <div className="text-sm text-muted-foreground">
          Your website and tab show your initials until you add one.
        </div>
      </div>
    </div>
  )

  const aiMaker = (
    <div className="grid gap-3.5">
      {!data.ai.offered ? (
        <p className="rounded-lg bg-muted px-3 py-2.5 text-sm text-muted-foreground">
          Logo ideas are not available right now. You can still use your own
          logo.
        </p>
      ) : null}
      <label htmlFor={noteId} className="grid gap-1.5 text-sm font-semibold">
        <span>
          What should it show?{" "}
          <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <Textarea
          id={noteId}
          rows={3}
          maxLength={300}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. a hen and a sunrise, simple and friendly"
          className="text-[15px] font-normal"
        />
      </label>
      <div>
        <div className="text-sm font-semibold">Style</div>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {STYLES.map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={style === item.key}
              onClick={() => setStyle(item.key)}
              className={cn(
                "h-9 rounded-full border border-border px-3.5 text-sm",
                style === item.key &&
                  "border-foreground bg-foreground text-background",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div>
        <div className="text-sm font-semibold">Colours</div>
        <div className="mt-1.5 grid grid-cols-[repeat(auto-fill,minmax(112px,1fr))] gap-2">
          <PaletteTile
            selected={paletteKey === "ai"}
            onSelect={() => setPaletteKey("ai")}
            colors={data.palettes[0]?.colors ?? []}
            name={
              <>
                <HugeiconsIcon icon={AiMagicIcon} className="size-3.5" />
                Let AI choose
              </>
            }
            note={
              groupLabel
                ? `Best for ${groupLabel.toLowerCase()}`
                : "For your business"
            }
          />
          {data.palettes.map((palette) => (
            <PaletteTile
              key={palette.key}
              selected={paletteKey === palette.key}
              onSelect={() => setPaletteKey(palette.key)}
              colors={palette.colors}
              name={palette.name}
            />
          ))}
          <PaletteTile
            selected={paletteKey === "custom"}
            onSelect={() => setPaletteKey("custom")}
            colors={
              paletteKey === "custom"
                ? custom
                : ["conic-gradient(red,yellow,lime,cyan,blue,magenta,red)"]
            }
            name="Your colours"
          />
        </div>
        {paletteKey === "custom" ? (
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
            {(["Main colour", "Second colour"] as const).map((label, index) => (
              <label key={label} className="flex items-center gap-2">
                <input
                  type="color"
                  value={custom[index]}
                  onChange={(event) =>
                    setCustom((previous) =>
                      index === 0
                        ? [event.target.value, previous[1]]
                        : [previous[0], event.target.value],
                    )
                  }
                  className="size-9 cursor-pointer rounded-md border border-border bg-background p-0.5"
                />
                {label}
              </label>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={working || aiBlocked} onClick={startIdeas}>
          {generate.isPending ? (
            <>
              <Spinner />
              Drawing 3 ideas…
            </>
          ) : (
            <>
              <HugeiconsIcon icon={AiMagicIcon} />
              {ideas.length ? "Try 3 more" : "Create 3 ideas"}
            </>
          )}
        </Button>
        {data.ai.offered ? (
          <span className="text-sm text-muted-foreground">
            {requestsLeft > 0
              ? `${requestsLeft} of ${data.ai.monthlyRequests} left this month`
              : "No ideas left this month. You can still use your own logo."}
          </span>
        ) : null}
      </div>
      {working || ideas.length ? (
        <div>
          <div className="mb-2 text-sm font-semibold">
            {working ? "Drawing your ideas" : "Pick one"}
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {working
              ? (cleanUp.isPending ? [0] : [0, 1, 2]).map((slot) => (
                  <div
                    key={slot}
                    className="grid aspect-square place-items-center rounded-xl bg-muted"
                  >
                    <Spinner />
                  </div>
                ))
              : ideas.map((logo) => (
                  <IdeaTile
                    key={logo.id}
                    logo={logo}
                    selected={pickedId === logo.id}
                    onSelect={() => setPickedId(logo.id)}
                  />
                ))}
          </div>
        </div>
      ) : null}
    </div>
  )

  const ownMaker = uploaded ? (
    <div className="grid gap-3">
      <div className="text-sm font-semibold">
        {uploaded.backgroundRemoved
          ? "We tidied your photo. Pick the one to use."
          : "Here is your logo."}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {uploaded.logos
          .slice()
          .sort(
            (a, b) =>
              Number(b.variant === "original") -
              Number(a.variant === "original"),
          )
          .map((entry) => (
            <IdeaTile
              key={entry.logo.id}
              logo={entry.logo}
              selected={pickedId === entry.logo.id}
              onSelect={() => setPickedId(entry.logo.id)}
              caption={
                entry.variant === "original"
                  ? "As you took it"
                  : "Background removed"
              }
              transparent={entry.variant === "cleaned"}
            />
          ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {data.ai.offered ? (
          <Button
            variant="outline"
            size="sm"
            disabled={working || aiBlocked}
            onClick={startCleanUp}
          >
            <HugeiconsIcon icon={AiMagicIcon} />
            Clean up with AI
          </Button>
        ) : null}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            setUploaded(null)
            setPickedId(null)
          }}
        >
          Choose another
        </Button>
      </div>
    </div>
  ) : (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        setDragging(true)
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={onDrop}
      className={cn(
        "grid justify-items-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-input px-4 py-7 text-center",
        dragging && "border-foreground bg-muted/50",
      )}
    >
      <span className="grid size-11 place-items-center rounded-xl bg-muted">
        {uploading ? (
          <Spinner />
        ) : (
          <HugeiconsIcon icon={ImageUpload01Icon} className="size-[22px]" />
        )}
      </span>
      <b className="text-sm">
        {uploading ? "Getting your logo ready…" : "Drop your logo here"}
      </b>
      <span className="text-sm text-muted-foreground">
        PNG, JPG, WebP or SVG, up to 8 MB. A logo on a plain background works
        best.
      </span>
      <div className="mt-1.5 flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          disabled={uploading}
          onClick={() => fileInput.current?.click()}
        >
          <HugeiconsIcon icon={ImageUpload01Icon} />
          Choose file
        </Button>
        <Button
          variant="outline"
          disabled={uploading}
          onClick={() => cameraInput.current?.click()}
        >
          <HugeiconsIcon icon={Camera01Icon} />
          Take a photo
        </Button>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept={LOGO_PICK_ACCEPT}
        className="hidden"
        onChange={(event) => void takeFile(event.target.files?.[0])}
      />
      <input
        ref={cameraInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(event) => void takeFile(event.target.files?.[0])}
      />
    </div>
  )

  return (
    <SettingsPage>
      <SettingsHeader title="Logo" />
      {current}
      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        <div className="rounded-[10px] border border-border bg-card p-4">
          <Segmented
            value={mode}
            onChange={(next) => {
              setMode(next)
              setPickedId(null)
            }}
          />
          <div className="h-4" />
          {mode === "ai" ? aiMaker : ownMaker}
        </div>
        <div className="xl:sticky xl:top-4">
          <div className="mb-2 text-sm font-semibold">How it looks</div>
          <LogoPreviews
            logo={shown}
            businessName={data.businessName}
            websiteHost={websiteHost}
            storeLabel={storeLabel}
          />
          <div className="mt-3.5 flex">
            <Button
              disabled={!picked || activate.isPending}
              onClick={applyLogo}
            >
              {activate.isPending ? "Saving…" : "Use this logo"}
            </Button>
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            We make the tab icon, phone icon and website sizes for you.
          </p>
        </div>
      </div>
    </SettingsPage>
  )
}

function PaletteTile({
  selected,
  onSelect,
  colors,
  name,
  note,
}: {
  selected: boolean
  onSelect: () => void
  colors: string[]
  name: ReactNode
  note?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "grid justify-items-start gap-1 rounded-[10px] border border-border bg-background p-2.5 text-left",
        selected && "outline-2 -outline-offset-2 outline-foreground",
      )}
    >
      <Swatches colors={colors} />
      <span className="flex items-center gap-1 text-[13.5px] font-medium whitespace-nowrap">
        {name}
      </span>
      {note ? (
        <span className="text-xs text-muted-foreground">{note}</span>
      ) : null}
    </button>
  )
}
