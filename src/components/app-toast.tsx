"use client";

interface AppToastProps {
  message: string | null;
}

/** 页面顶部简短提示 toast */
export function AppToast({ message }: AppToastProps) {
  if (!message) return null;

  return (
    <div className="app-toast" role="status" aria-live="polite">
      {message}
    </div>
  );
}
