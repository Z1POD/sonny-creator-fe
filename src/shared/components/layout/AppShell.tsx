"use client";
import { useCallback, useEffect } from "react";
import { useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTelegram } from "@/shared/hooks/use-telegram";
import { cn } from "@/lib/utils";
import { safeBack } from "@/shared/lib/navigation";
import { useSwipeNavigation } from "@/shared/hooks/use-swipe-navigation";
import { Header } from "./Header";
import { BottomNav } from "./BottomNav";
import { useTheme, applyThemeClass } from "@/shared/stores/theme-store";

export function AppShell({ children }: { children: ReactNode }) {
  const location = useLocation();
  const router = useRouter();
  const navigate = useNavigate();
  const isStudio = location.pathname.startsWith("/studio");
  const isMinimal = isStudio;

  const {
    tg,
    isTelegram,
    isFullscreen,
    safeAreaInset,
    contentSafeAreaInset,
    disableVerticalSwipes,
    enableVerticalSwipes,
  } = useTelegram();

  const themeMode = useTheme((s) => s.mode);
  useEffect(() => {
    applyThemeClass(themeMode);
  }, [themeMode]);

  useEffect(() => {
    if (!isTelegram || !isStudio) return;
    disableVerticalSwipes();
    return () => enableVerticalSwipes();
  }, [isTelegram, isStudio, disableVerticalSwipes, enableVerticalSwipes]);

  const handleBack = useCallback(() => {
    // The studio asks before discarding unsaved work.
    if (location.pathname.startsWith("/studio")) window.dispatchEvent(new Event("studio:request-back"));
    else safeBack(router, "/designs");
  }, [router, location.pathname]);

  const isTabRoot = ["/catalog", "/designs", "/store", "/wallet"].some((t) => location.pathname.startsWith(t));
  useSwipeNavigation({
    enabled: !isStudio,
    tabs: ["/catalog", "/designs", "/store", "/wallet"],
    pathname: location.pathname,
    go: (to) => void navigate({ to }),
    back: () => {
      // On the first tab with nowhere to go back to, a swipe does nothing.
      if (router.history.canGoBack() || !isTabRoot) handleBack();
    },
  });

  useEffect(() => {
    if (!tg?.BackButton) return;

    const canGoBack = router.history.canGoBack();

    // The studio drops its own back arrow inside Telegram, so Telegram's Back button must always be there.
    if (isTelegram && (canGoBack || isStudio)) {
      tg.BackButton.show();
      tg.BackButton.onClick(handleBack);
    } else {
      tg.BackButton.hide();
    }

    return () => tg.BackButton.offClick(handleBack);
  }, [tg, isTelegram, isStudio, handleBack, router, location.pathname]);

  useEffect(() => {
    const root = document.documentElement;
    const top = isFullscreen
      ? (safeAreaInset?.top ?? 0) + (contentSafeAreaInset?.top ?? 0)
      : 0;
    const bottom = isFullscreen ? (safeAreaInset?.bottom ?? 0) : 0;

    root.style.setProperty("--tg-safe-area-top", `${top}px`);
    root.style.setProperty("--tg-safe-area-bottom", `${bottom}px`);
  }, [isFullscreen, safeAreaInset, contentSafeAreaInset]);

  const applySafeAreaTop = isTelegram && isFullscreen && !isStudio;

  return (
    <div
      className={cn(
        "flex min-h-dvh flex-col bg-background",
        applySafeAreaTop && "pt-[var(--tg-safe-area-top)] md:pt-0"
      )}
    >
      {/* The studio is full-screen and draws its own top bar (back / theme / save). */}
      {!isStudio && <Header variant={isMinimal ? "minimal" : "full"} />}

      <main className="flex-1">{children}</main>

      {!isMinimal && <BottomNav />}
    </div>
  );
}