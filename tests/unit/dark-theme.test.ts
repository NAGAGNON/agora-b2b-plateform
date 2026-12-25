import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const code = files("src").map((f) => readFileSync(f, "utf8")).join("\n");
const dark = readFileSync("src/app/dark.css", "utf8");
const theme = readFileSync("src/app/globals.css", "utf8");
const uses = (re: RegExp) => [...new Set([...code.matchAll(re)].map((m) => m[1]))].sort();

/** Une nouvelle couleur ajoutée au site sans version sombre donnerait un pavé clair ou un texte invisible. */
describe("mode sombre : chaque couleur du site a sa version sombre", () => {
  it("fonds et traits clairs", () => {
    const light = uses(/(?<![\w-])(?:bg|from|via|to|divide)-([a-z]+-(?:50|100))(?![\w])/g);
    expect(light.length).toBeGreaterThan(8);
    expect(light.filter((c) => !dark.includes(`--color-${c}:`))).toEqual([]);
  });
  it("textes foncés", () => {
    const texts = uses(/(?<![\w-])text-([a-z]+-(?:[6-9]00|950))(?![\w])/g);
    expect(texts.length).toBeGreaterThan(15);
    expect(texts.filter((c) => !theme.includes(`--text-color-${c}:`) || !dark.includes(`--text-color-${c}:`))).toEqual([]);
  });
  it("textes clairs posés sur fond foncé : indépendants des fonds", () => {
    const texts = uses(/(?<![\w-])text-([a-z]+-(?:50|100|200|300))(?![\w])/g);
    expect(texts.filter((c) => dark.includes(`--color-${c}:`) && !theme.includes(`--text-color-${c}:`))).toEqual([]);
  });
  it("voiles blancs des panneaux foncés", () => {
    const veils = uses(/(?<![\w-])bg-white\/(\d+)(?!\d)/g).filter((n) => Number(n) <= 30);
    expect(veils.filter((n) => !dark.includes(`bg-white\\/${n}`))).toEqual([]);
  });
});
