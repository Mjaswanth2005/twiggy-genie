import type { Metadata } from 'next';
import localFont from 'next/font/local';
import { JetBrains_Mono } from 'next/font/google';
import './globals.css';

const eduHand = localFont({
  src: './fonts/EduVICWANTHand-VariableFont_wght.ttf',
  variable: '--font-sans',
  weight: '400 700',
  display: 'swap',
});

const mono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-mono',
  weight: ['400', '500', '600'],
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
    <html lang="en" className={`${eduHand.variable} ${mono.variable}`}>
      <body className="font-sans antialiased bg-[#FAF7F2] text-[#1C1613] selection:bg-[#E85D04]/15 selection:text-[#1C1613]">
        {children}
      </body>
    </html>
  );
}
