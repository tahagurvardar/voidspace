import type { Metadata, Viewport } from 'next';
import { Inter, Newsreader } from 'next/font/google';
import './globals.css';

// Both fonts are SIL Open Font License. next/font downloads them at build time
// and serves them from this app's own origin: no runtime third-party requests.
const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-newsreader',
  display: 'swap',
  axes: ['opsz'],
});

export const metadata: Metadata = {
  title: 'VOIDSPACE',
  description:
    'A personal universe for your mind. Capture thoughts, see them as a living galaxy, focus under a quiet sky and understand your rhythm — privately, on your device.',
  applicationName: 'VOIDSPACE',
  robots: { index: true, follow: true },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: '#050811',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
