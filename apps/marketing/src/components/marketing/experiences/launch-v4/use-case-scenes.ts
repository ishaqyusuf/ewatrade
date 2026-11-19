/**
 * The assistant use cases shown in the landing showcase. Illustrative sample
 * business: Jawdah Poultry, an egg seller in Ilorin. Preview only: nothing is
 * sent or saved.
 *
 * Reply lines use WhatsApp formatting: *bold* _italic_ ~strike~ ```mono```,
 * "> " quote, "- " bullet and "" for a spacer.
 */
export type UseCaseGroup = "setup" | "sell" | "paid" | "out" | "ask"

export type ReceiptPhoto = {
  amount: string
  from: string
  to: string
  when: string
}

export type UseCaseMessage =
  | { from: "owner"; text: string }
  | { from: "owner"; receipt: ReceiptPhoto }
  /** The owner taps a reply button; `quote` names the message it answers. */
  | { from: "owner"; tap: string; quote: string }
  | {
      from: "ewatrade"
      head?: string
      lines: readonly string[]
      buttons?: readonly string[]
      cta?: string
    }

export type UseCase = {
  id: string
  group: UseCaseGroup
  title: string
  /** One line under the title in the list. */
  line: string
  /** Clock time on every bubble, 24-hour. */
  time: string
  messages: readonly UseCaseMessage[]
}

const NOTHING = "_Nothing is saved until you confirm._"
const REVIEW = ["Confirm", "Edit", "Cancel"] as const

export const USE_CASES: readonly UseCase[] = [
  {
    id: "business",
    group: "setup",
    title: "Create a business",
    time: "08:02",
    line: "Name it and say what you sell. EwaTrade sets up your store.",
    messages: [
      {
        from: "owner",
        text: "Create a business: Jawdah Poultry. We sell eggs in Ilorin",
      },
      {
        from: "ewatrade",
        lines: [
          "🏪 Two things for *Jawdah Poultry*:",
          "1. Products, services or both?",
          "2. How do customers pay you?",
        ],
      },
      { from: "owner", text: "products. cash and transfer" },
      {
        from: "ewatrade",
        head: "🧾 New business",
        lines: [
          "*Jawdah Poultry*",
          "Poultry & eggs · Ilorin",
          "Sells: products",
          "Payments: cash and transfer",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 New business" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Jawdah Poultry is ready*",
          "Your store: jawdah.ewatrade.com",
          "",
          "Next, send your prices to add your goods.",
        ],
        buttons: ["Add goods", "Menu"],
      },
    ],
  },
  {
    id: "connect",
    group: "setup",
    title: "Connect your business",
    time: "09:10",
    line: "Link WhatsApp or Telegram to the business you already run.",
    messages: [
      { from: "owner", text: "CONNECT" },
      {
        from: "ewatrade",
        lines: ["👋 Send the email you sign in to EwaTrade with."],
      },
      { from: "owner", text: "jawdah@example.com" },
      {
        from: "ewatrade",
        lines: [
          "🔒 If *jawdah@example.com* has an account, a 6-digit code is on its way.",
          "Send the code here.",
        ],
      },
      { from: "owner", text: "482913" },
      {
        from: "ewatrade",
        lines: [
          "✅ Email confirmed.",
          "",
          "Connect this number to *Jawdah Poultry*?",
          "You're the Owner.",
        ],
        buttons: ["Connect", "Not now"],
      },
      {
        from: "owner",
        tap: "Connect",
        quote: "Connect this number to Jawdah Poultry?",
      },
      {
        from: "ewatrade",
        lines: [
          "✅ Connected.",
          "Ask in your own words, like _today’s sales_ or _sold 4 crates to Amina_.",
        ],
        buttons: ["Today’s sales", "Menu"],
      },
    ],
  },
  {
    id: "goods",
    group: "setup",
    title: "Add your goods",
    time: "10:05",
    line: "Paste your price list. Units, packs and stock come out right.",
    messages: [
      {
        from: "owner",
        text: "Add these to my goods:\nSmall egg: 150\nBig egg: 200\nCrate of Big Egg (30 eggs): 5500\nCrate of Small Egg: 4000.\nWe also pack in carton: 12 crates.\nCurrently in stock: 200 big crates, 150 small crates.",
      },
      {
        from: "ewatrade",
        lines: ["📦 One check: is a crate of small eggs also 30 eggs?"],
        buttons: ["Yes, 30", "No"],
      },
      { from: "owner", tap: "Yes, 30", quote: "📦 One check" },
      {
        from: "ewatrade",
        head: "🧾 Review 2 goods items",
        lines: [
          "*Big egg*",
          "₦200 an egg · ₦5,500 a crate",
          "Stock: 200 crates",
          "",
          "*Small egg*",
          "₦150 an egg · ₦4,000 a crate",
          "Stock: 150 crates",
          "",
          "Packs: 1 crate = 30 eggs",
          "1 carton = 12 crates",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Review 2 goods items" },
      {
        from: "ewatrade",
        lines: [
          "✅ *2 goods items added*",
          "Big egg and Small egg · sold by egg, crate or carton",
          "Opening stock: 200 big, 150 small crates",
        ],
        cta: "Open goods",
      },
    ],
  },
  {
    id: "order",
    group: "sell",
    title: "Create an order",
    time: "11:20",
    line: "Say who ordered what. Check the draft, then confirm.",
    messages: [
      {
        from: "owner",
        text: "Order for Musa Ibrahim: 2 cartons of big eggs, deliver tomorrow",
      },
      {
        from: "ewatrade",
        head: "🧾 New order · Musa Ibrahim",
        lines: [
          "*2 cartons · Big egg*",
          "24 crates × ₦5,500 · *₦132,000*",
          "",
          "Delivery: tomorrow, Fri 20 Nov",
          "Paid: nothing yet",
          "Stock: 200 → 176 crates when delivered",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 New order · Musa Ibrahim" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Order created* · ```ORD-063```",
          "Musa Ibrahim · *₦132,000* to pay",
          "Delivery tomorrow",
        ],
        buttons: ["Payment link", "Record payment"],
      },
    ],
  },
  {
    id: "link",
    group: "paid",
    title: "Send a payment link",
    time: "11:24",
    line: "A payment page for the order, ready to forward.",
    messages: [
      { from: "owner", text: "payment link for ORD-063" },
      {
        from: "ewatrade",
        head: "🧾 Review payment link",
        lines: [
          "```ORD-063``` · Musa Ibrahim",
          "Amount: *₦132,000*",
          "Pays into: Business bank ··4417",
          "Works for 72 hours",
          "",
          "_Nothing is created until you confirm._",
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Review payment link" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Payment link ready*",
          "Nothing was sent to Musa. Forward him the next message.",
        ],
      },
      {
        from: "ewatrade",
        lines: [
          "Hello Musa, here is the payment page for your order *ORD-063* from Jawdah Poultry.",
          "",
          "Amount: *₦132,000*",
          "jawdah.ewatrade.com/pay/8fKq2N",
        ],
      },
    ],
  },
  {
    id: "receipt",
    group: "paid",
    title: "Upload a receipt",
    time: "15:42",
    line: "Send the bank receipt. EwaTrade finds the order it pays.",
    messages: [
      {
        from: "owner",
        receipt: {
          amount: "₦132,000.00",
          from: "MUSA IBRAHIM",
          to: "JAWDAH POULTRY ··4417",
          when: "19 Nov 2026, 15:41",
        },
      },
      {
        from: "ewatrade",
        head: "🧾 Payment for ORD-063",
        lines: [
          "*₦132,000* from MUSA IBRAHIM",
          "Into Business bank ··4417 · 3:41 pm",
          "",
          "Musa Ibrahim owes *₦132,000* on ```ORD-063```.",
          "After this: *paid in full*.",
          "",
          NOTHING,
        ],
        buttons: ["Confirm", "Other order", "Cancel"],
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Payment for ORD-063" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Payment recorded* · ```ORD-063```",
          "₦132,000 · Business bank",
          "_Receipt kept on the order._",
        ],
        cta: "View order",
      },
    ],
  },
  {
    id: "accounts",
    group: "setup",
    title: "Add money accounts",
    time: "08:30",
    line: "Bank, cash or POS, each with its opening balance.",
    messages: [
      {
        from: "owner",
        text: "add bank account Business bank, 0123454417, 250k. Cash at the shop is 40k",
      },
      {
        from: "ewatrade",
        head: "🧾 2 new accounts",
        lines: [
          "1. *Business bank* · Bank ··4417",
          "Opening balance: *₦250,000*",
          "",
          "2. *Cash* · Cash",
          "Opening balance: *₦40,000*",
          "",
          "_Opening balances, not income._",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 2 new accounts" },
      {
        from: "ewatrade",
        lines: [
          "✅ *2 accounts added*",
          "Business bank ··4417 · ₦250,000",
          "Cash · ₦40,000",
        ],
        cta: "View accounts",
      },
    ],
  },
  {
    id: "payment",
    group: "paid",
    title: "Record a payment",
    time: "16:05",
    line: "Cash, transfer or both. The order balance updates.",
    messages: [
      { from: "owner", text: "ORD-064 paid in cash" },
      {
        from: "ewatrade",
        head: "🧾 Review payment",
        lines: [
          "```ORD-064``` · Amina Bello",
          "Received: *₦11,000* cash",
          "Into: Cash",
          "After this: *paid in full*",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Review payment" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Payment recorded* · ```ORD-064```",
          "Amina Bello owes nothing now.",
        ],
      },
      { from: "owner", text: "ORD-065 paid 5k in cash, 5k to Business bank" },
      {
        from: "ewatrade",
        head: "🧾 Review payment",
        lines: [
          "```ORD-065``` · Mr Okon",
          "Received *₦10,000*:",
          "- ₦5,000 cash · Cash",
          "- ₦5,000 transfer · Business bank ··4417",
          "After this: *paid in full*",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
    ],
  },
  {
    id: "supplier",
    group: "out",
    title: "Pay a supplier",
    time: "13:15",
    line: "Record what you paid. The supplier balance goes down.",
    messages: [
      {
        from: "owner",
        text: "paid Sunrise Feeds 150k for the layer feed, from the bank",
      },
      {
        from: "ewatrade",
        head: "🧾 Review supplier payment",
        lines: [
          "*₦150,000* to Sunrise Feeds",
          "Bill ```B-112``` · Layer feed",
          "From: Business bank ··4417",
          "",
          "You owe Sunrise Feeds: ₦210,000 → *₦60,000*",
          "Business bank: ₦382,000 → *₦232,000*",
          "",
          "_Records a payment you already made._",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Review supplier payment" },
      {
        from: "ewatrade",
        lines: [
          "✅ *Supplier payment recorded* · ```P-0418```",
          "₦150,000 · Sunrise Feeds",
          "Still owed: *₦60,000*",
        ],
      },
    ],
  },
  {
    id: "spend",
    group: "out",
    title: "Spend money",
    time: "14:20",
    line: "Diesel, delivery, transport. Know where the money went.",
    messages: [
      { from: "owner", text: "sent 8k to Tunde for delivery, from the bank" },
      {
        from: "ewatrade",
        head: "🧾 Review money out",
        lines: [
          "*₦8,000* to Tunde",
          "For: Delivery",
          "From: Business bank ··4417",
          "Business bank: ₦232,000 → *₦224,000*",
          "",
          "_Tunde isn’t one of your accounts, so this is money out._",
          NOTHING,
        ],
        buttons: REVIEW,
      },
      { from: "owner", tap: "Confirm", quote: "🧾 Review money out" },
      {
        from: "ewatrade",
        lines: ["✅ *Money out recorded*", "₦8,000 · Delivery · Tunde"],
      },
      { from: "owner", text: "12k diesel for the generator, paid cash" },
      {
        from: "ewatrade",
        head: "🧾 Review expense",
        lines: [
          "*₦12,000* · Generator diesel",
          "Paid from: Cash",
          "Cash: ₦40,000 → *₦28,000*",
          "",
          NOTHING,
        ],
        buttons: REVIEW,
      },
    ],
  },
  {
    id: "today",
    group: "ask",
    title: "Today’s sales",
    time: "18:40",
    line: "Sales, money received and what is still owed.",
    messages: [
      { from: "owner", text: "How did we do today?" },
      {
        from: "ewatrade",
        head: "📊 Today so far",
        lines: [
          "*₦184,500* from 11 orders",
          "",
          "- Received *₦165,000*",
          "- Not yet paid *₦19,500*",
          "",
          "Best seller: Big egg · 22 crates",
        ],
        buttons: ["Unpaid orders", "This week"],
      },
    ],
  },
  {
    id: "owes",
    group: "ask",
    title: "Who owes you",
    time: "19:05",
    line: "Every customer balance, largest first.",
    messages: [
      { from: "owner", text: "who owes me?" },
      {
        from: "ewatrade",
        head: "💰 Who owes you",
        lines: [
          "*₦45,000* from 4 customers",
          "",
          "1. Chidi Eze · *₦22,000*",
          "2. Bola Ade · *₦11,000*",
          "3. Mr Okon · *₦8,000*",
          "4. Halima Sani · *₦4,000*",
        ],
        buttons: ["Unpaid orders", "Payment link"],
      },
    ],
  },
]
