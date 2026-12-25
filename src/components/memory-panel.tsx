"use client";

import { useState, useTransition } from "react";
import type { getUsual } from "@/server/memory";
import { api } from "@/lib/api";

type Remembered = Awaited<ReturnType<typeof getUsual>>;
type Note = Remembered["preferences"][number];

/** What Genie (and any connected assistant) remembers, with a way to change it. */
export function MemoryPanel({ initial }: { initial: Remembered }) {
  const [notes, setNotes] = useState<Note[]>(initial.preferences);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const usual = initial.usual;

  function add() {
    setError(null);
    start(async () => {
      try {
        const saved = await api<Note>("/api/preferences", { method: "POST", json: { note: draft } });
        setNotes((n) => (n.some((x) => x.id === saved.id) ? n : [...n, saved]));
        setDraft("");
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't save that.");
      }
    });
  }

  function forget(id: string) {
    setError(null);
    start(async () => {
      try {
        await api(`/api/preferences/${id}`, { method: "DELETE" });
        setNotes((n) => n.filter((x) => x.id !== id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't forget that.");
      }
    });
  }

  return (
    <section aria-labelledby="memory-h" className="mt-10">
      <h2 id="memory-h" className="text-lg font-semibold">
        What Genie remembers
      </h2>
      <p className="mt-1 text-sm text-muted">Assistants you connect can read this too. It shapes suggestions; your order rules still decide what&rsquo;s allowed.</p>

      <p className="mt-4 text-[0.95rem]">
        <span className="font-medium">Your usual: </span>
        {usual ? (
          <>
            {usual.lines.map((l) => `${l.quantity}× ${l.name}`).join(", ")} from {usual.restaurant.name}, ordered {usual.times_ordered}{" "}
            {usual.times_ordered === 1 ? "time" : "times"}.
          </>
        ) : (
          <span className="text-muted">none yet. It appears once you&rsquo;ve ordered.</span>
        )}
      </p>

      {notes.length > 0 && (
        <ul className="mt-3 flex flex-col divide-y divide-steel rounded-md bg-paper ring-1 ring-steel">
          {notes.map((n) => (
            <li key={n.id} className="flex items-center justify-between gap-3 px-3 py-2 text-[0.95rem]">
              <span>{n.note}</span>
              <button type="button" onClick={() => forget(n.id)} disabled={pending} className="shrink-0 text-sm font-medium text-chili hover:underline disabled:opacity-50">
                Forget
              </button>
            </li>
          ))}
        </ul>
      )}

      <form action={add} className="mt-3 flex gap-2">
        <label className="sr-only" htmlFor="memory-note">
          Something for Genie to remember
        </label>
        <input
          id="memory-note"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          minLength={3}
          maxLength={200}
          required
          placeholder="likes it extra spicy"
          className="h-10 min-w-0 flex-1 rounded-md border border-ink/20 bg-paper px-3 text-[0.95rem] focus-visible:border-brand"
        />
        <button type="submit" disabled={pending} className="h-10 shrink-0 rounded-md border border-ink/20 bg-paper px-3 text-[0.95rem] font-medium hover:border-ink/40 disabled:opacity-50">
          Remember
        </button>
      </form>
      {error && (
        <p role="alert" className="mt-2 text-sm text-chili">
          {error}
        </p>
      )}
    </section>
  );
}
