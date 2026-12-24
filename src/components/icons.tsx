type P = React.SVGProps<SVGSVGElement>;
const base = (p: P) => ({
  width: 18,
  height: 18,
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.6,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  "aria-hidden": true,
  ...p,
});

export const UploadIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 15V4m0 0L7.5 8.5M12 4l4.5 4.5" />
    <path d="M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
  </svg>
);
export const SparkIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
    <path d="M19 15l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7.7-2z" />
  </svg>
);
export const ExtendIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="9" y="5" width="6" height="14" rx="1.5" />
    <path d="M6 9l-3 3 3 3M18 9l3 3-3 3" />
  </svg>
);
export const FlipHIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 3v18" strokeDasharray="2 2.5" />
    <path d="M9 6L3 18h6V6zM15 6l6 12h-6V6z" />
  </svg>
);
export const FlipVIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M3 12h18" strokeDasharray="2 2.5" />
    <path d="M6 9L18 3v6H6zM6 15l12 6v-6H6z" />
  </svg>
);
export const RotateLeftIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M4 9a8 8 0 1 1 1.5 8" />
    <path d="M4 4v5h5" />
  </svg>
);
export const RotateRightIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 9a8 8 0 1 0-1.5 8" />
    <path d="M20 4v5h-5" />
  </svg>
);
export const ScaleIcon = (p: P) => (
  <svg {...base(p)}>
    <rect x="3" y="6" width="18" height="12" rx="1.5" />
    <path d="M7 12h10M7 12l2-2M7 12l2 2M17 12l-2-2M17 12l-2 2" />
  </svg>
);
export const DownloadIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M12 4v11m0 0l-4.5-4.5M12 15l4.5-4.5" />
    <path d="M4 19h16" />
  </svg>
);
export const ArrowIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 12h14m0 0l-5-5m5 5l-5 5" />
  </svg>
);
export const BackIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M19 12H5m0 0l5-5m-5 5l5 5" />
  </svg>
);
export const CloseIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const RefreshIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M20 11a8 8 0 0 0-14.9-3.5M4 4v3.5h3.5" />
    <path d="M4 13a8 8 0 0 0 14.9 3.5M20 20v-3.5h-3.5" />
  </svg>
);
export const TargetIcon = (p: P) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="7" />
    <circle cx="12" cy="12" r="2" />
    <path d="M12 2v3M12 19v3M2 12h3M19 12h3" />
  </svg>
);
export const CheckIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const ExpandIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" />
  </svg>
);
export const PlugIcon = (p: P) => (
  <svg {...base(p)}>
    <path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8zM12 17v4" />
  </svg>
);

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden>
        <defs>
          <linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#f2e4c9" />
            <stop offset="1" stopColor="#a8916b" />
          </linearGradient>
        </defs>
        <rect x="11" y="4" width="10" height="24" rx="2.5" fill="url(#lg)" />
        <rect x="2" y="9" width="28" height="14" rx="2.5" fill="none" stroke="url(#lg)" strokeWidth="1.6" opacity="0.7" />
      </svg>
      <span className="text-[17px] font-medium tracking-tight">Unfold</span>
    </span>
  );
}
