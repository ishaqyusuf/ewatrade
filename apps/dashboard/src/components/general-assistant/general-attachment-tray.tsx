"use client"

import { Cancel01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { type ComponentProps, useEffect, useRef } from "react"
import { useSetupAttachments } from "../setup-assistant/use-setup-attachments"
import { AssistantComposer } from "./assistant-composer"

const PHOTOS = "image/jpeg,image/png,image/webp,image/heic,image/heif"
const FILES = "application/pdf"

export type GeneralReadyAttachment = { attachmentId: string; fileName: string }

/**
 * The business chat box with + for receipt photos and PDFs. Files upload and
 * are prepared before they can be sent; ready ones go with the next message.
 */
export function GeneralAttachComposer({
  conversationId,
  photos,
  onReadyChange,
  initialFiles = [],
  onInitialFilesConsumed,
  ...composer
}: Omit<ComponentProps<typeof AssistantComposer>, "attach"> & {
  conversationId: string
  initialFiles?: File[]
  onInitialFilesConsumed?: () => void
  /** Photos can be stored right now; otherwise only PDFs are offered. */
  photos: boolean
  onReadyChange: (ready: GeneralReadyAttachment[]) => void
}) {
  const attachments = useSetupAttachments({
    conversationId,
    onTranscript: () => undefined,
  })
  const seeded = useRef(false)
  useEffect(() => {
    if (!initialFiles.length || seeded.current) return
    seeded.current = true
    for (const file of initialFiles.slice(0, 4)) void attachments.add(file)
    onInitialFilesConsumed?.()
  }, [initialFiles, onInitialFilesConsumed, attachments.add])
  // Voice notes belong to the composer's mic; these are files only.
  const files = attachments.items.filter((item) => item.kind !== "AUDIO")
  const readyKey = files
    .filter((item) => item.phase === "ready" && item.attachmentId)
    .map((item) => `${item.attachmentId}\u0000${item.fileName}`)
    .join("\u0001")
  const report = useRef(onReadyChange)
  report.current = onReadyChange
  useEffect(() => {
    report.current(
      readyKey
        ? readyKey.split("\u0001").map((entry) => {
            const [attachmentId = "", fileName = ""] = entry.split("\u0000")
            return { attachmentId, fileName }
          })
        : [],
    )
  }, [readyKey])

  return (
    <AssistantComposer
      {...composer}
      blocked={composer.blocked || attachments.busy}
      attach={{
        accept: photos ? `${PHOTOS},${FILES}` : FILES,
        disabled: files.length >= 4,
        onFiles: (picked) => {
          for (const file of picked.slice(0, 4 - files.length))
            void attachments.add(file)
        },
        chips: files.length ? (
          <div className="flex flex-wrap gap-1.5 px-1.5 pt-0.5 pb-1">
            {files.map((item) => (
              <span
                key={item.localId}
                className="flex max-w-full items-center gap-2 rounded-xl border bg-primary/5 px-3 py-1.5 text-xs"
                title={item.error ?? item.summary ?? item.fileName}
              >
                <span className="truncate">{item.fileName}</span>
                <span
                  className={
                    item.phase === "failed"
                      ? "shrink-0 text-destructive"
                      : "shrink-0 text-muted-foreground"
                  }
                >
                  {item.phase === "ready"
                    ? "ready"
                    : item.phase === "failed"
                      ? "failed"
                      : item.phase === "reading"
                        ? "preparing…"
                        : "uploading…"}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${item.fileName}`}
                  className="size-7 shrink-0 rounded-full"
                  onClick={() => attachments.remove(item.localId)}
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="size-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null,
      }}
    />
  )
}
