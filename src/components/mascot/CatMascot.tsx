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
  sm: 'h-20 w-20',
  md: 'h-28 w-28',
  lg: 'h-36 w-36',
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

interface RigPose {
  body: string;
  head: string;
  tail: string;
  frontLeft: string;
  frontRight: string;
  backLeft: string;
  backRight: string;
  shadowScale: string;
}

const RIG_POSES: Record<CatMascotState, RigPose> = {
  greeting: {
    body: 'translate(0px, 0px) rotate(0deg)',
    head: 'translate(0px, 0px) rotate(-3deg)',
    tail: 'translate(0px, 0px) rotate(-4deg)',
    frontLeft: 'translate(0px, 0px) rotate(0deg)',
    frontRight: 'translate(2px, -14px) rotate(-42deg)',
    backLeft: 'translate(0px, 0px) rotate(0deg)',
    backRight: 'translate(0px, 0px) rotate(0deg)',
    shadowScale: 'scale(1, 1)',
  },
  walking: {
    body: 'translate(0px, 2px) rotate(4deg)',
    head: 'translate(4px, 2px) rotate(3deg)',
    tail: 'translate(-2px, -2px) rotate(12deg)',
    frontLeft: 'translate(0px, 0px) rotate(0deg)',
    frontRight: 'translate(0px, 0px) rotate(0deg)',
    backLeft: 'translate(0px, 0px) rotate(0deg)',
    backRight: 'translate(0px, 0px) rotate(0deg)',
    shadowScale: 'scale(1.06, 1)',
  },
  stretching: {
    body: 'translate(0px, 8px) rotate(12deg) scale(1.05, 0.94)',
    head: 'translate(7px, 12px) rotate(-8deg)',
    tail: 'translate(-4px, -6px) rotate(28deg)',
    frontLeft: 'translate(10px, 6px) rotate(-38deg)',
    frontRight: 'translate(14px, 6px) rotate(-42deg)',
    backLeft: 'translate(-8px, 2px) rotate(16deg)',
    backRight: 'translate(-4px, 2px) rotate(12deg)',
    shadowScale: 'scale(1.18, 0.95)',
  },
  yawning: {
    body: 'translate(0px, 4px) rotate(-2deg)',
    head: 'translate(-2px, -2px) rotate(-10deg)',
    tail: 'translate(0px, 2px) rotate(4deg)',
    frontLeft: 'translate(0px, 2px) rotate(4deg)',
    frontRight: 'translate(0px, 2px) rotate(-4deg)',
    backLeft: 'translate(0px, 2px) rotate(0deg)',
    backRight: 'translate(0px, 2px) rotate(0deg)',
    shadowScale: 'scale(1.02, 1)',
  },
  lounging: {
    body: 'translate(0px, 16px) rotate(-4deg) scale(1.08, 0.9)',
    head: 'translate(2px, 15px) rotate(4deg)',
    tail: 'translate(-4px, 12px) rotate(-14deg)',
    frontLeft: 'translate(6px, 14px) rotate(-32deg)',
    frontRight: 'translate(10px, 14px) rotate(-28deg)',
    backLeft: 'translate(-8px, 10px) rotate(34deg)',
    backRight: 'translate(-4px, 10px) rotate(28deg)',
    shadowScale: 'scale(1.24, 1)',
  },
  sleeping: {
    body: 'translate(0px, 21px) rotate(2deg) scale(1.1, 0.85)',
    head: 'translate(6px, 24px) rotate(11deg)',
    tail: 'translate(2px, 18px) rotate(-24deg)',
    frontLeft: 'translate(6px, 18px) rotate(-42deg)',
    frontRight: 'translate(8px, 18px) rotate(-38deg)',
    backLeft: 'translate(-6px, 16px) rotate(36deg)',
    backRight: 'translate(-3px, 16px) rotate(32deg)',
    shadowScale: 'scale(1.26, 1)',
  },
};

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

/**
 * Smooth 60fps rigged SVG orange tabby mascot with a blue bow tie.
 * Interpolates limb, head, and tail transforms across 6 states without slide-style snapping.
 */
export function CatMascot({
  state,
  size = 'md',
  interactive = false,
  floating = false,
  autonomous = false,
  onInteract,
  className = '',
}: CatMascotProps) {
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
    if (!showBubble) return;
    const timer = window.setTimeout(() => {
      setShowBubble(false);
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [showBubble, pokeCount]);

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

  const pose = RIG_POSES[activeState];
  const isWalking = activeState === 'walking';
  const isGreeting = activeState === 'greeting';
  const isYawning = activeState === 'yawning';
  const isSleeping = activeState === 'sleeping';
  const eyesClosed = isYawning || isSleeping;

  const motionClass =
    pokeCount > 0 && showBubble ? 'cat-pop' : getIdleMotionClass(activeState);

  const mascotSvg = (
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
      <svg
        role="img"
        aria-label={STATE_ALT[activeState]}
        viewBox="0 0 160 160"
        className="h-full w-full select-none overflow-visible"
      >
        {/* Ground shadow */}
        <ellipse
          cx="80"
          cy="144"
          rx="42"
          ry="7"
          fill="#0F172A"
          opacity="0.12"
          className="cat-rig-part"
          style={{
            transformBox: 'fill-box',
            transformOrigin: 'center',
            transform: pose.shadowScale,
          }}
        />

        {/* Whole rig (bobs during walking) */}
        <g className={isWalking ? 'cat-walk-bob' : undefined}>
          {/* Tail */}
          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '15% 85%',
              transform: pose.tail,
            }}
          >
            <g className={isSleeping ? undefined : 'cat-tail-wag'}>
              <path
                d="M46 116 C24 114, 16 94, 24 78 C29 69, 39 73, 35 83 C31 92, 36 103, 50 105 Z"
                fill="#F49D4B"
                stroke="#4A2C1D"
                strokeWidth="3.2"
                strokeLinejoin="round"
              />
              <path
                d="M23 80 C26 73, 34 74, 34 80 C31 83, 25 83, 23 80 Z"
                fill="#FFF3DF"
              />
            </g>
          </g>

          {/* Back legs */}
          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '50% 15%',
              transform: pose.backLeft,
            }}
          >
            <g className={isWalking ? 'cat-leg-walk-b' : undefined}>
              <rect
                x="53"
                y="114"
                width="16"
                height="26"
                rx="8"
                fill="#E07D2B"
                stroke="#4A2C1D"
                strokeWidth="3.2"
              />
              <ellipse cx="61" cy="136" rx="7.5" ry="4.5" fill="#FFF3DF" />
            </g>
          </g>

          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '50% 15%',
              transform: pose.backRight,
            }}
          >
            <g className={isWalking ? 'cat-leg-walk-a' : undefined}>
              <rect
                x="89"
                y="114"
                width="16"
                height="26"
                rx="8"
                fill="#E07D2B"
                stroke="#4A2C1D"
                strokeWidth="3.2"
              />
              <ellipse cx="97" cy="136" rx="7.5" ry="4.5" fill="#FFF3DF" />
            </g>
          </g>

          {/* Torso + belly */}
          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: 'center',
              transform: pose.body,
            }}
          >
            <ellipse
              cx="79"
              cy="108"
              rx="29"
              ry="24"
              fill="#F49D4B"
              stroke="#4A2C1D"
              strokeWidth="3.4"
            />
            <ellipse cx="81" cy="111" rx="17" ry="16" fill="#FFF3DF" />
            {/* Tabby flank stripes */}
            <path
              d="M54 100 Q60 102 62 106 M53 109 Q59 110 61 114"
              stroke="#D97224"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M104 100 Q98 102 96 106 M105 109 Q99 110 97 114"
              stroke="#D97224"
              strokeWidth="3"
              strokeLinecap="round"
              fill="none"
            />
          </g>

          {/* Front legs */}
          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '50% 15%',
              transform: pose.frontLeft,
            }}
          >
            <g className={isWalking ? 'cat-leg-walk-a' : undefined}>
              <rect
                x="63"
                y="114"
                width="15"
                height="27"
                rx="7.5"
                fill="#F49D4B"
                stroke="#4A2C1D"
                strokeWidth="3.2"
              />
              <ellipse cx="70.5" cy="137" rx="7" ry="4.5" fill="#FFF3DF" />
            </g>
          </g>

          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '50% 15%',
              transform: pose.frontRight,
            }}
          >
            <g
              className={
                isWalking
                  ? 'cat-leg-walk-b'
                  : isGreeting
                    ? 'cat-paw-wave'
                    : undefined
              }
            >
              <rect
                x="84"
                y="114"
                width="15"
                height="27"
                rx="7.5"
                fill="#F49D4B"
                stroke="#4A2C1D"
                strokeWidth="3.2"
              />
              <ellipse cx="91.5" cy="137" rx="7" ry="4.5" fill="#FFF3DF" />
            </g>
          </g>

          {/* Head + Ears + Face + Bow Tie */}
          <g
            className="cat-rig-part"
            style={{
              transformBox: 'fill-box',
              transformOrigin: '50% 75%',
              transform: pose.head,
            }}
          >
            {/* Blue Bow Tie */}
            <g transform="translate(80, 91)">
              <path
                d="M-15 -7 L-3 0 L-15 7 Z"
                fill="#3B82F6"
                stroke="#1E3A8A"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <path
                d="M15 -7 L3 0 L15 7 Z"
                fill="#3B82F6"
                stroke="#1E3A8A"
                strokeWidth="2.4"
                strokeLinejoin="round"
              />
              <circle
                cx="0"
                cy="0"
                r="4.2"
                fill="#60A5FA"
                stroke="#1E3A8A"
                strokeWidth="2.4"
              />
            </g>

            {/* Left Ear */}
            <path
              d="M47 49 L41 20 L67 34 Z"
              fill="#F49D4B"
              stroke="#4A2C1D"
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <path d="M50 45 L46 27 L62 36 Z" fill="#F9A8B8" />

            {/* Right Ear */}
            <path
              d="M113 49 L119 20 L93 34 Z"
              fill="#F49D4B"
              stroke="#4A2C1D"
              strokeWidth="3.4"
              strokeLinejoin="round"
            />
            <path d="M110 45 L114 27 L98 36 Z" fill="#F9A8B8" />

            {/* Head Base */}
            <ellipse
              cx="80"
              cy="61"
              rx="35"
              ry="30"
              fill="#F49D4B"
              stroke="#4A2C1D"
              strokeWidth="3.4"
            />

            {/* Forehead stripes */}
            <path
              d="M80 34 V43 M72 36 L74 44 M88 36 L86 44"
              stroke="#D97224"
              strokeWidth="3"
              strokeLinecap="round"
            />

            {/* Cheek stripes */}
            <path
              d="M47 62 H55 M48 69 H55 M113 62 H105 M112 69 H105"
              stroke="#D97224"
              strokeWidth="2.8"
              strokeLinecap="round"
            />

            {/* Cream Muzzle */}
            <ellipse cx="80" cy="70" rx="20" ry="14" fill="#FFF3DF" />

            {/* Rosy Cheeks */}
            <ellipse cx="57" cy="68" rx="5" ry="3" fill="#FCA5A5" opacity="0.55" />
            <ellipse cx="103" cy="68" rx="5" ry="3" fill="#FCA5A5" opacity="0.55" />

            {/* Eyes */}
            {eyesClosed ? (
              <g
                stroke="#4A2C1D"
                strokeWidth="3"
                strokeLinecap="round"
                fill="none"
              >
                {isYawning ? (
                  <>
                    <path d="M59 58 Q64 52 69 58" />
                    <path d="M91 58 Q96 52 101 58" />
                  </>
                ) : (
                  <>
                    <path d="M59 57 Q64 62 69 57" />
                    <path d="M91 57 Q96 62 101 57" />
                  </>
                )}
              </g>
            ) : (
              <g className="cat-eye-blink">
                <circle cx="64" cy="57" r="6" fill="#4A2C1D" />
                <circle cx="62.2" cy="55" r="2.2" fill="#FFFFFF" />
                <circle cx="65.8" cy="59" r="1" fill="#FFFFFF" />

                <circle cx="96" cy="57" r="6" fill="#4A2C1D" />
                <circle cx="94.2" cy="55" r="2.2" fill="#FFFFFF" />
                <circle cx="97.8" cy="59" r="1" fill="#FFFFFF" />
              </g>
            )}

            {/* Pink Nose */}
            <path
              d="M76.5 64.5 Q80 63 83.5 64.5 L80 68.5 Z"
              fill="#F472B6"
              stroke="#4A2C1D"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />

            {/* Mouth */}
            {isYawning ? (
              <ellipse
                cx="80"
                cy="75"
                rx="5.5"
                ry="6.5"
                fill="#9F1239"
                stroke="#4A2C1D"
                strokeWidth="2.4"
              />
            ) : (
              <path
                d="M73.5 72 Q76.8 75.5 80 71.5 Q83.2 75.5 86.5 72"
                stroke="#4A2C1D"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
              />
            )}

            {/* Whiskers */}
            <path
              d="M42 63 L53 65 M41 70 L53 70 M118 63 L107 65 M119 70 L107 70"
              stroke="#4A2C1D"
              strokeWidth="2"
              strokeLinecap="round"
              opacity="0.7"
            />
          </g>

          {/* Greeting Sparkles */}
          {isGreeting && (
            <g fill="#FBBF24">
              <path d="M128 36 L130 41 L135 43 L130 45 L128 50 L126 45 L121 43 L126 41 Z" />
              <circle cx="32" cy="40" r="2.5" />
            </g>
          )}

          {/* Sleeping Zzz */}
          {isSleeping && (
            <g
              fill="#2563EB"
              fontFamily="system-ui, sans-serif"
              fontWeight="800"
            >
              <text x="114" y="64" fontSize="13" className="cat-zzz-1">
                Z
              </text>
              <text x="125" y="50" fontSize="11" className="cat-zzz-2">
                z
              </text>
            </g>
          )}
        </g>
      </svg>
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
          {mascotSvg}
        </button>
      ) : (
        mascotSvg
      )}
    </div>
  );
}
