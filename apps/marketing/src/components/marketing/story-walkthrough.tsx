"use client"
import { Icon } from "@/components/marketing/icon"
import { marketingAttrs } from "@/lib/marketing-interactions"
import Image from "next/image"
import { useState } from "react"

const walkthroughs = {
  tour: [
    {
      title: "What did Adeola buy?",
      body: "Two bottles of body oil and a jar of shea butter. Pick the items, choose Adeola and check the ₦49,000 total.",
      src: "02",
      alt: "Checkout for Adeola Bello",
    },
    {
      title: "How much did she pay?",
      body: "Her transfer covers all ₦49,000. Record it against the order once you’ve checked your account. Her balance is now ₦0.",
      src: "paid",
      alt: "Order #1088 paid by transfer",
    },
    {
      title: "What’s left on the shelf?",
      body: "The sale takes two bottles out of stock. You have 12 left. Your low stock alert is set to three.",
      src: "03",
      alt: "Baobab body oil with 12 bottles left",
    },
  ],
  work: [
    {
      title: "Book a service",
      body: "A custom fragrance is due at 4 pm. Check the deposit, follow the work and mark it ready for pickup.",
      src: "05",
      alt: "Fragrance blending, in progress",
    },
    {
      title: "Check unpaid balances",
      body: "A customer paid ₦20,000 towards a ₦33,000 order. Keep the remaining ₦13,000 on that order until they settle up.",
      src: "04",
      alt: "Part-paid candle order",
    },
    {
      title: "Close the day",
      body: "Today’s eight orders came to ₦284,000. You received ₦246,500 in cash and transfers. That leaves ₦37,500 to collect.",
      src: "06",
      alt: "Money received and outstanding",
    },
  ],
} as const

export function Walkthrough({
  id,
  children,
}: { id: keyof typeof walkthroughs; children: React.ReactNode }) {
  const steps = walkthroughs[id]
  const [active, setActive] = useState(0)
  const current = steps[active] ?? steps[0]
  const tour = id === "tour"
  return (
    <section id={id} className="wrap split">
      <div className={tour ? "tourText" : undefined}>
        <h2>{children}</h2>
        <div id={tour ? "steps" : "jobs"}>
          {steps.map(({ title, body }, index) => (
            <button
              type="button"
              key={title}
              {...marketingAttrs(
                index < active ? "previous_step" : "next_step",
                "timeline",
              )}
              aria-pressed={index === active}
              onClick={() => setActive(index)}
            >
              <span>
                {title}
                <Icon name="caret-right" size={21} />
              </span>
              <small>{body}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="product">
        <Image
          id={tour ? "demo" : "workImg"}
          src={`/lagoon/${current.src}.png`}
          alt={current.alt}
          width={1170}
          height={2532}
          sizes="274px"
          style={{ height: "auto" }}
        />
      </div>
    </section>
  )
}
