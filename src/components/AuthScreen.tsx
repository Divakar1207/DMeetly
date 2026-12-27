import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Film,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  ShieldCheck,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { api, setStoredSession } from '../lib/api';
import type { User } from '../types/api';

interface AuthScreenProps {
  onAuthenticated: (user: User) => void;
  onJoinByCode: (code: string) => void;
}

type AuthMode = 'login' | 'register' | 'reset-request' | 'reset-confirm';
type FocusField = 'none' | 'email' | 'password' | 'name' | 'title' | 'code';

interface CharacterStageProps {
  focusedField: FocusField;
  passwordVisible: boolean;
  hasError: boolean;
  isSubmitting: boolean;
  mode: AuthMode;
}

const CharacterStage: React.FC<CharacterStageProps> = ({
  focusedField,
  passwordVisible,
  hasError,
  isSubmitting,
  mode,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const isPasswordHidden = focusedField === 'password' && !passwordVisible;
  const isPasswordPeek = focusedField === 'password' && passwordVisible;
  const isGreetingWave = mode === 'register' && focusedField !== 'password';
  const isWatching =
    focusedField === 'email' ||
    focusedField === 'name' ||
    focusedField === 'title' ||
    focusedField === 'code';

  // Eyes look toward the form on the right when typing, or look slightly down when entering a code
  const eyeX = isWatching ? 3 : isPasswordPeek ? 2 : 0;
  const eyeY = focusedField === 'code' ? -1.5 : isWatching ? 0.5 : 0;

  const statusText = hasError
    ? 'Check your details and try again'
    : isSubmitting
      ? 'Verifying workspace credentials...'
      : isPasswordHidden
        ? 'Privacy mode — team looking away while you type'
        : isPasswordPeek
          ? 'Careful — password visibility is on'
          : mode === 'register'
            ? 'Welcome aboard — your DMeetly room awaits'
            : mode === 'reset-request' || mode === 'reset-confirm'
              ? 'Account recovery — reset your password securely'
              : isWatching
                ? 'Ready when you are — sign in to join your team'
                : 'Up to 10 participants · HD video, screen share & chat';

  return (
    <div className="bg-[#0B111A] border border-slate-800 rounded-xl overflow-hidden shadow-sm">
      {/* Mini Conference Window Bar */}
      <div className="px-3.5 py-2 bg-[#0F172A] border-b border-slate-800 flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <img
            src="/dmeetly-logo.png"
            alt="DMeetly"
            className="w-4 h-4 sm:w-5 sm:h-5 rounded object-cover border border-slate-700 shrink-0"
          />
          <span className="text-xs font-medium text-slate-200 truncate">DMeetly Studio Room</span>
        </div>
        <span className="text-[11px] font-mono text-slate-400 tabular-nums shrink-0">3 active · 10 max</span>
      </div>

      {/* Animated Characters Grid */}
      <div className="p-2.5 sm:p-3 grid grid-cols-3 gap-2 sm:gap-3 bg-gradient-to-b from-[#0F172A] to-[#0B111A]">
        {/* Tile 1: Divakar (Host) */}
        <motion.div
          className="relative h-28 sm:h-36 lg:h-40 xl:h-44 bg-[#131C29] border border-slate-800 rounded-lg overflow-hidden flex items-end justify-center"
          animate={
            prefersReducedMotion
              ? undefined
              : hasError
                ? { x: [0, -4, 4, -3, 3, 0] }
                : isWatching
                  ? { y: -2 }
                  : { y: 0 }
          }
          transition={{ duration: 0.4 }}
        >
          <svg viewBox="0 0 180 190" preserveAspectRatio="xMidYMax meet" className="w-full h-full" aria-hidden="true">
            <defs>
              <radialGradient id="divakarGlow" cx="50%" cy="32%" r="65%">
                <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.22" />
                <stop offset="100%" stopColor="#131C29" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="divakarJacket" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#334155" />
                <stop offset="100%" stopColor="#1E293B" />
              </linearGradient>
              <linearGradient id="divakarTee" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#1D6FB8" />
                <stop offset="100%" stopColor="#155A96" />
              </linearGradient>
            </defs>
            <rect width="180" height="190" fill="url(#divakarGlow)" />

            <motion.g
              animate={
                prefersReducedMotion
                  ? undefined
                  : isSubmitting
                    ? { y: [0, -3, 0] }
                    : { y: [0, -2, 0] }
              }
              transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
            >
              {/* Modern Smart-Casual Bomber Jacket */}
              <path
                d="M16 196 C20 144, 52 132, 90 132 C128 132, 160 144, 164 196 Z"
                fill="url(#divakarJacket)"
              />
              {/* Natural Resting Shoulder & Arm Seam Contours */}
              <path d="M43 162 Q39 179 37 196" fill="none" stroke="#0F172A" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />
              <path d="M137 162 Q141 179 143 196" fill="none" stroke="#0F172A" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />
              {/* DMeetly Cobalt Crew-Neck Tee Inside Open Jacket */}
              <path d="M68 134 L90 196 L112 134 Z" fill="url(#divakarTee)" />
              {/* White Tee Crew Neckline Trim */}
              <path
                d="M72 134 Q90 148 108 134"
                fill="none"
                stroke="#F1F5F9"
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Jacket Zip Collar & Vertical Zip Trim */}
              <path d="M67 132 L72 196" stroke="#475569" strokeWidth="2" />
              <path d="M113 132 L108 196" stroke="#475569" strokeWidth="2" />
              <path d="M63 132 Q68 124 76 130 L72 138 Z" fill="#1E293B" />
              <path d="M117 132 Q112 124 104 130 L108 138 Z" fill="#1E293B" />

              {/* Neck & Warm Shadow */}
              <rect x="78" y="112" width="24" height="24" rx="10" fill="#C9825C" />
              <path d="M78 117 Q90 125 102 117 L102 113 L78 113 Z" fill="#A96643" opacity="0.5" />

              {/* Ears */}
              <circle cx="55" cy="87" r="7.5" fill="#CF8A64" />
              <path d="M53 84 Q56 87 53 90" stroke="#A86643" strokeWidth="1.5" fill="none" strokeLinecap="round" />
              <circle cx="125" cy="87" r="7.5" fill="#CF8A64" />
              <path d="M127 84 Q124 87 127 90" stroke="#A86643" strokeWidth="1.5" fill="none" strokeLinecap="round" />

              {/* Head / Expressive Jawline */}
              <path
                d="M57 74 C57 46, 123 46, 123 80 C123 108, 108 122, 90 123 C72 122, 57 108, 57 74 Z"
                fill="#DC9872"
              />

              {/* Subtle Cheek Warmth */}
              <ellipse cx="69" cy="96" rx="5.5" ry="2.8" fill="#E07A5F" opacity="0.22" />
              <ellipse cx="111" cy="96" rx="5.5" ry="2.8" fill="#E07A5F" opacity="0.22" />

              {/* Energetic Textured Wave / Pompadour Hair */}
              <path
                d="M53 79 C50 53, 60 34, 86 30 C110 27, 130 42, 127 79 C125 66, 120 57, 111 54 C96 49, 76 53, 64 60 C58 64, 55 70, 53 79 Z"
                fill="#1C1917"
              />
              {/* Front Textured Quiff & Highlight */}
              <path
                d="M64 46 C76 28, 106 28, 121 44 C112 39, 92 38, 72 47 Z"
                fill="#292524"
              />
              <path
                d="M72 39 Q91 32 110 40"
                stroke="#44403C"
                strokeWidth="2.2"
                strokeLinecap="round"
                fill="none"
              />

              {/* Expressive Eyebrows */}
              <motion.path
                d="M67 74 Q74 69 82 73"
                stroke="#1C1917"
                strokeWidth="2.7"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2.5 : 0 }}
              />
              <motion.path
                d="M98 73 Q106 69 113 74"
                stroke="#1C1917"
                strokeWidth="2.7"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2.5 : 0 }}
              />

              {/* Bright Expressive Eyes (No Spectacles) */}
              <motion.g
                animate={{ x: eyeX, y: eyeY, scaleY: prefersReducedMotion ? 1 : [1, 1, 0.1, 1, 1] }}
                transition={{
                  x: { duration: 0.2 },
                  y: { duration: 0.2 },
                  scaleY: { duration: 4.4, repeat: Infinity, times: [0, 0.92, 0.95, 0.98, 1] },
                }}
                style={{ transformOrigin: '90px 85px' }}
              >
                {isPasswordHidden ? (
                  <>
                    <path d="M68 85 Q74 90 80 85" stroke="#1C1917" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                    <path d="M100 85 Q106 90 112 85" stroke="#1C1917" strokeWidth="2.5" fill="none" strokeLinecap="round" />
                  </>
                ) : (
                  <>
                    <ellipse cx="74" cy="85" rx="4.6" ry="4.9" fill="#FFFFFF" />
                    <ellipse cx="106" cy="85" rx="4.6" ry="4.9" fill="#FFFFFF" />
                    <circle cx="74.6" cy="85" r="2.9" fill="#1C1917" />
                    <circle cx="106.6" cy="85" r="2.9" fill="#1C1917" />
                    <circle cx="75.6" cy="83.7" r="1.05" fill="#FFFFFF" />
                    <circle cx="107.6" cy="83.7" r="1.05" fill="#FFFFFF" />
                  </>
                )}
              </motion.g>

              {/* Clean Nose */}
              <path d="M90 86 L92 95 L88 97" stroke="#B6704C" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" fill="none" />

              {/* Warm Smile / Reaction */}
              {hasError ? (
                <path d="M82 108 Q90 103 98 108" stroke="#7F3F26" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              ) : mode === 'register' ? (
                <path d="M79 102 Q90 114 101 102 Z" fill="#FFFFFF" stroke="#B6704C" strokeWidth="0.9" />
              ) : (
                <path d="M80 103 Q90 112 100 103" stroke="#7F3F26" strokeWidth="2.3" fill="none" strokeLinecap="round" />
              )}

              {/* Left Shoulder-Rooted Arm & Hand covering left eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: -8, y: 14, opacity: 1 }
                      : { rotate: -40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '36px 190px' }}
              >
                <path
                  d="M21 196 C27 166, 41 132, 60 98 L77 103 C63 136, 54 166, 49 196 Z"
                  fill="url(#divakarJacket)"
                />
                {/* Inner sleeve overlap shadow & elbow crease */}
                <path d="M23 192 C29 164, 42 133, 60 99" fill="none" stroke="#0F172A" strokeOpacity="0.32" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M76 105 C63 136, 54 166, 49 194" fill="none" stroke="#0F172A" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
                {/* Ribbed Bomber Cuff */}
                <path d="M59 98 L78 103 L76 108 L58 103 Z" fill="#1E293B" />
                {/* Natural Curved Left Hand */}
                <path
                  d="M61 101 C58 92, 58 83, 59 79 C59 75, 63 74, 64 78 C64 72, 69 72, 70 77 C70 71, 75 71, 76 77 C76 73, 81 74, 81 80 C84 83, 85 88, 84 93 C83 97, 79 101, 76 103 Z"
                  fill="#DC9872"
                  stroke="#B6704C"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M64 78 L64 87 M70 77 L70 87 M76 77 L75 87" stroke="#B6704C" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M62 93 Q70 90 78 93" stroke="#B6704C" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Right Shoulder-Rooted Arm & Hand covering right eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: 8, y: 14, opacity: 1 }
                      : { rotate: 40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '144px 190px' }}
              >
                <path
                  d="M159 196 C153 166, 139 132, 120 98 L103 103 C117 136, 126 166, 131 196 Z"
                  fill="url(#divakarJacket)"
                />
                <path d="M157 192 C151 164, 138 133, 120 99" fill="none" stroke="#0F172A" strokeOpacity="0.32" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M104 105 C117 136, 126 166, 131 194" fill="none" stroke="#0F172A" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
                <path d="M121 98 L102 103 L104 108 L122 103 Z" fill="#1E293B" />
                {/* Natural Curved Right Hand */}
                <path
                  d="M119 101 C122 92, 122 83, 121 79 C121 75, 117 74, 116 78 C116 72, 111 72, 110 77 C110 71, 105 71, 104 77 C104 73, 99 74, 99 80 C96 83, 95 88, 96 93 C97 97, 101 101, 104 103 Z"
                  fill="#DC9872"
                  stroke="#B6704C"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M116 78 L116 87 M110 77 L110 87 M104 77 L105 87" stroke="#B6704C" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M118 93 Q110 90 102 93" stroke="#B6704C" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Greeting Wave Arm & Open Hand on Sign Up */}
              <motion.g
                initial={false}
                animate={
                  isGreetingWave
                    ? { y: 0, opacity: 1, rotate: prefersReducedMotion ? 0 : [-6, 8, -6] }
                    : { y: 34, rotate: 28, opacity: 0 }
                }
                transition={
                  isGreetingWave
                    ? { rotate: { duration: 1.2, repeat: Infinity, ease: 'easeInOut' }, opacity: { duration: 0.16 } }
                    : { opacity: { duration: 0.08 }, duration: 0.14 }
                }
                style={{ transformOrigin: '142px 188px' }}
              >
                <path
                  d="M128 196 C133 172, 138 148, 141 127 L154 129 C153 152, 150 174, 147 196 Z"
                  fill="url(#divakarJacket)"
                />
                <path d="M129 194 C134 171, 138 148, 141 129" fill="none" stroke="#0F172A" strokeOpacity="0.34" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M140 127 L155 129 L154 134 L140 132 Z" fill="#1E293B" />
                <path
                  d="M141 128 C138 124, 134 119, 136 116 C138 114, 141 117, 142 120 C141 112, 142 106, 144 106 C146 106, 146 112, 146 117 C146 109, 148 104, 150 104 C152 104, 152 110, 151 117 C152 111, 154 107, 156 108 C158 109, 156 114, 155 120 C156 123, 155 127, 153 129 Z"
                  fill="#DC9872"
                  stroke="#B6704C"
                  strokeWidth="1.05"
                  strokeLinejoin="round"
                />
              </motion.g>
            </motion.g>
          </svg>
          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between">
            <span className="text-[11px] font-medium text-white truncate">Divakar</span>
            <span className="text-[10px] text-blue-300">Host</span>
          </div>
        </motion.div>

        {/* Tile 2: Mohan (Speaking) */}
        <motion.div
          className="relative h-28 sm:h-36 lg:h-40 xl:h-44 bg-[#131C29] border border-[#155A96] ring-1 ring-[#155A96]/40 rounded-lg overflow-hidden flex items-end justify-center"
          animate={
            prefersReducedMotion
              ? undefined
              : hasError
                ? { x: [0, 4, -4, 3, -3, 0] }
                : isWatching
                  ? { y: -2 }
                  : { y: 0 }
          }
          transition={{ duration: 0.4 }}
        >
          <svg viewBox="0 0 180 190" preserveAspectRatio="xMidYMax meet" className="w-full h-full" aria-hidden="true">
            <defs>
              <radialGradient id="alexGlow" cx="50%" cy="35%" r="60%">
                <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#131C29" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="mohanJacket" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#29384E" />
                <stop offset="100%" stopColor="#1E293B" />
              </linearGradient>
            </defs>
            <rect width="180" height="190" fill="url(#alexGlow)" />

            <motion.g
              animate={
                prefersReducedMotion
                  ? undefined
                  : isSubmitting
                    ? { y: [0, -3, 0] }
                    : { y: [0, -2.5, 0] }
              }
              transition={{ duration: 3.1, delay: 0.2, repeat: Infinity, ease: 'easeInOut' }}
            >
              {/* Torso */}
              <path d="M20 196 C26 144, 58 134, 90 134 C122 134, 154 144, 160 196 Z" fill="url(#mohanJacket)" />
              <path d="M44 162 Q40 179 38 196" fill="none" stroke="#0F172A" strokeOpacity="0.34" strokeWidth="2" strokeLinecap="round" />
              <path d="M136 162 Q140 179 142 196" fill="none" stroke="#0F172A" strokeOpacity="0.34" strokeWidth="2" strokeLinecap="round" />
              <path d="M74 134 L90 158 L106 134 Z" fill="#155A96" />

              {/* Neck */}
              <rect x="78" y="114" width="24" height="24" rx="10" fill="#C98A68" />

              {/* Headset Band */}
              <path d="M51 82 C51 42, 129 42, 129 82" fill="none" stroke="#3B82F6" strokeWidth="6" strokeLinecap="round" />

              {/* Head */}
              <path d="M56 76 C56 48, 124 48, 124 82 C124 112, 108 124, 90 124 C72 124, 56 112, 56 76 Z" fill="#DDA07D" />

              {/* Hair */}
              <path d="M54 74 C52 46, 86 38, 114 48 C126 54, 128 66, 124 76 C108 62, 74 60, 54 74 Z" fill="#1E293B" />

              {/* Earcups */}
              <rect x="46" y="76" width="12" height="26" rx="5" fill="#0F172A" stroke="#3B82F6" strokeWidth="1.5" />
              <rect x="122" y="76" width="12" height="26" rx="5" fill="#0F172A" stroke="#3B82F6" strokeWidth="1.5" />
              {/* Mic Boom */}
              <path d="M52 96 Q62 114 82 112" fill="none" stroke="#64748B" strokeWidth="2.4" strokeLinecap="round" />
              <circle cx="83" cy="112" r="3" fill="#3B82F6" />

              {/* Eyebrows */}
              <motion.path
                d="M68 77 Q74 73 80 76"
                stroke="#1E293B"
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2 : 0 }}
              />
              <motion.path
                d="M100 76 Q106 73 112 77"
                stroke="#1E293B"
                strokeWidth="2.5"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2 : 0 }}
              />

              {/* Eyes */}
              <motion.g
                animate={{ x: eyeX, y: eyeY, scaleY: prefersReducedMotion ? 1 : [1, 1, 0.1, 1, 1] }}
                transition={{
                  x: { duration: 0.2 },
                  y: { duration: 0.2 },
                  scaleY: { duration: 5.1, repeat: Infinity, times: [0, 0.92, 0.95, 0.98, 1] },
                }}
                style={{ transformOrigin: '90px 88px' }}
              >
                {isPasswordHidden ? (
                  <>
                    <path d="M68 88 Q74 92 80 88" stroke="#0F172A" strokeWidth="2.4" fill="none" strokeLinecap="round" />
                    <path d="M100 88 Q106 92 112 88" stroke="#0F172A" strokeWidth="2.4" fill="none" strokeLinecap="round" />
                  </>
                ) : (
                  <>
                    <circle cx="74" cy="88" r="3.4" fill="#0F172A" />
                    <circle cx="106" cy="88" r="3.4" fill="#0F172A" />
                    <circle cx="75.2" cy="86.8" r="1" fill="#FFFFFF" />
                    <circle cx="107.2" cy="86.8" r="1" fill="#FFFFFF" />
                  </>
                )}
              </motion.g>

              {/* Mouth */}
              {hasError ? (
                <path d="M83 108 Q90 103 97 108" stroke="#8C5139" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              ) : mode === 'register' ? (
                <path d="M80 103 Q90 114 100 103 Z" fill="#FFFFFF" />
              ) : (
                <path d="M81 104 Q90 112 99 104" stroke="#8C5139" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              )}

              {/* Left Shoulder-Rooted Arm & Hand covering left eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: -8, y: 15, opacity: 1 }
                      : { rotate: -40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '36px 190px' }}
              >
                <path
                  d="M21 196 C27 166, 41 132, 60 98 L77 103 C63 136, 54 166, 49 196 Z"
                  fill="url(#mohanJacket)"
                />
                <path d="M23 192 C29 164, 42 133, 60 99" fill="none" stroke="#0F172A" strokeOpacity="0.35" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M76 105 C63 136, 54 166, 49 194" fill="none" stroke="#0F172A" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
                <path d="M59 98 L78 103 L76 108 L58 103 Z" fill="#172030" />
                <path
                  d="M61 101 C58 92, 58 83, 59 79 C59 75, 63 74, 64 78 C64 72, 69 72, 70 77 C70 71, 75 71, 76 77 C76 73, 81 74, 81 80 C84 83, 85 88, 84 93 C83 97, 79 101, 76 103 Z"
                  fill="#DDA07D"
                  stroke="#BA7D5B"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M64 78 L64 87 M70 77 L70 87 M76 77 L75 87" stroke="#BA7D5B" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M62 93 Q70 90 78 93" stroke="#BA7D5B" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Right Shoulder-Rooted Arm & Hand covering right eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: 8, y: 15, opacity: 1 }
                      : { rotate: 40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '144px 190px' }}
              >
                <path
                  d="M159 196 C153 166, 139 132, 120 98 L103 103 C117 136, 126 166, 131 196 Z"
                  fill="url(#mohanJacket)"
                />
                <path d="M157 192 C151 164, 138 133, 120 99" fill="none" stroke="#0F172A" strokeOpacity="0.35" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M104 105 C117 136, 126 166, 131 194" fill="none" stroke="#0F172A" strokeOpacity="0.4" strokeWidth="2" strokeLinecap="round" />
                <path d="M121 98 L102 103 L104 108 L122 103 Z" fill="#172030" />
                <path
                  d="M119 101 C122 92, 122 83, 121 79 C121 75, 117 74, 116 78 C116 72, 111 72, 110 77 C110 71, 105 71, 104 77 C104 73, 99 74, 99 80 C96 83, 95 88, 96 93 C97 97, 101 101, 104 103 Z"
                  fill="#DDA07D"
                  stroke="#BA7D5B"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M116 78 L116 87 M110 77 L110 87 M104 77 L105 87" stroke="#BA7D5B" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M118 93 Q110 90 102 93" stroke="#BA7D5B" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Greeting Wave Arm & Open Hand on Sign Up */}
              <motion.g
                initial={false}
                animate={
                  isGreetingWave
                    ? { y: 0, opacity: 1, rotate: prefersReducedMotion ? 0 : [-6, 8, -6] }
                    : { y: 34, rotate: 28, opacity: 0 }
                }
                transition={
                  isGreetingWave
                    ? { rotate: { duration: 1.2, delay: 0.15, repeat: Infinity, ease: 'easeInOut' }, opacity: { duration: 0.16 } }
                    : { opacity: { duration: 0.08 }, duration: 0.14 }
                }
                style={{ transformOrigin: '142px 188px' }}
              >
                <path
                  d="M128 196 C133 172, 138 148, 141 127 L154 129 C153 152, 150 174, 147 196 Z"
                  fill="url(#mohanJacket)"
                />
                <path d="M129 194 C134 171, 138 148, 141 129" fill="none" stroke="#0F172A" strokeOpacity="0.35" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M140 127 L155 129 L154 134 L140 132 Z" fill="#172030" />
                <path
                  d="M141 128 C138 124, 134 119, 136 116 C138 114, 141 117, 142 120 C141 112, 142 106, 144 106 C146 106, 146 112, 146 117 C146 109, 148 104, 150 104 C152 104, 152 110, 151 117 C152 111, 154 107, 156 108 C158 109, 156 114, 155 120 C156 123, 155 127, 153 129 Z"
                  fill="#DDA07D"
                  stroke="#BA7D5B"
                  strokeWidth="1.05"
                  strokeLinejoin="round"
                />
              </motion.g>
            </motion.g>
          </svg>
          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between">
            <span className="text-[11px] font-medium text-white truncate">Mohan</span>
            <span className="text-[10px] text-emerald-300">Speaking</span>
          </div>
        </motion.div>

        {/* Tile 3: Praveen (Ready) */}
        <motion.div
          className="relative h-28 sm:h-36 lg:h-40 xl:h-44 bg-[#131C29] border border-slate-800 rounded-lg overflow-hidden flex items-end justify-center"
          animate={
            prefersReducedMotion
              ? undefined
              : hasError
                ? { x: [0, -4, 4, -3, 3, 0] }
                : isWatching
                  ? { y: -2 }
                  : { y: 0 }
          }
          transition={{ duration: 0.4 }}
        >
          <svg viewBox="0 0 180 190" preserveAspectRatio="xMidYMax meet" className="w-full h-full" aria-hidden="true">
            <defs>
              <radialGradient id="samGlow" cx="50%" cy="35%" r="60%">
                <stop offset="0%" stopColor="#10B981" stopOpacity="0.18" />
                <stop offset="100%" stopColor="#131C29" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="praveenSweater" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#11877D" />
                <stop offset="100%" stopColor="#0F766E" />
              </linearGradient>
            </defs>
            <rect width="180" height="190" fill="url(#samGlow)" />

            <motion.g
              animate={
                prefersReducedMotion
                  ? undefined
                  : isSubmitting
                    ? { y: [0, -3, 0] }
                    : { y: [0, -2, 0] }
              }
              transition={{ duration: 3.7, delay: 0.4, repeat: Infinity, ease: 'easeInOut' }}
            >
              {/* Sweater */}
              <path d="M20 196 C26 144, 58 134, 90 134 C122 134, 154 144, 160 196 Z" fill="url(#praveenSweater)" />
              <path d="M44 162 Q40 179 38 196" fill="none" stroke="#064E3B" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />
              <path d="M136 162 Q140 179 142 196" fill="none" stroke="#064E3B" strokeOpacity="0.32" strokeWidth="2" strokeLinecap="round" />
              <path d="M72 134 Q90 144 108 134" fill="none" stroke="#99F6E4" strokeWidth="2.5" />

              {/* Neck */}
              <rect x="78" y="114" width="24" height="24" rx="10" fill="#7D4E38" />

              {/* Curly Hair Volume */}
              <circle cx="64" cy="64" r="18" fill="#1E1B18" />
              <circle cx="90" cy="54" r="21" fill="#1E1B18" />
              <circle cx="116" cy="64" r="18" fill="#1E1B18" />
              <circle cx="56" cy="82" r="13" fill="#1E1B18" />
              <circle cx="124" cy="82" r="13" fill="#1E1B18" />

              {/* Head */}
              <path d="M58 76 C58 50, 122 50, 122 82 C122 112, 108 124, 90 124 C72 124, 58 112, 58 76 Z" fill="#8F5B43" />

              {/* Eyebrows */}
              <motion.path
                d="M68 78 Q74 75 80 78"
                stroke="#1E1B18"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2 : 0 }}
              />
              <motion.path
                d="M100 78 Q106 75 112 78"
                stroke="#1E1B18"
                strokeWidth="2.4"
                strokeLinecap="round"
                fill="none"
                animate={{ y: hasError ? 2 : isWatching ? -2 : 0 }}
              />

              {/* Eyes */}
              <motion.g
                animate={{ x: eyeX, y: eyeY, scaleY: prefersReducedMotion ? 1 : [1, 1, 0.1, 1, 1] }}
                transition={{
                  x: { duration: 0.2 },
                  y: { duration: 0.2 },
                  scaleY: { duration: 3.9, repeat: Infinity, times: [0, 0.92, 0.95, 0.98, 1] },
                }}
                style={{ transformOrigin: '90px 88px' }}
              >
                {isPasswordHidden ? (
                  <>
                    <path d="M68 88 Q74 92 80 88" stroke="#1E1B18" strokeWidth="2.4" fill="none" strokeLinecap="round" />
                    <path d="M100 88 Q106 92 112 88" stroke="#1E1B18" strokeWidth="2.4" fill="none" strokeLinecap="round" />
                  </>
                ) : (
                  <>
                    <circle cx="74" cy="88" r="3.4" fill="#1E1B18" />
                    <circle cx="106" cy="88" r="3.4" fill="#1E1B18" />
                    <circle cx="75.2" cy="86.8" r="1" fill="#FFFFFF" />
                    <circle cx="107.2" cy="86.8" r="1" fill="#FFFFFF" />
                  </>
                )}
              </motion.g>

              {/* Smile */}
              {hasError ? (
                <path d="M83 108 Q90 103 97 108" stroke="#3F2316" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              ) : (
                <path d="M81 104 Q90 112 99 104" stroke="#FFFFFF" strokeWidth="2.2" fill="none" strokeLinecap="round" />
              )}

              {/* Left Shoulder-Rooted Arm & Hand covering left eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: -8, y: 15, opacity: 1 }
                      : { rotate: -40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '36px 190px' }}
              >
                <path
                  d="M21 196 C27 166, 41 132, 60 98 L77 103 C63 136, 54 166, 49 196 Z"
                  fill="url(#praveenSweater)"
                />
                <path d="M23 192 C29 164, 42 133, 60 99" fill="none" stroke="#064E3B" strokeOpacity="0.32" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M76 105 C63 136, 54 166, 49 194" fill="none" stroke="#064E3B" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
                <path d="M59 98 L78 103 L76 108 L58 103 Z" fill="#0B5B54" />
                <path
                  d="M61 101 C58 92, 58 83, 59 79 C59 75, 63 74, 64 78 C64 72, 69 72, 70 77 C70 71, 75 71, 76 77 C76 73, 81 74, 81 80 C84 83, 85 88, 84 93 C83 97, 79 101, 76 103 Z"
                  fill="#8F5B43"
                  stroke="#6B402D"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M64 78 L64 87 M70 77 L70 87 M76 77 L75 87" stroke="#6B402D" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M62 93 Q70 90 78 93" stroke="#6B402D" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Right Shoulder-Rooted Arm & Hand covering right eye */}
              <motion.g
                initial={false}
                animate={
                  isPasswordHidden
                    ? { rotate: 0, y: 0, opacity: 1 }
                    : isPasswordPeek
                      ? { rotate: 8, y: 15, opacity: 1 }
                      : { rotate: 40, y: 26, opacity: 0 }
                }
                transition={{ type: 'spring', stiffness: 240, damping: 23 }}
                style={{ transformOrigin: '144px 190px' }}
              >
                <path
                  d="M159 196 C153 166, 139 132, 120 98 L103 103 C117 136, 126 166, 131 196 Z"
                  fill="url(#praveenSweater)"
                />
                <path d="M157 192 C151 164, 138 133, 120 99" fill="none" stroke="#064E3B" strokeOpacity="0.32" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M104 105 C117 136, 126 166, 131 194" fill="none" stroke="#064E3B" strokeOpacity="0.38" strokeWidth="2" strokeLinecap="round" />
                <path d="M121 98 L102 103 L104 108 L122 103 Z" fill="#0B5B54" />
                <path
                  d="M119 101 C122 92, 122 83, 121 79 C121 75, 117 74, 116 78 C116 72, 111 72, 110 77 C110 71, 105 71, 104 77 C104 73, 99 74, 99 80 C96 83, 95 88, 96 93 C97 97, 101 101, 104 103 Z"
                  fill="#8F5B43"
                  stroke="#6B402D"
                  strokeWidth="1.15"
                  strokeLinejoin="round"
                />
                <path d="M116 78 L116 87 M110 77 L110 87 M104 77 L105 87" stroke="#6B402D" strokeWidth="1.05" strokeLinecap="round" />
                <path d="M118 93 Q110 90 102 93" stroke="#6B402D" strokeWidth="1" strokeOpacity="0.45" fill="none" strokeLinecap="round" />
              </motion.g>

              {/* Greeting Wave Arm & Open Hand on Sign Up */}
              <motion.g
                initial={false}
                animate={
                  isGreetingWave
                    ? { y: 0, opacity: 1, rotate: prefersReducedMotion ? 0 : [-6, 8, -6] }
                    : { y: 34, rotate: 28, opacity: 0 }
                }
                transition={
                  isGreetingWave
                    ? { rotate: { duration: 1.2, delay: 0.3, repeat: Infinity, ease: 'easeInOut' }, opacity: { duration: 0.16 } }
                    : { opacity: { duration: 0.08 }, duration: 0.14 }
                }
                style={{ transformOrigin: '142px 188px' }}
              >
                <path
                  d="M128 196 C133 172, 138 148, 141 127 L154 129 C153 152, 150 174, 147 196 Z"
                  fill="url(#praveenSweater)"
                />
                <path d="M129 194 C134 171, 138 148, 141 129" fill="none" stroke="#064E3B" strokeOpacity="0.32" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M140 127 L155 129 L154 134 L140 132 Z" fill="#0B5B54" />
                <path
                  d="M141 128 C138 124, 134 119, 136 116 C138 114, 141 117, 142 120 C141 112, 142 106, 144 106 C146 106, 146 112, 146 117 C146 109, 148 104, 150 104 C152 104, 152 110, 151 117 C152 111, 154 107, 156 108 C158 109, 156 114, 155 120 C156 123, 155 127, 153 129 Z"
                  fill="#8F5B43"
                  stroke="#6B402D"
                  strokeWidth="1.05"
                  strokeLinejoin="round"
                />
              </motion.g>
            </motion.g>
          </svg>
          <div className="absolute inset-x-0 bottom-0 px-2.5 py-1.5 bg-gradient-to-t from-black/80 to-transparent flex items-center justify-between">
            <span className="text-[11px] font-medium text-white truncate">Praveen</span>
            <span className="text-[10px] text-slate-300">Ready</span>
          </div>
        </motion.div>
      </div>

      {/* Live Contextual Status Footer */}
      <div className="px-3.5 py-2 bg-[#0F172A] border-t border-slate-800 flex items-center justify-between gap-3">
        <span className="text-[11px] sm:text-xs text-slate-300 truncate">{statusText}</span>
        <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
          {isPasswordHidden ? 'Shielded' : isWatching ? 'Live' : 'HD 1080p'}
        </span>
      </div>
    </div>
  );
};

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated, onJoinByCode }) => {
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [focusedField, setFocusedField] = useState<FocusField>('none');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login({ email, password });
        setStoredSession(res.user, res.accessToken, res.refreshToken);
        onAuthenticated(res.user);
      } else if (mode === 'register') {
        const res = await api.register({ email, password, fullName, jobTitle: jobTitle || undefined });
        setStoredSession(res.user, res.accessToken, res.refreshToken);
        onAuthenticated(res.user);
      } else if (mode === 'reset-request') {
        const res = await api.requestPasswordReset(email);
        setNotice(res.message);
        setMode('reset-confirm');
      } else {
        await api.confirmPasswordReset(resetToken, password);
        setNotice('Password updated. Sign in with your new credentials.');
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete request.');
    } finally {
      setLoading(false);
    }
  }

  function handleQuickJoin(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = joinCode.trim();
    if (!cleaned) return;
    onJoinByCode(cleaned);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between overflow-x-hidden">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 shrink-0">
            <img
              src="/dmeetly-logo.png"
              alt="DMeetly"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200"
            />
            <span className="font-display text-base sm:text-lg font-semibold text-slate-900 tracking-tight whitespace-nowrap">
              DMeetly
            </span>
          </div>

          <form onSubmit={handleQuickJoin} className="flex items-center gap-2 w-full sm:w-auto">
            <input
              type="text"
              value={joinCode}
              onFocus={() => setFocusedField('code')}
              onBlur={() => setFocusedField('none')}
              onChange={(e) => setJoinCode(e.target.value)}
              placeholder="Enter meeting ID or link"
              aria-label="Meeting ID"
              className="flex-1 min-w-0 sm:w-56 px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96] font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-[#155A96] bg-[#EEF4FA] hover:bg-[#D8E6F4] rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <span>Join Meeting</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 flex items-center justify-center px-4 sm:px-6 py-4 lg:py-5">
        <div className="max-w-6xl w-full grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          {/* Left Column: Professional Showcase + Interactive Animated Characters */}
          <div className="lg:col-span-7 space-y-3.5 min-w-0">
            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[#155A96]">
                Enterprise Video Conferencing
              </p>
              <h1 className="font-display text-2xl sm:text-[28px] xl:text-3xl font-bold text-slate-900 tracking-tight leading-snug max-w-xl">
                Focused team meetings with up to 10 active participants
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-xl">
                Launch instant rooms, schedule team calls, share screens in HD, collaborate in persisted chat, and manage authorized recordings from one unified workspace.
              </p>
            </div>

            {/* Interactive Animated Team Characters Preview */}
            <CharacterStage
              focusedField={focusedField}
              passwordVisible={showPassword}
              hasError={Boolean(error)}
              isSubmitting={loading}
              mode={mode}
            />

            {/* Feature Highlights (Clean Unboxed Editorial Grid) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 pt-2.5 border-t border-slate-200">
              <div>
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-900">
                  <Users className="w-3.5 h-3.5 text-[#155A96] shrink-0" />
                  <span>10-Seat Rooms</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  Waiting lobby admission and host moderation controls.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-900">
                  <MessageSquare className="w-3.5 h-3.5 text-[#155A96] shrink-0" />
                  <span>Persisted Chat</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  Real-time messaging and attendance history saved automatically.
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1.5 text-xs sm:text-sm font-semibold text-slate-900">
                  <Film className="w-3.5 h-3.5 text-[#155A96] shrink-0" />
                  <span>Private Recordings</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                  Host recording with signed playback and retention rules.
                </p>
              </div>
            </div>
          </div>

          {/* Right Column: Full Professional Auth Card (All Options Preserved) */}
          <div className="lg:col-span-5 min-w-0">
            <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 shadow-xs">
              <div className="flex items-center gap-3 mb-4">
                <img
                  src="/dmeetly-logo.png"
                  alt="DMeetly"
                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-lg sm:text-xl font-semibold text-slate-900 truncate">
                    {mode === 'login' && 'Sign in to DMeetly'}
                    {mode === 'register' && 'Create your account'}
                    {mode === 'reset-request' && 'Reset password'}
                    {mode === 'reset-confirm' && 'Enter reset token'}
                  </h2>
                  <p className="text-xs text-slate-500 truncate">
                    {mode === 'login' && 'Access your meetings, recordings, and workspace.'}
                    {mode === 'register' && 'Start hosting and joining DMeetly meetings.'}
                    {mode === 'reset-request' && 'Request a password reset code for your account.'}
                    {mode === 'reset-confirm' && 'Verify your reset token and set a new password.'}
                  </p>
                </div>
              </div>

              {/* Mode Switcher Tabs (Always accessible on Sign In / Create Account) */}
              {(mode === 'login' || mode === 'register') && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-4">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      mode === 'login'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Sign In
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      setError(null);
                      setNotice(null);
                    }}
                    className={`py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                      mode === 'register'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Create Account
                  </button>
                </div>
              )}

              {error && (
                <div role="alert" className="mb-3 px-3.5 py-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md">
                  {error}
                </div>
              )}
              {notice && (
                <div className="mb-3 px-3.5 py-2 text-xs text-[#155A96] bg-[#EEF4FA] border border-[#D8E6F4] rounded-md">
                  {notice}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                {mode === 'register' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full Name
                      </label>
                      <div className="relative">
                        <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                        <input
                          type="text"
                          required
                          minLength={2}
                          value={fullName}
                          onFocus={() => setFocusedField('name')}
                          onBlur={() => setFocusedField('none')}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Jane Doe"
                          className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Title (optional)
                      </label>
                      <input
                        type="text"
                        value={jobTitle}
                        onFocus={() => setFocusedField('title')}
                        onBlur={() => setFocusedField('none')}
                        onChange={(e) => setJobTitle(e.target.value)}
                        placeholder="Engineering Lead"
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                      />
                    </div>
                  </div>
                )}

                {mode !== 'reset-confirm' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="email"
                        required
                        value={email}
                        onFocus={() => setFocusedField('email')}
                        onBlur={() => setFocusedField('none')}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="name@company.com"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                      />
                    </div>
                  </div>
                )}

                {mode === 'reset-confirm' && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Reset Token
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type="text"
                        required
                        value={resetToken}
                        onFocus={() => setFocusedField('code')}
                        onBlur={() => setFocusedField('none')}
                        onChange={(e) => setResetToken(e.target.value)}
                        placeholder="Paste reset token"
                        className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-md font-mono focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                      />
                    </div>
                  </div>
                )}

                {mode !== 'reset-request' && (
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-xs font-medium text-slate-700">
                        {mode === 'reset-confirm' ? 'New Password' : 'Password'}
                      </label>
                      {mode === 'login' && (
                        <button
                          type="button"
                          onClick={() => {
                            setMode('reset-request');
                            setError(null);
                            setNotice(null);
                          }}
                          className="text-xs font-medium text-[#155A96] hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={mode === 'login' ? 1 : 8}
                        value={password}
                        onFocus={() => setFocusedField('password')}
                        onBlur={() => setFocusedField('none')}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={mode === 'register' || mode === 'reset-confirm' ? 'Minimum 8 characters' : 'Enter your password'}
                        className="w-full pl-9 pr-10 py-2 text-sm border border-slate-300 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#155A96]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-2 p-0.5 text-slate-400 hover:text-slate-700"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2 text-sm font-medium text-white bg-[#155A96] hover:bg-[#114878] disabled:opacity-60 rounded-md transition-colors"
                >
                  {loading
                    ? 'Processing...'
                    : mode === 'login'
                      ? 'Sign In'
                      : mode === 'register'
                        ? 'Create Account'
                        : mode === 'reset-request'
                          ? 'Request Reset Code'
                          : 'Update Password'}
                </button>
              </form>

              {/* Secondary Reset & Navigation Actions */}
              <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                {mode === 'login' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('reset-confirm');
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-slate-600 hover:text-[#155A96] hover:underline"
                    >
                      Have a reset token?
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        setError(null);
                        setNotice(null);
                      }}
                      className="font-medium text-[#155A96] hover:underline"
                    >
                      New to DMeetly? Create account
                    </button>
                  </>
                )}
                {mode === 'register' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      setError(null);
                      setNotice(null);
                    }}
                    className="font-medium text-[#155A96] hover:underline"
                  >
                    Already registered? Sign in
                  </button>
                )}
                {(mode === 'reset-request' || mode === 'reset-confirm') && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        setError(null);
                        setNotice(null);
                      }}
                      className="font-medium text-[#155A96] hover:underline"
                    >
                      Back to Sign In
                    </button>
                    {mode === 'reset-request' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset-confirm');
                          setError(null);
                        }}
                        className="text-slate-600 hover:text-[#155A96] hover:underline"
                      >
                        Enter reset token
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="mt-3 flex items-center gap-2 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-[#155A96] shrink-0" />
                <span>Protected with encrypted session tokens and role-based room controls.</span>
              </div>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="max-w-6xl mx-auto py-2.5 px-4 sm:px-6 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
          <span>DMeetly · Enterprise Video Conferencing</span>
          <span className="tabular-nums">Up to 10 active participants per room</span>
        </div>
      </footer>
    </div>
  );
};
