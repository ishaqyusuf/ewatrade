"use client"

import { normalizeTypedBarcode } from "@/lib/shop-web/core"
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react"
import { type BarcodeDecoder, createBarcodeDecoder } from "./barcode-decoder"
import { Icon } from "./icons"

type CameraState =
  | "starting"
  | "live"
  /** Camera on, but no reader: the wasm decoder failed to load (offline first open). */
  | "nodecoder"
  | "refused"
  /** No camera API (not HTTPS, very old browser) or no camera at all. */
  | "unavailable"

const SAME_CODE_PAUSE_MS = 2200

/**
 * Full-screen camera over the order (Workshop 01). Reads barcodes through the
 * decoder seam; typing the number always works, so a refused camera or a
 * browser without a decoder never blocks the order.
 */
export function Scanner({
  platform,
  flash,
  bottom,
  onDetect,
  onClose,
}: {
  platform: "ios" | "android" | "other"
  flash: { kind: "added" | "notfound"; at: number } | null
  bottom: ReactNode
  onDetect: (barcode: string) => void
  onClose: () => void
}) {
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [camera, setCamera] = useState<CameraState>("starting")
  const [attempt, setAttempt] = useState(0)
  const [typed, setTyped] = useState("")
  const last = useRef<{ code: string; at: number } | null>(null)
  const detectRef = useRef(onDetect)
  detectRef.current = onDetect

  const emit = useCallback((code: string) => {
    const now = Date.now()
    if (
      last.current &&
      last.current.code === code &&
      now - last.current.at < SAME_CODE_PAUSE_MS
    )
      return
    last.current = { code, at: now }
    navigator.vibrate?.(40)
    detectRef.current(code)
  }, [])

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs it for "Try again"
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let decoder: BarcodeDecoder | null = null
    const stop = () => {
      for (const track of stream.current?.getTracks() ?? []) track.stop()
      stream.current = null
    }
    const loop = async () => {
      if (cancelled || !decoder || !video.current) return
      if (video.current.readyState >= 2) {
        try {
          const [code] = await decoder.detect(video.current)
          if (code && !cancelled) emit(code)
        } catch {
          /* A frame that can't be read: try the next one. */
        }
      }
      timer = setTimeout(loop, 220)
    }
    const start = async () => {
      setCamera("starting")
      if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
        setCamera("unavailable")
        return
      }
      try {
        const media = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: "environment" },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        })
        if (cancelled) {
          for (const track of media.getTracks()) track.stop()
          return
        }
        stream.current = media
        if (video.current) {
          video.current.srcObject = media
          // Don't wait for the first frame: the loop skips until there is one.
          void video.current.play().catch(() => undefined)
        }
        decoder = await createBarcodeDecoder()
        if (cancelled) return
        setCamera(decoder ? "live" : "nodecoder")
        if (decoder) void loop()
      } catch (error) {
        if (cancelled) return
        const name = (error as { name?: string }).name
        setCamera(
          name === "NotAllowedError" || name === "SecurityError"
            ? "refused"
            : "unavailable",
        )
      }
    }
    void start()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      stop()
    }
  }, [attempt, emit])

  const submitTyped = () => {
    const code = normalizeTypedBarcode(typed)
    if (!code) return
    setTyped("")
    last.current = null
    emit(code)
  }

  const showVideo = camera === "live" || camera === "starting"
  return (
    <section className="scanner" aria-label="Scan items">
      <div className="scan-top">
        <button
          type="button"
          className="ib inv"
          onClick={onClose}
          aria-label="Close scanner"
        >
          <Icon name="x" />
        </button>
        <b>Scan items</b>
        <span className="sp" />
      </div>
      <div className={showVideo ? "cam live" : "cam off"}>
        <video
          ref={video}
          muted
          playsInline
          autoPlay
          style={showVideo ? undefined : { display: "none" }}
        />
        {camera === "live" ? (
          <>
            <div className="frame" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <span className="laser" />
            </div>
            <p className="cam-hint">Point at a barcode</p>
          </>
        ) : null}
        {flash ? (
          <span
            key={flash.at}
            className={flash.kind === "added" ? "camflash" : "camflash warn"}
            aria-live="polite"
          >
            <Icon name={flash.kind === "added" ? "check" : "alert"} />
            {flash.kind === "added" ? "Added" : "Not found"}
          </span>
        ) : null}
        {camera === "refused" ? (
          <div className="cam-msg">
            <Icon name="cameraOff" />
            <b>Camera is blocked</b>
            <small>
              {platform === "android"
                ? "Tap the icon left of the address → Permissions → Camera → Allow."
                : platform === "ios"
                  ? "Tap aA in the address bar → Website Settings → Camera → Allow."
                  : "Allow the camera for this site in your browser’s settings."}
            </small>
            <button
              type="button"
              className="btn inv sm"
              onClick={() => setAttempt((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        ) : camera === "nodecoder" || camera === "unavailable" ? (
          <div className="cam-msg">
            <Icon name="keyboard" />
            <b>
              {camera === "nodecoder"
                ? "The barcode reader didn’t load"
                : "No camera here"}
            </b>
            <small>Type the number under the barcode below.</small>
          </div>
        ) : null}
      </div>
      <div className="scan-bottom">
        {camera === "live" || camera === "starting" ? null : (
          <form
            className="manual wrap"
            onSubmit={(event) => {
              event.preventDefault()
              submitTyped()
            }}
          >
            <label className="field">
              <Icon name="keyboard" />
              <input
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                inputMode="numeric"
                placeholder="Type the barcode number"
                aria-label="Barcode number"
                enterKeyHint="done"
              />
              <button
                type="submit"
                className="btn sm"
                disabled={!normalizeTypedBarcode(typed)}
              >
                Add
              </button>
            </label>
          </form>
        )}
        {bottom}
      </div>
    </section>
  )
}
