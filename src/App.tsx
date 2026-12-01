import { useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { RoleGuard } from './components/RoleGuard';
import { AuditReportViewer } from './components/AuditReportModal';
import { LandingPage } from './pages/LandingPage';
import { PendingApprovalPage } from './pages/PendingApprovalPage';
import { StudentPortal } from './pages/StudentPortal';
import { TeacherPortal } from './pages/TeacherPortal';
import { AdminDashboard } from './pages/AdminDashboard';
import { VerifyCertificatePage } from './pages/VerifyCertificatePage';
import { PlacementTestPage } from './pages/PlacementTestPage';
import { BookTrialPage } from './pages/BookTrialPage';
import { PublicEnrollPage } from './pages/PublicEnrollPage';
import { GuidePage } from './pages/GuidePage';

const StarterSeedProgressBanner: React.FC = () => {
  const { starterSeedProgress, dismissStarterSeedProgress, effectiveProfile } = useAuth();
  const location = useLocation();

  // Never show on the public landing page or when logged out
  if (
    location.pathname === '/' ||
    !effectiveProfile ||
    !starterSeedProgress ||
    starterSeedProgress.phase === 'checking'
  ) {
    return null;
  }

  const pct =
    starterSeedProgress.total > 0
      ? Math.min(100, Math.round((starterSeedProgress.completed / starterSeedProgress.total) * 100))
      : 0;
  const isError = starterSeedProgress.phase === 'error';
  const isDone = starterSeedProgress.phase === 'done';

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-3 right-3 z-[70] max-w-xs w-[calc(100vw-1.5rem)] rounded-xl border border-[#EFE5E3] dark:border-[#2E272B] bg-white/95 dark:bg-[#1F1A1D]/95 backdrop-blur-md shadow-[0_8px_24px_rgba(31,26,28,0.14)] px-3 py-2.5 space-y-1.5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p
            className={`text-[11px] font-semibold ${
              isError
                ? 'text-[#C4342D]'
                : isDone
                  ? 'text-[#2E8B57]'
                  : 'text-[#8A1F31] dark:text-[#E0596F]'
            }`}
          >
            {isError
              ? 'Practice bank sync error'
              : isDone
                ? 'Starter practice bank ready'
                : 'Syncing Empower practice bank…'}
          </p>
          <p className="text-[11px] text-[#1F1A1C] dark:text-[#F4EDEF] mt-0.5 truncate">
            {starterSeedProgress.label}
          </p>
          {starterSeedProgress.detail && (
            <p className="text-[10px] text-[#6E6468] dark:text-[#A89CA0] mt-0.5 truncate">
              {starterSeedProgress.detail}
            </p>
          )}
        </div>
        {(isDone || isError) && (
          <button
            type="button"
            onClick={dismissStarterSeedProgress}
            className="text-xs text-[#6E6468] hover:text-[#1F1A1C] dark:hover:text-white px-1 py-0.5 cursor-pointer"
          >
            ✕
          </button>
        )}
      </div>
      {!isError && (
        <div className="h-1 rounded-full bg-[#F4ECEA] dark:bg-[#2E272B] overflow-hidden">
          <div
            className={`h-full transition-all duration-300 ${
              isDone ? 'bg-[#2E8B57]' : 'bg-[#8A1F31] dark:bg-[#E0596F]'
            }`}
            style={{ width: `${isDone ? 100 : Math.max(5, pct)}%` }}
          />
        </div>
      )}
    </div>
  );
};

export default function App() {
  const [auditModalOpen, setAuditModalOpen] = useState(false);

  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <StarterSeedProgressBanner />

          {/* Always-visible floating Audit Report PDF button (works without login inside preview iframe) */}
          <button
            type="button"
            onClick={() => setAuditModalOpen(true)}
            className="fixed bottom-4 left-4 z-[80] inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#7F1D1D] hover:bg-[#681616] text-white text-xs sm:text-sm font-bold shadow-[0_8px_24px_rgba(127,29,29,0.35)] border border-white/20 transition-all cursor-pointer"
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>Audit Report PDF</span>
          </button>

          {auditModalOpen && (
            <div className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
              <div className="w-full max-w-6xl">
                <AuditReportViewer onClose={() => setAuditModalOpen(false)} />
              </div>
            </div>
          )}

          <Routes>
            {/* Public landing, placement test, trial booking, enrollment & guide */}
            <Route path="/" element={<LandingPage />} />
            <Route path="/placement" element={<PlacementTestPage />} />
            <Route path="/trial" element={<BookTrialPage />} />
            <Route path="/enroll" element={<PublicEnrollPage />} />
            <Route path="/guide" element={<GuidePage />} />

            {/* Public Certificate Verification (no login required) */}
            <Route path="/verify" element={<VerifyCertificatePage />} />
            <Route path="/verify/:certId" element={<VerifyCertificatePage />} />

            {/* Public Audit Report PDF Download & Viewer Page */}
            <Route
              path="/audit-report"
              element={
                <div className="min-h-screen bg-[#FAF8F6] dark:bg-[#141113] p-4 sm:p-8">
                  <div className="max-w-6xl mx-auto">
                    <AuditReportViewer />
                  </div>
                </div>
              }
            />

            {/* Public demo URLs disabled — always redirect safely to landing page */}
            <Route path="/demo" element={<Navigate to="/" replace />} />
            <Route path="/demo/*" element={<Navigate to="/" replace />} />

            {/* Newly signed-in pending users */}
            <Route
              path="/pending"
              element={
                <RoleGuard allowedRoles={['pending']}>
                  <PendingApprovalPage />
                </RoleGuard>
              }
            />

            {/* Locked Student & Guardian Portal */}
            <Route
              path="/app/*"
              element={
                <RoleGuard allowedRoles={['student', 'guardian']}>
                  <StudentPortal />
                </RoleGuard>
              }
            />

            {/* Locked Teacher Area (accessible to Teachers and to the Owner in Teacher view) */}
            <Route
              path="/teach/*"
              element={
                <RoleGuard allowedRoles={['teacher', 'owner']}>
                  <TeacherPortal />
                </RoleGuard>
              }
            />

            {/* Locked Admin & Owner Dashboard (with optional 6-digit PIN gate) */}
            <Route
              path="/admin/*"
              element={
                <RoleGuard allowedRoles={['owner', 'admin']} requireAdminPin>
                  <AdminDashboard />
                </RoleGuard>
              }
            />

            {/* Catch-all redirects safely to landing */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}
