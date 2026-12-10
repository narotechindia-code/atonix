import React from 'react';
import logoPng from '../assets/logo.png';

interface LoadingScreenProps {
  message?: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ message = 'Initializing ATONIX...' }) => {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 200,
        backgroundColor: 'var(--bg-page)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 20,
        padding: 24,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <img
          src={logoPng}
          alt="ATONIX"
          className="atonix-logo-spin"
          style={{ width: 44, height: 44, objectFit: 'contain', borderRadius: 10 }}
        />
        <span style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em', color: 'var(--text-primary)' }}>
          ATONIX
        </span>
      </div>

      <div style={{ width: 240 }}>
        <div className="progress-track" style={{ height: 6 }}>
          <div
            className="progress-fill"
            style={{
              width: '55%',
              animation: 'atonixLoadingSlide 1.1s ease-in-out infinite alternate',
            }}
          />
        </div>
      </div>

      <div style={{ fontSize: 13.5, color: 'var(--text-secondary)', fontWeight: 500 }}>
        {message}
      </div>

      <style>{`
        @keyframes atonixLoadingSlide {
          from { transform: translateX(0%); }
          to { transform: translateX(82%); }
        }
      `}</style>
    </div>
  );
};
