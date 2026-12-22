import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './components/Toast';
import { Home } from './pages/Home';
import { Room } from './pages/Room';
import { GithubCallback } from './pages/GithubCallback';
import { Admin } from './pages/Admin';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || 'missing-client-id';

function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/workspace/:roomId" element={<Room />} />
              <Route path="/room/:roomId" element={<Room />} />
              <Route path="/github/callback" element={<GithubCallback />} />
              <Route path="/admin" element={<Admin />} />
              <Route path="/admin/:section" element={<Admin />} />
            </Routes>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </GoogleOAuthProvider>
  );
}

export default App;
