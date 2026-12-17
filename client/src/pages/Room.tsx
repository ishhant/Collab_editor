import { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { GoogleLogin } from '@react-oauth/google';
import { Navbar } from '../components/Navbar';
import { Sidebar } from '../components/Sidebar';
import type { FileItem } from '../components/Sidebar';
import { Editor } from '../components/Editor';
import { useAuth } from '../context/AuthContext';

export interface ActiveUser {
  id: string;
  name: string;
  color: string;
  picture?: string;
}

export const Room = () => {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const { user, token, isAuthLoading, loginWithGoogle, logout } = useAuth();

  const [files, setFiles] = useState<FileItem[]>([]);
  const [activeFileId, setActiveFileId] = useState<string>('1');
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string>('');

  const [activeUsers, setActiveUsers] = useState<ActiveUser[]>([]);

  const socketRef = useRef<WebSocket | null>(null);
  const hasGoogleClientId = Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID);

  useEffect(() => {
    if (isAuthLoading) return;
    if (!user || !token) {
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:3003';
    const WS_URL = import.meta.env.VITE_WS_URL || 'ws://localhost:3003';

    const cleanApiUrl = API_URL.endsWith('/') ? API_URL.slice(0, -1) : API_URL;

    const fetchRoomData = async () => {
      try {
        const response = await fetch(`${cleanApiUrl}/api/room/${roomId}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });
        if (response.status === 401) {
          logout();
          return;
        }
        if (!response.ok) throw new Error('Network response was not ok');
        const data = await response.json();
        setFiles(data.files);
      } catch (error) {
        console.error("Failed to fetch room data:", error);
      } finally {
        setIsLoading(false);
      }
    };

    fetchRoomData();

    console.log(`Attempting to connect to WebSocket on ${WS_URL}...`);
    const ws = new WebSocket(WS_URL);
    socketRef.current = ws;

    ws.onopen = () => {
      console.log("WebSocket Connected! Joining room:", roomId);
      ws.send(JSON.stringify({
        type: 'join',
        roomId,
        userName: user.name,
        userPicture: user.picture || ''
      }));
    };

    ws.onerror = (error) => {
      console.error("WebSocket Error:", error);
    };

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);
      console.log("Received from server:", data);

      if (data.type === 'code_change') {
        setFiles(prev => prev.map(file => {
          if (file.id === data.fileId) {
            return { ...file, content: data.content };
          }
          return file;
        }));
      } else if (data.type === 'room_users') {
        setActiveUsers(data.users);
      }
    };

    return () => {
      console.log("Disconnecting WebSocket...");
      ws.close();
    };
  }, [roomId, user, token, isAuthLoading]);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  if (isAuthLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#1e1e1e', color: 'white' }}>
        <h2>Loading Workspace...</h2>
      </div>
    );
  }

  if (!user || !token) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#1e1e1e', color: 'white', padding: '20px' }}>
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
          <h2 style={{ margin: 0, color: '#61afef' }}>Sign in Required</h2>
          <p style={{ margin: 0, fontSize: '14px', color: '#abb2bf', textAlign: 'center' }}>
            Please sign in with Google to access this workspace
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
        </div>
      </div>
    );
  }

  if (isLoading || files.length === 0) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', backgroundColor: '#1e1e1e', color: 'white' }}>
        <h2>Loading Workspace...</h2>
      </div>
    );
  }

  const activeFile = files.find(f => f.id === activeFileId) || files[0];

  const handleCodeChange = (newContent: string) => {
    setFiles(prev => prev.map(file => {
      if (file.id === activeFileId) {
        return { ...file, content: newContent };
      }
      return file;
    }));

    if (socketRef.current && socketRef.current.readyState === WebSocket.OPEN) {
      socketRef.current.send(JSON.stringify({
        type: 'code_change',
        roomId,
        fileId: activeFileId,
        content: newContent
      }));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', width: '100vw', backgroundColor: '#1e1e1e', color: 'white', overflow: 'hidden' }}>
      <Navbar
        roomName={`${roomId} / ${activeFile.name}`}
        activeUsers={activeUsers}
        isLoggedIn={true}
        onLogout={handleLogout}
      />

      <div style={{ flex: 1, display: 'flex', overflow: 'hidden' }}>
        <Sidebar
          files={files}
          activeFileId={activeFileId}
          onSelectFile={setActiveFileId}
          isOpen={isSidebarOpen}
          onToggle={() => setIsSidebarOpen(prev => !prev)}
        />

        <main style={{ flex: 1, display: 'flex', flexDirection: 'column', padding: '16px', overflow: 'hidden' }}>
          <Editor
            language={activeFile.language}
            code={activeFile.content}
            onCodeChange={handleCodeChange}
          />
        </main>
      </div>
    </div>
  );
};
