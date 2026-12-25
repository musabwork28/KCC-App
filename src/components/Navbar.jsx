import { Link, useLocation } from 'react-router-dom';
import { Trash2, Globe, LogOut } from 'lucide-react';
import { supabase } from '../lib/supabase';

export default function Navbar({ user, profile, lang, setLang, t }) {
  const { pathname } = useLocation();

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  // Language switching: English → Roman Urdu → Urdu → English
  const nextLang =
    lang === 'en' ? 'roman' :
    lang === 'roman' ? 'ur' : 'en';

  const langLabel =
    lang === 'en' ? 'Roman' :
    lang === 'roman' ? 'اردو' : 'EN';

  return (
    <header className="navbar">
      <div className="nav-inner">

        {/* Brand */}
        <Link to="/" className="brand">
          <Trash2 size={22} />
          {t.brand}
        </Link>

        {/* Navigation */}
        <nav className="nav-links">

          <Link
            to="/"
            className={pathname === '/' ? 'active' : ''}
          >
            {t.navMap}
          </Link>

          <Link
            to="/report"
            className={pathname === '/report' ? 'active' : ''}
          >
            {t.navReport}
          </Link>

          <Link
            to="/track"
            className={pathname === '/track' ? 'active' : ''}
          >
            {t.navTrack}
          </Link>

          {profile?.role === 'admin' && (
            <Link
              to="/admin"
              className={pathname === '/admin' ? 'active' : ''}
            >
              {t.navAdmin}
            </Link>
          )}

          {/* Language Button */}
          <button
            className="btn btn-outline btn-sm"
            onClick={() => setLang(nextLang)}
          >
            <Globe size={14} />
            {langLabel}
          </button>

          {/* Login / Logout */}
          {user ? (
            <button
              className="btn btn-outline btn-sm"
              onClick={handleLogout}
            >
              <LogOut size={14} />
              {t.navLogout}
            </button>
          ) : (
            <Link
              to="/login"
              className="btn btn-primary btn-sm"
            >
              {t.navLogin}
            </Link>
          )}

        </nav>
      </div>
    </header>
  );
}
