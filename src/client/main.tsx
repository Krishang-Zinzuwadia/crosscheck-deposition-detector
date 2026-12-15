import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <div className="min-h-screen flex items-center justify-center bg-[#F8F7F4] text-[#14181F] font-sans">
      <p className="text-sm text-[#525B6B]">CrossCheck Workbench initializing...</p>
    </div>
  </StrictMode>
);
