"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useLocale } from "next-intl";
import { useTheme } from "next-themes";

type EventPayload = Record<string, string | number | boolean>;

interface UmamiClient {
  track: (eventName: string, eventData?: EventPayload) => void;
  identify?: (data: EventPayload) => void;
}

declare global {
  interface Window {
    umami?: UmamiClient;
  }
}

const DOWNLOAD_EXT_RE = /\.(pdf|zip|vcf|ics|jpg|png)$/i;
const SCROLL_THRESHOLDS = [25, 50, 75, 100] as const;
const ENGAGED_THRESHOLDS_SEC = [10, 30, 60, 180] as const;

function trackEvent(name: string, data?: EventPayload): void {
  if (typeof window === "undefined") return;
  const tracker = window.umami?.track;
  if (typeof tracker !== "function") return;
  try {
    if (data) {
      tracker(name, data);
    } else {
      tracker(name);
    }
  } catch {
    // Analytics errors must never break the app.
  }
}

function getDeviceCategory(): "mobile" | "tablet" | "desktop" {
  const width = window.innerWidth;
  if (width < 768) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

function getDownloadMetadata(
  anchor: HTMLAnchorElement,
  url: URL
): { file: string; ext: string } | null {
  const hasDownloadAttr = anchor.hasAttribute("download");
  const isAssetPath = DOWNLOAD_EXT_RE.test(url.pathname);
  if (!hasDownloadAttr && !isAssetPath) return null;

  const downloadAttr = (anchor.getAttribute("download") ?? "").trim();
  const rawSegment = url.pathname.split("/").filter(Boolean).pop() ?? "";
  let decodedName = rawSegment;
  try {
    decodedName = decodeURIComponent(rawSegment);
  } catch {
    decodedName = rawSegment;
  }

  const file = downloadAttr || decodedName || "unknown";
  const extMatch = file.match(/\.([a-z0-9]+)$/i) || url.pathname.match(/\.([a-z0-9]+)$/i);
  const ext = extMatch ? extMatch[1].toLowerCase() : "";
  return { file, ext };
}

export function AnalyticsEnhancer() {
  const pathname = usePathname() || "/";
  const locale = useLocale();
  const { resolvedTheme } = useTheme();

  const localeRef = useRef(locale);
  const themeRef = useRef(resolvedTheme);
  useEffect(() => {
    localeRef.current = locale;
    themeRef.current = resolvedTheme;
  }, [locale, resolvedTheme]);

  const identifiedRef = useRef(false);

  const tryIdentify = useCallback(() => {
    if (typeof window === "undefined" || identifiedRef.current) return true;
    const umami = window.umami;
    if (!umami) return false;

    const currentResolved = themeRef.current;
    const theme: "light" | "dark" =
      currentResolved === "dark" || currentResolved === "light"
        ? currentResolved
        : document.documentElement.classList.contains("dark") ||
            window.matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light";

    if (typeof umami.identify === "function") {
      try {
        umami.identify({
          locale: localeRef.current,
          theme,
          device: getDeviceCategory(),
          lang: navigator.language || "",
        });
      } catch {
        // Ignore identify errors.
      }
    }

    identifiedRef.current = true;
    return true;
  }, []);

  // Identify session once per load.
  useEffect(() => {
    if (tryIdentify()) return;

    let attempts = 0;
    const maxAttempts = 40; // 10s total at 250ms intervals
    const intervalId = window.setInterval(() => {
      attempts += 1;
      if (tryIdentify() || attempts >= maxAttempts) {
        window.clearInterval(intervalId);
      }
    }, 250);

    return () => window.clearInterval(intervalId);
  }, [tryIdentify]);

  // Document click delegation for mailto, tel, downloads, and outbound links.
  useEffect(() => {
    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target as Element | null;
      const anchor = target?.closest("a[href]") as HTMLAnchorElement | null;
      if (!anchor) return;

      const rawHref = (anchor.getAttribute("href") ?? "").trim();
      const lowerHref = rawHref.toLowerCase();

      if (lowerHref.startsWith("mailto:")) {
        trackEvent("mailto_click");
        return;
      }

      if (lowerHref.startsWith("tel:")) {
        trackEvent("tel_click");
        return;
      }

      let url: URL;
      try {
        url = new URL(anchor.href, window.location.href);
      } catch {
        return;
      }

      if (url.protocol !== "http:" && url.protocol !== "https:") return;

      const downloadMeta = getDownloadMetadata(anchor, url);
      if (downloadMeta) {
        trackEvent("download", downloadMeta);
      }

      if (url.host && url.host !== window.location.host) {
        const text = (
          anchor.textContent ||
          anchor.getAttribute("aria-label") ||
          ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 60);

        trackEvent("outbound_link", {
          url: `${url.origin}${url.pathname}${url.search}`,
          host: url.host,
          text,
        });
      }
    };

    document.addEventListener("click", onDocumentClick);
    return () => document.removeEventListener("click", onDocumentClick);
  }, []);

  // Scroll depth tracking (reset on route change).
  useEffect(() => {
    const fired = new Set<number>();
    let rafId: number | null = null;

    const checkScrollDepth = () => {
      rafId = null;
      const scrollable =
        document.documentElement.scrollHeight - window.innerHeight;
      if (scrollable <= 0) return;

      const percent = Math.min(
        100,
        Math.round((window.scrollY / scrollable) * 100)
      );

      for (const depth of SCROLL_THRESHOLDS) {
        if (percent >= depth && !fired.has(depth)) {
          fired.add(depth);
          trackEvent("scroll_depth", { depth, path: pathname });
        }
      }
    };

    const onScroll = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(checkScrollDepth);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [pathname]);

  // Section view tracking via IntersectionObserver (50% visibility, reset on route change).
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;

    const seen = new Set<string>();
    const elements = Array.from(
      document.querySelectorAll<HTMLElement>("main > [id], section[id]")
    );
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.5) continue;
          const id = entry.target.id;
          if (!id || seen.has(id)) continue;
          seen.add(id);
          trackEvent("section_view", { section: id });
          observer.unobserve(entry.target);
        }
      },
      { threshold: 0.5 }
    );

    for (const el of elements) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [pathname]);

  // Engaged visible time tracking (reset on route change).
  useEffect(() => {
    let accumulatedMs = 0;
    let visibleSince: number | null =
      document.visibilityState === "visible" ? Date.now() : null;
    let nextIndex = 0;
    let timeoutId: number | null = null;

    const clearTimer = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scheduleNext = () => {
      clearTimer();
      if (visibleSince === null || nextIndex >= ENGAGED_THRESHOLDS_SEC.length) {
        return;
      }

      const elapsedMs = accumulatedMs + (Date.now() - visibleSince);
      const targetSec = ENGAGED_THRESHOLDS_SEC[nextIndex];
      const remainingMs = Math.max(0, targetSec * 1000 - elapsedMs);

      timeoutId = window.setTimeout(() => {
        trackEvent("engaged_time", { seconds: targetSec, path: pathname });
        nextIndex += 1;
        scheduleNext();
      }, remainingMs);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (visibleSince === null) {
          visibleSince = Date.now();
          scheduleNext();
        }
      } else if (visibleSince !== null) {
        accumulatedMs += Date.now() - visibleSince;
        visibleSince = null;
        clearTimer();
      }
    };

    scheduleNext();
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [pathname]);

  return null;
}
