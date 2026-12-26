"use client";

import { useEffect } from "react";
import { PREVIEW_COOKIE, PREVIEW_DAYS } from "@/lib/preview-offer";

/** Retient l'offre lue en aperçu sans compte (la première seulement). N'affiche rien. */
export function PreviewMarker({ offerId }: { offerId: string }) {
  useEffect(() => {
    if (document.cookie.split("; ").some((c) => c.startsWith(`${PREVIEW_COOKIE}=`))) return;
    const secure = location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${PREVIEW_COOKIE}=${offerId}; path=/; max-age=${PREVIEW_DAYS * 86_400}; samesite=lax${secure}`;
  }, [offerId]);
  return null;
}
