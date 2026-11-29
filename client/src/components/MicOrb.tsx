import { motion } from 'framer-motion';
import { Mic, Square } from 'lucide-react';

interface MicOrbProps {
  isListening: boolean;
  onClick: () => void;
  size?: 'lg' | 'sm';
  ariaLabel?: string;
}

export function MicOrb({
  isListening,
  onClick,
  size = 'lg',
  ariaLabel,
}: MicOrbProps) {
  const isLarge = size === 'lg';
  const containerClass = isLarge ? 'h-48 w-48' : 'h-20 w-20';
  const buttonClass = isLarge ? 'h-24 w-24' : 'h-14 w-14';
  const iconClass = isLarge ? 'h-10 w-10' : 'h-6 w-6';

  const rings = isLarge
    ? ['inset-0', 'inset-3.5', 'inset-7', 'inset-10']
    : ['inset-0', 'inset-2'];

  return (
    <div className={`relative flex items-center justify-center ${containerClass}`}>
      {rings.map((insetClass, index) => (
        <motion.span
          key={insetClass}
          aria-hidden="true"
          className={`pointer-events-none absolute rounded-full border ${
            isListening
              ? 'border-bp-emeraldBright/45 bg-bp-emeraldBright/5'
              : 'border-bp-emeraldBright/20'
          } ${insetClass}`}
          animate={
            isListening
              ? {
                  scale: [1, 1.09, 1],
                  opacity: [0.45, 0.9, 0.45],
                }
              : { scale: 1, opacity: 0.65 }
          }
          transition={
            isListening
              ? {
                  duration: 1.5,
                  repeat: Infinity,
                  delay: index * 0.18,
                  ease: 'easeInOut',
                }
              : { duration: 0.2 }
          }
        />
      ))}

      <motion.button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel ?? (isListening ? 'Stop listening' : 'Start speaking')}
        aria-pressed={isListening}
        whileTap={{ scale: 0.94 }}
        animate={isListening ? { scale: [1, 1.04, 1] } : { scale: 1 }}
        transition={
          isListening
            ? { duration: 1.1, repeat: Infinity, ease: 'easeInOut' }
            : { duration: 0.15 }
        }
        className={`relative z-10 flex items-center justify-center rounded-full bg-gradient-to-br from-bp-emeraldBright to-bp-emerald text-white shadow-mic focus:outline-none focus-visible:ring-4 focus-visible:ring-bp-emeraldBright/40 ${buttonClass}`}
      >
        {isListening ? (
          <Square className={isLarge ? 'h-8 w-8 fill-white' : 'h-5 w-5 fill-white'} />
        ) : (
          <Mic className={`${iconClass} stroke-[2.2]`} />
        )}
      </motion.button>
    </div>
  );
}
