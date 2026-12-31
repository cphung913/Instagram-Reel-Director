/** A clapperboard with a play sign. The tab icon, `src/app/icon.svg`, is the same drawing. */
export function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="brand" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ff7a3d" />
          <stop offset=".5" stopColor="#e0256f" />
          <stop offset="1" stopColor="#7c2ae8" />
        </linearGradient>
      </defs>
      <path
        fill="url(#brand)"
        d="M2.6 8.3 26.4 1.9a1.6 1.6 0 0 1 2 1.2l.8 3.1L4.4 12.8 2 9.9ZM3 14h26v12a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"
      />
      <path fill="#fff" d="M13 17.6v8.8l7.4-4.4Z" />
    </svg>
  );
}
