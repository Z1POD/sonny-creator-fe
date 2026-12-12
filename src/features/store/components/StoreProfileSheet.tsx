// Edit the store profile: PATCH /store/ (only the fields we manage are sent).
// Images: the picked file shows instantly (local preview) while it uploads in the background (purpose store_logo /
// store_banner); a toast says when it is done or why it failed, and Save waits for any upload still running.
// An unverified store is submitted for verification by the same save.

"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BadgeCheck, Check, ImagePlus, Loader2, X } from "lucide-react";
import { appToast as toast } from "@/lib/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { uploadAsset } from "@/shared/api/assets";
import { ApiError } from "@/shared/api/client";
import { useConfirm } from "@/shared/components/ConfirmModal";
import { storeApi, type UpdateStoreProfilePayload } from "../storeApi";
import { storeKeys, storeProfileQuery } from "../queries";

type Kind = "logo" | "banner";
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const THEME_PRESETS = ["#0F766E", "#2563EB", "#7C3AED", "#DB2777", "#DC2626", "#EA580C", "#CA8A04", "#16A34A", "#111827"];
const DEFAULT_THEME = "#111827";

/** One image slot: local `preview` while uploading / after upload; `id` is the registered asset once done. */
interface Slot {
  preview: string;
  id: string | null;
  uploading: boolean;
}

function ImagePick({
  kind, url, uploading, onPick, onRemove,
}: { kind: Kind; url: string | null; uploading: boolean; onPick: (f: File) => void; onRemove: () => void }) {
  const tall = kind === "banner";
  return (
    <div className={`relative ${tall ? "w-full" : "shrink-0"}`}>
      <label className={`group relative flex cursor-pointer items-center justify-center overflow-hidden rounded-2xl border border-dashed border-border bg-surface-elevated/40 ${tall ? "h-28 w-full" : "h-20 w-20"}`}>
        {url ? <img src={url} alt="" className="h-full w-full object-cover" /> : (
          <span className="flex flex-col items-center gap-1 text-muted-foreground">
            <ImagePlus className="h-5 w-5" />
            <span className="text-[10px] font-medium">{tall ? "Add banner" : "Logo"}</span>
          </span>
        )}
        {uploading && (
          <span className="absolute inset-0 grid place-items-center bg-black/45 text-white">
            <Loader2 className="h-5 w-5 animate-spin" />
          </span>
        )}
        {url && !uploading && (
          <span className="absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center text-[10px] font-medium text-white opacity-0 transition group-hover:opacity-100">
            {tall ? "Change banner" : "Change"}
          </span>
        )}
        <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) onPick(f); e.target.value = ""; }} />
      </label>
      {url && !uploading && (
        <button
          type="button"
          aria-label={`Remove ${kind}`}
          onClick={onRemove}
          className="absolute right-1.5 top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/65 text-white shadow transition hover:bg-destructive"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

export function StoreProfileSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const [askConfirm, ConfirmDialog] = useConfirm();
  const { data: profile } = useQuery({ ...storeProfileQuery(), enabled: open });
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [phone, setPhone] = useState("");
  const [accepting, setAccepting] = useState(true);
  const [theme, setTheme] = useState(DEFAULT_THEME);
  const [slots, setSlots] = useState<{ logo: Slot | null; banner: Slot | null }>({ logo: null, banner: null });
  const [removed, setRemoved] = useState<{ logo: boolean; banner: boolean }>({ logo: false, banner: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Guards against an older upload finishing after a newer pick for the same slot.
  const pickToken = useRef<{ logo: number; banner: number }>({ logo: 0, banner: 0 });

  useEffect(() => {
    if (!profile || !open) return;
    setName(profile.name ?? "");
    setDescription(profile.description ?? "");
    setPhone(profile.contact_phone ?? "");
    setAccepting(profile.is_accepting_orders);
    setTheme(profile.theme?.accent_color || DEFAULT_THEME);
    setSlots({ logo: null, banner: null });
    setRemoved({ logo: false, banner: false });
    setErrors({});
  }, [profile, open]);

  const label = (k: Kind) => (k === "logo" ? "Logo" : "Banner");

  /** Shows the file at once, uploads it in the background, and reports the outcome with a toast. */
  const pick = (kind: Kind, file: File) => {
    if (!file.type.startsWith("image/")) return void toast.error("Please choose an image file");
    if (file.size > MAX_IMAGE_BYTES) return void toast.error(`${label(kind)} must be under 10 MB`);
    const token = ++pickToken.current[kind];
    const preview = URL.createObjectURL(file);
    setRemoved((r) => ({ ...r, [kind]: false }));
    setSlots((s) => ({ ...s, [kind]: { preview, id: null, uploading: true } }));
    uploadAsset(file, kind === "logo" ? "store_logo" : "store_banner")
      .then((a) => {
        if (token !== pickToken.current[kind]) return;
        setSlots((s) => ({ ...s, [kind]: { preview, id: a.id, uploading: false } }));
        toast.success(`${label(kind)} uploaded`);
      })
      .catch((e: unknown) => {
        if (token !== pickToken.current[kind]) return;
        URL.revokeObjectURL(preview);
        setSlots((s) => ({ ...s, [kind]: null })); // fall back to the image the store already had
        toast.error(e instanceof Error && e.message ? `${label(kind)} upload failed: ${e.message}` : `${label(kind)} upload failed`);
      });
  };

  const remove = async (kind: Kind) => {
    const ok = await askConfirm({
      title: `Remove your ${kind}?`,
      description: "Nothing changes on your store until you tap Save. If you close this window without saving, your current image stays as it is.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    pickToken.current[kind] += 1; // cancels any upload still running for this slot
    setSlots((s) => ({ ...s, [kind]: null }));
    setRemoved((r) => ({ ...r, [kind]: true }));
  };

  const shown = (kind: Kind) => slots[kind]?.preview ?? (removed[kind] ? null : (kind === "logo" ? profile?.logo_url : profile?.banner_url) ?? null);
  const uploading = !!slots.logo?.uploading || !!slots.banner?.uploading;
  const verified = !!profile?.is_verified;

  const save = useMutation({
    mutationFn: () => {
      const payload: UpdateStoreProfilePayload = {
        name: name.trim(),
        description,
        contact_phone: phone.trim(),
        theme: { accent_color: theme },
        is_accepting_orders: accepting,
        ...(slots.logo?.id ? { logo_asset_id: slots.logo.id } : removed.logo ? { logo_asset_id: null } : {}),
        ...(slots.banner?.id ? { banner_asset_id: slots.banner.id } : removed.banner ? { banner_asset_id: null } : {}),
        ...(verified ? {} : { submit_for_verification: true }),
      };
      return storeApi.updateProfile(payload);
    },
    onSuccess: (p) => {
      toast.success(verified ? "Store updated" : "Saved. Your store is submitted for verification.");
      qc.setQueryData(storeKeys.profile, p);
      qc.invalidateQueries({ queryKey: storeKeys.dashboard });
      onOpenChange(false);
    },
    onError: (e: unknown) => {
      if (e instanceof ApiError && e.fields) {
        setErrors(e.fields);
        toast.error(e.message);
      } else toast.error(e instanceof Error ? e.message : "Couldn't save your store");
    },
  });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="max-h-[92dvh] gap-0 overflow-hidden rounded-t-3xl border border-border/60 bg-surface p-0 md:inset-x-auto md:left-1/2 md:w-[560px] md:-translate-x-1/2 md:rounded-3xl">
        <SheetHeader className="border-b border-border/40 px-5 py-4 text-left">
          <SheetTitle className="flex items-center gap-2 text-base">
            {verified ? "Edit your store" : "Set up your store"}
            {verified && <BadgeCheck className="h-4 w-4 text-primary" aria-label="Verified" />}
          </SheetTitle>
          <SheetDescription className="text-xs">How your storefront looks to buyers.</SheetDescription>
        </SheetHeader>

        <div className="max-h-[calc(92dvh-190px)] space-y-5 overflow-y-auto px-5 py-5 no-scrollbar">
          <p className="-mb-2 text-[11px] text-muted-foreground">Image changes (add, replace or remove) only reach your store when you tap Save.</p>
          <ImagePick kind="banner" url={shown("banner")} uploading={!!slots.banner?.uploading} onPick={(f) => pick("banner", f)} onRemove={() => remove("banner")} />
          <div className="flex items-center gap-4">
            <ImagePick kind="logo" url={shown("logo")} uploading={!!slots.logo?.uploading} onPick={(f) => pick("logo", f)} onRemove={() => remove("logo")} />
            <div className="min-w-0 flex-1 space-y-1.5">
              <Label htmlFor="s-name">Store name</Label>
              <Input id="s-name" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} aria-invalid={!!errors.name} />
              {errors.name && <p className="text-xs text-destructive">{errors.name}</p>}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="s-desc">About</Label>
            <Textarea id="s-desc" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Tell buyers what your store is about" />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="s-phone">Contact phone</Label>
            <Input id="s-phone" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+251 9…" aria-invalid={!!errors.contact_phone} />
            {errors.contact_phone && <p className="text-xs text-destructive">{errors.contact_phone}</p>}
          </div>

          <div className="space-y-2">
            <Label>Theme colour</Label>
            <div className="flex flex-wrap items-center gap-2">
              {THEME_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Theme colour ${c}`}
                  aria-pressed={theme.toLowerCase() === c.toLowerCase()}
                  onClick={() => setTheme(c)}
                  style={{ backgroundColor: c }}
                  className="grid h-8 w-8 place-items-center rounded-full border border-border-strong text-white transition hover:scale-110"
                >
                  {theme.toLowerCase() === c.toLowerCase() && <Check className="h-4 w-4" />}
                </button>
              ))}
              <label className="relative grid h-8 w-8 cursor-pointer place-items-center overflow-hidden rounded-full border border-dashed border-border-strong" title="Pick any colour">
                <span className="h-full w-full bg-[conic-gradient(from_0deg,#ef4444,#eab308,#22c55e,#06b6d4,#3b82f6,#a855f7,#ef4444)]" />
                <input type="color" value={theme} onChange={(e) => setTheme(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label="Custom theme colour" />
              </label>
            </div>
            <p className="text-[11px] text-muted-foreground">Colours your storefront banner and accents in the marketplace.</p>
          </div>

          <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/60 bg-surface-elevated/40 p-4">
            <div>
              <p className="text-sm font-medium">Accepting orders</p>
              <p className="text-xs text-muted-foreground">Turn off to pause checkout. Your storefront stays browsable.</p>
            </div>
            <Switch checked={accepting} onCheckedChange={setAccepting} />
          </div>
        </div>

        <div className="space-y-2 border-t border-border/40 px-5 py-4">
          <div className="flex gap-2">
            <Button variant="outline" className="rounded-full" onClick={() => onOpenChange(false)} disabled={save.isPending}>Cancel</Button>
            <Button className="flex-1 rounded-full" onClick={() => { setErrors({}); save.mutate(); }} disabled={save.isPending || uploading || !name.trim()}>
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : uploading ? "Uploading image…" : verified ? "Save changes" : "Save & submit for verification"}
            </Button>
          </div>
          {!verified && (
            <p className="text-center text-[11px] text-muted-foreground">
              Verification usually takes a few minutes, sometimes a couple of days. We'll message you on Telegram the moment it's done.
            </p>
          )}
        </div>
      </SheetContent>
      {ConfirmDialog}
    </Sheet>
  );
}
