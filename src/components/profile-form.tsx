"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { LOCALITIES } from "@/domain/places";
import { ALLERGENS, CITIES, DIETS, type Allergen, type City, type Diet } from "@/domain/types";
import { api } from "@/lib/api";
import { ALLERGEN_LABEL, DIET_HINT, DIET_LABEL, cx, rupees } from "@/lib/format";
import { SignOutButton } from "./sign-out-button";
import { Ticket, TicketRow, TicketRule } from "./ticket";

export interface ProfileFormValues {
  displayName: string;
  city: City;
  locality: string;
  addressLine: string;
  diet: Diet;
  allergens: Allergen[];
  other: string;
  budget: number;
}

const field =
  "h-11 w-full rounded-md border border-ink/20 bg-paper px-3 text-ink placeholder:text-muted/70 focus-visible:border-brand focus-visible:outline-2 focus-visible:outline-brand/30";

export function ProfileForm({ initial, welcome, memory }: { initial: ProfileFormValues; welcome: boolean; memory?: ReactNode }) {
  const router = useRouter();
  const [v, setV] = useState<ProfileFormValues>({
    ...initial,
    locality: initial.locality || LOCALITIES[initial.city][0].label,
  });
  const [status, setStatus] = useState<{ kind: "saved" | "error"; text: string } | null>(null);
  const [pending, start] = useTransition();
  const set = <K extends keyof ProfileFormValues>(k: K, val: ProfileFormValues[K]) => {
    setStatus(null);
    setV((p) => ({ ...p, [k]: val }));
  };

  const others = v.other
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  function save() {
    start(async () => {
      try {
        await api("/api/profile", {
          method: "PUT",
          json: {
            displayName: v.displayName,
            city: v.city,
            locality: v.locality,
            addressLine: v.addressLine,
            diet: v.diet,
            allergens: [...v.allergens, ...others],
            budget: v.budget,
          },
        });
        if (welcome) {
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- auth changed: drop every cached page
          window.location.assign("/genie");
        } else {
          setStatus({ kind: "saved", text: "Profile saved. Genie and your connected assistants use it from the next message." });
          router.refresh();
        }
      } catch (e) {
        setStatus({ kind: "error", text: e instanceof Error ? e.message : "Couldn't save the profile." });
      }
    });
  }

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-14">
      <div className="max-w-2xl">
        <h1 className="text-3xl font-bold sm:text-4xl">{welcome ? "Set up your order rules" : "Your profile"}</h1>
        <p className="mt-2 text-muted">
          Twiggy checks every search, cart and order against these, whichever assistant is asking. Assistants can read
          them but can&rsquo;t change them.
        </p>

        <form action={save} className="mt-8 flex flex-col gap-8">
          <label className="flex max-w-sm flex-col gap-1.5">
            <span className="font-medium">Name</span>
            <input
              className={field}
              required
              maxLength={60}
              autoComplete="given-name"
              value={v.displayName}
              onChange={(e) => set("displayName", e.target.value)}
            />
          </label>

          <fieldset>
            <legend className="font-medium">City</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {CITIES.map((c) => (
                <label key={c} className={cx(pill, v.city === c ? pillOn : pillOff)}>
                  <input
                    type="radio"
                    name="city"
                    value={c}
                    checked={v.city === c}
                    // A new city starts with its first area and no street line: the old street belongs to the old city.
                    onChange={() => setV((p) => ({ ...p, city: c, locality: LOCALITIES[c][0].label, addressLine: p.city === c ? p.addressLine : "" }))}
                    className="sr-only"
                  />
                  {c}
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">Area</span>
              <select className={field} value={v.locality} onChange={(e) => set("locality", e.target.value)}>
                {LOCALITIES[v.city].map((l) => (
                  <option key={l.label} value={l.label}>
                    {l.label}
                  </option>
                ))}
              </select>
              <span className="text-sm text-muted">Delivery times are worked out from here.</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="font-medium">
                Flat, street, landmark <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                className={field}
                maxLength={200}
                autoComplete="street-address"
                value={v.addressLine}
                onChange={(e) => set("addressLine", e.target.value)}
              />
            </label>
          </div>

          <fieldset>
            <legend className="font-medium">Diet</legend>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {DIETS.map((d) => (
                <label
                  key={d}
                  className={cx(
                    "flex cursor-pointer flex-col rounded-md border bg-paper px-4 py-2.5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand",
                    v.diet === d ? "border-brand ring-1 ring-brand" : "border-ink/15 hover:border-ink/35",
                  )}
                >
                  <input type="radio" name="diet" value={d} checked={v.diet === d} onChange={() => set("diet", d)} className="sr-only" />
                  <span className="font-semibold">{DIET_LABEL[d]}</span>
                  <span className="text-sm text-muted">{DIET_HINT[d]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset>
            <legend className="font-medium">Allergies</legend>
            <p className="text-sm text-muted">Dishes with these never show up and can&rsquo;t be added to your cart.</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {ALLERGENS.map((a) => {
                const on = v.allergens.includes(a);
                return (
                  <label key={a} className={cx(pill, on ? pillAllergen : pillOff)}>
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() => set("allergens", on ? v.allergens.filter((x) => x !== a) : [...v.allergens, a])}
                      className="sr-only"
                    />
                    {on && <span aria-hidden>✕</span>}
                    {ALLERGEN_LABEL[a]}
                  </label>
                );
              })}
            </div>
            <label className="mt-4 flex max-w-md flex-col gap-1.5">
              <span className="font-medium">
                Anything else to avoid? <span className="font-normal text-muted">(optional)</span>
              </span>
              <input
                className={field}
                placeholder="mushroom, coconut"
                value={v.other}
                onChange={(e) => set("other", e.target.value)}
              />
              <span className="text-sm text-muted">Separate with commas. Matched against dish names.</span>
            </label>
          </fieldset>

          <label className="flex max-w-xs flex-col gap-1.5">
            <span className="font-medium">Budget per order</span>
            <span className="relative">
              <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted">₹</span>
              <input
                className={cx(field, "pl-7 tabular-nums")}
                type="number"
                required
                min={50}
                max={50000}
                step={10}
                value={v.budget}
                onChange={(e) => set("budget", Number(e.target.value))}
              />
            </span>
            <span className="text-sm text-muted">You&rsquo;re asked before going over it.</span>
          </label>

          {status && (
            <p
              role={status.kind === "error" ? "alert" : "status"}
              className={cx(
                "max-w-xl rounded-md border-l-4 px-3 py-2",
                status.kind === "error" ? "border-chili bg-chili-tint text-chili" : "border-sprout bg-brand-tint text-brand",
              )}
            >
              {status.text}
            </p>
          )}

          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="h-11 rounded-md bg-brand px-6 font-semibold text-paper hover:bg-brand-deep disabled:opacity-60"
            >
              {pending ? "Saving…" : welcome ? "Save and start ordering" : "Save profile"}
            </button>
            <span className="sm:hidden">
              <SignOutButton />
            </span>
          </div>
        </form>
        {memory}
      </div>

      <aside aria-label="Your order rules" className="lg:pt-2">
        <div className="lg:sticky lg:top-24">
          <Ticket>
            <TicketRow left={<span className="font-bold">TWIGGY</span>} right="ORDER RULES" />
            <div className="text-sm">{v.displayName || "Your name"}</div>
            <TicketRule />
            <dl className="flex flex-col gap-2 text-[0.9rem]">
              <Rule term="Diet" value={DIET_LABEL[v.diet]} />
              <Rule
                term="Never"
                value={[...v.allergens.map((a) => ALLERGEN_LABEL[a]), ...others].join(", ") || "Nothing listed"}
              />
              <Rule term="Budget" value={`${rupees(v.budget || 0)} per order`} />
              <Rule term="Ask again" value="Above ₹2,000" />
              <Rule term="Deliver to" value={`${v.locality}, ${v.city}`} />
            </dl>
            <TicketRule />
            <p className="text-[0.85rem] leading-snug">Checked on the server for every search, cart and order.</p>
          </Ticket>
        </div>
      </aside>
    </div>
  );
}

function Rule({ term, value }: { term: string; value: string }) {
  return (
    <div className="grid grid-cols-[6.5rem_1fr] gap-2">
      <dt className="opacity-70">{term}</dt>
      <dd>{value}</dd>
    </div>
  );
}

// Base and state classes never set the same property, so they can't override each other.
const pill =
  "inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[0.95rem] select-none has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand";
const pillOff = "border-ink/20 bg-paper text-ink hover:border-ink/40";
const pillOn = "border-brand bg-brand text-paper";
const pillAllergen = "border-chili bg-chili-tint text-chili";
