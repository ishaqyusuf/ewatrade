"use client"

import { FormFeedback } from "@/components/forms/form-feedback"
import { SheetFrame } from "@/components/sheets/sheet-frame"
import { useTRPC } from "@/trpc/client"
import type { RouterOutputs } from "@ewatrade/api/trpc/routers/_app"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  Button,
} from "@ewatrade/ui"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { ConnectedFinanceAccountSelect } from "./connected-finance-account-select"
import { useInvalidateConnectedBanking } from "./use-connected-banking"

type LinkView = RouterOutputs["connectedBanking"]["finance"]["accounts"]

export function ConnectedFinanceAccountLink({
  connectionId,
  connectionVersion,
  isOwner,
  onBack,
}: {
  connectionId: string
  connectionVersion: number
  isOwner: boolean
  onBack: () => void
}) {
  const trpc = useTRPC()
  const accounts = useQuery(
    trpc.connectedBanking.finance.accounts.queryOptions(
      { connectionId, connectionVersion },
      { retry: false },
    ),
  )
  const view = accounts.data

  if (view && accounts.isSuccess)
    return (
      <LinkFields
        key={`${view.book?.id ?? ""}:${view.link?.id ?? ""}:${view.mappingRevision ?? ""}`}
        view={view}
        isOwner={isOwner}
        onBack={onBack}
      />
    )

  return (
    <SheetFrame
      title="Finance account"
      back={{ label: "Account details", onClick: onBack }}
    >
      {accounts.isError ? (
        <FormFeedback appearance="dashboard">
          {accounts.error.message}
        </FormFeedback>
      ) : (
        <output>Loading Finance accounts…</output>
      )}
    </SheetFrame>
  )
}

function LinkFields({
  view,
  isOwner,
  onBack,
}: {
  view: LinkView
  isOwner: boolean
  onBack: () => void
}) {
  const trpc = useTRPC()
  const invalidate = useInvalidateConnectedBanking()
  const [selectedId, setSelectedId] = useState(view.link?.account.id ?? "")
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const setLink = useMutation(
    trpc.connectedBanking.finance.setLink.mutationOptions({
      networkMode: "always",
      retry: false,
      onSuccess: async () => {
        setConfirmUnlink(false)
        await invalidate()
      },
    }),
  )

  const existingId = view.link?.account.id
  const selected = view.accounts.some((account) => account.id === selectedId)
  const canSave = isOwner && selected && selectedId !== existingId
  const save = (bankAccountId: string | null) =>
    setLink.mutate({
      connectionId: view.connectionId,
      connectionVersion: view.connectionVersion,
      bankAccountId,
      expectedRevision: view.mappingRevision,
    })

  return (
    <SheetFrame
      title="Finance account"
      back={{
        label: "Account details",
        onClick: () => {
          if (!setLink.isPending) onBack()
        },
      }}
      closeDisabled={setLink.isPending}
    >
      <div className="grid gap-4">
        {view.link ? (
          <div className="grid gap-1 rounded-md border border-border p-3">
            <p className="text-sm text-muted-foreground">Linked account</p>
            <p className="text-sm font-medium">{view.link.account.name}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Confirmed payouts are held for Finance review until a Finance
            account is linked.
          </p>
        )}
        {!view.book ? (
          <p className="text-sm text-muted-foreground">
            Set up Finance to link a bank or wallet account.
          </p>
        ) : isOwner && view.accounts.length ? (
          <ConnectedFinanceAccountSelect
            label="Finance money account"
            accounts={view.accounts}
            value={selectedId}
            onChange={setSelectedId}
            disabled={setLink.isPending}
          />
        ) : isOwner && !view.link ? (
          <p className="text-sm text-muted-foreground">
            There are no eligible bank or wallet accounts in this book.
          </p>
        ) : !isOwner ? (
          <p className="text-sm text-muted-foreground">
            Ask the business owner to manage this link.
          </p>
        ) : null}
        {isOwner && (view.accounts.length > 0 || view.link) ? (
          <div className="flex flex-wrap gap-2">
            {view.accounts.length ? (
              <Button
                type="button"
                disabled={!canSave || setLink.isPending}
                onClick={() => save(selectedId)}
              >
                {setLink.isPending
                  ? "Saving…"
                  : view.link
                    ? "Change linked account"
                    : "Link Finance account"}
              </Button>
            ) : null}
            {view.link ? (
              <Button
                type="button"
                variant="outline"
                disabled={setLink.isPending}
                onClick={() => setConfirmUnlink(true)}
              >
                Unlink
              </Button>
            ) : null}
          </div>
        ) : null}
        {setLink.error && !confirmUnlink ? (
          <FormFeedback appearance="dashboard">
            {setLink.error.message}
          </FormFeedback>
        ) : null}
      </div>
      <AlertDialog
        open={confirmUnlink}
        onOpenChange={(open) => {
          if (!setLink.isPending) setConfirmUnlink(open)
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Unlink this Finance account?</AlertDialogTitle>
          <AlertDialogDescription>
            Finance review will hold payouts that need a linked account.
          </AlertDialogDescription>
          {setLink.error ? (
            <FormFeedback appearance="dashboard">
              {setLink.error.message}
            </FormFeedback>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={setLink.isPending}>
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={setLink.isPending}
              onClick={() => save(null)}
            >
              {setLink.isPending ? "Unlinking…" : "Unlink account"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </SheetFrame>
  )
}
