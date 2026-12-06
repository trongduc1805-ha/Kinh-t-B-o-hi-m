import React from 'react';

export const ContentRenderer: React.FC<{ content?: string; className?: string }> = ({
  content,
  className = '',
}) => {
  if (!content) return null;

  const isInline = className.split(/\s+/).includes('inline');

  if (isInline) {
    return (
      <span className={`whitespace-pre-wrap break-words ${className}`}>
        {content}
      </span>
    );
  }

  return (
    <div className={`whitespace-pre-wrap break-words ${className}`}>
      {content}
    </div>
  );
};
