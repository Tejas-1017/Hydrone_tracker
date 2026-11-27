import { useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { api } from './api/client.js';
import { AuthContext } from './context/auth.js';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Home from './pages/Home.jsx';
import Admin from './pages/Admin.jsx';
import Project from './pages/Project.jsx';
import Meeting from './pages/Meeting.jsx';

export default function App() {
  // undefined = still checking, null = signed out
  const [user, setUser] = useState(undefined);

  useEffect(() => {
    api('/auth/me')
      .then((data) => setUser(data.user))
      .catch(() => setUser(null));
  }, []);

  if (user === undefined) return <p className="p-8">Loading…</p>;

  return (
    <AuthContext.Provider value={{ user, setUser }}>
      <Routes>
        <Route path="/login" element={user ? <Navigate to="/" replace /> : <Login />} />
        {/* Protected: the server enforces access; this only redirects. */}
        <Route element={user ? <Layout /> : <Navigate to="/login" replace />}>
          <Route path="/" element={<Home />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/projects/:projectId" element={<Project />} />
          <Route path="/projects/:projectId/meetings/:meetingId" element={<Meeting />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthContext.Provider>
  );
}
