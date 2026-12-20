import type { CSSProperties } from "react";

const paths = {
  power: <path d="M12 2v10M6.5 5a9 9 0 1 0 11 0" />,
  globe: (
    <>
      <circle cx="12" cy="12" r="10" />
      <ellipse cx="12" cy="12" rx="4.2" ry="10" />
      <path d="M3 8h18M3 16h18M12 2v20" />
    </>
  ),
  headset: (
    <>
      <path d="M3 14v-3a9 9 0 1 1 18 0v5q0 5-9 5" />
      <rect x="3" y="11" width="4" height="7" rx="2" />
      <rect x="17" y="11" width="4" height="7" rx="2" />
    </>
  ),
  pen: <path d="m3 21 1-4L18 3l3 3L7 20ZM16 5l3 3" />,

  microphone: (
    <>
      <rect x="9" y="2" width="6" height="13" rx="3" />
      <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8" />
    </>
  ),
  check: <path d="m4 12 6 8L20 4" />,
  close: <path d="m5 5 14 14M19 5 5 19" />,
  backspace: (
    <>
      <path d="M9 3h11q2 0 2 2v14q0 2-2 2H9L1 12Z" />
      <path d="m11 9 6 6m0-6-6 6" />
    </>
  ),
  screen: (
    <>
      <rect x="2" y="4" width="20" height="15" rx="3" />
      <path d="M6 8h12v7H6Z" />
    </>
  ),
  light: (
    <>
      <path d="M3 10h18v5H3Z" />
      <path d="M7 10v5m5-5v5m5-5v5M12 2v3M4 4l2 2m14-2-2 2" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 7a9 9 0 0 0-15-2L2 8m0-5v5h5M4 17a9 9 0 0 0 15 2l3-3m0 5v-5h-5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6m0-10v.1" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4v.1" />
    </>
  ),
  tasks: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="3" />
      <path d="M8 8h8m-8 4h8m-8 4h5" />
    </>
  ),
  settings: (
    <>
      <path d="M10.313 4.692 L10.608 2.097 L13.392 2.097 L13.687 4.692 A7.5 7.5 0 0 1 15.974 5.640 L18.018 4.014 L19.986 5.982 L18.360 8.026 A7.5 7.5 0 0 1 19.308 10.313 L21.903 10.608 L21.903 13.392 L19.308 13.687 A7.5 7.5 0 0 1 18.360 15.974 L19.986 18.018 L18.018 19.986 L15.974 18.360 A7.5 7.5 0 0 1 13.687 19.308 L13.392 21.903 L10.608 21.903 L10.313 19.308 A7.5 7.5 0 0 1 8.026 18.360 L5.982 19.986 L4.014 18.018 L5.640 15.974 A7.5 7.5 0 0 1 4.692 13.687 L2.097 13.392 L2.097 10.608 L4.692 10.313 A7.5 7.5 0 0 1 5.640 8.026 L4.014 5.982 L5.982 4.014 L8.026 5.640 A7.5 7.5 0 0 1 10.313 4.692Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  more: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M7 12h.1m4.9 0h.1m4.9 0h.1" />
    </>
  ),
  keyboard: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="3" />
      <path d="M6 9h1m4 0h1m4 0h1M6 13h1m4 0h1m4 0h1M7 16h10" />
    </>
  ),
  arrow: <path d="m9 5 7 7-7 7" />,
} as const;
export type IconName = keyof typeof paths;
export function StudioIcon({
  name,
  size = 20,
  style,
}: {
  name: IconName;
  size?: number;
  style?: CSSProperties;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={style}
    >
      {paths[name]}
    </svg>
  );
}
