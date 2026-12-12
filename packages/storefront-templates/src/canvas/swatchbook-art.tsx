import type { CSSProperties, ReactNode } from "react"

const count = (n: number, fn: (i: number) => ReactNode) =>
  Array.from({ length: n }, (_, i) => fn(i))
export function SwatchbookMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 42 38" width="34" height="31">
      {count(3, (i) => (
        <path
          key={i}
          d={`M0 ${i * 12 + 10}L10 ${i * 12}H${42 - i * 7}l-10 10Z`}
          fill="currentColor"
        />
      ))}
    </svg>
  )
}
const colors = [
  ["#273cd7", "#e6ff83"],
  ["#ff714b", "#541433"],
  ["#c2adfc", "#322466"],
  ["#b3dcca", "#105047"],
  ["#e3dcab", "#d74c25"],
  ["#331443", "#fb9f88"],
  ["#c8e280", "#275838"],
  ["#ffc151", "#971d43"],
] as const
export function Print({ id = 0 }) {
  const [paper, ink] = colors[id % colors.length] ?? colors[0]
  return (
    <svg
      className="sw-art"
      aria-hidden="true"
      viewBox="0 0 320 240"
      preserveAspectRatio="xMidYMid slice"
    >
      <path fill={paper} d="M0 0H320V240H0Z" />
      <g fill="none" stroke={ink} strokeWidth="3">
        {id % 4 === 0
          ? count(29, (i) => (
              <ellipse
                key={i}
                cx="160"
                cy="120"
                rx="145"
                ry="55"
                transform={`rotate(${i * 4 + 12} 160 120)`}
              />
            ))
          : id % 4 === 1
            ? count(25, (i) => (
                <circle
                  key={i}
                  cx={88 + 5 * i}
                  cy={46 + 3 * i}
                  r={55 + i * 4.5}
                />
              ))
            : id % 4 === 2
              ? count(24, (i) => (
                  <rect
                    key={i}
                    width={185 - i * 2}
                    height={185 - i * 2}
                    x={65 + i * 2.6}
                    y={24 + i}
                    transform={`rotate(${i * 3} 160 120)`}
                  />
                ))
              : count(32, (i) => (
                  <path
                    key={i}
                    d={`M-20 ${i * 6}Q75 ${i * 4 - 140} 145 ${i * 6 + 20}T350 ${i * 7 + 20}`}
                  />
                ))}
      </g>
    </svg>
  )
}
export function Fan({ initials }: { initials: string }) {
  return (
    <div className="sw-fan" aria-hidden="true">
      {["#f08b71", "#f7d274", "#9bbed3", "#b1acdf", "#dfea64", "#283de3"].map(
        (bg, i) => (
          <div
            key={bg}
            className="sw-sample"
            style={
              { "--turn": `${i * 13 - 34}deg`, background: bg } as CSSProperties
            }
          >
            <span>
              {initials}  / 0{i + 1}
            </span>
            {i === 5 && <Print id={0} />}
            <i />
          </div>
        ),
      )}
    </div>
  )
}
