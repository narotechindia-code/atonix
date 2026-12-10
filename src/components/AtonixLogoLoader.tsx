import React from 'react';
import logoPng from '../assets/logo.png';

interface AtonixLogoLoaderProps {
  spinning?: boolean;
  size?: number;
  label?: string;
}

export const AtonixLogoLoader: React.FC<AtonixLogoLoaderProps> = ({
  spinning = false,
  size = 22,
  label,
}) => {
  return (
    <span className="atonix-logo-loader" title={label || 'ATONIX'}>
      <img
        src={logoPng}
        alt="ATONIX"
        className={spinning ? 'atonix-logo-spin' : ''}
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          display: 'block',
        }}
      />
      {label && <span className="atonix-loader-label">{label}</span>}
    </span>
  );
};

interface ChatEmptyStateProps {
  mode: 'casual' | 'work';
  loading?: boolean;
  loadingLabel?: string;
  projectName?: string | null;
}

export const ChatEmptyState: React.FC<ChatEmptyStateProps> = ({
  mode,
  loading = false,
  loadingLabel,
  projectName,
}) => {
  return (
    <div className="chat-empty-state">
      <div className="chat-empty-logo-wrap">
        <img
          src={logoPng}
          alt="ATONIX"
          className={loading ? 'atonix-logo-spin' : ''}
          style={{ width: 56, height: 56, objectFit: 'contain' }}
        />
      </div>
      <h2 className="chat-empty-heading">How May I Help You?</h2>
      <p className="chat-empty-sub">
        {loading && loadingLabel
          ? loadingLabel
          : mode === 'work' && projectName
          ? `Working inside project "${projectName}". Ask anything, analyze files, or run commands.`
          : 'Ask anything, explore an idea, or start working on a project.'}
      </p>
    </div>
  );
};
