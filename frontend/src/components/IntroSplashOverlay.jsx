import { useEffect, useState } from 'react';

export function IntroSplashOverlay({ onComplete }) {
  const [parting, setParting] = useState(false);

  useEffect(() => {
    const partTimer = window.setTimeout(() => setParting(true), 1750);
    const doneTimer = window.setTimeout(() => onComplete?.(), 2520);
    return () => {
      window.clearTimeout(partTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onComplete]);

  return (
    <div
      className="fixed inset-0 z-[100] pointer-events-none overflow-hidden flex items-center justify-center"
      aria-hidden="true"
    >
      {/* Top Curtain */}
      <div
        className={`absolute inset-x-0 top-0 h-1/2 border-b ${
          parting ? 'animate-curtain-top' : ''
        }`}
        style={{
          background: 'linear-gradient(180deg, #0B1710 0%, #15291D 100%)',
          borderColor: 'rgba(212, 230, 100, 0.35)',
        }}
      />

      {/* Bottom Curtain */}
      <div
        className={`absolute inset-x-0 bottom-0 h-1/2 border-t ${
          parting ? 'animate-curtain-bottom' : ''
        }`}
        style={{
          background: 'linear-gradient(0deg, #0B1710 0%, #15291D 100%)',
          borderColor: 'rgba(212, 230, 100, 0.35)',
        }}
      />

      {/* Center Brand Reveal Stage */}
      <div
        className={`relative z-10 flex flex-col items-center justify-center px-6 transition-all duration-500 ease-out ${
          parting ? 'opacity-0 scale-110' : 'opacity-100 scale-100'
        }`}
      >
        {/* Expanding Concentric Lime Pulse Rings */}
        <div className="relative flex items-center justify-center">
          <span
            className="absolute h-52 w-52 sm:h-64 sm:w-64 rounded-full border-2 animate-reveal-ring"
            style={{ borderColor: 'rgba(212, 230, 100, 0.45)' }}
          />
          <span
            className="absolute h-52 w-52 sm:h-64 sm:w-64 rounded-full border animate-reveal-ring"
            style={{ borderColor: 'rgba(255, 252, 221, 0.3)', animationDelay: '0.6s' }}
          />

          {/* Grozify Brand Logo Card */}
          <div
            className="relative h-44 w-44 sm:h-56 sm:w-56 rounded-3xl p-3 shadow-2xl border-2 animate-reveal-logo overflow-hidden flex items-center justify-center"
            style={{
              backgroundColor: '#FFFCDD',
              borderColor: '#D4E664',
              boxShadow: '0 24px 70px rgba(0, 0, 0, 0.55), 0 0 40px rgba(212, 230, 100, 0.25)',
            }}
          >
            <img
              src="/grozify-logo.jpg"
              alt="Grozify - Where Freshness Finds Its Finest"
              className="w-full h-full object-contain rounded-2xl"
            />
          </div>
        </div>

        {/* Kinetic Store Subtitle Reveal */}
        <div className="mt-6 text-center space-y-1.5 animate-reveal-text">
          <div
            className="text-xs sm:text-sm font-bold uppercase tracking-[0.22em]"
            style={{ color: '#D4E664' }}
          >
            Sri Murugan Stores · Dharapuram
          </div>
          <div className="mx-auto h-0.5 w-24 rounded-full" style={{ backgroundColor: 'rgba(255, 252, 221, 0.35)' }} />
        </div>
      </div>
    </div>
  );
}
