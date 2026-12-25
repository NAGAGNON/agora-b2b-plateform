import { expect, test } from "@playwright/test";

const theme = (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.getAttribute("data-theme"));
const bodyColor = (page: import("@playwright/test").Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe("mode sombre", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("clair au départ, sombre en un clic, choix gardé d'une page à l'autre", async ({ page }) => {
    await page.goto("/");
    expect(await theme(page)).toBe("light");
    const light = await bodyColor(page);
    await page.getByRole("button", { name: "Changer de thème, clair ou sombre" }).click();
    expect(await theme(page)).toBe("dark");
    expect(await bodyColor(page)).not.toBe(light);
    // Posé avant l'affichage : déjà sombre dès la lecture du document, donc sans éclair blanc
    await page.goto("/faq", { waitUntil: "commit" });
    await page.waitForSelector("body");
    expect(await theme(page)).toBe("dark");
    await page.reload();
    expect(await theme(page)).toBe("dark");
    await page.getByRole("button", { name: "Changer de thème, clair ou sombre" }).click();
    expect(await theme(page)).toBe("light");
  });

  test("automatique : suit l'appareil, même s'il change en cours de visite", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("lp-theme", "auto"));
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/faq");
    expect(await theme(page)).toBe("dark");
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => theme(page)).toBe("light");
  });
});

test("sur téléphone, le choix du thème est dans le menu", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Ouvrir le menu" }).click();
  const group = page.getByRole("group", { name: "Thème du site" });
  await group.getByRole("button", { name: "Sombre" }).click();
  await expect(group.getByRole("button", { name: "Sombre" })).toHaveAttribute("aria-pressed", "true");
  expect(await theme(page)).toBe("dark");
});
