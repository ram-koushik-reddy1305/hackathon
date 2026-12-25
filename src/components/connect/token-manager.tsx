"use client";

import { useState, useTransition } from "react";
import { api } from "@/lib/api";
import { cx, istDateTime } from "@/lib/format";
import { CopyButton } from "../copy-button";

export interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
}

const CLIENTS = ["Claude Desktop", "Cursor", "VS Code", "Command line"] as const;
type Client = (typeof CLIENTS)[number];

function snippet(client: Client, url: string, token: string): string {
  switch (client) {
    case "Claude Desktop":
      return JSON.stringify(
        {
          mcpServers: {
            twiggy: {
              command: "npx",
              args: ["-y", "mcp-remote", url, "--header", "Authorization:${AUTH_HEADER}"],
              env: { AUTH_HEADER: `Bearer ${token}` },
            },
          },
        },
        null,
        2,
      );
    case "Cursor":
      return JSON.stringify({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
    case "VS Code":
      return JSON.stringify({ servers: { twiggy: { type: "http", url, headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
    case "Command line":
      return `npx @modelcontextprotocol/inspector --cli ${url} \\\n  --transport http \\\n  --header "Authorization: Bearer ${token}" \\\n  --method tools/list`;
  }
}

const WHERE: Record<Client, string> = {
  "Claude Desktop": "Settings, Developer, Edit config: add this to claude_desktop_config.json and restart Claude.",
  Cursor: "Add this to ~/.cursor/mcp.json (or .cursor/mcp.json in a project).",
  "VS Code": "Add this to .vscode/mcp.json, then start the server from the MCP view.",
  "Command line": "Lists Twiggy's tools with the MCP Inspector. Swap tools/list for tools/call to try one.",
};

export function TokenManager({ url, initialTokens }: { url: string; initialTokens: TokenRow[] }) {
  const [tokens, setTokens] = useState(initialTokens);
  const [fresh, setFresh] = useState<string | null>(null);
  const [name, setName] = useState("Claude Desktop");
  const [client, setClient] = useState<Client>("Claude Desktop");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function create() {
    setError(null);
    start(async () => {
      try {
        const { token } = await api<{ id: string; token: string }>("/api/tokens", { method: "POST", json: { name } });
        setFresh(token);
        setTokens((await api<{ tokens: TokenRow[] }>("/api/tokens")).tokens);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't create a token.");
      }
    });
  }

  function revoke(id: string) {
    start(async () => {
      try {
        await api(`/api/tokens/${id}`, { method: "DELETE" });
        setTokens((t) => t.filter((x) => x.id !== id));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't revoke the token.");
      }
    });
  }

  const code = snippet(client, url, fresh ?? "twg_your_token_here");

  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="token-h">
        <h2 id="token-h" className="text-xl font-semibold">
          1. Create a token
        </h2>
        <p className="mt-1 text-muted">A token lets one assistant order as you. You can revoke it at any time.</p>
        <form action={create} className="mt-3 flex max-w-lg flex-wrap items-end gap-2">
          <label className="flex min-w-48 flex-1 flex-col gap-1.5">
            <span className="text-sm font-medium">Name it after the assistant</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              required
              className="h-11 rounded-md border border-ink/20 bg-paper px-3 focus-visible:border-brand"
            />
          </label>
          <button type="submit" disabled={pending} className="h-11 rounded-md bg-brand px-5 font-semibold text-paper hover:bg-brand-deep disabled:opacity-60">
            {pending ? "Creating…" : "Create token"}
          </button>
        </form>
        {error && (
          <p role="alert" className="mt-3 text-chili">
            {error}
          </p>
        )}
        {fresh && (
          <div className="mt-4 max-w-2xl rounded-lg border-2 border-brand/40 bg-brand-tint p-4">
            <p className="font-semibold text-brand">Copy your token now. It won&rsquo;t be shown again.</p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded bg-paper px-2 py-1.5 text-sm">{fresh}</code>
              <CopyButton text={fresh} />
            </div>
          </div>
        )}
        {tokens.length > 0 && (
          <table className="mt-5 w-full max-w-2xl text-left text-[0.95rem]">
            <caption className="sr-only">Your tokens</caption>
            <thead className="text-sm text-muted">
              <tr>
                <th className="py-1.5 font-medium">Name</th>
                <th className="py-1.5 font-medium">Starts with</th>
                <th className="py-1.5 font-medium">Last used</th>
                <th className="py-1.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {tokens.map((t) => (
                <tr key={t.id} className="border-t border-steel">
                  <td className="py-2 pr-3">{t.name}</td>
                  <td className="py-2 pr-3">
                    <code className="text-sm">{t.prefix}…</code>
                  </td>
                  <td className="py-2 pr-3 text-muted">{t.last_used_at ? istDateTime(t.last_used_at) : "Never"}</td>
                  <td className="py-2 text-right">
                    <button type="button" onClick={() => revoke(t.id)} disabled={pending} className="text-sm font-semibold text-chili hover:underline">
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="add-h">
        <h2 id="add-h" className="text-xl font-semibold">
          2. Add Twiggy to your assistant
        </h2>
        <div role="tablist" aria-label="Assistant" className="mt-3 flex max-w-2xl flex-wrap gap-1 border-b border-steel">
          {CLIENTS.map((c) => (
            <button
              key={c}
              role="tab"
              type="button"
              aria-selected={client === c}
              onClick={() => setClient(c)}
              className={cx(
                "-mb-px border-b-2 px-3 py-2 text-[0.95rem] font-medium",
                client === c ? "border-brand text-brand" : "border-transparent text-muted hover:text-ink",
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[0.95rem] text-muted">{WHERE[client]}</p>
        <div className="relative mt-2 max-w-2xl">
          <pre className="overflow-x-auto rounded-lg bg-ink p-4 pr-20 text-sm leading-relaxed text-paper">{code}</pre>
          <CopyButton text={code} tone="dark" className="absolute top-2 right-2" />
        </div>
        {!fresh && <p className="mt-2 text-sm text-muted">Create a token above and it will be filled in here.</p>}
      </section>
    </div>
  );
}
