import { Fraunces, Inter } from 'next/font/google';
import { ThemeProvider } from '@/components/theme-provider';
import { ThemedToaster } from '@/components/themed-toaster';
import './globals.css';

// Inter: made for screens, with clear letter shapes at every size.
const inter = Inter({ subsets: ['latin'], variable: '--font-inter', display: 'swap' });

// A soft serif for headings gives the app its own voice; Inter keeps everything else easy to read.
const fraunces = Fraunces({
  subsets: ['latin'],
  variable: '--font-fraunces',
  display: 'swap',
});

export const metadata = { title: 'Hydrone Project Tracker' };

export default function RootLayout({ children }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${fraunces.variable}`}
    >
      <body className="min-h-screen bg-background text-foreground antialiased">
        <ThemeProvider>
          {children}
          <ThemedToaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
