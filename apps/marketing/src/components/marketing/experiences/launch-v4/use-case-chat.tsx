"use client"
import { type ReactNode, useEffect, useRef } from "react"
import { BrandMark, Icon } from "./icons"
import type { ReceiptPhoto, UseCase, UseCaseMessage } from "./use-case-scenes"

type Reply = Extract<UseCaseMessage, { from: "ewatrade" }>

/** One beat of a playback: wait `wait` ms, then do `action` (if any) to `message`. */
export type UseCaseStep = {
  wait: number
  action?: "press" | "owner" | "typing" | "reply"
  message?: number
}

/** The order and pacing of a conversation, as the WhatsApp band plays it. */
export function planUseCase(scene: UseCase): UseCaseStep[] {
  const steps: UseCaseStep[] = [{ wait: 450 }]
  let previous: "owner" | "ewatrade" | null = null
  scene.messages.forEach((message, index) => {
    if (message.from === "owner") {
      if ("tap" in message) {
        steps.push({ wait: 1500, action: "press", message: index })
        steps.push({ wait: 320, action: "owner", message: index })
      } else {
        if (previous === "ewatrade") steps.push({ wait: 1300 })
        steps.push({ wait: 380, action: "owner", message: index })
      }
    } else {
      const length = message.lines.join(" ").length
      steps.push({ wait: 320, action: "typing" })
      steps.push({
        wait: 750 + Math.min(900, length * 4),
        action: "reply",
        message: index,
      })
    }
    previous = message.from
  })
  return steps
}

export type ChatState = {
  shown: number[]
  /** `${message index}:${button label}` for buttons the owner tapped. */
  pressed: Set<string>
  typing: boolean
}

/** The chat after `done` steps have run; `done` past the end is the finished chat. */
export function chatStateAt(
  scene: UseCase,
  steps: readonly UseCaseStep[],
  done: number,
): ChatState {
  const shown: number[] = []
  const pressed = new Set<string>()
  let typing = false
  for (const step of steps.slice(0, done)) {
    if (step.action === "typing") typing = true
    if (step.message === undefined) continue
    const message = scene.messages[step.message]
    if (step.action === "press" && message && "tap" in message) {
      // The latest reply carrying that button, as in the real chat.
      for (let at = shown.length - 1; at >= 0; at--) {
        const index = shown[at] as number
        const reply = scene.messages[index]
        if (
          reply?.from === "ewatrade" &&
          (reply.buttons?.includes(message.tap) || reply.cta === message.tap)
        ) {
          pressed.add(`${index}:${message.tap}`)
          break
        }
      }
    } else if (step.action === "owner" || step.action === "reply") {
      if (step.action === "reply") typing = false
      shown.push(step.message)
    }
  }
  return { shown, pressed, typing }
}

const formats = [
  { pattern: /```(.+?)```/, tag: "code" },
  { pattern: /\*([^*\n]+)\*/, tag: "b" },
  { pattern: /(^|[\s(])_([^_\n]+)_(?=$|[\s).,:;!?])/, tag: "i" },
  { pattern: /~([^~\n]+)~/, tag: "s" },
] as const

/** WhatsApp inline formatting: ```mono```, *bold*, _italic_ and ~strike~. */
function formatted(text: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let rest = text
  while (rest) {
    let first: { start: number; match: RegExpExecArray; tag: string } | null =
      null
    for (const { pattern, tag } of formats) {
      const match = pattern.exec(rest)
      if (!match) continue
      // Italic carries the character before it, which stays plain text.
      const start = match.index + (tag === "i" ? (match[1] ?? "").length : 0)
      if (!first || start < first.start) first = { start, match, tag }
    }
    if (!first) {
      nodes.push(rest)
      break
    }
    const { start, match, tag } = first
    if (start > 0) nodes.push(rest.slice(0, start))
    const inner = (tag === "i" ? match[2] : match[1]) ?? ""
    const key = `${tag}-${nodes.length}`
    if (tag === "code") nodes.push(<code key={key}>{inner}</code>)
    else if (tag === "b") nodes.push(<b key={key}>{formatted(inner)}</b>)
    else if (tag === "i") nodes.push(<i key={key}>{formatted(inner)}</i>)
    else nodes.push(<s key={key}>{formatted(inner)}</s>)
    rest = rest.slice(match.index + match[0].length)
  }
  return nodes
}

function ReplyLines({ lines }: { lines: readonly string[] }) {
  return lines.map((line, index) => {
    const key = `${index}-${line}`
    if (line === "") return <span key={key} className="uc-sp" />
    if (line.startsWith("> "))
      return (
        <span key={key} className="uc-qt">
          {formatted(line.slice(2))}
        </span>
      )
    if (line.startsWith("- "))
      return (
        <span key={key} className="uc-li">
          {formatted(line.slice(2))}
        </span>
      )
    return (
      <span key={key} className="uc-ln">
        {formatted(line)}
      </span>
    )
  })
}

function Receipt({ receipt }: { receipt: ReceiptPhoto }) {
  return (
    <div
      className="uc-receipt"
      role="img"
      aria-label={`Bank transfer receipt, ${receipt.amount} from ${receipt.from}`}
    >
      <span className="uc-receipt-ok" aria-hidden="true">
        ✓
      </span>
      <b>Transfer successful</b>
      <strong>{receipt.amount}</strong>
      <dl>
        <dt>From</dt>
        <dd>{receipt.from}</dd>
        <dt>To</dt>
        <dd>{receipt.to}</dd>
        <dt>Date</dt>
        <dd>{receipt.when}</dd>
        <dt>Status</dt>
        <dd>Successful</dd>
      </dl>
    </div>
  )
}

const replyIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M10 8 5 13l5 5" />
    <path d="M5 13h9a5 5 0 0 0 5-5V6" />
  </svg>
)
const openIcon = (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M14 5h5v5M19 5l-8 8M18 14v5H5V6h5" />
  </svg>
)

function OwnerBubble({
  message,
  time,
  fresh,
}: {
  message: Exclude<UseCaseMessage, Reply>
  time: string
  fresh: boolean
}) {
  const meta = (
    <small>
      {time} <span className="uc-tick">✓✓</span>
    </small>
  )
  const freshClass = fresh ? " uc-fresh" : ""
  if ("receipt" in message)
    return (
      <div className={`uc-m uc-out uc-media${freshClass}`}>
        <Receipt receipt={message.receipt} />
        {meta}
      </div>
    )
  const text = "tap" in message ? message.tap : message.text
  return (
    <div className={`uc-m uc-out${freshClass}`}>
      {"tap" in message ? (
        <div className="uc-quote">
          <b>EwaTrade</b>
          <span>{formatted(message.quote)}</span>
        </div>
      ) : null}
      <p>
        {text.split("\n").map((line, index) => (
          <span key={`${index}-${line}`}>
            {index > 0 ? <br /> : null}
            {formatted(line)}
          </span>
        ))}
      </p>
      {meta}
    </div>
  )
}

function ReplyBubble({
  message,
  index,
  time,
  pressed,
  fresh,
}: {
  message: Reply
  index: number
  time: string
  pressed: Set<string>
  fresh: boolean
}) {
  const buttons = [
    ...(message.buttons ?? []).map((label) => ({ label, icon: replyIcon })),
    ...(message.cta ? [{ label: message.cta, icon: openIcon }] : []),
  ]
  return (
    <div className={`uc-grp uc-in${fresh ? " uc-fresh" : ""}`}>
      <div className="uc-m uc-in">
        {message.head ? (
          <p className="uc-h">{formatted(message.head)}</p>
        ) : null}
        <p>
          <ReplyLines lines={message.lines} />
        </p>
        <small>{time}</small>
      </div>
      {buttons.length ? (
        <div className="uc-wbtns">
          {buttons.map(({ label, icon }) => (
            <span
              key={label}
              className={`uc-wbtn${pressed.has(`${index}:${label}`) ? " is-pressed" : ""}`}
            >
              {icon}
              {label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/**
 * A light WhatsApp phone showing one conversation. `live` animates new
 * bubbles and scrolls smoothly; otherwise the chat is drawn as it stands.
 */
export function WhatsAppUseCasePhone({
  scene,
  state,
  live,
  labelledBy,
}: {
  scene: UseCase
  state: ChatState
  live: boolean
  labelledBy: string
}) {
  const wall = useRef<HTMLDivElement>(null)
  const count = state.shown.length
  const typing = state.typing
  useEffect(() => {
    const element = wall.current
    if (!element) return
    // Read so the effect reruns per bubble; the wall itself is what scrolls.
    void count
    void typing
    if (live)
      element.scrollTo({ top: element.scrollHeight, behavior: "smooth" })
    else {
      const frame = requestAnimationFrame(() => {
        element.scrollTop = element.scrollHeight
      })
      return () => cancelAnimationFrame(frame)
    }
  }, [count, typing, live])
  return (
    <div className="uc-phone uc-wa">
      <div className="uc-status" aria-hidden="true">
        <strong>9:41</strong>
        <span>▮▮▮ ▰</span>
      </div>
      <div className="uc-bar">
        <Icon name="chevronLeft" />
        <span className="uc-logo">
          <BrandMark />
        </span>
        <div>
          <strong>EwaTrade</strong>
          <small className="uc-presence">
            {typing ? "typing…" : "Business account"}
          </small>
        </div>
        <Icon name="more" />
      </div>
      <div
        className="uc-wall"
        ref={wall}
        role="log"
        aria-live="off"
        aria-labelledby={labelledBy}
      >
        <span className="uc-day">TODAY</span>
        {state.shown.map((index) => {
          const message = scene.messages[index]
          if (!message) return null
          return message.from === "owner" ? (
            <OwnerBubble
              key={index}
              message={message}
              time={scene.time}
              fresh={live}
            />
          ) : (
            <ReplyBubble
              key={index}
              message={message}
              index={index}
              time={scene.time}
              pressed={state.pressed}
              fresh={live}
            />
          )
        })}
        {typing ? (
          <div className="uc-m uc-in uc-typing" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
        ) : null}
      </div>
      <div className="uc-compose">
        <span className="uc-ico">
          <Icon name="plus" />
        </span>
        <div className="uc-field">
          <span className="uc-input">Message</span>
        </div>
        <span className="uc-ico">
          <Icon name="mic" />
        </span>
      </div>
      <div className="uc-home" aria-hidden="true" />
    </div>
  )
}
