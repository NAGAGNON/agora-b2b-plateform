import { CompanyEmblem } from "@/components/companies/company-emblem";
import { LogoImage } from "@/components/companies/logo-image";
import { lightLogoUrl } from "@/lib/storage-urls";

/** Logo d'une entreprise ; sans logo, son emblème animé. Utilisable côté serveur et navigateur. */
export function CompanyLogo({ name, path, size = 56, sector }: { name: string; path: string | null; size?: number; sector?: string | null }) {
  const url = lightLogoUrl(path);
  return url ? <LogoImage url={url} name={name} size={size} sector={sector} /> : <CompanyEmblem name={name} size={size} sector={sector} />;
}
