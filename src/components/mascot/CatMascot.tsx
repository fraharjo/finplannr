'use client';

import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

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
  floating?: boolean;
  autonomous?: boolean;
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

const AUTONOMOUS_SEQUENCE: ReadonlyArray<{
  state: CatMascotState;
  durationMs: number;
}> = [
  { state: 'greeting', durationMs: 3600 },
  { state: 'walking', durationMs: 5200 },
  { state: 'stretching', durationMs: 2200 },
  { state: 'yawning', durationMs: 2600 },
  { state: 'lounging', durationMs: 3800 },
  { state: 'sleeping', durationMs: 4800 },
];

let spritesPreloaded = false;

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

function getIdleMotionClass(state: CatMascotState): string {
  switch (state) {
    case 'walking':
      return 'cat-patrol';
    case 'greeting':
      return 'cat-greet';
    case 'sleeping':
      return 'cat-sleep';
    case 'stretching':
    case 'yawning':
    case 'lounging':
      return 'cat-breathe';
  }
}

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
  floating = false,
  autonomous = false,
  priority = false,
  onInteract,
  className = '',
}: CatMascotProps) {
  const [frameIndex, setFrameIndex] = useState(0);
  const [autoIndex, setAutoIndex] = useState(0);
  const [pokeCount, setPokeCount] = useState(0);
  const [showBubble, setShowBubble] = useState(false);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [bubbleAlign, setBubbleAlign] = useState<'left' | 'right'>('right');

  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressNextClickRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    hasDragged: boolean;
  } | null>(null);

  const activeState: CatMascotState = autonomous
    ? AUTONOMOUS_SEQUENCE[autoIndex % AUTONOMOUS_SEQUENCE.length].state
    : state;

  useEffect(() => {
    if (spritesPreloaded || typeof window === 'undefined' || typeof Image === 'undefined') {
      return;
    }
    spritesPreloaded = true;
    for (const url of Object.keys(SPRITE_DIMENSIONS)) {
      const img = new Image();
      img.src = url;
    }
  }, []);

  useEffect(() => {
    if (!autonomous || isDragging || prefersReducedMotion()) {
      return;
    }

    const current = AUTONOMOUS_SEQUENCE[autoIndex % AUTONOMOUS_SEQUENCE.length];
    const timer = window.setTimeout(() => {
      setAutoIndex((prev) => (prev + 1) % AUTONOMOUS_SEQUENCE.length);
    }, current.durationMs);

    return () => window.clearTimeout(timer);
  }, [autonomous, autoIndex, isDragging]);

  useEffect(() => {
    if (activeState !== 'walking' && activeState !== 'stretching') {
      return;
    }

    if (prefersReducedMotion()) {
      return;
    }

    const intervalMs = activeState === 'walking' ? 140 : 480;
    const timer = window.setInterval(() => {
      setFrameIndex((prev) => prev + 1);
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [activeState]);

  useEffect(() => {
    if (!showBubble) return;
    const timer = window.setTimeout(() => {
      setShowBubble(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [showBubble, pokeCount]);

  let src = getStaticSrc(activeState);
  if (activeState === 'walking') {
    src = WALK_FRAMES[frameIndex % WALK_FRAMES.length];
  } else if (activeState === 'stretching') {
    src = STRETCH_FRAMES[frameIndex % STRETCH_FRAMES.length];
  }

  const dims = SPRITE_DIMENSIONS[src] ?? { width: 254, height: 323 };
  const bubbleText =
    POKE_LINES[(Math.max(1, pokeCount) - 1) % POKE_LINES.length];

  const handlePoke = () => {
    if (!interactive) return;
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    if (autonomous) {
      setAutoIndex(0);
    }
    setPokeCount((prev) => prev + 1);
    setShowBubble(true);
    onInteract?.();
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!floating) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    const el = containerRef.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 844;
    const margin = 8;

    const baseLeft = rect.left - offset.x;
    const baseTop = rect.top - offset.y;

    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originX: offset.x,
      originY: offset.y,
      minX: margin - baseLeft,
      maxX: Math.max(margin - baseLeft, vw - rect.width - margin - baseLeft),
      minY: margin - baseTop,
      maxY: Math.max(margin - baseTop, vh - rect.height - margin - baseTop),
      hasDragged: false,
    };

    el.setPointerCapture?.(e.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.hasDragged && Math.hypot(dx, dy) > 6) {
      drag.hasDragged = true;
    }

    if (!drag.hasDragged) return;

    const nextX = Math.min(drag.maxX, Math.max(drag.minX, drag.originX + dx));
    const nextY = Math.min(drag.maxY, Math.max(drag.minY, drag.originY + dy));
    setOffset({ x: nextX, y: nextY });

    const vw = typeof window !== 'undefined' ? window.innerWidth : 390;
    setBubbleAlign(e.clientX < vw / 2 ? 'left' : 'right');
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    if (drag.hasDragged) {
      suppressNextClickRef.current = true;
    }

    containerRef.current?.releasePointerCapture?.(e.pointerId);
    dragRef.current = null;
    setIsDragging(false);
  };

  const motionClass =
    pokeCount > 0 && showBubble ? 'cat-pop' : getIdleMotionClass(activeState);

  const imgElement = (
    <div
      data-mascot-state={activeState}
      className={[
        'relative inline-flex items-end justify-center',
        SIZE_CLASSES[size],
        motionClass,
        floating
          ? isDragging
            ? 'scale-105 drop-shadow-[0_16px_24px_rgba(15,23,42,0.24)] transition-transform duration-150'
            : 'drop-shadow-[0_10px_18px_rgba(15,23,42,0.16)] transition-transform duration-150'
          : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={STATE_ALT[activeState]}
        width={dims.width}
        height={dims.height}
        fetchPriority={priority ? 'high' : undefined}
        className="h-full w-auto object-contain select-none"
        draggable={false}
      />
    </div>
  );

  const bubblePositionClass = floating
    ? bubbleAlign === 'left'
      ? 'left-0 -top-9'
      : 'right-0 -top-9'
    : '-top-2 left-1/2 -translate-x-1/2';

  return (
    <div
      ref={containerRef}
      data-mascot-floating={floating ? 'true' : undefined}
      onPointerDown={floating ? handlePointerDown : undefined}
      onPointerMove={floating ? handlePointerMove : undefined}
      onPointerUp={floating ? endDrag : undefined}
      onPointerCancel={floating ? endDrag : undefined}
      style={
        floating
          ? {
              transform: `translate3d(${offset.x}px, ${offset.y}px, 0)`,
              bottom: 'max(1.25rem, env(safe-area-inset-bottom))',
            }
          : undefined
      }
      className={[
        floating
          ? 'fixed right-6 z-40 flex flex-col items-center justify-end touch-none select-none cursor-grab active:cursor-grabbing'
          : 'relative flex flex-col items-center justify-end',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {showBubble && (
        <div
          role="status"
          aria-live="polite"
          className={[
            'pointer-events-none absolute z-10 whitespace-nowrap rounded-full border border-accent/20 bg-[#EFF6FF] px-3 py-1 text-xs font-semibold text-accent shadow-sm',
            bubblePositionClass,
          ].join(' ')}
        >
          {bubbleText}
        </div>
      )}

      {interactive ? (
        <button
          type="button"
          onClick={handlePoke}
          aria-label={
            floating ? 'Sapa atau geser maskot FinPlannr' : 'Sapa maskot FinPlannr'
          }
          className="inline-flex min-h-[44px] min-w-[44px] items-end justify-center rounded-full p-1 transition-transform active:scale-95"
        >
          {imgElement}
        </button>
      ) : (
        imgElement
      )}
    </div>
  );
}
