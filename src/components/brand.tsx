import Link from "next/link";
import { cn } from "@/components/ui/cn";

/** Marque : un ticket vertical à encoches, au dégradé signature, traversé d'un trait de scan. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-8", className)} aria-hidden>
      <defs>
        <linearGradient id="ms-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7C5CFF" />
          <stop offset="0.55" stopColor="#FF5C8A" />
          <stop offset="1" stopColor="#FFB547" />
        </linearGradient>
      </defs>
      <path
        d="M9 3h14a3 3 0 0 1 3 3v8.2a2.8 2.8 0 0 0 0 5.6V26a3 3 0 0 1-3 3H9a3 3 0 0 1-3-3v-6.2a2.8 2.8 0 0 0 0-5.6V6a3 3 0 0 1 3-3Z"
        fill="url(#ms-g)"
      />
      <path d="M10.5 17h11" stroke="#0B0B12" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="2 2.2" />
      <rect x="11" y="7.5" width="10" height="6" rx="1.6" fill="#0B0B12" opacity=".85" />
      <rect x="11" y="21" width="6" height="3" rx="1" fill="#0B0B12" opacity=".85" />
    </svg>
  );
}

export function Logo({ href = "/", className }: { href?: string | null; className?: string }) {
  const inner = (
    <>
      <LogoMark />
      <span className="font-display text-[17px] font-bold tracking-tight">MollyScan</span>
    </>
  );
  if (href === null) return <span className={cn("inline-flex items-center gap-2", className)}>{inner}</span>;
  return (
    <Link href={href} className={cn("inline-flex min-h-11 items-center gap-2", className)} aria-label="MollyScan, accueil">
      {inner}
    </Link>
  );
}

export function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-5", className)} aria-hidden fill="currentColor">
      <path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38a9.9 9.9 0 0 0 4.74 1.21h.01c5.46 0 9.91-4.45 9.91-9.91 0-2.65-1.03-5.14-2.9-7.01A9.82 9.82 0 0 0 12.04 2Zm0 18.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.2 8.2 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24 2.2 0 4.27.86 5.83 2.42a8.18 8.18 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.13-.16.25-.64.81-.79.97-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.01-.38.11-.51.11-.11.25-.29.37-.43.12-.15.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.13-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43h-.48c-.17 0-.43.06-.66.31-.22.25-.86.85-.86 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.1-.22-.16-.47-.29Z" />
    </svg>
  );
}
