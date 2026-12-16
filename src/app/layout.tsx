import type { Metadata } from 'next';
import { Source_Sans_3, Source_Serif_4 } from 'next/font/google';
import { Toaster } from 'sonner';
import './globals.css';

const uiFont = Source_Sans_3({
  subsets: ['latin'],
  variable: '--font-ui',
  display: 'swap',
});

const textFont = Source_Serif_4({
  subsets: ['latin'],
  variable: '--font-text',
  style: ['normal', 'italic'],
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'CrossCheck: compare two depositions',
  description:
    'Compare a witness’s earlier and later depositions and see where the testimony changed, with page and line citations.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${uiFont.variable} ${textFont.variable}`}>
      <body className="min-h-screen bg-ground font-sans text-ink antialiased">
        {children}
        <Toaster
          theme="dark"
          position="bottom-center"
          toastOptions={{
            style: {
              background: '#17140f',
              color: '#ede6da',
              border: '1px solid #3b352e',
              boxShadow: 'none',
              fontSize: '15px',
              fontFamily: 'var(--font-ui), system-ui, sans-serif',
            },
            actionButtonStyle: {
              background: 'transparent',
              color: '#ede6da',
              border: '1px solid #3b352e',
              fontSize: '14px',
              fontWeight: 600,
            },
          }}
        />
      </body>
    </html>
  );
}
