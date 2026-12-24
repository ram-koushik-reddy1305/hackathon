"use client";

import { useState, useTransition } from "react";
import { api } from "@/lib/api";
import { istDateTime } from "@/lib/format";

export interface ConnectedApp {
  id: string;
  name: string;
  connected_at: string;
  last_used_at: string | null;
}

/** Apps connected through "Allow" on Twiggy's consent page, each one disconnectable. */
export function ConnectedApps({ initialApps }: { initialApps: ConnectedApp[] }) {
  const [apps, setApps] = useState(initialApps);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function disconnect(id: string) {
    setError(null);
    start(async () => {
      try {
        await api(`/api/oauth/apps/${encodeURIComponent(id)}`, { method: "DELETE" });
        setApps((list) => list.filter((a) => a.id !== id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't disconnect the app.");
      }
    });
  }

  if (apps.length === 0) return <p className="mt-3 text-muted">No apps connected yet.</p>;
  return (
    <>
      <ul className="mt-3 flex max-w-2xl flex-col">
        {apps.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-steel py-2.5">
            <span>
              <span className="font-semibold">{a.name}</span>
              <span className="text-sm text-muted">
                {" "}
                · connected {istDateTime(a.connected_at)}
                {a.last_used_at ? `, last refreshed ${istDateTime(a.last_used_at)}` : ""}
              </span>
            </span>
            <button type="button" onClick={() => disconnect(a.id)} disabled={pending} className="text-sm font-semibold text-chili hover:underline">
              Disconnect
            </button>
          </li>
        ))}
      </ul>
      {error && (
        <p role="alert" className="mt-2 text-sm text-chili">
          {error}
        </p>
      )}
    </>
  );
}
