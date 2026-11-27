import type { ReactNode } from "react";

export const metadata = {
  title: "Exoplanet Data MCP",
  description: "Read-only MCP server over NASA exoplanet data modeled with dbt in BigQuery.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", maxWidth: 720, margin: "3rem auto", padding: "0 1rem", lineHeight: 1.6 }}>
        {children}
      </body>
    </html>
  );
}
