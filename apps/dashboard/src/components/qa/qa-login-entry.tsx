"use client"

import { LoginForm } from "@/components/auth/login-form"
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  Input,
} from "@ewatrade/ui"
import {
  type QaProfile as Profile,
  qaProfileKey as profileKey,
} from "@ewatrade/utils/qa-profiles"
import { useCallback, useEffect, useRef, useState } from "react"
import { QaProfileSelect } from "./qa-profile-select"

type AccessState = { qaDomain: string; expiresAt: string; profiles: Profile[] }

export function QaLoginEntry(props: {
  next?: string
  initialError?: string
  marketingUrl: string
}) {
  const [open, setOpen] = useState(false)
  // Background reads must not overwrite a domain the tester is typing.
  const dialogOpen = useRef(false)
  dialogOpen.current = open
  const [domain, setDomain] = useState("")
  const [access, setAccess] = useState<AccessState | null>(null)
  const [choice, setChoice] = useState("")
  const selectedProfile = access?.profiles.find(
    (profile) => profileKey(profile) === choice,
  )
  const selected = selectedProfile?.profileReference ?? ""
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [capabilityError, setCapabilityError] = useState<string | null>(null)
  const generation = useRef(0)
  const operationPending = useRef(false)
  const refreshRequest = useRef<AbortController | null>(null)
  const cancelRefresh = useCallback(() => {
    refreshRequest.current?.abort()
    refreshRequest.current = null
  }, [])

  const refresh = useCallback(async () => {
    if (
      operationPending.current ||
      refreshRequest.current ||
      document.visibilityState !== "visible" ||
      !navigator.onLine
    )
      return
    const controller = new AbortController()
    refreshRequest.current = controller
    const current = ++generation.current
    try {
      const response = await fetch("/api/qa-access", {
        cache: "no-store",
        signal: controller.signal,
      })
      const body = await response.json()
      if (
        current !== generation.current ||
        controller.signal.aborted ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return
      if (!response.ok || !body.available) {
        setAccess(null)
        setChoice("")
        setCapabilityError(
          body.message || "QA access is unavailable in this environment.",
        )
        return
      }
      setCapabilityError(null)
      setAccess(body.access)
      if (body.access && !dialogOpen.current) setDomain(body.access.qaDomain)
      setChoice((value) =>
        body.access?.profiles.some(
          (profile: Profile) => profileKey(profile) === value,
        )
          ? value
          : "",
      )
    } catch {
      if (
        current !== generation.current ||
        controller.signal.aborted ||
        document.visibilityState !== "visible" ||
        !navigator.onLine
      )
        return
      setAccess(null)
      setChoice("")
      setCapabilityError("Reconnect, then retry loading QA accounts.")
    } finally {
      if (refreshRequest.current === controller) refreshRequest.current = null
    }
  }, [])

  useEffect(() => {
    const activityChanged = () => {
      if (document.visibilityState !== "visible" || !navigator.onLine) {
        cancelRefresh()
      } else void refresh()
    }
    void refresh()
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", activityChanged)
    window.addEventListener("online", activityChanged)
    window.addEventListener("offline", activityChanged)
    // No timer: focus, visibility and reconnect refresh; expiry clears below.
    return () => {
      generation.current += 1
      cancelRefresh()
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", activityChanged)
      window.removeEventListener("online", activityChanged)
      window.removeEventListener("offline", activityChanged)
    }
  }, [cancelRefresh, refresh])

  useEffect(() => {
    if (!access) return
    const timeout = window.setTimeout(
      () => {
        generation.current += 1
        setAccess(null)
        setChoice("")
      },
      Math.max(0, new Date(access.expiresAt).getTime() - Date.now()),
    )
    return () => window.clearTimeout(timeout)
  }, [access])

  async function load(event: React.FormEvent) {
    event.preventDefault()
    const current = ++generation.current
    cancelRefresh()
    operationPending.current = true
    setPending(true)
    setAccess(null)
    setChoice("")
    setError(null)
    try {
      const response = await fetch("/api/qa-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "authorize", qaDomain: domain }),
      })
      const body = await response.json()
      if (current !== generation.current) return
      if (!response.ok)
        throw new Error(body.message || "Could not load QA accounts.")
      setAccess(body.access)
      setCapabilityError(null)
      setOpen(false)
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load QA accounts.",
      )
    } finally {
      operationPending.current = false
      setPending(false)
    }
  }

  async function signIn() {
    if (!selected || !access) throw new Error("Choose a QA profile.")
    operationPending.current = true
    generation.current += 1
    cancelRefresh()
    setSigningIn(true)
    try {
      const response = await fetch("/api/qa-access", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "select",
          profileReference: selected,
          next: props.next,
        }),
      })
      const body = await response.json()
      if (!response.ok) {
        setChoice("")
        setAccess(null)
        throw new Error(
          body.message || "This QA account is no longer available.",
        )
      }
      window.location.assign(body.redirectTo)
    } finally {
      operationPending.current = false
      setSigningIn(false)
    }
  }

  return (
    <>
      <LoginForm
        {...props}
        accountEntry={
          access
            ? {
                label: "QA profile",
                canSignIn: Boolean(selected) && !pending && !signingIn,
                signIn,
                emailField: (
                  <QaProfileSelect
                    qaDomain={access.qaDomain}
                    onRefresh={() => void refresh()}
                    onChangeDomain={() => setOpen(true)}
                    profiles={access.profiles}
                    selected={selectedProfile}
                    disabled={pending || signingIn}
                    onSelect={(profile) => setChoice(profileKey(profile))}
                  />
                ),
              }
            : undefined
        }
      />
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!pending) setOpen(value)
        }}
      >
        <div className="fixed bottom-5 right-5 z-40">
          <DialogTrigger
            render={<Button type="button" variant="outline" />}
            aria-label="QA Quick Fill"
            disabled={signingIn}
            onClick={() => void refresh()}
          >
            Quick Fill <Badge variant="secondary">QA</Badge>
          </DialogTrigger>
        </div>
        <DialogContent className="p-6">
          <DialogHeader>
            <DialogTitle>Load QA accounts</DialogTitle>
            <DialogDescription>
              Enter the domain that receives your QA email.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={load} className="mt-6 flex flex-col gap-4">
            <Field>
              <FieldLabel htmlFor="qa-login-domain">QA domain</FieldLabel>
              <Input
                id="qa-login-domain"
                aria-label="QA domain"
                value={domain}
                onChange={(event) => setDomain(event.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                placeholder="Enter your QA domain"
                required
                disabled={pending}
              />
            </Field>
            {error || capabilityError ? (
              <p role="alert" className="text-sm text-destructive">
                {error || capabilityError}
              </p>
            ) : null}
            <Button type="submit" disabled={pending || !domain.trim()}>
              {pending ? "Loading…" : "Load QA accounts"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
