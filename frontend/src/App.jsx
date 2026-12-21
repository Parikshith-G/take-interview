import { useState } from "react";
import { Route, Routes, Navigate } from "react-router-dom";

import Interviewer from "./components/interviewer/Interviewer";
import InterviewResults from "./components/Results/InterviewResults";
import Home from "./components/pages/Home";
import StrictWaitingRoom from "./components/StrictSession/StrictWaitingRoom";
import ChangelogModal from "./components/Changelog/ChangelogModal";
import MaintenanceScreen from "./components/Maintenance/MaintenanceScreen";
import GodMaintenanceBar from "./components/Maintenance/GodMaintenanceBar";
import AuthModal from "./components/Auth/AuthModal";
import InterviewerAdminModal from "./components/StrictSession/InterviewerAdminModal";
import AdminDashboard from "./components/Admin/AdminDashboard";
import { AuthProvider } from "./context/AuthContext";
import { MaintenanceProvider, useMaintenance } from "./context/MaintenanceContext";
import "./App.css";

function AppContent() {
  const { maintenance, maintenanceMessage, isAdminOrGod, checkMaintenance, loading } = useMaintenance();
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [showAdminModal, setShowAdminModal] = useState(false);

  // If maintenance is ON and the current user is NOT Admin/God, show the maintenance screen
  if (maintenance && !isAdminOrGod && !loading) {
    return (
      <div className="app-root">
        <MaintenanceScreen
          message={maintenanceMessage}
          onRefresh={checkMaintenance}
          onOpenAuth={() => setShowAuthModal(true)}
        />
        <AuthModal
          isOpen={showAuthModal}
          onClose={() => setShowAuthModal(false)}
          initialTab="login"
        />
      </div>
    );
  }

  return (
    <div className="app-root">
      {/* Floating Maintenance Controller (Visible only when logged in as Admin or God) */}
      {isAdminOrGod && (
        <GodMaintenanceBar onOpenAdminModal={() => setShowAdminModal(true)} />
      )}

      {/* Global Changelog Modal & Floating Badge (Press V) */}
      <ChangelogModal />

      {/* Wrap Routes in a container */}
      <main className="app-content">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/interview" element={<Interviewer />} />
          <Route path="/interview-results" element={<InterviewResults />} />
          <Route path="/strict/:sessionId" element={<StrictWaitingRoom />} />
          <Route path="/strict" element={<StrictWaitingRoom />} />
          <Route path="/admin" element={<AdminDashboard onOpenStrictModal={() => setShowAdminModal(true)} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {/* God / Admin Portal Modal triggered from GodMaintenanceBar */}
      {showAdminModal && (
        <InterviewerAdminModal
          isOpen={showAdminModal}
          onClose={() => setShowAdminModal(false)}
        />
      )}
    </div>
  );
}

function App() {
  return (
    <AuthProvider>
      <MaintenanceProvider>
        <AppContent />
      </MaintenanceProvider>
    </AuthProvider>
  );
}

export default App;
