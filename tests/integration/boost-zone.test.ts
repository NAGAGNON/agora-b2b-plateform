/**
 * Visibilité : le département d'outre-mer se lit sur 3 chiffres (Martinique ≠ Guadeloupe).
 */
import { describe, expect, it } from "vitest";
import { admin } from "./helpers";

describe("ciblage géographique des campagnes de visibilité", () => {
  it("département d'un code postal, outre-mer sur 3 chiffres", async () => {
    const dep = async (p: string) => (await admin.rpc("dep_code" as never, { p_postal: p } as never)).data as unknown as string;
    expect(await dep("35000")).toBe("35");
    expect(await dep("97232")).toBe("972");
    expect(await dep("97110")).toBe("971");
  });
});
