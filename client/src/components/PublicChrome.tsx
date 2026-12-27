import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { BrandMark, CloseIcon } from './Icons';

const NAV_ITEMS = [
  { label: 'Features', href: '/#features' },
  { label: 'How it works', href: '/#how-it-works' },
  { label: 'Pricing', href: '/#pricing' },
  { label: 'FAQ', href: '/#faq' }
];

export const PublicNav = () => {
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const location = useLocation();
  const routeKey = `${location.pathname}${location.hash}`;
  const menuOpen = openForPath === routeKey;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenForPath(null);
    };
    const onResize = () => {
      if (window.innerWidth > 960) setOpenForPath(null);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  const handleAnchorClick = (e: React.MouseEvent<HTMLAnchorElement>, href: string) => {
    setOpenForPath(null);
    if (location.pathname === '/' && href.startsWith('/#')) {
      e.preventDefault();
      const targetId = href.slice(2);
      const el = document.getElementById(targetId);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth' });
      }
    }
  };

  return (
    <header className="lp-header">
      <div className="lp-container lp-nav-inner">
        <Link to="/" className="lp-brand" aria-label="CoSync home">
          <BrandMark size={26} />
          <span>CoSync</span>
        </Link>

        <nav className="lp-nav-links" aria-label="Primary">
          {NAV_ITEMS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              onClick={(e) => handleAnchorClick(e, item.href)}
              className="lp-nav-link"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="lp-nav-actions">
          <Link to="/signin" className="lp-btn lp-btn--secondary lp-btn--sm">
            Sign in
          </Link>
        </div>

        <button
          type="button"
          className="lp-burger"
          aria-expanded={menuOpen}
          aria-controls="lp-mobile-menu"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setOpenForPath((prev) => (prev === routeKey ? null : routeKey))}
        >
          {menuOpen ? (
            <CloseIcon size={18} />
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round">
              <line x1="4" y1="7" x2="20" y2="7" />
              <line x1="4" y1="12" x2="20" y2="12" />
              <line x1="4" y1="17" x2="20" y2="17" />
            </svg>
          )}
        </button>
      </div>

      <div id="lp-mobile-menu" className="lp-mobile-drawer" data-open={menuOpen ? 'true' : 'false'}>
        {NAV_ITEMS.map((item) => (
          <a
            key={item.href}
            href={item.href}
            onClick={(e) => handleAnchorClick(e, item.href)}
            className="lp-nav-link"
            style={{ height: '42px', padding: '0 8px' }}
          >
            {item.label}
          </a>
        ))}
        <div style={{ paddingTop: 'var(--space-2xs)' }}>
          <Link to="/signin" onClick={() => setOpenForPath(null)} className="lp-btn lp-btn--secondary" style={{ width: '100%' }}>
            Sign in
          </Link>
        </div>
      </div>
    </header>
  );
};

export const PublicFooter = () => {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer-grid">
        <div className="lp-footer-col">
          <Link to="/" className="lp-brand" aria-label="CoSync home">
            <BrandMark size={24} />
            <span>CoSync</span>
          </Link>
          <p style={{ margin: '4px 0 0', fontSize: '14px', color: 'var(--lp-muted)', maxWidth: '34ch', lineHeight: 1.55 }}>
            Shared cloud code workspaces with live cursor sync, push-to-talk voice chat, and two-way GitHub integration.
          </p>
        </div>

        <div className="lp-footer-col">
          <div className="lp-footer-heading">Product</div>
          <a href="/#features" className="lp-footer-link">Features</a>
          <a href="/#how-it-works" className="lp-footer-link">How it works</a>
          <a href="/#pricing" className="lp-footer-link">Pricing</a>
          <a href="/#faq" className="lp-footer-link">FAQ</a>
        </div>

        <div className="lp-footer-col">
          <div className="lp-footer-heading">Account</div>
          <Link to="/signin" className="lp-footer-link">Sign in</Link>
          <Link to="/signin" className="lp-footer-link">Create workspace</Link>
        </div>

        <div className="lp-footer-col">
          <div className="lp-footer-heading">Legal and contact</div>
          <Link to="/privacy" className="lp-footer-link">Privacy Policy</Link>
          <Link to="/terms" className="lp-footer-link">Terms of Service</Link>
          <a href="mailto:ishantsharma.sharma123@gmail.com" className="lp-footer-link">
            ishantsharma.sharma123@gmail.com
          </a>
        </div>
      </div>
    </footer>
  );
};
