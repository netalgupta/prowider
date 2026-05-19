import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Prowider — Lead Distribution System',
  description: 'Mini lead generation and distribution platform',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>
        <header className="site-header">
          <div className="header-inner">
            <a href="/" className="logo">
              <span className="logo-mark">P</span>
              <span className="logo-text">rowider</span>
            </a>
            <nav className="site-nav">
              <a href="/request-service" className="nav-link">Request Service</a>
              <a href="/dashboard" className="nav-link">Provider Dashboard</a>
              <a href="/test-tools" className="nav-link nav-link--test">Test Tools</a>
            </nav>
          </div>
        </header>
        <main className="site-main">{children}</main>
      </body>
    </html>
  );
}
