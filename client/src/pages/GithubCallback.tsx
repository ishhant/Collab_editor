import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from '../components/Icons';

const rawApiUrl = import.meta.env.VITE_API_URL || 'http://localhost:3003';
const API_URL = rawApiUrl.endsWith('/') ? rawApiUrl.slice(0, -1) : rawApiUrl;

export const GithubCallback = () => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { token, isAuthLoading, loginWithGithub } = useAuth();
  const [error, setError] = useState('');
  const calledRef = useRef(false);

  useEffect(() => {
    document.title = 'Connecting GitHub · CoSync';
  }, []);

  useEffect(() => {
    if (isAuthLoading) return;

    const code = searchParams.get('code');
    if (!code) {
      setError('Missing GitHub authorization code.');
      return;
    }

    const intent = sessionStorage.getItem('github_auth_intent') || '';

    if (intent === 'login' && !token) {
      if (calledRef.current) return;
      calledRef.current = true;
      sessionStorage.removeItem('github_auth_intent');
      loginWithGithub(code)
        .then(() => {
          const returnTo = sessionStorage.getItem('github_return_to') || '/';
          sessionStorage.removeItem('github_return_to');
          navigate(returnTo, { replace: true });
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'GitHub sign-in failed');
        });
      return;
    }

    if (!token) {
      setError('Please sign in first, then connect GitHub.');
      return;
    }

    if (calledRef.current) return;
    calledRef.current = true;
    sessionStorage.removeItem('github_auth_intent');

    fetch(`${API_URL}/api/github/connect`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ code })
    })
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to connect GitHub');
        }
        const returnTo = sessionStorage.getItem('github_return_to') || '/';
        sessionStorage.removeItem('github_return_to');
        navigate(returnTo, { replace: true });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Failed to connect GitHub');
      });
  }, [searchParams, token, isAuthLoading, navigate, loginWithGithub]);

  return (
    <div style={{
      height: '100vh',
      width: '100vw',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'var(--bg)',
      color: 'var(--text)',
      gap: '14px',
      padding: '20px',
      textAlign: 'center'
    }}>
      <BrandMark size={28} />
      {error ? (
        <>
          <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--danger-text)' }}>GitHub Connection Failed</div>
          <div style={{ fontSize: '13px', color: 'var(--text-secondary)', maxWidth: '360px' }}>{error}</div>
          <button
            onClick={() => navigate('/', { replace: true })}
            className="cs-btn-primary"
            style={{ height: '38px', padding: '0 16px', fontSize: '13px' }}
          >
            Back to Workspaces
          </button>
        </>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13px', color: 'var(--text-secondary)' }}>
          <span className="cs-spinner" />
          <span>Completing GitHub authentication...</span>
        </div>
      )}
    </div>
  );
};
