import { describe, expect, it } from "vitest";
import { gist, spokenOptions } from "@/components/genie/use-voice";

describe("what Genie says aloud", () => {
  it("says the first and last sentences, without bracketed sizes and prices", () => {
    expect(
      gist(
        "I've added Idli Sambar (Large) from Dosa Darbar 58 to your cart (₹272). Since they open at 10:00 AM, your order will be scheduled for then. Shall I place it?",
      ),
    ).toBe("I've added Idli Sambar from Dosa Darbar 58 to your cart. Shall I place it?");
  });

  it("keeps short replies whole", () => {
    const reply = "Parotta isn't available right now. Would you like to see Dosa Darbar's menu?";
    expect(gist(reply)).toBe(reply);
  });

  it("says a list by its dish names", () => {
    const reply = ["Here are a few spicy options:", "- **Chilli Paneer**, ₹240, 30 min", "- Veg Kolhapuri – ₹220", "1. Mirchi Bajji (Regular), ₹120", "Which one would you like?"].join("\n");
    expect(gist(reply)).toBe("Here are a few spicy options: Chilli Paneer, Veg Kolhapuri or Mirchi Bajji. Which one would you like?");
  });

  it("doesn't split a sentence at a decimal point", () => {
    expect(gist("It's rated 4.5 and arrives in 30 minutes. Want it?")).toBe("It's rated 4.5 and arrives in 30 minutes. Want it?");
  });

  it("says options by name, keeping the size only when two would sound the same", () => {
    expect(spokenOptions(["Idli Sambar (Large), ₹272", "Sprouts Chaat (Regular), ₹322", "Millet Khichdi, ₹322"])).toBe(
      "Idli Sambar, Sprouts Chaat or Millet Khichdi",
    );
    expect(spokenOptions(["Idli Sambar (Large), ₹272", "Idli Sambar (Regular), ₹180"])).toBe("Idli Sambar (Large) or Idli Sambar (Regular)");
  });
});
