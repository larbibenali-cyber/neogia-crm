import React, { createContext, useCallback, useContext, useRef, useState } from 'react';

const CelebrationCtx = createContext(null);

const COLORS = ['#4527EA', '#8F77F5', '#34D399', '#FBBF24', '#60A5FA'];

function randomPiece(seed) {
  return {
    id: seed,
    left: Math.random() * 100,
    size: 6 + Math.random() * 6,
    round: Math.random() > 0.5,
    color: COLORS[Math.floor(Math.random() * COLORS.length)],
    duration: 1.8 + Math.random() * 1.2,
    delay: Math.random() * 0.4,
  };
}

// Petite animation de célébration (confettis + message), déclenchée quand un
// besoin passe au statut "Gagné" (voir components/BesoinFormModal.jsx). Pas de
// dépendance externe : confettis en DOM pur, animés via les keyframes Tailwind
// `confetti-fall` / `celebration-pop` définies dans tailwind.config.js.
export function CelebrationProvider({ children }) {
  const [pieces, setPieces] = useState([]);
  const [message, setMessage] = useState(null);
  const timeoutRef = useRef(null);
  const counterRef = useRef(0);

  const celebrate = useCallback((text = 'Besoin gagné !') => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    const batch = Array.from({ length: 70 }, () => randomPiece(counterRef.current++));
    setPieces(batch);
    setMessage(text);
    timeoutRef.current = setTimeout(() => {
      setPieces([]);
      setMessage(null);
    }, 3200);
  }, []);

  return (
    <CelebrationCtx.Provider value={{ celebrate }}>
      {children}
      {pieces.length > 0 && (
        <div className="pointer-events-none fixed inset-0 z-[200] overflow-hidden" aria-hidden="true">
          {pieces.map((p) => (
            <span
              key={p.id}
              className="absolute top-0 animate-confetti-fall"
              style={{
                left: `${p.left}%`,
                width: p.size,
                height: p.size,
                background: p.color,
                borderRadius: p.round ? '9999px' : '2px',
                animationDuration: `${p.duration}s`,
                animationDelay: `${p.delay}s`,
              }}
            />
          ))}
        </div>
      )}
      {message && (
        <div className="pointer-events-none fixed inset-x-0 top-1/4 z-[201] flex justify-center" aria-hidden="true">
          <div className="animate-celebration-pop card px-6 py-4 shadow-card-hover border border-emerald-100 flex items-center gap-2">
            <span className="text-2xl">🎉</span>
            <span className="font-heading font-semibold text-slate2-900">{message}</span>
          </div>
        </div>
      )}
    </CelebrationCtx.Provider>
  );
}

export function useCelebration() {
  const ctx = useContext(CelebrationCtx);
  if (!ctx) throw new Error('useCelebration must be used within CelebrationProvider');
  return ctx.celebrate;
}
