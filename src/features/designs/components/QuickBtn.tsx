import { Loader2 } from "lucide-react";

interface QuickBtnProps {
  onClick: (e: React.MouseEvent) => void;
  title: string;
  loading?: boolean;
  danger?: boolean;
  warn?: boolean;
  children: React.ReactNode;
}

export function QuickBtn({
  onClick,
  title,
  loading,
  danger,
  warn,
  children,
}: QuickBtnProps) {
  return (
    <button
      onClick={onClick}
      disabled={loading}
      title={title}
      className={`flex h-8 w-8 items-center justify-center rounded-full border shadow-md ring-1 ring-black/10 transition active:scale-90 disabled:opacity-40 ${
        danger
          ? "border-white/30 bg-destructive text-white hover:brightness-110"
          : warn
          ? "border-white/30 bg-gold text-gold-foreground hover:brightness-105"
          : "border-border bg-background text-foreground hover:bg-surface-elevated"
      }`}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : children}
    </button>
  );
}