import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronUp,
  Layers as LayersIcon,
  Loader2,
  Moon,
  Palette,
  ImagePlus,
  Sun,
  Type,
  X,
  Check,
  Move,
  RotateCcw,
  Shirt, ArrowRight, ChevronDown } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { appToast as toast } from "@/lib/toaster";
import { ApiError } from "@/shared/api/client";
import { useTelegram } from "@/shared/hooks/use-telegram";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { useIsMobile } from "@/hooks/use-mobile";
import { useShowWebBack } from "@/shared/hooks/use-telegram";
import { cn } from "@/lib/utils";
import { useTheme } from "@/shared/stores/theme-store";
import { useConfirm } from "@/shared/components/ConfirmModal";
import { useArtworkUpload } from "../hooks/useArtworkUpload";
import { studioApi, uploadMockups } from "../api";
import { DEFAULT_STUDIO_BACKGROUND, buildSaveDesignBody, estimatePrice, selectedMockups, validateForSave } from "../contract";
import { captureMockups } from "../lib/capture";
import { planMockupShots } from "../lib/capture-plan";
import { resolveAllZoneMethods } from "../lib/zone-method";
import { studioConfigQuery } from "../queries";
import { useStudio } from "../store";
import type { MockupCapture, PanelId, SaveDesignResult } from "../types";
import { ArtworkPanel, ColorPanel, LayersPanel, TextPanel, ZonesPanel } from "./panels";
import { StudioCanvas } from "./StudioCanvas";
import { StudioOverlay, type OverlayStep } from "./StudioOverlay";
import { AdjustBody, AdjustSheet } from "./AdjustSheet";

const SAVE_STEPS: { id: NonNullable<ReturnType<typeof useStudio.getState>["saveStep"]>; label: string }[] = [
  { id: "validate", label: "Checking your design" },
  { id: "save", label: "Saving design" },
  { id: "capture", label: "Capturing mockups" },
  { id: "upload", label: "Attaching selected mockups" },
];

type SheetPanel = Exclude<PanelId, null | "adjust">;

/** Quick-access tools, in the order a buyer needs them: put a design on, fine-tune its placement, then colour. */
const TOOLS: { id: Exclude<PanelId, null>; label: string; icon: typeof Type }[] = [
  { id: "artwork", label: "Design", icon: ImagePlus },
  { id: "text", label: "Text", icon: Type },
  { id: "adjust", label: "Adjust", icon: Move },
  { id: "color", label: "Color", icon: Palette },
  { id: "zones", label: "Zone", icon: Shirt },
  { id: "layers", label: "Layers", icon: LayersIcon },
];

const PANEL_TITLES: Record<SheetPanel, string> = {
  artwork: "Design",
  text: "Text",
  color: "Color & print",
  zones: "Print areas",
  layers: "Layers",
};

function PanelBody({ panel }: { panel: SheetPanel }) {
  switch (panel) {
    case "artwork":
      return <ArtworkPanel />;
    case "text":
      return <TextPanel />;
    case "color":
      return <ColorPanel />;
    case "layers":
      return <LayersPanel />;
    case "zones":
      return <ZonesPanel />;
  }
}

/** Title on the left; panel actions (Upload for designs, Close on desktop) on the right, always at the panel's edge. */
function PanelHeader({ panel, onClose, className }: { panel: SheetPanel; onClose?: () => void; className?: string }) {
  return (
    <div className={cn("flex shrink-0 items-center justify-between gap-2", className)}>
      <h2 className="text-[17px] font-semibold tracking-tight text-foreground">{PANEL_TITLES[panel]}</h2>
      <div className="flex items-center gap-2">
        {onClose && (
          <button aria-label="Close panel" onClick={onClose} className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-muted-foreground hover:text-foreground">
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}

function ThemeToggle() {
  const theme = useTheme((s) => s.mode);
  const toggle = useTheme((s) => s.toggle);
  return (
    <button
      aria-label="Toggle theme"
      onClick={toggle}
      className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-muted"
    >
      {theme === "dark" ? <Sun className="h-[18px] w-[18px]" /> : <Moon className="h-[18px] w-[18px]" />}
    </button>
  );
}

function ModeSwitch() {
  const mode = useStudio((s) => s.mode);
  const setMode = useStudio((s) => s.setMode);
  return (
    <div className="relative flex h-9 rounded-full bg-muted p-0.5" role="tablist">
      <span
        className={cn(
          "absolute top-0.5 h-8 w-[76px] rounded-full bg-background shadow-elevated transition-transform duration-300 ease-[var(--ease-spring)]",
          mode === "preview" && "translate-x-[76px]",
        )}
      />
      {(["edit", "preview"] as const).map((m) => (
        <button
          key={m}
          role="tab"
          aria-selected={mode === m}
          onClick={() => setMode(m)}
          className={cn(
            "relative z-10 w-[76px] text-[13px] font-medium capitalize transition-colors",
            mode === m ? "text-foreground" : "text-muted-foreground",
          )}
        >
          {m}
        </button>
      ))}
    </div>
  );
}

function ContinueButton({ onSave }: { onSave: () => void }) {
  const saving = useStudio((s) => s.saving);
  return (
    <button
      onClick={onSave}
      disabled={saving}
      className="flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-all hover:opacity-90 active:scale-95 disabled:opacity-60"
    >
      {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {saving ? "Saving" : "Continue"}
      {!saving && <ArrowRight className="h-4 w-4" />}
    </button>
  );
}

/** Live estimate: base + print-method surcharge + extra printed zones (the server re-prices on save). */
function useLiveEstimate() {
  const product = useStudio((s) => s.product!);
  const layers = useStudio((s) => s.layers);
  const printMethod = useStudio((s) => s.printMethod);
  const printed = new Set(layers.filter((l) => l.visible).map((l) => l.zoneId)).size;
  const delta = product.printMethods.find((m) => m.id === printMethod)?.priceDelta ?? 0;
  const amount = estimatePrice(product, delta, printed);
  return `${product.currencySymbol} ${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Top of the studio: [back + edit/preview] centred; the product title, theme and Continue flank it on larger screens. */
function TopBar({ onSave, onBack }: { onSave: () => void; onBack: () => void }) {
  const product = useStudio((s) => s.product!);
  const estimate = useLiveEstimate();
  // Inside the Telegram mini app the native back button is shown, so ours is hidden.
  const showWebBack = useShowWebBack();
  return (
    <header className={cn("pointer-events-none absolute inset-x-0 top-0 z-20 grid grid-cols-[1fr_auto_1fr] items-start gap-3 px-3 sm:px-5 md:pt-5",
        // Inside Telegram the safe-area var already clears its native header; sit the pill up in that band.
        showWebBack ? "pt-[calc(max(var(--tg-safe-area-top,0px),env(safe-area-inset-top,0px))+0.5rem)]" : "pt-[max(0.5rem,calc(max(var(--tg-safe-area-top,0px),env(safe-area-inset-top,0px))-2.75rem))]",
      )}>
      <div className="glass pointer-events-auto hidden h-12 items-center justify-self-start rounded-full border border-border px-5 shadow-glass md:flex">
        <div className="leading-tight">
          <p className="text-[14px] font-semibold tracking-tight text-foreground">{product.name}</p>
          <p className="text-[11px] tabular-nums text-muted-foreground">{estimate}</p>
        </div>
      </div>
      <div className="glass pointer-events-auto col-start-2 flex h-12 items-center gap-1 rounded-full border border-border pl-1.5 pr-1.5 shadow-glass">
        {showWebBack && (
          <button aria-label="Back" onClick={onBack} className="flex h-9 w-9 items-center justify-center rounded-full text-foreground hover:bg-muted">
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        <ModeSwitch />
      </div>
      <div className="glass pointer-events-auto col-start-3 hidden h-12 items-center gap-1 justify-self-end rounded-full border border-border p-1.5 shadow-glass md:flex">
        <ThemeToggle />
        <ContinueButton onSave={onSave} />
      </div>
    </header>
  );
}

/**
 * Phones, edit mode: Continue floats over the bottom-right of the 3D canvas, right above the tool dock, with the
 * live price inside it. It stays one thumb-reach from the panels without taking any room from them, and the
 * theme toggle rides along beside it. (The product name is already on the canvas / in the cart later.)
 */
function MobileContinue({ onSave }: { onSave: () => void }) {
  const saving = useStudio((s) => s.saving);
  return (
    <div
      className="pointer-events-none absolute inset-x-3 z-20 flex items-center justify-between gap-2"
      style={{ bottom: "calc(var(--dock-h) + 0.75rem)" }}
    >
      <div className="glass pointer-events-auto rounded-full border border-border shadow-glass"><ThemeToggle /></div>
      <button
        onClick={onSave}
        disabled={saving}
        aria-label="Continue"
        className="pointer-events-auto flex h-10 items-center gap-2 rounded-full bg-primary pl-4 pr-3 text-primary-foreground shadow-glass transition-all active:scale-95 disabled:opacity-60"
      >
        <span className="text-[14px] font-semibold">{saving ? "Saving" : "Continue"}</span>
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
      </button>
    </div>
  );
}

/** Phones only: title in one corner, theme + Continue in the other, sitting on top of the tool tabs. */
function DockHeader({ onSave, className }: { onSave: () => void; className?: string }) {
  const product = useStudio((s) => s.product!);
  const estimate = useLiveEstimate();
  return (
    <div className={cn("flex shrink-0 items-center justify-between gap-3 px-4 pb-1.5 pt-3", className)}>
      <div className="min-w-0 pl-1 leading-tight">
        <p className="truncate text-[13px] font-semibold tracking-tight text-foreground">{product.name}</p>
        <p className="truncate text-[11px] tabular-nums text-muted-foreground">{estimate}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <ThemeToggle />
        <ContinueButton onSave={onSave} />
      </div>
    </div>
  );
}

/** Tools this product actually offers (e.g. no Text tab when text is switched off by policy). */
function useTools() {
  const allow = useStudio((s) => s.product?.editor.artworkAllowed);
  return TOOLS.filter(({ id }) => {
    if (!allow) return true;
    if (id === "artwork") return allow.tied || allow.library || allow.uploads;
    if (id === "text") return allow.text;
    return true;
  });
}

/** `rail` = floating vertical bar (desktop); `dock` = bottom tab row of the phone layout. */
function ToolRail({ variant = "rail" }: { variant?: "rail" | "dock" }) {
  const panel = useStudio((s) => s.panel);
  const setPanel = useStudio((s) => s.setPanel);
  const tools = useTools();
  const dock = variant === "dock";
  // On phones Adjust is the home view: no panel picked means Adjust.
  const current = panel ?? (dock ? "adjust" : null);
  return (
    <nav
      className={cn(
        "pointer-events-auto flex gap-1",
        dock
          ? "justify-between border-t border-border px-2 pb-[calc(max(env(safe-area-inset-bottom),var(--tg-safe-area-bottom,0px))+0.5rem)] pt-1.5"
          : "glass flex-col rounded-[22px] border border-border p-1.5 shadow-glass",
      )}
    >
      {tools.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          onClick={() => setPanel(dock ? id : current === id ? null : id)}
          aria-pressed={current === id}
          className={cn(
            "group flex flex-col items-center justify-center gap-1 rounded-[16px] transition-all duration-200",
            dock ? "h-12 flex-1" : "h-[60px] w-[60px] gap-1.5",
            current === id ? "bg-primary text-primary-foreground shadow-elevated" : "text-muted-foreground hover:bg-muted hover:text-foreground",
          )}
        >
          <Icon className={dock ? "h-5 w-5" : "h-[19px] w-[19px]"} strokeWidth={1.8} />
          <span className={cn("font-medium leading-none", dock ? "text-[10px]" : "text-[11px]")}>{label}</span>
        </button>
      ))}
    </nav>
  );
}

function DesktopPanel() {
  const panel = useStudio((s) => s.panel);
  const setPanel = useStudio((s) => s.setPanel);
  if (!panel || panel === "adjust") return null;
  return (
    <aside
      key={panel}
      className="glass-strong animate-studio-rise pointer-events-auto absolute bottom-5 right-5 z-20 flex max-h-[calc(100dvh-110px)] w-[340px] flex-col overflow-hidden rounded-[28px] border border-border shadow-glass"
    >
      <PanelHeader panel={panel} onClose={() => setPanel(null)} className="px-5 pb-2 pt-5" />
      <div className="no-scrollbar flex-1 overflow-y-auto px-5 pb-6 pt-2">
        <PanelBody panel={panel} />
      </div>
    </aside>
  );
}

/**
 * Phones, edit mode: the studio is split — 3D preview on top (60%), this panel below (40%).
 * Adjust (the true-size placement board) is the home view; the tab row at the bottom switches tools.
 */
function MobileDock() {
  const panel = useStudio((s) => s.panel);
  const active = panel ?? "adjust";
  return (
    <section
      aria-label="Design tools"
      className="pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex flex-col rounded-t-[28px] border-t border-border bg-background shadow-glass"
      style={{ height: "var(--dock-h)" }}
    >
      <div className="flex min-h-0 flex-1 flex-col px-4 pt-3">
        {active === "adjust" ? (
          <AdjustBody compact />
        ) : active === "artwork" ? (
          <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
            <PanelBody panel={active} />
          </div>
        ) : (
          <>
            <PanelHeader panel={active} className="pb-2" />
            <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
              <PanelBody panel={active} />
            </div>
          </>
        )}
      </div>
      <ToolRail variant="dock" />
    </section>
  );
}

function AutoRotateToggle() {
  const on = useStudio((s) => s.autoRotate);
  const set = useStudio((s) => s.setAutoRotate);
  return (
    <label className="mt-3 flex cursor-pointer items-center justify-between gap-3 border-t border-border pt-3">
      <span className="text-[13px] font-medium text-foreground">Auto rotate</span>
      <Switch checked={on} onCheckedChange={set} aria-label="Auto rotate" />
    </label>
  );
}

function PreviewDock() {
  const [open, setOpen] = useState(false);
  return (
    <div className="glass-strong animate-studio-rise pointer-events-auto w-full max-w-md rounded-[28px] border border-border shadow-glass">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={open ? "Hide colors" : "Show colors"}
        className="flex h-12 w-full items-center justify-between gap-3 px-5"
      >
        <span className="flex items-center gap-2 text-[13px] font-medium text-foreground">
          <Palette className="h-4 w-4" /> Color &amp; background
        </span>
        <ChevronUp className={cn("h-4 w-4 text-muted-foreground transition-transform duration-300", open && "rotate-180")} />
      </button>
      {open && (
        <div className="px-5 pb-4">
          <ColorPanel compact />
          <p className="mt-3 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
            <RotateCcw className="h-3 w-3" /> Drag to orbit · pinch or scroll to zoom
          </p>
        </div>
      )}
      <div className="px-5 pb-3">
        <AutoRotateToggle />
      </div>
    </div>
  );
}

function SaveDialog({
  open,
  onOpenChange,
  captures,
  limit,
  result,
  saving,
  onConfirm,
  onReview,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  captures: MockupCapture[];
  limit: number;
  /** The design is already saved when this opens (design first, mockups after). */
  result: SaveDesignResult | null;
  saving: boolean;
  /** Called with the selected capture indices, in pick order (first = cover / primary). */
  onConfirm: (selected: number[]) => void;
  /** Continue to Publish & Review without attaching mockups now. */
  onReview: () => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  // A fresh capture run starts with nothing selected.
  useEffect(() => setSelected([]), [captures]);
  const max = Math.min(limit, captures.length);
  const full = selected.length >= max;
  const toggle = (i: number) =>
    setSelected((cur) => (cur.includes(i) ? cur.filter((x) => x !== i) : cur.length >= max ? cur : [...cur, i]));
  const label = (c: MockupCapture) => (c.angle === "detail" ? (c.zoneName ?? "Close-up") : c.angle === "three_quarter" ? "3/4 view" : c.angle);

  return (
    <Dialog open={open} onOpenChange={(o) => (saving ? undefined : onOpenChange(o))}>
      <DialogContent className="!flex max-h-[88dvh] max-w-2xl md:h-[min(860px,calc(100dvh-48px))] md:max-w-5xl lg:max-w-6xl !flex-col gap-0 overflow-hidden rounded-[28px] border-border bg-background p-0 sm:rounded-[28px] md:max-h-[calc(100dvh-40px)]">
        <div className="shrink-0 p-6 pb-3">
          <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-success text-primary-foreground">
            <Check className="h-5 w-5" />
          </div>
          <DialogTitle className="text-[22px] font-semibold tracking-tight">Design saved</DialogTitle>
          <p className="mt-1 text-sm text-muted-foreground">
            {result && <>{result.currencySymbol}{result.pricing.unitPrice.toFixed(2)} cost per item. </>}
            Now pick up to {max} mockups for your listing. The first one you pick is the cover.{" "}
            <span className="font-semibold text-foreground">
              Selected {selected.length} of {max}
            </span>
          </p>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-3 overflow-y-auto overscroll-contain px-6 pb-4 sm:grid-cols-3 md:grid-cols-4 md:gap-4 lg:grid-cols-5">
          {captures.map((c, i) => {
            const pos = selected.indexOf(i);
            const on = pos >= 0;
            const disabled = saving || (!on && full);
            return (
              <button
                key={`${c.angle}-${c.zoneId ?? ""}-${i}`}
                type="button"
                aria-pressed={on}
                disabled={disabled}
                onClick={() => toggle(i)}
                className={`relative text-left transition-opacity ${on ? "" : selected.length > 0 ? "opacity-50" : ""} ${!on && full ? "cursor-not-allowed opacity-30" : ""}`}
              >
                <img
                  src={c.dataUrl}
                  alt={`${label(c)} mockup`}
                  className={`studio-stage aspect-square w-full rounded-[16px] border-2 object-contain ${on ? "border-primary" : "border-border"}`}
                />
                {on && (
                  <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground">
                    <Check className="h-3.5 w-3.5" />
                  </span>
                )}
                {pos === 0 && (
                  <span className="absolute left-2 top-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground">Cover</span>
                )}
                <span className="mt-1.5 block text-center text-[11px] font-medium capitalize text-muted-foreground">{label(c)}</span>
              </button>
            );
          })}
        </div>
        <div className="flex shrink-0 gap-2 border-t border-border bg-background/95 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] backdrop-blur sm:px-6">
          <button disabled={saving} onClick={onReview} className="h-11 flex-1 rounded-full bg-muted text-[14px] font-medium text-foreground disabled:opacity-50">
            Skip for now
          </button>
          <button
            disabled={selected.length === 0 || saving}
            onClick={() => onConfirm(selected)}
            className="h-11 flex-[1.4] rounded-full bg-primary text-[14px] font-semibold text-primary-foreground disabled:opacity-40"
          >
            {saving ? "Attaching…" : `Attach mockups${selected.length > 0 ? ` (${selected.length})` : ""} & continue`}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">{children}</div>;
}

/**
 * `/studio?blank=<slug>[&design=<design id>][&from=<published slug>][&color=<hex>][&view=3d]`
 *  - from: a published listing of yours → an editable copy; a plain save creates a new draft (published designs are frozen)
 *  - design: one of your own saved designs → layers + colour restored, and a save updates it
 *  - view=3d: open straight in preview (orbit) mode
 */
export function StudioPage() {
  const { blank, design, from, color, view } = useSearch({ strict: false }) as { blank?: string; design?: string; from?: string; color?: string; view?: "3d" };
  const router = useRouter();
  const navigate = useNavigate();
  const { enableClosingConfirmation, disableClosingConfirmation } = useTelegram();

  const product = useStudio((s) => s.product);
  const mode = useStudio((s) => s.mode);
  const load = useStudio((s) => s.load);
  const panel = useStudio((s) => s.panel);
  const bgColor = useStudio((s) => s.bgColor);
  const saveStep = useStudio((s) => s.saveStep);
  const saving = useStudio((s) => s.saving);
  const modelLoading = useStudio((s) => s.modelLoading);
  const canvasError = useStudio((s) => s.canvasError);
  const saveIndex = SAVE_STEPS.findIndex((st) => st.id === saveStep);
  const isMobile = useIsMobile();
  const splitView = isMobile && mode === "edit";
  const [captures, setCaptures] = useState<MockupCapture[]>([]);
  const [result, setResult] = useState<SaveDesignResult | null>(null);
  const [savedOpen, setSavedOpen] = useState(false);
  const loadedFor = useRef<unknown>(null);

  const config = useQuery({ ...studioConfigQuery(blank ?? "", from, design), enabled: !!blank });

  useEffect(() => {
    enableClosingConfirmation();
    return () => disableClosingConfirmation();
  }, [enableClosingConfirmation, disableClosingConfirmation]);

  useEffect(() => {
    if (!config.data || loadedFor.current === config.data) return;
    loadedFor.current = config.data;
    const preferred = color ? config.data.colors.find((c) => c.hex.toLowerCase() === color.toLowerCase()) : undefined;
    load(config.data, { colorId: preferred?.id });
    if (view === "3d") useStudio.getState().setMode("preview");
  }, [config.data, color, view, load]);

  // Leaving the studio drops the session's design so the next product starts clean.
  useEffect(
    () => () => {
      loadedFor.current = null;
      useStudio.setState({ product: null, designId: null, panel: null });
    },
    [],
  );

  const [confirm, confirmModal] = useConfirm();
  const { upload } = useArtworkUpload();
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);

  const goBack = () => {
    if (router.history.canGoBack()) router.history.back();
    else void navigate({ to: "/designs" });
  };

  /** Back button / Telegram back: leaving drops everything that isn't saved, so ask first. */
  const requestBack = async () => {
    if (useStudio.getState().saving) return;
    const ok = await confirm({
      title: "Leave the studio?",
      description: "Leaving will discard your unsaved changes. This cannot be undone.",
      confirmLabel: "Discard & leave",
      danger: true,
    });
    if (ok) goBack();
  };
  const requestBackRef = useRef(requestBack);
  requestBackRef.current = requestBack;
  useEffect(() => {
    const h = () => void requestBackRef.current();
    window.addEventListener("studio:request-back", h);
    return () => window.removeEventListener("studio:request-back", h);
  }, []);

  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes("Files");
  const dropHandlers = {
    onDragEnter: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current += 1;
      setDragging(true);
    },
    onDragOver: (e: React.DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    },
    onDrop: (e: React.DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      if (useStudio.getState().saving || useStudio.getState().mode !== "edit") return;
      const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith("image/"));
      if (files.length === 0) toast.error("Drop an image file (PNG, JPG, SVG or WebP)");
      else void upload(files);
    },
  };

  /** Design first: validate and save it (no mockups), then capture shots for the creator to pick from. */
  async function handleSave() {
    const s = useStudio.getState();
    if (!s.product || s.saving) return;
    s.setSaving(true);
    s.setSaveStep("validate");
    try {
      const problem = validateForSave({ product: s.product, layers: s.layers, printMethodId: s.printMethod, zoneMethods: resolveAllZoneMethods(s.product, s.zoneMethods, s.printMethod) });
      if (problem) {
        toast.error(problem);
        return;
      }
      // Hide the selection frame so it never ends up in a mockup.
      s.select(null);

      // 1. Save the design (no mockups): a design that fails validation never leaves orphaned captures or uploads.
      s.setSaveStep("save");
      const saved = await studioApi.saveDesign(buildSaveDesignBody({ ...saveInputs(s), isUpdate: !!s.designId }), s.designId);
      s.setDesignId(saved.designId);

      // 2. Capture the candidate mockups; the creator picks which to keep.
      s.setSaveStep("capture");
      await new Promise((r) => setTimeout(r, 60));
      let shots: MockupCapture[] = [];
      try {
        shots = await captureMockups(planMockupShots(s.product, s.layers));
      } catch {
        shots = [];
      }
      if (shots.length === 0) {
        toast.warning("Your design is saved, but the preview couldn't be captured. Open it from My Designs to add mockups.");
        void navigate({ to: "/designs", search: { review: saved.designId } });
        return;
      }
      setResult(saved);
      setCaptures(shots);
      setSavedOpen(true);
    } catch (e) {
      reportSaveError(e, () => { useStudio.getState().setDesignId(null); void handleSave(); });
    } finally {
      useStudio.getState().setSaving(false);
      useStudio.getState().setSaveStep(null);
    }
  }

  /** Everything the save body needs from the studio state (mockups are added separately). */
  function saveInputs(s: ReturnType<typeof useStudio.getState>) {
    const product = s.product!;
    const printed = new Set(s.layers.filter((l) => l.visible).map((l) => l.zoneId)).size;
    const delta = product.printMethods.find((m) => m.id === s.printMethod)?.priceDelta ?? 0;
    return {
      product,
      colorId: s.colorId,
      printMethodId: s.printMethod,
      zoneMethods: resolveAllZoneMethods(product, s.zoneMethods, s.printMethod),
      layers: s.layers,
      bgColor: s.bgColor ?? product.background ?? DEFAULT_STUDIO_BACKGROUND,
      derivedFrom: null,
      estimate: estimatePrice(product, delta, printed),
      app: "creator-studio" as const,
      purpose: "listing" as const,
      isPrivate: s.isPrivate,
    };
  }

  function reportSaveError(e: unknown, saveAsCopy: () => void) {
    // Frozen design (under review / published / archived): offer the copy flow instead of a dead end.
    if (e instanceof ApiError && e.fields?.design) {
      toast.error(e.fields.design, { duration: 12000, action: { label: "Save as new copy", onClick: saveAsCopy } });
      return;
    }
    // Artwork-policy rejections arrive as a field map (print_zones[i].layers[j]…): show each distinct message.
    const policy = e instanceof ApiError && e.fields ? [...new Set(Object.values(e.fields))].join(" ") : "";
    toast.error(policy || (e instanceof ApiError || e instanceof Error ? e.message : "Couldn't save design"));
  }

  /** Uploads the picked captures (first = cover) and attaches them to the already-saved design with a PUT. */
  async function handleConfirm(selected: number[]) {
    const s = useStudio.getState();
    if (!s.product || s.saving || selected.length === 0 || !s.designId) return;
    s.setSaving(true);
    s.setSaveStep("upload");
    try {
      const uploaded = await uploadMockups(selectedMockups(captures, selected));
      const res = await studioApi.saveDesign(buildSaveDesignBody({ ...saveInputs(s), mockups: uploaded, isUpdate: true }), s.designId);
      setSavedOpen(false);
      setResult(res);
      void navigate({ to: "/designs", search: { review: res.designId } });
    } catch (e) {
      // The design itself is safe; only the mockups failed, so the dialog stays open for a retry.
      toast.error(e instanceof ApiError || e instanceof Error ? e.message : "Couldn't attach the mockups");
    } finally {
      useStudio.getState().setSaving(false);
      useStudio.getState().setSaveStep(null);
    }
  }

  /** Hand off to Publish & Review: the Designs screen opens the review modal for the draft just saved. */
  function handleReview() {
    const id = result?.designId ?? useStudio.getState().designId;
    if (!id) return;
    setSavedOpen(false);
    void navigate({ to: "/designs", search: { review: id } });
  }

  return (
    <main
      className="fixed inset-0 overflow-hidden font-ui transition-[background] duration-500"
      style={{
        background: bgColor ?? product?.background ?? DEFAULT_STUDIO_BACKGROUND,
        // Height of the phone tool dock (the bottom 40%); the 3D canvas takes the rest.
        ["--dock-h" as string]: "max(40dvh, 300px)",
      }}
      {...dropHandlers}
    >
      {!blank ? (
        <Centered>
          <p className="text-sm text-muted-foreground">Pick a blank from the catalog to start designing</p>
          <Link to="/catalog" className="rounded-full bg-primary px-5 py-2 text-[13px] font-semibold text-primary-foreground">
            Browse catalog
          </Link>
        </Centered>
      ) : config.isError ? (
        <Centered>
          <p className="text-sm font-medium text-foreground">Couldn't load this product</p>
          <p className="text-xs text-muted-foreground">{config.error instanceof Error ? config.error.message : "Something went wrong"}</p>
          <div className="mt-2 flex gap-2">
            <button onClick={() => void config.refetch()} className="rounded-full bg-primary px-5 py-2 text-[13px] font-semibold text-primary-foreground">
              Try again
            </button>
            <button onClick={goBack} className="rounded-full bg-muted px-5 py-2 text-[13px] font-medium text-foreground">
              Go back
            </button>
          </div>
        </Centered>
      ) : !product ? (
        <div className="flex h-full flex-col items-center justify-center gap-3">
          <div className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="animate-brand-loader h-2 w-2 rounded-full bg-foreground" style={{ animationDelay: `${i * 0.15}s` }} />
            ))}
          </div>
          <p className="text-xs tracking-wide text-muted-foreground">Preparing studio</p>
        </div>
      ) : (
        <>
          {/* Phones in edit mode: canvas gets the top 60%, the tool dock the bottom 40%. Preview and desktop: full screen. */}
          <div className="absolute inset-x-0 top-0" style={{ bottom: splitView ? "var(--dock-h)" : 0 }}>
            <StudioCanvas />
          </div>
          <TopBar onSave={handleSave} onBack={() => void requestBack()} />

          {mode === "edit" ? (
            <>
              {isMobile ? (
                <><MobileDock /><MobileContinue onSave={handleSave} /></>
              ) : (
                <div className="pointer-events-none absolute left-5 top-1/2 z-20 -translate-y-1/2">
                  <ToolRail />
                </div>
              )}
              {!isMobile && <DesktopPanel />}
              {!isMobile && panel === "adjust" && <AdjustSheet />}
            </>
          ) : (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-center gap-2 px-4 pb-[calc(max(env(safe-area-inset-bottom),var(--tg-safe-area-bottom,0px))+1.25rem)] sm:px-5">
              {isMobile && (
                <div className="glass pointer-events-auto w-full max-w-md rounded-[22px] border border-border p-1.5 shadow-glass">
                  <DockHeader onSave={handleSave} className="px-1.5 pb-1.5 pt-0.5" />
                </div>
              )}
              <PreviewDock />
            </div>
          )}
          <SaveDialog open={savedOpen} onOpenChange={setSavedOpen} captures={captures} limit={product.mockupLimit} result={result} saving={saving} onConfirm={(sel) => void handleConfirm(sel)} onReview={handleReview} />
          {confirmModal}
          {saveStep && (
            <StudioOverlay
              title="Saving your design…"
              detail="Please keep this screen open."
              steps={SAVE_STEPS.map<OverlayStep>((st, idx) => ({
                label: st.label,
                state: idx < saveIndex ? "done" : idx === saveIndex ? "active" : "todo",
              }))}
            />
          )}
          {!saveStep && modelLoading && !canvasError && <StudioOverlay title="Loading 3D preview…" />}
          {canvasError && (
            <StudioOverlay
              tone="error"
              title="3D preview unavailable"
              detail={canvasError}
              onRetry={() => window.location.reload()}
              retryLabel="Reload studio"
              onSecondary={goBack}
              secondaryLabel="Go back"
            />
          )}
          {dragging && !saveStep && (
            <div className="pointer-events-none fixed inset-0 z-[150] grid place-items-center bg-background/50 backdrop-blur-[2px]">
              <div className="rounded-3xl border-2 border-dashed border-foreground/40 bg-background/80 px-8 py-6 text-center">
                <p className="text-sm font-semibold text-foreground">Drop to add artwork</p>
                <p className="mt-1 text-xs text-muted-foreground">It lands on the active print area</p>
              </div>
            </div>
          )}
        </>
      )}
    </main>
  );
}
