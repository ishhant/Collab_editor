import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { Navbar } from '../components/Navbar';
import { GitBranchIcon, ClockIcon, ArrowRightIcon } from '../components/Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;
const GITHUB_CLIENT_ID = import.meta.env.VITE_GITHUB_CLIENT_ID || '';

interface InvitePreview {
  roomId: string;
  shareCode: string;
  name: string;
  mode: 'workspace' | 'interview';
  ownerName: string;
  shareVisibility: 'signed-in' | 'invited';
  allowGuestJoin: boolean;
  requireLobby: boolean;
  interviewStatus?: 'waiting' | 'live' | 'paused' | 'ended';
  durationMinutes?: number;
}

export const Join = () => {
  const { code } = useParams<{ code: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, loginAsGuest, logout } = useAuth();
  const { resolvedTheme } = useTheme();
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [isJoiningGuest, setIsJoiningGuest] = useState(false);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  useEffect(() => {
    document.title = preview?.mode === 'interview'
      ? `Join interview · ${preview.name} · CoSync`
      : 'Join workspace · CoSync';
  }, [preview]);

  useEffect(() => {
    if (!code) return;
    let active = true;
    fetch(`${API_URL}/api/join/${encodeURIComponent(code)}/preview`)
      .then(async (res) => {
        if (!res.ok) return;
        const data = (await res.json()) as InvitePreview;
        if (active) setPreview(data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [code]);

  useEffect(() => {
    if (isAuthLoading || !user || !token || !code) return;
    if (user.isGuest && preview && user.guestRoomId && user.guestRoomId !== preview.roomId) {
      logout();
      return;
    }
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
  }, [code, user, token, isAuthLoading, navigate, preview, logout]);

  const startGithubLogin = () => {
    if (!GITHUB_CLIENT_ID) return;
    sessionStorage.setItem('github_auth_intent', 'login');
    sessionStorage.setItem('github_return_to', window.location.pathname);
    const redirectUri = `${window.location.origin}/github/callback`;
    window.location.href = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(GITHUB_CLIENT_ID)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent('repo user:email')}`;
  };

  const handleGuestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code || isJoiningGuest) return;
    const cleanName = guestName.trim();
    if (cleanName.length < 2) {
      setAuthError('Enter your name (at least 2 characters).');
      return;
    }
    setIsJoiningGuest(true);
    setAuthError('');
    try {
      const res = await fetch(`${API_URL}/api/auth/guest-interview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code,
          name: cleanName,
          email: guestEmail.trim()
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Unable to join interview as guest');
      }
      loginAsGuest(data.user, data.token);
      navigate(`/workspace/${data.roomId}`, { replace: true });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Guest join failed');
    } finally {
      setIsJoiningGuest(false);
    }
  };

  const isInterviewInvite = preview?.mode === 'interview';

  if (!isAuthLoading && (!user || !token)) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh', width: '100vw', backgroundColor: 'var(--bg)', color: 'var(--text)' }}>
        <Navbar />
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '24px' }}>
          <div className="cs-modal" style={{ width: '100%', maxWidth: '410px', padding: '28px', display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {isInterviewInvite && (
                <span className="cs-pill" style={{ alignSelf: 'center' }}>
                  Interview Session
                  {preview?.durationMinutes && preview.durationMinutes > 0 ? (
                    <>
                      <span>·</span>
                      <ClockIcon size={12} />
                      <span>{preview.durationMinutes} min</span>
                    </>
                  ) : null}
                </span>
              )}
              <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 600 }}>
                {isInterviewInvite ? preview?.name || 'Join Interview' : 'Sign in to join workspace'}
              </h2>
              <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                {isInterviewInvite
                  ? `Hosted by ${preview?.ownerName || 'Interviewer'}${preview?.requireLobby ? ' · Waiting room enabled' : ''}`
                  : 'Sign in with Google or GitHub to verify your invite and open the workspace.'}
              </p>
            </div>

            {isInterviewInvite && preview?.allowGuestJoin && (
              <form onSubmit={handleGuestSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingBottom: '12px', borderBottom: '1px solid var(--border)' }}>
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--text)' }}>
                  Quick join as candidate (no account needed)
                </div>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Your full name (e.g. Priya Verma)"
                  className="cs-input"
                  maxLength={50}
                  required
                />
                {preview.shareVisibility === 'invited' && (
                  <input
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder="Invited email address"
                    className="cs-input"
                    required
                  />
                )}
                <button
                  type="submit"
                  disabled={isJoiningGuest}
                  className="cs-btn-primary"
                  style={{ height: '38px', fontSize: '13.5px', width: '100%' }}
                >
                  <span>{isJoiningGuest ? 'Entering...' : 'Join as Candidate'}</span>
                  <ArrowRightIcon size={15} />
                </button>
              </form>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {isInterviewInvite && preview?.allowGuestJoin && (
                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', textAlign: 'center' }}>
                  Or sign in with your account
                </div>
              )}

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
                    width="340"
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
            </div>

            {authError && (
              <div style={{ color: 'var(--danger-text)', fontSize: '12.5px', textAlign: 'center' }}>{authError}</div>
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
            <span>{isInterviewInvite ? 'Entering interview room...' : 'Opening invited workspace...'}</span>
          </div>
        )}
      </div>
    </div>
  );
};
