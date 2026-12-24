import { describe, expect, it } from "vitest";
import { fromHinglish } from "@/domain/hinglish";
import { parseQueryHints } from "@/domain/search";

describe("Hinglish in search", () => {
  it("reads amounts, times and spice the way people type them", () => {
    expect(fromHinglish("kuch teekha veg chahiye, 300 ke andar")).toContain("spicy veg");
    expect(fromHinglish("kuch teekha veg chahiye, 300 ke andar")).toContain("under 300");
    expect(fromHinglish("30 minute mein aa jaye")).toContain("in 30 minutes");
    expect(fromHinglish("250 rupaye tak")).toContain("under 250");
    expect(fromHinglish("kam teekha paneer")).toBe("less spicy paneer");
    expect(fromHinglish("teekha nahi chahiye")).toContain("less spicy");
    expect(fromHinglish("bahut teekha")).toBe("very spicy");
  });

  it("turns foods and allergens into the words the menu and allergy parser use", () => {
    expect(fromHinglish("murgh biryani")).toBe("chicken biryani");
    expect(fromHinglish("anda chawal")).toBe("egg rice");
    expect(fromHinglish("mungfali nahi")).toBe("no peanut");
    expect(fromHinglish("bina doodh ke")).toContain("without milk");
    expect(fromHinglish("bina pyaaz lehsun ka khana")).toContain("jain");
    expect(fromHinglish("kuch meetha")).toContain("dessert");
  });

  it("leaves English alone, and doesn't invent exclusions from ordinary words", () => {
    expect(fromHinglish("something spicy under 300 that arrives in 30 minutes")).toBe("something spicy under 300 that arrives in 30 minutes");
    expect(fromHinglish("kuch nahi pata, aap batao")).not.toContain("no kuch");
  });

  it("feeds the same filters as the English request", () => {
    const h = parseQueryHints(fromHinglish("kuch teekha veg chahiye, 300 ke andar, 30 minute mein, mungfali nahi"));
    expect(h).toMatchObject({ maxPrice: 300, maxEtaMinutes: 30, minSpice: 3, vegOnly: true, excludeAllergens: ["peanut"] });
  });
});
