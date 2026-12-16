import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { Toaster } from 'sonner';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  weight: ['400', '500', '600'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'CrossCheck — Deposition Contradiction Review',
  description:
    'Deterministic legal deposition contradiction review separating direct contradictions, inferential conflicts, and suppressed false positives.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`dark ${inter.variable} ${jetbrainsMono.variable}`}
    >
      <body className="min-h-screen bg-[#09090B] text-[#F4F4F5] font-sans antialiased selection:bg-[#3B82F6]/25 selection:text-[#F4F4F5]">
        {children}
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            style: {
              background: '#141418',
              border: '1px solid #26262E',
              color: '#F4F4F5',
              fontSize: '13px',
            },
          }}
        />
      </body>
    </html>
  );
}
