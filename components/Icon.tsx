const P: Record<string, string> = {
  home: "M4 11 L12 4 L20 11 V20 H14 V14 H10 V20 H4 Z",
  borrow: "M12 3 V15 M7 10 L12 15 L17 10 M5 20 H19",
  lend: "M12 21 V9 M7 14 L12 9 L17 14 M5 4 H19",
  earn: "M4 18 L10 12 L14 15 L20 7 M15 7 H20 V12",
  markets: "M12 3 L20 6 V12 C20 17 16 20 12 21 C8 20 4 17 4 12 V6 Z M9 12 L11 14 L15 10",
  arrow: "M5 12 H19 M13 6 L19 12 L13 18",
  back: "M19 12 H5 M11 6 L5 12 L11 18",
  search: "M11 18 A7 7 0 1 1 11 4 A7 7 0 1 1 11 18 Z M16 16 L20 20",
  lock: "M6 11 H18 V20 H6 Z M8 11 V8 A4 4 0 0 1 16 8 V11",
  code: "M9 8 L4 12 L9 16 M15 8 L20 12 L15 16",
  layers: "M12 4 L21 9 L12 14 L3 9 Z M3 14 L12 19 L21 14",
  ext: "M14 4 H20 V10 M20 4 L11 13 M18 14 V20 H4 V6 H10",
  refresh: "M20 11 A8 8 0 1 0 18 17 M20 5 V11 H14",
  warn: "M12 3 L22 20 H2 Z M12 10 V14 M12 17 V17.5",
  wallet: "M3 7 H19 V19 H3 Z M3 7 L15 3 V7 M15 13 H19",
  sun: "M12 4 V6 M12 18 V20 M4 12 H6 M18 12 H20 M6.3 6.3 L7.7 7.7 M16.3 16.3 L17.7 17.7 M6.3 17.7 L7.7 16.3 M16.3 7.7 L17.7 6.3 M12 9 A3 3 0 1 1 12 15 A3 3 0 1 1 12 9 Z",
  moon: "M20 14.5 A8 8 0 1 1 9.5 4 A6.5 6.5 0 0 0 20 14.5 Z",
  bridge: "M3 17 H21 M5 17 V11 M19 17 V11 M3 11 C7 11 9 6 12 6 C15 6 17 11 21 11 M9 17 V9 M15 17 V9",
  swap: "M7 4 V20 M3 8 L7 4 L11 8 M17 20 V4 M13 16 L17 20 L21 16",
  menu: "M4 7 H20 M4 12 H20 M4 17 H20",
  link: "M10 14 A4 4 0 0 0 15.7 14 L18.5 11.2 A4 4 0 0 0 12.8 5.5 L11.5 6.8 M14 10 A4 4 0 0 0 8.3 10 L5.5 12.8 A4 4 0 0 0 11.2 18.5 L12.5 17.2",
  info: "M12 21 A9 9 0 1 1 12 3 A9 9 0 1 1 12 21 Z M12 11 V16 M12 7.5 V8",
  check: "M12 21 A9 9 0 1 1 12 3 A9 9 0 1 1 12 21 Z M8 12 L11 15 L16 9",
  close: "M6 6 L18 18 M18 6 L6 18",
  chevron: "M8 10 L12 14 L16 10",
  bolt: "M13 3 L5 13 H11 L10 21 L19 10 H13 Z",
  clock: "M12 21 A9 9 0 1 1 12 3 A9 9 0 1 1 12 21 Z M12 7 V12 L15 14",
  eye: "M2 12 C5 6 9 5 12 5 C15 5 19 6 22 12 C19 18 15 19 12 19 C9 19 5 18 2 12 Z M12 15 A3 3 0 1 1 12 9 A3 3 0 1 1 12 15 Z",
  book: "M4 5 C7 4 10 4 12 6 C14 4 17 4 20 5 V19 C17 18 14 18 12 20 C10 18 7 18 4 19 Z M12 6 V20",
  pulse: "M3 12 H7 L9 7 L13 17 L15 12 H21",
  help: "M12 21 A9 9 0 1 1 12 3 A9 9 0 1 1 12 21 Z M9.5 9.5 A2.5 2.5 0 1 1 13 11.8 C12.3 12.2 12 12.7 12 13.5 M12 16.5 V17",
  star: "M12 3 L13.9 8.8 H20 L15.1 12.4 L17 18.2 L12 14.6 L7 18.2 L8.9 12.4 L4 8.8 H10.1 Z",
  download: "M12 4 V15 M7 10 L12 15 L17 10 M5 20 H19"
};
export function Icon({ name, size = 20, color = "currentColor" }: { name: keyof typeof P | string; size?: number; color?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ""} />
    </svg>
  );
}
