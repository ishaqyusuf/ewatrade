"use client"

import dynamic from "next/dynamic"

export const LeadCaptureForm = dynamic(() =>
  import("@/components/lead-capture-form").then(
    (module) => module.LeadCaptureForm,
  ),
)
