import { useEffect, useRef, type MouseEvent } from 'react';

interface Props {
  onTake: () => void;
  onDecline: () => void;
}

/**
 * The first-visit offer of the placement test, shown over the practice panel on an opaque
 * layer so the choice comes before any typing. Three ways out, all meaning "No thanks":
 * the button, the Escape key, and a click on the backdrop around the card.
 */
export function PlacementOffer({ onTake, onDecline }: Props) {
  const takeRef = useRef<HTMLButtonElement>(null);

  // Practice holds back its own focus while this is up, so this button keeps it.
  useEffect(() => {
    takeRef.current?.focus();
  }, []);

  // On the document, so Escape works wherever focus has wandered (the nav, the settings menu).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onDecline();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onDecline]);

  // Only a click on the backdrop itself closes it, not one that lands inside the card.
  const onBackdrop = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget) onDecline();
  };

  return (
    <div className="offer-overlay" onClick={onBackdrop}>
      <section className="offer-card" role="dialog" aria-modal="true" aria-labelledby="offer-title">
        <div>
          <h2 id="offer-title">Already type some Korean?</h2>
          <p className="quiet">
            Take the two-minute placement test to skip the stages you can already pass, or just start typing from the
            home row.
          </p>
        </div>
        <div className="offer-actions">
          <button ref={takeRef} className="primary" onClick={onTake}>
            Take the placement test
          </button>
          <button className="link" onClick={onDecline}>
            No thanks
          </button>
        </div>
      </section>
    </div>
  );
}
