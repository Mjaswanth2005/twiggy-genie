import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
});

const eduHand = localFont({
  src: './fonts/EduVICWANTHand-VariableFont_wght.ttf',
  variable: '--font-edu',
  weight: '400 700',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500', '600'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Twiggy Genie — AI Food Ordering over MCP',
  description:
    'Order food safely from any AI assistant over MCP (/mcp) or through Genie with code-enforced allergen, diet, budget, and prompt-injection guardrails.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${eduHand.variable} ${mono.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased bg-[var(--tg-bg)] text-[var(--tg-text)] selection:bg-[#F97316]/20 selection:text-[var(--tg-text)]">
        {children}
      </body>
    </html>
  );
}
