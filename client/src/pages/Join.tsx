import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Navbar } from '../components/Navbar';
import { GitBranchIcon } from '../components/Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

export const Join = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle } = useAuth();
  const { resolvedTheme } = useTheme();
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  useEffect(() => {
    document.title = 'Join workspace · CoSync';
  }, []);

  useEffect(() => {
    if (isAuthLoading || !user || !token || !code) return;
    let active = true;

    fetch(`${API_URL}/api/join/${encodeURIComponent(code)}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || 'Workspace not found or invite link revoked.');
        }
        if (active && data.roomId) {
          navigate(`/workspace/${data.roomId}`, { replace: true });
        }
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to open invite link.');
        }
      });

    return () => {
      active = false;
    };
  }, [code, user, token, isAuthLoading, navigate]);

  const startGithubLogin = () => {
    if (!GITHUB_CLIENT_ID) return;
    sessionStorage.setItem('github_auth_intent', 'login');
    sessionStorage.setItem('github_return_to', window.location.pathname);
    const redirectUri = `${window.location.origin}/github/callback`;
    window.location.href = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent('repo user:email')}`;
  };

  if (!isAuthLoading && (!user || !token)) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '380px', padding: '32px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', textAlign: 'center' }}>
            <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>Sign in to join workspace</h2>
            <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
              Sign in with Google or GitHub to verify your invite and open the workspace.
            </p>

            {hasGoogleClientId && (
              <div
                className="cs-focus-wrap"
                style={{
                  width: '100%',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  overflow: 'hidden',
                  backgroundColor: resolvedTheme === 'dark' ? '#131314' : '#FFFFFF',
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
                      } catch (err) {
                        setAuthError(err instanceof Error ? err.message : 'Login failed');
                      }
                    }
                  }}
                  onError={() => setAuthError('Google Sign-In failed')}
                  theme={resolvedTheme === 'dark' ? 'filled_black' : 'outline'}
                  size="large"
                  shape="rectangular"
                  text="continue_with"
                  logo_alignment="center"
                  width="316"
                />
              </div>
            )}

            {GITHUB_CLIENT_ID && (
              <button
                type="button"
                onClick={startGithubLogin}
                className="cs-btn-secondary"
                style={{ width: '100%', height: '40px', fontSize: '13.5px' }}
              >
                <GitBranchIcon size={15} />
                <span>Continue with GitHub</span>
              </button>
            )}

            {authError && (
              <div style={{ color: 'var(--danger-text)', fontSize: '12.5px' }}>{authError}</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
      <Navbar user={user} />
      <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
        {error ? (
          <div className="cs-modal" style={{ width: '100%', maxWidth: '420px', padding: '28px', display: 'flex', flexDirection: 'column', gap: '14px', textAlign: 'center', alignItems: 'center' }}>
            <div style={{ fontSize: '16px', fontWeight: 600 }}>Unable to open invite</div>
            <div style={{ fontSize: '13.5px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{error}</div>
            <button onClick={() => navigate('/')} className="cs-btn-primary" style={{ height: '36px', padding: '0 16px', fontSize: '13px' }}>
              Back to Workspaces
            </button>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', color: 'var(--text-secondary)' }}>
            <span className="cs-spinner" />
            <span>Opening invited workspace...</span>
          </div>
        )}
      </div>
    </div>
  );
};
