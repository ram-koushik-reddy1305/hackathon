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

  it("keeps the next sentence after a short opener, so the substance isn't lost (tester 3's replies)", () => {
    expect(gist("Sure! I've added 1 Masala Dosa (Regular, ₹272) from Tadka Cafe 73 to your cart. Shall I show you the bill?")).toBe(
      "Sure! I've added 1 Masala Dosa from Tadka Cafe 73 to your cart. Shall I show you the bill?",
    );
    expect(gist("Haan ji! Yeh teekha aur veg hai: Mysore Masala Dosa, ₹272. Thoda spicy hai. Add kar doon?")).toBe(
      "Haan ji! Yeh teekha aur veg hai: Mysore Masala Dosa, ₹272. Add kar doon?",
    );
  });

  it("always says when an order arrives", () => {
    expect(
      gist(
        "Your order has been placed! It's from Tadka Cafe 73 and is estimated to arrive at 01:49 pm. Your order ID is ord_L19I26jFNx8G. Enjoy your meal!",
      ),
    ).toBe("Your order has been placed! It's from Tadka Cafe 73 and is estimated to arrive at 01:49 pm. Enjoy your meal!");
    expect(gist("Done, your order from Chaat Hub 1 is in. The kitchen has it now. It should arrive by 2:15 pm. Enjoy!")).toBe(
      "Done, your order from Chaat Hub 1 is in. It should arrive by 2:15 pm. Enjoy!",
    );
  });

  it("says options by name, keeping the size only when two would sound the same", () => {
    expect(spokenOptions(["Idli Sambar (Large), ₹272", "Sprouts Chaat (Regular), ₹322", "Millet Khichdi, ₹322"])).toBe(
      "Idli Sambar, Sprouts Chaat or Millet Khichdi",
    );
    expect(spokenOptions(["Idli Sambar (Large), ₹272", "Idli Sambar (Regular), ₹180"])).toBe("Idli Sambar (Large) or Idli Sambar (Regular)");
  });
});
