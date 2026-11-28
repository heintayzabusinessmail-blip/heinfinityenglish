import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import { Layout } from '../components/Layout';

interface AccessDeniedPageProps {
  redirectTo: string;
  redirectLabel: string;
  attemptedPath: string;
}

export const AccessDeniedPage: React.FC<AccessDeniedPageProps> = ({
  redirectTo,
  redirectLabel,
  attemptedPath,
}) => {
  const navigate = useNavigate();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      navigate(redirectTo, { replace: true });
    }, 3500);
    return () => window.clearTimeout(timer);
  }, [navigate, redirectTo]);

  return (
    <Layout>
      <div className="max-w-lg mx-auto py-12">
        <div className="hq-card p-6 sm:p-8 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-[#FCEBEA] dark:bg-[#C4342D]/15 text-[#C4342D] dark:text-[#F48A84] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-semibold text-[#1F1A1C] dark:text-[#F4EDEF]">
            You don&apos;t have access to this page
          </h1>
          <p className="text-sm text-[#6E6468] dark:text-[#A89CA0]">
            Your account does not have permission to view{' '}
            <code className="font-mono font-medium text-[#1F1A1C] dark:text-[#F4EDEF]">{attemptedPath}</code>.
            Redirecting you back to your portal automatically…
          </p>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => navigate(redirectTo, { replace: true })}
              className="hq-btn-primary"
            >
              <ArrowLeft className="w-4 h-4" />
              {redirectLabel}
            </button>
          </div>
        </div>
      </div>
    </Layout>
  );
};
