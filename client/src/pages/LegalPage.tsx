import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PublicNav, PublicFooter } from '../components/PublicChrome';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

interface LegalPageProps {
  kind: 'privacy' | 'terms';
}

export const LegalPage = ({ kind }: LegalPageProps) => {
  const [limits, setLimits] = useState({
    baseWorkspaceLimit: 2,
    freeTotalStorageMb: 10,
    plusTotalStorageMb: 50
  });

  useEffect(() => {
    document.title = kind === 'privacy' ? 'Privacy Policy · CoSync' : 'Terms of Service · CoSync';
    window.scrollTo(0, 0);
  }, [kind]);

  useEffect(() => {
    fetch(`${API_URL}/api/system/status`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.limits) {
          setLimits({
            baseWorkspaceLimit: typeof data.limits.baseWorkspaceLimit === 'number' ? data.limits.baseWorkspaceLimit : 2,
            freeTotalStorageMb: typeof data.limits.freeTotalStorageMb === 'number' ? data.limits.freeTotalStorageMb : 10,
            plusTotalStorageMb: typeof data.limits.plusTotalStorageMb === 'number' ? data.limits.plusTotalStorageMb : 50
          });
        }
      })
      .catch(() => {
      });
  }, []);

  return (
    <div className="lp-shell" style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
      <PublicNav />

      <main className="lp-subpage-main" style={{ flex: 1 }}>
        <div className="lp-container">
          <div className="lp-prose">
            <h1 className="lp-h1" style={{ maxWidth: 'none', marginBottom: '12px' }}>
              {kind === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
            </h1>
            <p style={{ fontSize: '14px', color: 'var(--lp-muted)' }}>
              Effective date: December 27, 2026
            </p>

            {kind === 'privacy' ? (
              <>
                <h2>Information we store</h2>
                <p>
                  CoSync stores your profile identity (name, email address, and avatar) provided by Google Sign-In or GitHub OAuth, along with your workspace files and optional GitHub OAuth credentials.
                </p>
                <h2>How your information is used</h2>
                <p>
                  This data is stored strictly to authenticate your account, sync live collaborative editing sessions, and support repository actions you trigger. We do not sell user data or code.
                </p>
                <h2>Contact</h2>
                <p>
                  For privacy questions or account requests, reach out to{' '}
                  <a href="mailto:ishantsharma.sharma123@gmail.com" className="lp-footer-link">
                    ishantsharma.sharma123@gmail.com
                  </a>.
                </p>
              </>
            ) : (
              <>
                <h2>Plans and storage limits</h2>
                <p>
                  Free plan accounts include {limits.baseWorkspaceLimit} workspaces (expandable via friend invites) and up to {limits.freeTotalStorageMb}&nbsp;MB total cloud storage. Plus includes unlimited workspaces and {limits.plusTotalStorageMb}&nbsp;MB total cloud storage, and is currently free during early access.
                </p>
                <h2>Ownership of your code</h2>
                <p>
                  You retain full ownership of all code you create, import from ZIP archives or local folders, or push to GitHub through CoSync.
                </p>
                <h2>Contact</h2>
                <p>
                  For questions about these terms, reach out to{' '}
                  <a href="mailto:ishantsharma.sharma123@gmail.com" className="lp-footer-link">
                    ishantsharma.sharma123@gmail.com
                  </a>.
                </p>
              </>
            )}

            <div style={{ marginTop: '32px', paddingTop: '20px', borderTop: '1px solid var(--lp-rule)', display: 'flex', gap: '16px', fontSize: '14.5px' }}>
              <Link to="/" className="lp-footer-link">Back to home</Link>
              <Link to={kind === 'privacy' ? '/terms' : '/privacy'} className="lp-footer-link">
                {kind === 'privacy' ? 'Read Terms of Service' : 'Read Privacy Policy'}
              </Link>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
};
