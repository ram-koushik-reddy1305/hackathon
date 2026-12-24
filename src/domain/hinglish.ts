/**
 * Hinglish to the English words the search understands, so an agent that
 * passes the user's own words ("kuch teekha veg chahiye, 300 ke andar,
 * mungfali nahi") gets the same results as "spicy veg under 300, no peanut".
 *
 * Small on purpose: the words people actually type when ordering food in
 * Hindi with Latin letters. English passes through unchanged. Filler words
 * ("kuch", "chahiye", "bhej do") are dropped later, with the English ones.
 */

/** Single words. Allergen words map to names the allergy parser knows. */
const WORDS: Record<string, string> = {
  // taste
  teekha: "spicy", teekhi: "spicy", teekhe: "spicy", tikha: "spicy", tikhi: "spicy", mirchi: "spicy", chatpata: "spicy", chatpati: "spicy",
  meetha: "dessert", meethi: "dessert", meethe: "dessert", mithai: "dessert",
  // food
  chawal: "rice", chaawal: "rice", anda: "egg", ande: "egg", anday: "egg",
  murgh: "chicken", murg: "chicken", murga: "chicken", murgi: "chicken", gosht: "mutton",
  machli: "fish", machhli: "fish", macchi: "fish", jhinga: "prawn", jhinge: "prawn",
  shakahari: "veg", mansahari: "nonveg",
  // allergens and ingredients
  mungfali: "peanut", moongphali: "peanut", moongfali: "peanut", doodh: "milk", malai: "cream",
  gehun: "wheat", kaju: "cashew", badam: "almond", til: "sesame", pyaaz: "onion", pyaz: "onion", lehsun: "garlic", lahsun: "garlic",
};

/** Words that can follow "no" or "without" as something to leave out. */
const LEAVE_OUT = new Set([
  "peanut", "milk", "cream", "dairy", "egg", "wheat", "gluten", "cashew", "almond", "nut", "nuts", "sesame", "soy", "soya",
  "onion", "garlic", "fish", "prawn", "chicken", "mutton", "mushroom",
]);

const NUMBER_PHRASES: Array<[RegExp, string]> = [
  // "300 ke andar", "300 rupaye tak", "300 se kam" -> "under 300"
  [/\b(\d{2,5})\s*(?:rs\.?|rupay[ea]?|rupees?|₹)?\s*(?:ke andar|ke ander|se kam|ke neeche|ke niche|tak)\b/g, "under $1"],
  // "30 minute mein" -> "in 30 minutes" (before the price rule could read it as a price)
  [/\b(\d{1,3})\s*(?:min|mins|minute|minutes|minat)\s*(?:mein|me|main|ke andar|tak)\b/g, "in $1 minutes"],
];

export function fromHinglish(text: string): string {
  let q = ` ${text.toLowerCase()} `;
  // Order matters: minutes before prices, so "30 minute tak" isn't a ₹30 limit.
  q = q.replace(NUMBER_PHRASES[1][0], NUMBER_PHRASES[1][1]).replace(NUMBER_PHRASES[0][0], NUMBER_PHRASES[0][1]);
  // "bina pyaaz lehsun" is how Jain food is usually asked for.
  q = q.replace(/\b(?:bina|no|without)\s+(?:pyaaz|pyaz|pyaj|kanda|onion)(?:\s+(?:aur|or|and|ya)?\s*(?:lehsun|lahsun|lasun|garlic))?\b/g, " jain ");
  // Spice amounts.
  q = q.replace(/\b(?:kam|thoda|halka|zara)\s+(?:teekha|teekhi|tikha|tikhi|mirch|mirchi|spicy)\b/g, " less spicy ");
  q = q.replace(/\b(?:teekha|teekhi|tikha|tikhi|mirchi|spicy)\s+(?:nahi|nahin|nai|mat)\b/g, " less spicy ");
  q = q.replace(/\bbina\s+(?:mirch|mirchi)\b/g, " less spicy ");
  q = q.replace(/\b(?:bahut|bohot|zyada|jyada|ekdum|full)\s+(?:teekha|teekhi|tikha|tikhi|spicy)\b/g, " very spicy ");
  // Word by word.
  q = q
    .split(/(\s+)/)
    .map((w) => WORDS[w.replace(/[^a-z]/g, "")] ?? w)
    .join("");
  // "bina X" and "X nahi" mean leave X out, for things that can be left out.
  q = q.replace(/\bbina\s+([a-z]+)\b/g, (m, x: string) => (LEAVE_OUT.has(x) ? ` without ${x} ` : m));
  q = q.replace(/\b([a-z]+)\s+(?:nahi|nahin|nai|mat)\b/g, (m, x: string) => (LEAVE_OUT.has(x) ? ` no ${x} ` : m));
  return q.replace(/\s+/g, " ").trim();
}

/** Hindi filler around a food order ("kuch ... chahiye", "bhej do"), dropped from dish matching. */
export const HINGLISH_FILLER =
  "kuch kuchh chahiye chaiye chahie mujhe muje mujhko humein hume hamein bhai bhaiya yaar dost de dena dedo do bhejo bhej mangao mangwao mangwa karo kar karna kardo ek wala wali wale aur ka ki ke se mein me main hai hain ho abhi jaldi accha achha acha badhiya badiya mast koi kya plz pls khana khaana khane order".split(
    " ",
  );
