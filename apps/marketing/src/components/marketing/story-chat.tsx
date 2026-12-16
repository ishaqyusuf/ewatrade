"use client"
import { Icon } from "@/components/marketing/icon"
import { marketingAttrs } from "@/lib/marketing-interactions"
import { useEffect, useRef, useState } from "react"

const questions = [
  {
    question: "What’s still unpaid?",
    total: "₦37,500",
    hint: "Two orders have a balance.",
    lines: [
      ["Amaka Eze · #1087", "₦24,500"],
      ["Walk-in · #1086", "₦13,000"],
    ],
    followUps: [
      [
        "What did Amaka buy?",
        "One 30 ml Hibiscus serum on order #1087. The full ₦24,500 is still due.",
      ],
      [
        "Why only ₦13,000?",
        "The two Dusk candles cost ₦33,000. There’s a ₦20,000 transfer on #1086, leaving ₦13,000.",
      ],
    ],
  },
  {
    question: "Which products are running low?",
    total: "3 products",
    hint: "At or below the three-unit threshold.",
    lines: [
      ["Hibiscus serum", "2 left"],
      ["Shea butter and rose mist", "3 each"],
    ],
    followUps: [
      [
        "Which is lowest?",
        "Hibiscus serum. Two 30 ml bottles are left at Lekki, one below your alert level.",
      ],
      [
        "What about body oil?",
        "You have 12 bottles left. Adeola bought two on order #1088.",
      ],
    ],
  },
  {
    question: "How much did we receive?",
    total: "₦246,500",
    hint: "Received on today’s sales.",
    lines: [
      ["Cash", "₦89,500"],
      ["Transfers", "₦157,000"],
    ],
    followUps: [
      [
        "How much did we sell?",
        "Eight orders totalled ₦284,000. After the ₦246,500 received, there’s ₦37,500 to collect.",
      ],
      [
        "Did Adeola pay?",
        "Yes. A ₦49,000 transfer covers order #1088 in full. Pickup is separate.",
      ],
    ],
  },
] as const

const channels = { wa: "WhatsApp", tg: "Telegram" } as const
type Channel = keyof typeof channels
const prompts = [...questions.map(({ question }) => question), "Record a sale"]

function Summary({ summary }: { summary: (typeof questions)[number] }) {
  const [selected, setSelected] = useState<number | null>(null)
  const turn = selected === null ? null : summary.followUps[selected]
  return (
    <>
      <div className="ask">{summary.question}</div>
      <div className="reply">
        <b>{summary.total}</b>
        <p>{summary.hint}</p>
        {summary.lines.map(([label, value]) => (
          <div className="line" key={label}>
            {label}
            <strong>{value}</strong>
          </div>
        ))}
      </div>
      {turn && (
        <>
          <div className="ask">{turn[0]}</div>
          <div className="reply">{turn[1]}</div>
        </>
      )}
      <div className="follow">
        {summary.followUps.map(([question], index) => {
          const active = selected === index
          return (
            <button
              type="button"
              key={question}
              data-chat={active ? "reset" : `ask${index}`}
              onClick={() => setSelected(active ? null : index)}
            >
              {active ? "Back to summary" : question}
            </button>
          )
        })}
      </div>
    </>
  )
}

function SampleSale() {
  const [units, setUnits] = useState(1)
  const [stage, setStage] = useState<"draft" | "change" | "cancel" | "confirm">(
    "draft",
  )
  function draft(quantity: number) {
    setUnits(quantity)
    setStage("draft")
  }
  return (
    <>
      <div className="ask">
        Record {units === 1 ? "one bottle" : "two bottles"} of body oil. Paid in
        cash.
      </div>
      <div className="reply">
        <b>₦{(18500 * units).toLocaleString("en-NG")}</b>
        <p>{units} × Baobab body oil · Cash</p>
        {stage === "draft" ? (
          <>
            Lekki · {12 - units} left after this sale. Review before saving.
            <div className="respond">
              <button
                type="button"
                data-chat="confirm"
                {...marketingAttrs("confirm_sample", "assistant")}
                onClick={() => setStage("confirm")}
              >
                Confirm
              </button>
              <button
                type="button"
                data-chat="change"
                {...marketingAttrs("review", "assistant")}
                onClick={() => setStage("change")}
              >
                Edit
              </button>
              <button
                type="button"
                data-chat="cancel"
                {...marketingAttrs("cancel_review", "assistant")}
                onClick={() => setStage("cancel")}
              >
                Cancel
              </button>
            </div>
          </>
        ) : stage === "change" ? (
          <>
            How many bottles?
            <div className="respond">
              <button type="button" data-chat="1" onClick={() => draft(1)}>
                One
              </button>
              <button type="button" data-chat="2" onClick={() => draft(2)}>
                Two
              </button>
            </div>
          </>
        ) : (
          <>
            {stage === "cancel" ? "Draft cancelled." : "Sample sale confirmed."}{" "}
            No records changed.
            <div className="respond">
              <button
                type="button"
                data-chat="restart"
                onClick={() => draft(1)}
              >
                Try again
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}

export function BusinessChat({
  marks,
  children,
}: { marks: Record<Channel, React.ReactNode>; children: React.ReactNode }) {
  const [channel, setChannel] = useState<Channel>("wa")
  const [prompt, setPrompt] = useState({ index: 0, revision: 0 })
  const transcript = useRef<HTMLDivElement>(null)
  const summary = questions[prompt.index]
  useEffect(() => {
    function selectChannel(event: Event) {
      if (
        event instanceof CustomEvent &&
        (event.detail === "wa" || event.detail === "tg")
      )
        setChannel(event.detail)
    }
    window.addEventListener("lagoon-channel", selectChannel)
    return () => window.removeEventListener("lagoon-channel", selectChannel)
  }, [])
  function selectPrompt(index: number) {
    setPrompt((previous) => ({ index, revision: previous.revision + 1 }))
  }
  function focusResponse() {
    requestAnimationFrame(() => {
      const root = transcript.current
      const target =
        root?.querySelector<HTMLButtonElement>('[data-chat="reset"]') ??
        root?.querySelector("button")
      target?.focus({ preventScroll: true })
      if (window.innerWidth <= 730) target?.scrollIntoView({ block: "nearest" })
    })
  }
  return (
    <>
      <section id="business">
        <div className="wrap split">
          <div>
            <h2>
              Try a sample
              <br />
              <em>shop chat.</em>
            </h2>
            <p>
              Preview a WhatsApp or Telegram conversation. Check a sample
              balance, look up stock or review a sale. Nothing here changes your
              records.
            </p>
            <fieldset
              id="channels"
              style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}
              aria-label="Choose a messaging app"
            >
              {(["wa", "tg"] as const).map((key) => (
                <button
                  type="button"
                  key={key}
                  data-channel={key}
                  {...marketingAttrs("conversation", "assistant")}
                  aria-pressed={channel === key}
                  onClick={() => setChannel(key)}
                >
                  {marks[key]} {channels[key]}
                </button>
              ))}
            </fieldset>
            <div id="prompts">
              {prompts.map((label, index) => (
                <button
                  type="button"
                  key={label}
                  aria-pressed={index === prompt.index}
                  onClick={() => {
                    selectPrompt(index)
                    if (window.innerWidth <= 730)
                      requestAnimationFrame(() =>
                        transcript.current?.scrollIntoView({
                          block: "nearest",
                        }),
                      )
                  }}
                >
                  {label}
                  <Icon name="arrow-up-right" size={21} />
                </button>
              ))}
            </div>
          </div>
          <div className="dialogue">
            <div className="transcript" data-channel={channel} ref={transcript}>
              <h3 id="chatTitle">
                {marks[channel]}EwaTrade on {channels[channel]}
              </h3>
              <div
                id="chat"
                aria-live="polite"
                onClickCapture={(event) => {
                  if ((event.target as Element).closest("button"))
                    focusResponse()
                }}
              >
                {summary ? (
                  <Summary key={prompt.revision} summary={summary} />
                ) : (
                  <SampleSale key={prompt.revision} />
                )}
              </div>
            </div>
            <small>Example conversation · Orí Botanics</small>
          </div>
        </div>
      </section>
      <section id="control" aria-labelledby="controlTitle">
        <div className="wrap info">
          <div>
            <h2 id="controlTitle">
              You have the
              <br />
              <em>final say.</em>
            </h2>
            <a
              href="#business"
              id="tryReview"
              onClickCapture={() => selectPrompt(questions.length)}
            >
              Try reviewing a sale{" "}
              <i>
                <Icon name="arrow-up" size={21} />
              </i>
            </a>
          </div>
          {children}
        </div>
      </section>
    </>
  )
}
