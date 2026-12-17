import type { SVGProps } from "react"

export function BrandMark(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d="M3 12C4 5 9 3 15 3H21L18 9H14Q8 9 3 12ZM2 21Q2 12 14 12H21Q27 12 30 10Q29 18 19 18H12Q6 18 2 21ZM3 24Q6 21 12 21H27Q24 28 16 28H11Q6 28 3 24Z" />
      <circle cx="26" cy="6" r="3.6" />
    </svg>
  )
}
