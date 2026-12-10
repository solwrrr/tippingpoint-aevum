import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "TippingPoint — Zero-Lockup Conditional Crowdfunding on QDay Aevum",
  description:
    "Gasless, zero-lockup EIP-3009 assurance contracts on QDay Aevum (Chain 44005). Backers keep tUSD8 in their wallets until the exact block the goal is met.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
