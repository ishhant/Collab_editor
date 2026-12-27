import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import { PublicNav, PublicFooter } from '../components/PublicChrome';
import { GithubIcon } from '../components/Icons';
import { useToast } from '../components/Toast';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

export const SignIn = () => {
  const navigate = useNavigate();
  const { user, isAuthLoading, loginWithGoogle } = useAuth();
  const { showToast } = useToast();
  const [authError, setAuthError] = useState('');
  const [limits, setLimits] = useState({ baseWorkspaceLimit: 2, freeTotalStorageMb: 10, plusTotalStorageMb: 50 });

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);
  const hasReferral = Boolean(localStorage.getItem('pendingReferralCode'));

  useEffect(() => {
    document.title = 'Sign in · CoSync';
  }, []);

  useEffect(() => {
    if (!isAuthLoading && user) {
      navigate('/', { replace: true });
    }
  }, [user, isAuthLoading, navigate]);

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

  const startGithubLogin = () => {
    if (!GITHUB_CLIENT_ID) {
      showToast('VITE_GITHUB_CLIENT_ID is not configured', 'error');
      return;
    }
    sessionStorage.setItem('github_auth_intent', 'login');
    sessionStorage.setItem('github_return_to', '/');
    const redirectUri = `${window.location.origin}/github/callback`;
    const scope = 'repo user:email';
    const url = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}`;
    window.location.href = url;
  };

  return (
    <div className="lp-shell" style={{ display: 'flex', flexDirection: 'column', minHeight: '100dvh' }}>
      <PublicNav />

      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 20px' }}>
        <div
          className="lp-surface-box"
          style={{
            width: '100%',
            maxWidth: '430px',
            padding: '32px',
            display: 'flex',
            flexDirection: 'column',
            gap: '20px'
          }}
        >
          {hasReferral && (
            <div className="cs-pill" style={{ alignSelf: 'flex-start' }}>
              <span className="lp-status-indicator" style={{ backgroundColor: 'var(--lp-accent)' }} />
              <span>Invited workspace bonus ready</span>
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <h1 style={{ margin: 0, fontFamily: 'var(--lp-font-display)', fontSize: '26px', fontWeight: 600, letterSpacing: '-0.02em', color: 'var(--lp-ink)', lineHeight: 1.15 }}>
              Sign in or create your account
            </h1>
            <p style={{ margin: 0, fontSize: '14.5px', color: 'var(--lp-ink-2)', lineHeight: 1.55 }}>
              New to CoSync? Continuing with Google or GitHub creates your workspace account automatically.
            </p>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {hasGoogleClientId ? (
              <div
                className="cs-focus-wrap"
                style={{
                  width: '100%',
                  borderRadius: '6px',
                  border: '1px solid var(--lp-rule)',
                  overflow: 'hidden',
                  backgroundColor: '#131314',
                  display: 'flex',
                  justifyContent: 'center'
                }}
              >
                <GoogleLogin
                  onSuccess={async (credentialResponse) => {
                    if (credentialResponse.credential) {
                      try {
                        setAuthError('');
                        await loginWithGoogle(credentialResponse.credential);
                        navigate('/', { replace: true });
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Login failed');
                      }
                    }
                  }}
                  onError={() => setAuthError('Google Sign-In failed')}
                  theme="filled_black"
                  size="large"
                  shape="rectangular"
                  text="continue_with"
                  logo_alignment="center"
                  width="364"
                />
              </div>
            ) : (
              <div style={{ fontSize: '12.5px', color: 'var(--warning-text)' }}>
                Missing VITE_GOOGLE_CLIENT_ID
              </div>
            )}

            {GITHUB_CLIENT_ID && (
              <button
                type="button"
                onClick={startGithubLogin}
                className="lp-btn lp-btn--secondary"
                style={{ width: '100%', height: '42px', fontSize: '14px' }}
              >
                <GithubIcon size={16} />
                <span>Continue with GitHub</span>
              </button>
            )}
          </div>

          {authError && (
            <div style={{ color: 'var(--danger-text)', fontSize: '13px' }}>
              {authError}
            </div>
          )}

          <div style={{
            paddingTop: '16px',
            borderTop: '1px solid var(--lp-rule)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '13px',
            color: 'var(--lp-muted)',
            lineHeight: 1.5
          }}>
            <div>
              Free includes {limits.baseWorkspaceLimit} workspaces and {limits.freeTotalStorageMb}&nbsp;MB storage. Plus ({limits.plusTotalStorageMb}&nbsp;MB, unlimited workspaces) is free during early access.
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <Link to="/privacy" className="lp-footer-link" style={{ fontSize: '13px' }}>Privacy Policy</Link>
              <Link to="/terms" className="lp-footer-link" style={{ fontSize: '13px' }}>Terms of Service</Link>
            </div>
          </div>
        </div>
      </main>

      <PublicFooter />
    </div>
  );
};
