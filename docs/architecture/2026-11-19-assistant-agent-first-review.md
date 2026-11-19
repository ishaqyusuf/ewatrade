# Assistant architecture review: agent-first vs EwaTrade's contract pipeline

Date: 19 Nov 2026 · Scope: EwaTrade `main` at `185adff6d`; Midday at `c511619e8` (`/Users/M1PRO/Documents/code/_kitchen_sink/midday`) · Read-only review, no product code changed.

## TL;DR

- **You are partly right about the tedium, but you are blaming the wrong layer.** EwaTrade already runs a `ToolLoopAgent` (`apps/api/src/assistant/general-turn-execution.ts:330-357`) — the same agent Midday uses. The cost comes from three things around it: regex chat collectors that run before the model, a hand-built editor per action on two clients, and ~15 places to register each feature by hand. The signed proposal and Confirm step costs little per feature and is the part worth keeping.
- **Midday is not "very secure and accurate" for writes.** All of its write safety comes from the prompt. Every linked member gets every scope (`apps/api/src/bot/runtime.ts:86,240`), so roles are never checked. "Ask before delete/send" exists only as prompt text (`apps/api/src/chat/prompt.ts:50-51,123-125`). The MCP `destructiveHint` annotations are declared and never enforced (`apps/api/src/mcp/types.ts:21-40`, with no consumer in `apps/api` or `packages/bot`). Writes have no idempotency key, no replay protection and no binding to what the user saw. Midday's good parts are team scoping in every query, account linking, and fast, cheap tool selection.
- **Recommendation:** go agent-first for reading and conversation. Let the model write the copy, but only inside a typed message schema that code renders per channel. Let the model fill typed drafts instead of the regex collectors doing it. Tier the writes:
  - direct write with Undo for low-risk, reversible changes;
  - a **one-tap Confirm card (no form)** for money and stock;
  - Confirm plus step-up for irreversible, outward or authority changes.

  Keep the proposal kernel (`general-proposals.ts:311-416`) as the single write path, and **generate** the per-feature registrations from the manifest. The target is a new money feature in 1 slice touching ~3 files, instead of 5–6 slices touching ~15 files each.

---

## 0. What one feature costs today (evidence)

"Record payment out" (`money_payment_out`, manifest `packages/assistant/src/capabilities/manifest.ts:1986-2016`) shipped in 5 commits between 18 and 19 Nov 2026: `5b3fa115d`, `147e41493`, `41793df49`, `989c16ec1` and `b10c3a315`. Together they touched **115 files and added ~8,100 lines**. The first slice alone (`5b3fa115d`, 28 files, +2,794) touched:

| Registration point | File |
|---|---|
| Contract and regex parser | `packages/assistant/src/general/payment-out.ts` (+405), `general/contracts.ts`, `general/stated-money.ts` |
| Manifest entry | `packages/assistant/src/capabilities/manifest.ts`, `COVERAGE.md` |
| Prompt line | `packages/assistant/src/general/prompt.ts` |
| Chat collector and handler order | `apps/api/src/assistant/general-payment-out-chat.ts` (+347), `general-turn-execution.ts:261-268` |
| Adapter | `apps/api/src/assistant/general-payment-out.ts` (+492), `general-actions.ts` |
| Proposals and channel review | `general-proposals.ts`, `channel-proposal-review.ts`, `capability-action-handoff.ts` |
| Channel collection copy | `packages/assistant/src/channels/collection.ts` |
| Dashboard editor | `apps/dashboard/.../general-payment-out-editor.tsx` (+201), `general-proposal-editor.tsx`, `general-chat.tsx` |
| Mobile editor and parity | `apps/mobile/.../general-payment-out-editor.tsx` (+227), `general-proposal-editor.tsx`, `native-parity.ts` |
| Router | `apps/api/src/trpc/routers/assistant.ts` |
| Tests | 5 test files (~950 lines) |

About 40% of those lines are the regex collector and the two client editors. The adapter, which holds the actual business rules, is ~490 lines. That split matters for the recommendation.

---

## 1. How a message is handled

### EwaTrade (`executeGeneralTurn`, `apps/api/src/assistant/general-turn-execution.ts`)

1. **Transport.** An app request, or a WhatsApp/Telegram webhook, becomes a linked identity (`channel-principal.ts`). The tenant, store and role are resolved fresh for every tool call (`general-tools.ts:492-510`, the `wrap` function: scope change → throw, `assertCapability` per read).
2. **Deterministic fast paths** run before any model call:
   - Plain balance and transaction reads call the gated tool directly and reply with fixed text (`:123-186`).
   - A bare "confirm/cancel/yes" on a channel is never handled by the model (`:201-205`, `:296-303`). Confirmation must match a server-issued review.
   - Receipt images or PDFs go to `handleReceiptChat` (`:206-257`).
   - Six regex collectors run in a fixed priority order: create account → payment out → transfer → expense → money in → sale (`:261-329`). Each one is skipped when the role lacks the capability or the installed app is too old (`:300-305`).
3. **Model fallback.** A `ToolLoopAgent` with `stepCountIs(6)`, `maxOutputTokens: 2000`, the role-filtered tool set (`general-tools.ts:3044+`, "List only what the actor may use now"), the channel instructions appended to the prompt, and only draft-producing write tools (`draftAction` at `general-tools.ts:2961`, `editCurrentAction`, the payout draft). They can only create or revise a proposal.
4. **Reply.** Text plus structured parts (`data-general-proposal`, `data-channel-question`) that each channel renders in code.

**Latency and cost.** Turns caught by the fast paths cost 0 model calls and take tens of ms plus database time. Model turns take 1–6 steps. **Failure modes:**
- Regex false positives steal the turn: "paid Alaja 5k for fuel" is an expense or a payment out depending on handler order, which is why the ordering comments exist (`:258-260`, `:274-286`).
- Phrasing the regexes don't cover drops to the model, which can only draft.
- Precedence bugs grow combinatorially as handlers are added.

### Midday (`handleIncomingMessage`, `apps/api/src/bot/runtime.ts:149-298`)

1. **Transport.** The Chat SDK adapters (Slack, WhatsApp, Telegram, iMessage) hand messages to `onNewMention` / `onSubscribedMessage` (`:101-135`). Identity comes from a one-time link code or a stored platform identity, with `hasCurrentTeamAccess` checked on every message (`:532-703`). This part is good.
2. **Attachments** go straight into the inbox pipeline (`processInboxUpload`, `:705-788`). Downloads are host-allowlisted (`:69-74`). File and image parts are stripped before the model runs (`:273`).
3. **One agent for everything.** `streamMiddayAssistant` (`apps/api/src/chat/assistant-runtime.ts:50-71`) uses `gpt-4.1-mini` with `stopWhen: stepCountIs(10)`. Each step, `prepareStep` picks **12 tools by embedding similarity** (toolpick, `text-embedding-3-small`, `chat/tools.ts:39-72,91-113`). Composio tools for external apps and `web_search` are always on.
4. **Reply.** Platform style comes from prompt text (`packages/bot/src/platform-rules.ts:17-36`), e.g. "produce zero text until final", "no tables on WhatsApp". The model's markdown stream is posted as-is (`runtime.ts:282`).

**Latency and cost.** Every turn costs at least one model call plus embedding lookups, and up to 10 steps. Tool definitions and the index are cached process-wide from a warm-up context with all scopes (`chat/tools.ts:16-18,127-150`). **Failure modes:**
- The tool picker misses the right tool. Their only evals test exactly this (`apps/api/evals/tool-selection.eval.ts`, a deterministic scorer).
- The model ignores a style or confirmation rule.
- Answers are long and inconsistent across platforms.

**Verdict.** For reads and open-ended questions Midday's flow is simpler and good enough. EwaTrade's regex layer was a reasonable 2025 hedge against weak models and slow turns, but it now costs more than it saves.

---

## 2. Writes

### EwaTrade: one kernel for every write

- The model (or a collector) can only call `draftAction`. The payload is validated against the discriminated union of **role-permitted** action schemas (`general-tools.ts:715-719`). Money is canonicalized from stated words (`draftToolSchema`, `:372-402`).
- Adapter contract (`general-actions.ts:186-232`): `prepare` (server completes the draft) → `validate(lock)` (targets and references) → `review` (lines, presentation, question, choices) → `prepareExecution` / `execute(key)`.
- Signed approval (`proposal-security.ts:23-58`): an HMAC over {id, revision, payloadHash, tenant, store, actor, expiry}, compared in constant time, with the token hash stored.
- Confirm (`general-proposals.ts:311-416`):
  - fresh authority check (`:335`) and revision match (`:336`);
  - a confirm on an already-completed proposal returns the **saved receipt** after `authorizeRecovery` (`:338-346`), giving exactly-once behaviour;
  - digest, action version and token are checked (`:366-374`);
  - the target is re-validated under lock (`:376-391`);
  - an atomic `PENDING→EXECUTING` claim guards against races (`:393-404`);
  - execute with the proposal's `idempotencyKey` (`:405-409`).
- Channels: a typed "confirm" never decides anything. Taps resolve to an exact proposal and revision (`channel-reply-choice-turn.ts:283-322`).

### Midday: direct tool writes, confirmation by prompt

| Concern | What the code does | Evidence |
|---|---|---|
| Confirmation | Prompt rules only: "ask before delete/cancel/bulk/send". No server gate; the model can call `invoices_send` or `transactions_delete_bulk` (up to 1,000 ids) in the same step it decides to. | `chat/prompt.ts:50-51,123-125`; `mcp/tools/transactions.ts:436-478` |
| Destructive flags | `DESTRUCTIVE_ANNOTATIONS` are hints to MCP clients. The in-process agent ignores them. | `mcp/types.ts:21-40`; grep shows no consumer |
| Authorization | The bot passes `expandScopes(["apis.all"])` for **every** linked user. The team has `owner`/`member` roles (`trpc/routers/team.ts:101,228`), but the assistant never checks them, so a member can delete, send and mark paid through chat. | `bot/runtime.ts:86,240` |
| Idempotency and replay | No operation key. `invoices_send` reads the status and then updates it in a separate step (not atomic), then triggers a job. A model retry or a parallel tool call can double-send. `invoices_mark_paid`, `transactions_create` and `_bulk` have no dedup. | `mcp/tools/invoices.ts:1568-1622` |
| Binding to what the user saw | None. "Send it?" → "yes" makes the model re-derive the id from history. A hallucinated or wrong-thread UUID is accepted if it belongs to the team. | same |
| Cross-team isolation | **Good.** Every query is filtered by `teamId` (e.g. `deleteTransactions` filters `manual` and `teamId`), and the team comes from the linked identity, never from the model. | `packages/db/src/queries/transactions.ts:946-947` |
| Audit | Domain activity logs for some state changes (`logActivity`, `queries/invoices.ts:1124-1131`). No record of which chat turn or prompt caused a write. | — |
| Prompt-injection exposure | High. Inbox documents (`inbox_get` returns extracted data and a download), Slack thread history from other people (`includeNames`), external Composio app content and `web_search` results all enter the same context as write tools, and `web_search`/Composio are always active. One forwarded invoice PDF with instructions can steer `invoices_update`/`send`. Composio "gmail send" also gives a data-exfiltration channel, contradicting the prompt's own "You CANNOT send emails" (`prompt.ts:79,95`). | `chat/assistant-runtime.ts:53-69`; `mcp/tools/inbox.ts:101-164` |

**Verdict.** Midday works because most of its writes are bookkeeping on an invoicing and bank-feed product, where a mistaken categorisation can be undone. It would not pass a review for "money moved / stock changed / customer was messaged". EwaTrade's kernel is stricter than the industry norm and should stay. The problem is what sits on top of it: per-feature editors and a review *form*.

---

## 3. Mid-flow questions and formatted messages

**EwaTrade already has the right primitive.** `channelQuestionSchema` (`packages/assistant/src/channels/draft-question.ts:40-75`) is a typed question bound to `{proposalId, revision, payloadHash}` or a receipt state. It holds ≤10 choices of plain text (no URLs or bidi control characters, `:19-36`). Code renders it as:
- WhatsApp buttons (≤3, title ≤20) or a single-section list (10 rows, row ≤24, description ≤72) (`:117-163`);
- Telegram inline keyboards with bank and account grids (`:166-186`).

A stale tap answers "That choice expired. Nothing was changed." (`:15`; `channel-reply-choice-turn.ts:322`). This design handles Meta's interactive limits, stale taps and channel parity, and it can be tested with snapshots.

**The weak spot is copy.** Question text is hand-written per action (`collection.ts:25-60`, `paymentOutQuestion`, `simpleTransferQuestion`), and that is exactly where the per-feature cost comes from.

**Midday** has the model write the whole message as markdown with style hints in the prompt (`platform-rules.ts`). There are no buttons or lists, no stale-tap handling, and "send it?" is free text. Copy reads naturally, but it varies from turn to turn. It cannot respect WhatsApp's 3-button and 24-character limits because it emits no interactive messages at all, and it can only be checked by an LLM judge.

**Verdict.** Let the model write the *words*. Keep the *shape* (choices, bindings, limits) in the schema, rendered by code.

---

## 4. Scaling to the next 50 features

| | EwaTrade today | Midday style | Target |
|---|---|---|---|
| Engineering per feature | 5–6 slices, ~15 registration points, ~1.5–8k lines | 1 MCP tool file plus a prompt rule | Manifest entry plus adapter (`prepare/validate/execute`), and optionally a presentation hint |
| Regression risk | Handler order and regex overlaps; client editors drift | Tool-picker misses; prompt rules interfere with each other; no write guards | The model chooses among typed drafts; the kernel guards writes; evals catch routing |
| Testing | Strong unit and integration tests per adapter (230 test files in `apps/api/src/assistant`), small smoke evals (`packages/assistant/evaluations`) | Tool-selection eval only | Golden-conversation evals per capability, generated from manifest `examples`, plus kernel property tests |
| Model improvements | Mostly wasted: regexes intercept before the model | Fully captured | Captured for understanding and copy; writes still guarded |
| Multi-channel parity | Good, through code renderers | Prompt-dependent | Good: one message schema, three renderers |
| Older mobile clients | Gated per capability (`general-context.ts:82-100`); each new editor shape needs gating | n/a | A generic schema-driven review card works on old clients once shipped; new actions need no app release |

The biggest lever is a **generic, schema-driven review card and question renderer** on dashboard and mobile. Once it ships, new actions stop needing app releases or compatibility gates.

---

## 5. Security

| Area | EwaTrade | Midday | Keep / change |
|---|---|---|---|
| Authorization | Manifest roles per capability, re-checked per tool call and at Confirm | All scopes for every member; team isolation only | Keep. Move per-capability policy into the generated registry |
| Money correctness | Stated-money canonicalization, adapter validation, lock and re-validate at Confirm | Model-supplied amounts accepted as-is | Keep. Add a "stated vs drafted" check: every amount in the draft must appear in the user's text or a tool result |
| Hallucinated ids | Adapters resolve names to saved records; the model never sees raw ids as authority | Any UUID belonging to the team is accepted | Keep name→record resolution server-side |
| Replay and races | HMAC approval, revision, idempotency key, atomic claim, saved receipt | None | Keep exactly |
| Injection | Model can only draft; Confirm needs a human tap on a server-rendered review | Untrusted documents and web text share context with destructive tools | Keep. Tag tool results from documents/receipts as untrusted, and never let them open a T2/T3 write without a human tap |
| Audit | Proposal row = who, what, when, payload hash, receipt | Partial activity log | Keep. Under direct writes, the proposal row doubles as the audit and undo record |
| Compliance (Nigeria) | Bookkeeping records must be accurate, attributable and retained. The Nigeria Data Protection Act 2023 expects purpose limitation and security for customer data. Tax authorities expect immutable-in-effect books (corrections by reversal, not silent edits). | Not designed for this | An undo must post a **reversal entry**, never delete the history. Ledger effects stay append-only |

---

## 6. Pros and cons by dimension

| Dimension | EwaTrade pros | EwaTrade cons | Midday pros | Midday cons |
|---|---|---|---|---|
| Routing | Zero-cost fast paths; deterministic | Regex brittleness and ordering bugs; blocks model gains | One path; improves with models; tiny per-feature cost | Every turn pays for the model; tool-picker misses |
| Writes | Exactly-once, signed, role-checked, auditable | Review form plus per-action editors = slow to build and use | Instant; conversational | Prompt-only safety, no idempotency, no role checks, injection-prone |
| Questions and UI | Draft-bound buttons/lists, stale-tap safe, channel-limit aware | Hand-written copy per action | Natural copy | No interactive controls; inconsistent; untestable without a judge |
| Scaling | Strong tests; parity | ~15 registration points; app releases per editor | Add a tool, done | Prompt grows; rules collide; no regression net |
| Security | Best-in-class for chat writes | Complexity hides bugs in glue code | Clean team scoping and identity linking | Members get owner powers; destructive tools always reachable |

---

## 7. Recommendation

### Your three ideas

**(a) Let a tool-loop agent answer directly — agree, for reads and conversation.**
- Delete the regex collectors over time, not the kernel.
- Keep the two cheap fast paths (balance and transactions reads, and confirm/cancel correlation), because they guard safety and cost almost nothing.
- Add Midday-style per-step tool selection only once the listed tool count stops fitting; today's role-filtered list is fine.

**(b) Let the model generate the formatted messages — agree, inside a typed schema.**
- The model returns `ChannelMessage = { lead: string ≤ 240, blocks: (summary | list | table)[], question?: ChannelQuestion }`.
- Code renders it to WhatsApp (buttons/list, no tables), Telegram (keyboards, HTML) and the app (cards).
- Choices, bindings and the 3-button/24-character limits stay in code and are validated with `channelQuestionSchema`. An invalid output falls back to plain text.

**(c) Create records directly from what the user said — partly agree, by risk tier.**

| Tier | Examples | Write path |
|---|---|---|
| T0 Read | balances, reports, search | Direct |
| T1 Reversible, internal, no money/stock effect | notes, tags, customer contact edits, categories, drafts, product description | **Direct write with Undo** (proposal auto-confirmed by server policy; Undo = reversal, kept 24 h in chat) |
| T2 Money or stock | expense, money in, payment out, transfer, sale, stock receive/adjust | **One-tap Confirm card**, no form. The card shows the 3–5 fields that matter, with ✓ Confirm / ✎ Change. Change opens a model-asked question, not an editor |
| T3 Irreversible, outward or authority | customer messages, payment links, connected payouts, staff access, deletes | Confirm plus step-up (in-app review link or PIN) — today's handoff (`capability-action-handoff.ts`) |

The manifest already carries `effect`, `scope` and `policy` (`manifest.ts:1986-2016`), so tier is a derived field and not a new concept.

### Target architecture

```
message ─▶ identity + fresh scope ─▶ [fast paths: confirm/cancel tap, plain reads]
        └▶ ToolLoopAgent (role-filtered tools from registry)
              reads ─▶ typed results
              draft(action, fields) ─▶ kernel.prepare/validate ─▶ missing field? ─▶ ChannelQuestion (model words, schema choices)
                                                           └▶ tier policy ─▶ T1 execute+Undo │ T2 Confirm card │ T3 step-up
              reply ─▶ ChannelMessage schema ─▶ per-channel renderer
```

**Generated registrations.** One `defineCapability({ id, action, schema, tier, roles, channels, adapter, examples, presentation? })` produces:
- the manifest row and prompt line;
- the tool union and channel review projection;
- the generic review card fields (from schema plus `presentation` labels);
- coverage docs and eval cases (from `examples`).

The hand-written parts per feature are only the adapter and its tests.

### Migration path

1. **Phase 0 — measure (1 week).**
   - Log every collector hit with what the model alone would have drafted, in shadow mode.
   - Build a golden set of ~300 real anonymised money messages (English and Pidgin, "5k", "₦20,000", "yesterday").
   - Metric baselines: field exact-match (amount, account, counterparty, date), clarification rate, turns-to-confirm, p50/p95 latency, cost per turn.
2. **Phase 1 — pilot: `expense_record_simple` (≈1 slice).**
   - The model fills the expense draft through `draftAction`. Missing fields are asked through a **generic** schema-driven `ChannelQuestion` (account list from the existing grid), and confirmed with the one-tap card.
   - The regex collector stays behind a flag as a fallback.
   - **Go criteria:**
     - amount exact-match ≥ 99.5% and account match ≥ 98% on the golden set;
     - 0 wrong writes in 2 weeks of shadow;
     - turns-to-confirm ≤ today's;
     - p95 ≤ 4 s on WhatsApp;
     - cost ≤ ₦X per turn (set from Phase 0).
3. **Phase 2 — generic surfaces.**
   - Ship the schema-driven review card on dashboard and mobile, behind the `x-assistant-client-schema` gate once.
   - Ship the `ChannelMessage` renderer.
   - **Gate:** snapshot tests for all three channels, and the old client falls back to the app link.
4. **Phase 3 — registry codegen.**
   - `defineCapability` generates the manifest, prompt lines, union, review projection and eval cases.
   - Migrate money in → transfer → payment out → sale, deleting each collector after it passes the Phase 1 gates.
   - **Gate:** per-capability eval pass rate ≥ the baseline, and integration tests unchanged.
5. **Phase 4 — tiers.**
   - Turn on T1 direct writes with Undo for 3–5 low-risk actions.
   - **Gate:** undo rate < 3% and no support tickets about silent changes over 2 weeks.
   - T2 stays one-tap permanently. Revisit only if confirm-tap abandonment exceeds ~10% *and* field accuracy holds above 99.5% for a quarter.

### Where I would not move, even as models improve

- Server-side role checks, the signed revision binding and exactly-once execution. These guard against bugs and injection, which better models do not remove.
- A human tap before money or stock changes. It costs about one second. Without it, wrongly recorded money has to be corrected by reversal, and an injected receipt becomes a write.
- Untrusted content (receipts, inbox PDFs, forwarded messages, web results) must never reach a T2/T3 write without that tap.
