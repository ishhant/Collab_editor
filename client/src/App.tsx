import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import { ToastProvider } from './components/Toast';
import { Home } from './pages/Home';
import { SignIn } from './pages/SignIn';
import { LegalPage } from './pages/LegalPage';
import { Room } from './pages/Room';
import { InterviewReview } from './pages/InterviewReview';
import { Join } from './pages/Join';
import { GithubCallback } from './pages/GithubCallback';
import { Admin } from './pages/Admin';
import { TempPreview } from './pages/TempPreview';

const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || 'missing-client-id';

function App() {
  return (
    <GoogleOAuthProvider clientId={GOOGLE_CLIENT_ID}>
      <ThemeProvider>
        <AuthProvider>
          <ToastProvider>
            <BrowserRouter>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/privacy" element={<LegalPage kind="privacy" />} />
                <Route path="/terms" element={<LegalPage kind="terms" />} />
                <Route path="/workspace/:roomId" element={<Room />} />
                <Route path="/room/:roomId" element={<Room />} />
                <Route path="/interviews/:roomId/review" element={<InterviewReview />} />
                <Route path="/join/:code" element={<Join />} />
                <Route path="/github/callback" element={<GithubCallback />} />
                <Route path="/admin" element={<Admin />} />
                <Route path="/admin/:section" element={<Admin />} />
                <Route path="/temp" element={<TempPreview />} />
              </Routes>
            </BrowserRouter>
          </ToastProvider>
        </AuthProvider>
      </ThemeProvider>
    </GoogleOAuthProvider>
  );
}

export default App;
