import { Navigate } from 'react-router-dom';

export default function ProtectedRoute({ user, profile, loading = false, adminOnly = false, children }) {
  if (loading) return <div className="container">Loading...</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (adminOnly && profile?.role !== 'admin') return <Navigate to="/" replace />;
  return children;
}