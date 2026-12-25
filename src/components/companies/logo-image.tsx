"use client";

import { CompanyEmblem } from "@/components/companies/company-emblem";
import { SafeImage } from "@/components/ui/safe-image";

/** Logo d'une entreprise ; s'il ne se charge pas, son emblème prend sa place au lieu d'une image cassée. */
export function LogoImage({ url, name, size, sector }: { url: string; name: string; size: number; sector?: string | null }) {
  return (
    <SafeImage
      src={url}
      alt={`Logo ${name}`}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className="keep-light shrink-0 rounded-xl border border-slate-200 bg-white object-contain"
      style={{ width: size, height: size }}
      fallback={<CompanyEmblem name={name} size={size} sector={sector} />}
    />
  );
}
