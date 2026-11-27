import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { cn } from "./cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "whatsapp" | "glow";
type Size = "sm" | "md" | "lg" | "xl";

const base =
  "relative inline-flex items-center justify-center gap-2 rounded-full font-semibold select-none whitespace-nowrap transition-[transform,background-color,border-color,opacity,box-shadow] duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none";

const variants: Record<Variant, string> = {
  primary: "bg-cta text-cta-fg hover:opacity-90 shadow-[0_8px_30px_-10px_rgb(124_92_255/0.6)]",
  glow: "bg-cta text-cta-fg hover:opacity-90 shadow-[0_0_0_1px_rgb(255_255_255/0.2),0_10px_40px_-8px_rgb(255_92_138/0.55)]",
  secondary: "bg-surface-2 text-fg border border-line-strong hover:bg-surface-3",
  ghost: "text-fg hover:bg-surface-2",
  danger: "bg-[#C8102E] text-white hover:bg-[#A50D26]",
  whatsapp: "bg-[#0E7A3E] text-white hover:bg-[#0B6633] shadow-[0_10px_30px_-10px_rgb(37_211_102/0.6)]",
};

const sizes: Record<Size, string> = {
  sm: "min-h-10 px-4 text-sm",
  md: "min-h-11 px-5 text-[15px]",
  lg: "min-h-13 px-6 text-base",
  xl: "min-h-15 px-8 text-lg",
};

export type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  block?: boolean;
};

export function Button({ variant = "primary", size = "md", loading, block, className, children, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(base, variants[variant], sizes[size], block && "w-full", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <LoaderCircle className="size-5 animate-spin-slow" aria-hidden />}
      {children}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  block,
  className,
  children,
  external,
  ...rest
}: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; variant?: Variant; size?: Size; block?: boolean; external?: boolean }) {
  const cls = cn(base, variants[variant], sizes[size], block && "w-full", className);
  if (external) {
    return (
      <a href={href} className={cls} target="_blank" rel="noopener noreferrer" {...rest}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} className={cls} {...rest}>
      {children}
    </Link>
  );
}

export function IconButton({
  label,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-fg transition-colors hover:bg-surface-2 active:scale-95 disabled:opacity-40",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
