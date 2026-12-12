import { expect, test } from "bun:test"
import { marketingInteraction } from "@/lib/marketing-interactions"
import { safeBatch } from "@ewatrade/events/policy"
import { renderToStaticMarkup } from "react-dom/server"
import { Footer } from "./footer"
import { Header } from "./header"
import { Story } from "./story"

test("the integrated landing page uses only fixed analytics metadata", async () => {
  const links = {
    startHref: "/signup",
    loginHref: "/login",
    domainSearchEnabled: true,
  }
  const html = renderToStaticMarkup(
    <>
      <Header {...links} home />
      <Story signupEnabled startHref={links.startHref} />
      <Footer {...links} home />
    </>,
  )
  const events: NonNullable<ReturnType<typeof marketingInteraction>>[] = []

  await new HTMLRewriter()
    .on("[data-marketing-action]", {
      element(el) {
        // Accessibility-only jump has no funnel meaning.
        if (el.getAttribute("class") === "skip") return
        const event = marketingInteraction({
          action: el.getAttribute("data-marketing-action"),
          channel: el.getAttribute("data-marketing-channel"),
          category: el.getAttribute("data-marketing-category"),
        })
        expect(event).not.toBeNull()
        if (event) events.push(event)
      },
    })
    .transform(new Response(html))
    .text()
  for (const action of [
    "navigation",
    "menu_open",
    "theme",
    "login",
    "signup",
    "next_step",
    "faq",
    "compare",
    "conversation",
  ]) {
    expect(events.some((e) => e.properties.action === action)).toBe(true)
  }
  const batch = safeBatch(
    {
      sentAt: new Date().toISOString(),
      sdk: { name: "@ishaqyusuf/logly-core", version: "0.2.0" },
      events: events.map((event) => ({
        ...event,
        eventId: crypto.randomUUID(),
        project: "wrong",
        version: 1,
        source: "browser",
        occurredAt: new Date().toISOString(),
        visitorId: "fixture",
        route: "/",
      })),
    },
    "ewatrade-marketing",
  )
  expect(batch.events).toHaveLength(events.length)
  expect(batch.events.every((e) => e.project === "ewatrade-marketing")).toBe(
    true,
  )
  expect(JSON.stringify(batch)).not.toMatch(
    /Amina|Jawdah|4,500|184,500|Search preview|Search orders|wa.me|t\.me\//,
  )
})
