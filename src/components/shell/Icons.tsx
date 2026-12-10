import type { SVGProps } from "react";

const base = (props: SVGProps<SVGSVGElement>) => ({
  viewBox: "0 0 20 20",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.45,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
  ...props,
});

export function BotIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="3.5" y="6.5" width="13" height="9.5" rx="2.5" />
      <path d="M10 3.2v3.3M7.2 10.5v1.6M12.8 10.5v1.6" />
      <circle cx="10" cy="2.6" r="1.1" />
    </svg>
  );
}

export function TradesIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3 13.5 7.4 8.6l3 2.8L17 4.5" />
      <path d="M13.2 4.5H17v3.8" />
      <path d="M3 17h14" strokeOpacity="0.45" />
    </svg>
  );
}

export function AccountsIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="2.8" y="5" width="14.4" height="10" rx="2" />
      <path d="M2.8 8.4h14.4M6.2 11.8h3.4" />
    </svg>
  );
}

export function JournalIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M5.2 3h7.3l3.3 3.3V17H5.2z" />
      <path d="M12.3 3v3.5h3.4M7.8 10h6M7.8 13h4" strokeOpacity="0.75" />
    </svg>
  );
}

export function HistoryIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v4.3l2.8 1.7" />
    </svg>
  );
}

export function ShieldIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M10 2.6 16 5v4.6c0 3.5-2.4 6.6-6 7.8-3.6-1.2-6-4.3-6-7.8V5z" />
      <path d="M7.6 9.9 9.4 11.7 12.8 8.3" />
    </svg>
  );
}

export function PanelIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="2.8" y="4" width="14.4" height="12" rx="2" />
      <path d="M12.6 4v12" />
    </svg>
  );
}

export function SunIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 2.4v1.8M10 15.8v1.8M2.4 10h1.8M15.8 10h1.8M4.6 4.6l1.3 1.3M14.1 14.1l1.3 1.3M15.4 4.6l-1.3 1.3M5.9 14.1l-1.3 1.3" />
    </svg>
  );
}

export function MoonIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M15.8 11.6A6.4 6.4 0 0 1 8 3.9a6.6 6.6 0 1 0 7.8 7.7z" />
    </svg>
  );
}

export function MenuIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3.4 6h13.2M3.4 10h13.2M3.4 14h13.2" />
    </svg>
  );
}

export function AlertIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M10 3.4 17.2 16H2.8z" />
      <path d="M10 8v3.4M10 13.6v.2" />
    </svg>
  );
}

export function PlusIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M10 4.6v10.8M4.6 10h10.8" />
    </svg>
  );
}

export function TrashIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M4.4 5.8h11.2M8.2 5.8V4.2h3.6v1.6M5.8 5.8l.7 10h7l.7-10" />
    </svg>
  );
}

export function EditIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M13.2 3.6 16.4 6.8 7.6 15.6l-3.9.7.7-3.9z" />
    </svg>
  );
}

export function EyeIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M1.8 10S4.8 4.8 10 4.8 18.2 10 18.2 10 15.2 15.2 10 15.2 1.8 10 1.8 10z" />
      <circle cx="10" cy="10" r="2.3" />
    </svg>
  );
}

export function EyeOffIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3.4 3.4l13.2 13.2" />
      <path d="M8.1 8.2A2.3 2.3 0 0 0 10 12.3M6.1 5.9C3.6 7.2 1.8 10 1.8 10s3 5.2 8.2 5.2c1.4 0 2.6-.4 3.7-1M15.6 13A10.4 10.4 0 0 0 18.2 10S15.2 4.8 10 4.8c-.7 0-1.3.1-1.9.2" />
    </svg>
  );
}

export function DownloadIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M10 3.6v8.6M6.6 9l3.4 3.2L13.4 9M3.8 15.4h12.4" />
    </svg>
  );
}

export function CopyIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="7" y="7" width="9.4" height="9.4" rx="1.8" />
      <path d="M13 7V5.4a1.8 1.8 0 0 0-1.8-1.8H5.4A1.8 1.8 0 0 0 3.6 5.4v5.8A1.8 1.8 0 0 0 5.4 13H7" />
    </svg>
  );
}

export function CheckIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M4.4 10.4 8 14l7.6-8" />
    </svg>
  );
}

export function CrossIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M5.2 5.2 14.8 14.8M14.8 5.2 5.2 14.8" />
    </svg>
  );
}

export function PlayIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M6.4 4.4 15 10l-8.6 5.6z" />
    </svg>
  );
}

export function PauseIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M7.4 4.6v10.8M12.6 4.6v10.8" />
    </svg>
  );
}

export function StopIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <rect x="5.2" y="5.2" width="9.6" height="9.6" rx="1.6" />
    </svg>
  );
}

export function PowerIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M10 2.8v7" />
      <path d="M14.8 5.4a6.6 6.6 0 1 1-9.6 0" />
    </svg>
  );
}

export function RestartIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M16.2 10a6.2 6.2 0 1 1-1.9-4.5" />
      <path d="M16.4 3.6v3.6h-3.6" />
    </svg>
  );
}

export function FilterIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M3.4 5.2h13.2l-5 5.6v4.4l-3.2 1.6v-6z" />
    </svg>
  );
}

export const NAV_ICONS = {
  bot: BotIcon,
  trades: TradesIcon,
  accounts: AccountsIcon,
  journal: JournalIcon,
  history: HistoryIcon,
} as const;

export function SignOutIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg {...base(props)}>
      <path d="M12.5 13.5v1.8a1.2 1.2 0 0 1-1.2 1.2H4.7a1.2 1.2 0 0 1-1.2-1.2V4.7a1.2 1.2 0 0 1 1.2-1.2h6.6a1.2 1.2 0 0 1 1.2 1.2v1.8" />
      <path d="M15.5 10H7.4" />
      <path d="m13.2 7.7 2.3 2.3-2.3 2.3" />
    </svg>
  );
}
