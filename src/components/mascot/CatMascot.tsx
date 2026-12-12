'use client';

import { useEffect, useState } from 'react';

export type CatMascotState =
  | 'greeting'
  | 'walking'
  | 'stretching'
  | 'yawning'
  | 'lounging'
  | 'sleeping';

export type CatMascotSize = 'sm' | 'md' | 'lg';

interface CatMascotProps {
  state: CatMascotState;
  size?: CatMascotSize;
  interactive?: boolean;
  priority?: boolean;
  onInteract?: () => void;
  className?: string;
}

const WALK_FRAMES = [
  '/mascot/walk-1.webp',
  '/mascot/walk-2.webp',
  '/mascot/walk-3.webp',
  '/mascot/walk-4.webp',
  '/mascot/walk-5.webp',
] as const;

const STRETCH_FRAMES = [
  '/mascot/stretch-1.webp',
  '/mascot/stretch-2.webp',
  '/mascot/stretch-3.webp',
] as const;

const SPRITE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  '/mascot/greeting.webp': { width: 254, height: 369 },
  '/mascot/lounge.webp': { width: 352, height: 211 },
  '/mascot/sleep.webp': { width: 308, height: 198 },
  '/mascot/yawn.webp': { width: 276, height: 343 },
  '/mascot/walk-1.webp': { width: 204, height: 200 },
  '/mascot/walk-2.webp': { width: 204, height: 200 },
  '/mascot/walk-3.webp': { width: 204, height: 200 },
  '/mascot/walk-4.webp': { width: 204, height: 200 },
  '/mascot/walk-5.webp': { width: 204, height: 200 },
  '/mascot/stretch-1.webp': { width: 356, height: 364 },
  '/mascot/stretch-2.webp': { width: 356, height: 364 },
  '/mascot/stretch-3.webp': { width: 356, height: 364 },
};

const STATE_ALT: Record<CatMascotState, string> = {
  greeting: 'Maskot kucing FinPlannr menyapa ramah',
  walking: 'Maskot kucing FinPlannr berjalan menyiapkan ruang kerja',
  stretching: 'Maskot kucing FinPlannr meregangkan badan',
  yawning: 'Maskot kucing FinPlannr menguap santai',
  lounging: 'Maskot kucing FinPlannr rebahan sambil mencatat',
  sleeping: 'Maskot kucing FinPlannr tidur pulas',
};

const POKE_LINES = [
  'Meow! Siap catat keuangan?',
  'Pelan-pelan aja, yang penting rutin.',
  'Purr~ Dana darurat aman?',
  'Gas nabung bareng!',
] as const;

const SIZE_CLASSES: Record<CatMascotSize, string> = {
  sm: 'h-20',
  md: 'h-28',
  lg: 'h-36',
};

function getStaticSrc(state: CatMascotState): string {
  switch (state) {
    case 'greeting':
      return '/mascot/greeting.webp';
    case 'walking':
      return WALK_FRAMES[0];
    case 'stretching':
      return STRETCH_FRAMES[0];
    case 'yawning':
      return '/mascot/yawn.webp';
    case 'lounging':
      return '/mascot/lounge.webp';
    case 'sleeping':
      return '/mascot/sleep.webp';
  }
}

/**
 * Animated orange cat mascot backed by sliced transparent sprite assets.
 * Supports 6 emotional/activity states and respects prefers-reduced-motion.
 */
export function CatMascot({
  state,
  size = 'md',
  interactive = false,
  priority = false,
  onInteract,
  className = '',
}: CatMascotProps) {
  const [frameIndex, setFrameIndex] = useState(0);
  const [pokeCount, setPokeCount] = useState(0);
  const [showBubble, setShowBubble] = useState(false);

  useEffect(() => {
    if (state !== 'walking' && state !== 'stretching') {
      return;
    }

    if (
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const intervalMs = state === 'walking' ? 170 : 750;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => prev + 1);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [state]);

  useEffect(() => {
    if (!showBubble) return;
    const timer = window.setTimeout(() => {
      setShowBubble(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [showBubble, pokeCount]);

  let src = getStaticSrc(state);
  if (state === 'walking') {
    src = WALK_FRAMES[frameIndex % WALK_FRAMES.length];
  } else if (state === 'stretching') {
    src = STRETCH_FRAMES[frameIndex % STRETCH_FRAMES.length];
  }

  const dims = SPRITE_DIMENSIONS[src] ?? { width: 254, height: 323 };
  const bubbleText =
    POKE_LINES[(Math.max(1, pokeCount) - 1) % POKE_LINES.length];

  const handlePoke = () => {
    if (!interactive) return;
    setPokeCount((prev) => prev + 1);
    setShowBubble(true);
    onInteract?.();
  };

  const motionClass =
    state === 'walking'
      ? 'cat-patrol'
      : pokeCount > 0 && showBubble
        ? 'cat-pop'
        : '';

  const imgElement = (
    <div
      data-mascot-state={state}
      className={[
        'relative inline-flex items-end justify-center',
        SIZE_CLASSES[size],
        motionClass,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={STATE_ALT[state]}
        width={dims.width}
        height={dims.height}
        fetchPriority={priority ? 'high' : undefined}
        className="h-full w-auto object-contain select-none"
        draggable={false}
      />
    </div>
  );

  return (
    <div
      className={[
        'relative flex flex-col items-center justify-end',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {showBubble && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none absolute -top-2 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full border border-accent/20 bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-accent shadow-xs"
        >
          {bubbleText}
        </div>
      )}

      {interactive ? (
        <button
          type="button"
          onClick={handlePoke}
          aria-label="Sapa maskot FinPlannr"
          className="inline-flex min-h-[44px] min-w-[44px] items-end justify-center rounded-[var(--radius-card)] p-1 transition-transform active:scale-95"
        >
          {imgElement}
        </button>
      ) : (
        imgElement
      )}
    </div>
  );
}
