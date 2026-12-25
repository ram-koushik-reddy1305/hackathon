"use client";

import { useState } from "react";
import { FoodMark, Stamp, Ticket, TicketRow, TicketRule } from "../ticket";

/** The landing page's demo: a real bill from the dataset that you can confirm. */
export function SampleBill() {
  const [placed, setPlaced] = useState(false);
  return (
    <figure className="flex w-full max-w-[25rem] flex-col gap-4 justify-self-center lg:justify-self-end">
      <Ticket className="relative" aria-label="Sample bill">
        <TicketRow left={<span className="font-bold">TWIGGY</span>} right="BILL" />
        <div className="font-bold">Chaat Hub 1, Bengaluru</div>
        <div className="text-[0.8rem] opacity-70">No. cnf_Hq7TbX2mWv4Lp9aE</div>
        <TicketRule />
        <ul className="flex flex-col gap-1">
          <Line qty={1} name="Masala Dosa (Regular)" price="₹286" />
          <Line qty={1} name="Idli Sambar (Regular)" price="₹286" />
        </ul>
        <TicketRule />
        <TicketRow left="Delivery" right="Free" />
        <TicketRow left={<span className="font-bold">Total</span>} right={<span className="font-bold">₹572</span>} />
        <p className="mt-1">Arrives in about 34 min</p>
        <TicketRule />
        <p className="text-[0.85rem] opacity-75">Checked against Asha&rsquo;s rules</p>
        <ul className="mt-1 flex flex-col gap-0.5 text-[0.9rem]">
          <li>✓ Vegetarian</li>
          <li>✓ No peanuts (Lemon Rice left out)</li>
          <li>✓ Within ₹600 per order</li>
        </ul>
        <TicketRule />
        <p className="text-[0.8rem] opacity-70">{placed ? "Placed at 8:14 pm" : "Valid for 10 minutes, single use"}</p>
        {placed && (
          <div className="pointer-events-none absolute right-3 bottom-[8.4rem]">
            <Stamp sub="ORD_8KX2QF7M" fresh />
          </div>
        )}
      </Ticket>
      <figcaption className="flex items-center justify-between gap-3">
        <span className="text-[0.95rem] text-paper/75">{placed ? "That yes is the only way an order goes through." : "Nothing is ordered until you say so."}</span>
        <button
          type="button"
          onClick={() => setPlaced((p) => !p)}
          className={
            placed
              ? "h-10 shrink-0 rounded-md border border-paper/40 px-4 font-medium text-paper hover:bg-paper/10"
              : "h-10 shrink-0 rounded-md bg-marigold px-4 font-semibold text-ink hover:bg-marigold-deep"
          }
        >
          {placed ? "Reset" : "Say yes"}
        </button>
      </figcaption>
    </figure>
  );
}

function Line({ qty, name, price }: { qty: number; name: string; price: string }) {
  return (
    <li className="grid grid-cols-[auto_1fr_auto] items-baseline gap-x-2 tabular-nums">
      <span>{qty}×</span>
      <span className="flex items-baseline gap-1.5">
        <FoodMark type="veg" className="translate-y-[1px]" />
        {name}
      </span>
      <span>{price}</span>
    </li>
  );
}
