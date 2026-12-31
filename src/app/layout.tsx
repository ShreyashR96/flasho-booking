import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Flasho Services — Admin Console',
  description: 'Standalone private home-services admin console for Flasho Services.',
  icons: {
    icon: '/favicon.ico',
    apple: '/flasho-logo.png',
  },
};

export const viewport: Viewport = {
  themeColor: '#258D43',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-IN" className={inter.variable}>
      <body className="min-h-screen bg-[#f6f8f7] text-[#1a1a2e]">{children}</body>
    </html>
  );
}
