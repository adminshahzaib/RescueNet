// App.jsx: decides WHICH screen to show.
//   not signed in            -> Login
//   signed in                -> the screen for the user's role (inside the shared Layout)
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './AuthContext.jsx';
import { LiveProvider } from './LiveContext.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dispatcher from './pages/Dispatcher.jsx';
import Paramedic from './pages/Paramedic.jsx';
import Hospital from './pages/Hospital.jsx';
import Admin from './pages/Admin.jsx';

// Which URL belongs to which role.
const HOME = {
  EMERGENCY_DISPATCHER: '/dispatch',
  AMBULANCE_PARAMEDIC: '/mission',
  HOSPITAL_STAFF: '/hospital',
  SYSTEM_ADMIN: '/admin',
};

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <div className="p-6 text-ink2">Restoring session…</div>;
  if (!user) return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  );

  const home = HOME[user.role];
  return (
    <LiveProvider>
      <Layout>
        <Routes>
          <Route path="/dispatch" element={user.role === 'EMERGENCY_DISPATCHER' ? <Dispatcher /> : <Navigate to={home} replace />} />
          <Route path="/mission" element={user.role === 'AMBULANCE_PARAMEDIC' ? <Paramedic /> : <Navigate to={home} replace />} />
          <Route path="/hospital" element={user.role === 'HOSPITAL_STAFF' ? <Hospital /> : <Navigate to={home} replace />} />
          <Route path="/admin" element={user.role === 'SYSTEM_ADMIN' ? <Admin /> : <Navigate to={home} replace />} />
          <Route path="*" element={<Navigate to={home} replace />} />
        </Routes>
      </Layout>
    </LiveProvider>
  );
}
