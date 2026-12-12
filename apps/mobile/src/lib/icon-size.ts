const named = new Map<string, number>([
  ["xs", 12],
  ["sm", 17],
  ["base", 24],
  ["md", 24],
  ["lg", 28],
  ["xl", 32],
  ["2xl", 40],
] as const)

/** NativeWind spacing steps are four points. Bracketed values are literal. */
export function iconSize(className: string) {
  const token = className.match(/(?:^|\s)size-([^\s]+)/)?.[1]
  if (!token) return undefined
  const literal = token.match(/^\[(\d+(?:\.\d+)?)(?:px)?\]$/)?.[1]
  if (literal) return Number(literal)
  if (/^\d+(?:\.\d+)?$/.test(token)) return Number(token) * 4
  return named.get(token)
}
