import "@fontsource/mukta/400.css";
import "@fontsource/mukta/500.css";
import "@fontsource/mukta/600.css";
import "@fontsource/mukta/700.css";
import "@fontsource/courier-prime/400.css";
import "@fontsource/courier-prime/700.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import { SiteHeader } from "@/components/site-header";
import { InkFilter } from "@/components/ticket";

export const metadata: Metadata = {
  title: { default: "Twiggy Genie", template: "%s · Twiggy" },
  description:
    "Food delivery that AI assistants can use safely. Order through Genie or any MCP client; your diet and allergies are checked on the server, and nothing is placed until you say yes.",
};

export const viewport: Viewport = {
  themeColor: "#1f1a66",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN">
      <body className="flex min-h-dvh flex-col antialiased">
        <InkFilter />
        <SiteHeader />
        {children}
      </body>
    </html>
  );
}
