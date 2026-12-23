/** Caractères codés laissés par certaines sources (« Département de l&#039;Oise », « R&amp;D ») : remis en clair. */
const NAMED: Record<string, string> = { nbsp: " ", lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", ecirc: "ê", ocirc: "ô", rsquo: "’", laquo: "«", raquo: "»", euro: "€", deg: "°" };

const once = (s: string) =>
  s
    .replace(/&([a-z]{2,8});/gi, (m, k: string) => NAMED[k] ?? NAMED[k.toLowerCase()] ?? m)
    .replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (m, hex: string | undefined, dec: string | undefined) => {
      const code = hex ? parseInt(hex, 16) : Number(dec);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : " ";
    });

/** Deux passages : certaines sources codent deux fois (« &amp;#039; »). */
export const decodeEntities = (s: string): string => (s.includes("&") ? once(once(s)) : s);
