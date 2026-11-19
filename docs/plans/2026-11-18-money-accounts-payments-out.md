# Money accounts and payments out in chat — implementation plan

Owner picked on 18 Nov 2026: Workshop `assistant/conversations` v20 `68f7756f-a6ed-4bb5-a047-256f593198b5`
(target event `b8b55aa1-f247-4fcd-9a40-e139dd55a2c3`; WhatsApp family 21a–21t, Assistant MA01–MA20) and
`assistant/telegram-system` 02 v5 `e43d4030-b575-4a39-b3bf-b2b0ff38a9ac` (target event
`524c6743-82b8-4481-b9e7-921b91d64a7b`; batch 7). Case spec:
`/Users/M1PRO/Documents/code/workshop/work/ewatrade/assistant/conversations/notes/family-21-money-accounts.md`.
Scene sources: `.../conversations/scenes/wa/7-money-accounts.json`, `.../scenes/app/money-accounts.json`,
`.../telegram-system/common/data-7.js` and `notes/batch-7.md`.

Everything is bookkeeping. EwaTrade records money that already moved; it never sends money from chat.

## Slices (each tested and committed on its own)

| # | Slice | Cases |
| --- | --- | --- |
| S1 | `money_account_create`: name → kind → bank → number (optional) → current balance → review → account + `OPENING_BALANCE` journal | 21a–21e, MA01–MA05 |
| S2 | Summary prompt (Add summary / Skip) and dates (today / this morning / yesterday) on `money_transfer_simple` | 21f, 21g |
| S3 | `money_payment_out`: outside recipient, never creates an account; type Payment out (expense with payee) / Expense / Owner withdrawal; "Is X your account?"; send vs record | 21h–21k, 21n |
| S4 | Below-zero warning on outgoing reviews; account transactions read | 21l, 21m |
| S5 | Outgoing bank receipts: payment out to a person, caption overrides, own-account match, add account from receipt, amount mismatch, unreadable/duplicate | 21o–21t |
| S6 | Surfaces: dashboard and mobile editors, WhatsApp native reviews and buttons, Telegram native review + release list, Brain/QA | all |

## Shared rules

- Reuse canonical Finance writes: `createFinanceMoneyAccountInTransaction`, `recordFinanceMoneyMovementInTransaction`
  (`OPENING_BALANCE`, `TRANSFER`, `OWNER_WITHDRAWAL`), the simple-expense composition for payments out.
- Owner/Admin Finance authority, fresh scope checks, signed revisioned proposals, exactly-once receipts, no writes
  before explicit Confirm — same as the existing simple money actions.
- Account numbers: 10 digits, optional, stored in `bankAccountNumber`, shown masked (··5678) everywhere after entry.
- New optional payload fields are omitted when unused so older installed mobile apps keep parsing existing drafts.
- Copy follows the Workshop scenes; writes say *recorded*, never *sent*.

## Progress

- [x] S1 (`97a4ad3a1`) · [x] S2 (`91be539b1`) · [x] S3 (`5b3fa115d`) · [x] S4 (`147e41493`, `1199df237`) · [x] S5 (`41793df49`) · [x] S6 (`989c16ec1`, `36e5f6175`, `41fa1c214`, `4a8d542e6`, `b10c3a315`; browser QA blocked, see Brain) · [ ] Workshop implementation records
