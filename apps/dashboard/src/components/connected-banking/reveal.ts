"use client"
import { type Transition, useReducedMotion } from "framer-motion"

/** Height + fade reveal used by the guided setup (~240ms). */
export const revealMotion = {
  initial: { height: 0, opacity: 0 },
  animate: { height: "auto", opacity: 1 },
  exit: { height: 0, opacity: 0 },
} as const

export type RevealTransition = Transition

/** Reduced motion keeps every state change but drops the movement. */
export function useRevealTransition(): RevealTransition {
  const reduce = useReducedMotion()
  return reduce ? { duration: 0 } : { duration: 0.24, ease: [0.2, 0.7, 0.2, 1] }
}
