/** Follow the dashboard theme, including a manual override of system appearance. */
export function BrandLogo({
  width,
  compact = false,
  className,
}: {
  width: number
  compact?: boolean
  className?: string
}) {
  const base = compact ? "/brand/lagoon-favicon" : "/brand/lagoon-lockup"
  const height = compact ? width : Math.round((width * 120) / 548)
  return (
    <>
      <span className="block dark:hidden">
        <img
          src={`${base}-light.svg`}
          width={width}
          height={height}
          alt="ẸwáTrade"
          className={className}
        />
      </span>
      <span className="hidden dark:block">
        <img
          src={`${base}-dark.svg`}
          width={width}
          height={height}
          alt="ẸwáTrade"
          className={className}
        />
      </span>
    </>
  )
}
