import { useEffect, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { supabase } from './lib/supabase';
import { translations } from './lib/i18n';
import Navbar from './components/Navbar';
import ProtectedRoute from './components/ProtectedRoute';
import Home from './pages/Home';
import ReportForm from './pages/ReportForm';
import TrackReport from './pages/TrackReport';
import Login from './pages/Login';
import AdminDashboard from './pages/AdminDashboard';

export default function App() {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [authReady, setAuthReady] = useState(false);
  const [lang, setLang] = useState('en');
  const t = translations[lang];

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
      setAuthReady(true);
    });
    return () => subscription.unsubscribe();
  }, []);

  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .single()
      .then(({ data }) => setProfile(data ?? { id: userId }));
  }, [userId]);

  const currentProfile = profile && profile.id === userId ? profile : null;
  const loading = !authReady || (!!userId && !currentProfile);

  return (
    <BrowserRouter>
      <div dir={lang === 'ur' ? 'rtl' : 'ltr'}>
        <Navbar user={user} profile={currentProfile} lang={lang} setLang={setLang} t={t} />
        <Routes>
          <Route path="/" element={<Home t={t} />} />
          <Route path="/report" element={<ReportForm user={user} />} />
          <Route path="/track" element={<TrackReport user={user} />} />
          <Route path="/login" element={<Login />} />
          <Route
            path="/admin"
            element={
              <ProtectedRoute user={user} profile={currentProfile} loading={loading} adminOnly>
                <AdminDashboard user={user} />
              </ProtectedRoute>
            }
          />
        </Routes>
      </div>
    </BrowserRouter>
  );
}