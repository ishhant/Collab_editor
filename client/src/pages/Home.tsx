import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { v4 as uuidv4 } from 'uuid';
import { GoogleLogin } from '@react-oauth/google';
import { useAuth } from '../context/AuthContext';

export const Home = () => {
  const navigate = useNavigate();
  const { user, isAuthLoading, loginWithGoogle, logout } = useAuth();
  const [authError, setAuthError] = useState('');

  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  const createRoom = () => {
    if (!user) return;
    const roomId = uuidv4();
    navigate(`/room/${roomId}`);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#1e1e1e', color: 'white', padding: '20px' }}>
      <h1 style={{ fontSize: '3rem', marginBottom: '0.5rem', color: '#61afef' }}>CoSync</h1>
      <p style={{ fontSize: '1.1rem', marginBottom: '2rem', color: '#abb2bf' }}>Real-time collaborative code editor</p>

      <div style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        backgroundColor: '#282c34',
        padding: '28px',
        borderRadius: '12px',
        border: '1px solid #3e4451',
        width: '100%',
        maxWidth: '340px',
        gap: '16px'
      }}>
        {isAuthLoading ? (
          <div style={{ color: '#abb2bf', fontSize: '14px' }}>Checking session...</div>
        ) : user ? (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', padding: '10px', backgroundColor: '#1e2227', borderRadius: '8px' }}>
              {user.picture ? (
                <img
                  src={user.picture}
                  alt={user.name}
                  referrerPolicy="no-referrer"
                  style={{ width: '40px', height: '40px', borderRadius: '50%', objectFit: 'cover' }}
                />
              ) : (
                <div style={{
                  width: '40px',
                  height: '40px',
                  borderRadius: '50%',
                  backgroundColor: '#61afef',
                  color: '#1e2227',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  textTransform: 'uppercase'
                }}>
                  {user.name.substring(0, 2)}
                </div>
              )}
              <div style={{ flex: 1, overflow: 'hidden' }}>
                <div style={{ fontWeight: 600, fontSize: '14px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.name}
                </div>
                <div style={{ fontSize: '12px', color: '#abb2bf', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {user.email}
                </div>
              </div>
              <button
                onClick={logout}
                style={{
                  backgroundColor: 'transparent',
                  color: '#e06c75',
                  border: '1px solid #e06c75',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '12px',
                  cursor: 'pointer'
                }}
              >
                Logout
              </button>
            </div>

            <button
              onClick={createRoom}
              style={{ width: '100%', padding: '12px 24px', fontSize: '1rem', backgroundColor: '#98c379', color: '#1e1e1e', border: 'none', borderRadius: '8px', cursor: 'pointer', fontWeight: 'bold' }}
            >
              Create New Workspace
            </button>
          </>
        ) : (
          <>
            <p style={{ margin: 0, fontSize: '14px', color: '#abb2bf', textAlign: 'center' }}>
              Sign in with Google to create or join a workspace
            </p>

            {hasGoogleClientId ? (
              <div style={{ display: 'flex', justifyContent: 'center', width: '100%' }}>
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
                  theme="filled_black"
                  shape="pill"
                  text="continue_with"
                />
              </div>
            ) : (
              <div style={{ fontSize: '12px', color: '#d19a66', textAlign: 'center' }}>
                Add VITE_GOOGLE_CLIENT_ID in client/.env to enable Google Login
              </div>
            )}

            {authError && (
              <div style={{ color: '#e06c75', fontSize: '13px', textAlign: 'center' }}>
                {authError}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
