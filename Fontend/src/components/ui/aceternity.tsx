'use client';

import { ArrowUpRight } from 'lucide-react';
import { motion, useMotionTemplate, useMotionValue } from 'motion/react';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import { useState } from 'react';

interface AceternityEyebrowProps {
  children: ReactNode;
  className?: string;
}

/**
 * Clean minimal Aceternity UI eyebrow pill with subtle purple live dot.
 */
export function AceternityEyebrow({
  children,
  className = '',
}: AceternityEyebrowProps) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border border-purple-200/80 bg-purple-50/70 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-purple-700 dark:border-purple-800/70 dark:bg-purple-950/50 dark:text-purple-300 ${className}`}
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-purple-500 opacity-65" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-purple-600 dark:bg-purple-400" />
      </span>
      {children}
    </div>
  );
}

interface AceternityBentoCellProps {
  children: ReactNode;
  className?: string;
}

/**
 * Pattern-free Aceternity UI Architectural Bento Cell with whisper-soft cursor hover spotlight.
 */
export function AceternityBentoCell({
  children,
  className = '',
}: AceternityBentoCellProps) {
  const mouseX = useMotionValue(-999);
  const mouseY = useMotionValue(-999);

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    mouseX.set(event.clientX - rect.left);
    mouseY.set(event.clientY - rect.top);
  };

  const spotlight = useMotionTemplate`radial-gradient(360px circle at ${mouseX}px ${mouseY}px, rgba(147, 51, 234, 0.065), transparent 72%)`;

  return (
    <div
      onMouseMove={handleMouseMove}
      className={`group/cell relative flex flex-col justify-between overflow-hidden p-6 sm:p-8 ${className}`}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/cell:opacity-100"
        style={{ background: spotlight }}
      />
      <div className="relative z-10 flex h-full flex-col justify-between">{children}</div>
    </div>
  );
}

export interface HoverGridItem {
  title: string;
  description: string;
  href: string;
  badge: string;
  icon: ReactNode;
}

interface AceternityHoverGridProps {
  items: HoverGridItem[];
  className?: string;
}

/**
 * Aceternity UI Card Hover Effect 4-column strip with smooth gliding spring hover backdrop.
 */
export function AceternityHoverGrid({
  items,
  className = '',
}: AceternityHoverGridProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 ${className}`}>
      {items.map((item, idx) => (
        <Link
          key={item.title}
          href={item.href}
          onMouseEnter={() => setHoveredIdx(idx)}
          onMouseLeave={() => setHoveredIdx(null)}
          onFocus={() => setHoveredIdx(idx)}
          onBlur={() => setHoveredIdx(null)}
          className="group relative block p-1.5"
        >
          {hoveredIdx === idx && (
            <motion.span
              layoutId="aceternity-hover-bg"
              transition={{ type: 'spring', bounce: 0.2, duration: 0.4 }}
              className="absolute inset-0 rounded-2xl bg-purple-100/80 ring-1 ring-purple-200/70 dark:bg-purple-950/60 dark:ring-purple-800/60"
            />
          )}
          <div className="relative z-10 flex h-full flex-col justify-between rounded-xl border border-slate-200/90 bg-white p-4 transition-colors group-hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:group-hover:border-purple-700">
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-purple-50 text-purple-600 transition-colors group-hover:bg-purple-600 group-hover:text-white dark:bg-purple-950/70 dark:text-purple-300">
                  {item.icon}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {item.badge}
                </span>
              </div>
              <h4 className="font-display mt-3.5 text-sm font-bold text-slate-900 dark:text-white">
                {item.title}
              </h4>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {item.description}
              </p>
            </div>
              <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-purple-600 dark:text-purple-400">
              <span>Open</span>
              <ArrowUpRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </div>
          </div>
        </Link>
      ))}
    </div>
  );
}

interface AceternitySpotlightCardProps {
  children: ReactNode;
  className?: string;
  spotlightColor?: string;
}

/**
 * Pattern-free Aceternity Card Spotlight wrapper with smooth cursor-following purple radial glow.
 */
export function AceternitySpotlightCard({
  children,
  className = '',
  spotlightColor = 'rgba(147, 51, 234, 0.085)',
}: AceternitySpotlightCardProps) {
  const mouseX = useMotionValue(-999);
  const mouseY = useMotionValue(-999);

  const handleMouseMove = (event: MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    mouseX.set(event.clientX - rect.left);
    mouseY.set(event.clientY - rect.top);
  };

  const background = useMotionTemplate`radial-gradient(360px circle at ${mouseX}px ${mouseY}px, ${spotlightColor}, transparent 72%)`;

  return (
    <div
      onMouseMove={handleMouseMove}
      className={`group/spotlight relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white text-slate-900 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-colors hover:border-purple-300/80 dark:border-slate-800/90 dark:bg-slate-900/95 dark:text-slate-100 dark:hover:border-purple-700/70 ${className}`}
    >
      <motion.div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-300 group-hover/spotlight:opacity-100"
        style={{ background }}
      />
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}

interface AceternityObsidianBannerProps {
  children: ReactNode;
  className?: string;
  tone?: 'purple' | 'indigo' | 'rose';
}

const BANNER_GLOWS: Record<NonNullable<AceternityObsidianBannerProps['tone']>, { primary: string; secondary: string }> = {
  purple: {
    primary:
      'bg-[radial-gradient(ellipse_80%_60%_at_78%_30%,rgba(147,51,234,0.42),rgba(124,58,237,0.18)_48%,transparent_76%)]',
    secondary:
      'bg-[radial-gradient(ellipse_60%_50%_at_18%_95%,rgba(168,85,247,0.22),transparent_70%)]',
  },
  indigo: {
    primary:
      'bg-[radial-gradient(ellipse_80%_60%_at_78%_30%,rgba(99,102,241,0.4),rgba(139,92,246,0.18)_48%,transparent_76%)]',
    secondary:
      'bg-[radial-gradient(ellipse_60%_50%_at_18%_95%,rgba(56,189,248,0.18),transparent_70%)]',
  },
  rose: {
    primary:
      'bg-[radial-gradient(ellipse_80%_60%_at_78%_30%,rgba(225,29,72,0.34),rgba(147,51,234,0.22)_48%,transparent_76%)]',
    secondary:
      'bg-[radial-gradient(ellipse_60%_50%_at_18%_95%,rgba(244,63,94,0.18),transparent_70%)]',
  },
};

/**
 * Aceternity Pro #0b0714 obsidian hero banner with luminous horizon glow & beveled glass accents.
 */
export function AceternityObsidianBanner({
  children,
  className = '',
  tone = 'purple',
}: AceternityObsidianBannerProps) {
  const glow = BANNER_GLOWS[tone];

  return (
    <div
      className={`obsidian-banner-compact relative overflow-hidden rounded-2xl border border-white/10 bg-[#0b0714] px-5 py-4 text-white shadow-lg sm:px-6 sm:py-4 ${className}`}
    >
      <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${glow.primary}`} />
      <div aria-hidden="true" className={`pointer-events-none absolute inset-0 ${glow.secondary}`} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#07040e]/60 via-transparent to-[#07040e]/40"
      />

      {/* Beveled translucent diagonal diamond glass accents */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -top-10 right-14 h-24 w-24 rotate-45 rounded-2xl border border-white/10 bg-white/[0.03] shadow-[inset_0_1px_1px_rgba(255,255,255,0.14)]" />
        <div className="absolute top-3 -right-8 h-28 w-28 rotate-45 rounded-2xl border border-white/12 bg-white/[0.035] shadow-[inset_0_1px_1px_rgba(255,255,255,0.16)]" />
        <div className="absolute top-10 right-28 h-20 w-20 rotate-45 rounded-xl border border-white/10 bg-white/[0.025] shadow-[inset_0_1px_1px_rgba(255,255,255,0.12)]" />
      </div>

      <div className="relative z-10">{children}</div>
    </div>
  );
}

export interface ActionDockItem {
  href: string;
  label: string;
  subtitle?: string;
  icon: ReactNode;
  iconClassName?: string;
}

interface AceternityActionDockProps {
  items: ActionDockItem[];
  layoutId?: string;
  columnsClassName?: string;
  className?: string;
}

/**
 * Aceternity Card Hover Effect action strip with spring-animated shared purple backdrop.
 */
export function AceternityActionDock({
  items,
  layoutId = 'dashboard-action-dock',
  columnsClassName = 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6',
  className = '',
}: AceternityActionDockProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  return (
    <div className={`grid gap-2 ${columnsClassName} ${className}`}>
      {items.map((item, idx) => (
        <Link
          key={item.href + item.label}
          href={item.href}
          onMouseEnter={() => setHoveredIdx(idx)}
          onMouseLeave={() => setHoveredIdx(null)}
          onFocus={() => setHoveredIdx(idx)}
          onBlur={() => setHoveredIdx(null)}
          className="group relative block p-1"
        >
          {hoveredIdx === idx && (
            <motion.span
              layoutId={layoutId}
              transition={{ type: 'spring', bounce: 0.2, duration: 0.36 }}
              className="absolute inset-0 rounded-2xl bg-purple-100/80 ring-1 ring-purple-200/70 dark:bg-purple-950/60 dark:ring-purple-800/60"
            />
          )}
          <div className="relative z-10 flex h-full items-center justify-between gap-2 rounded-xl border border-slate-200/85 bg-white px-3 py-2.5 transition-colors group-hover:border-purple-300 dark:border-slate-800 dark:bg-slate-900 dark:group-hover:border-purple-700">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-purple-50 text-purple-600 transition-colors group-hover:bg-purple-600 group-hover:text-white dark:bg-purple-950/70 dark:text-purple-300 ${
                  item.iconClassName ?? ''
                }`}
              >
                {item.icon}
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {item.label}
                </p>
                {item.subtitle && (
                  <p className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                    {item.subtitle}
                  </p>
                )}
              </div>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-purple-600 dark:group-hover:text-purple-400" />
          </div>
        </Link>
      ))}
    </div>
  );
}

export interface SegmentedTabOption<T extends string> {
  value: T;
  label: string;
}

interface AceternitySegmentedTabsProps<T extends string> {
  options: readonly SegmentedTabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  className?: string;
}

/**
 * Animated Aceternity segmented pill switcher with shared-layout spring transition.
 */
export function AceternitySegmentedTabs<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  className = '',
}: AceternitySegmentedTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`inline-flex items-center rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 text-xs dark:border-slate-800 dark:bg-slate-900 ${className}`}
    >
      {options.map((opt) => {
        const isActive = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(opt.value)}
            className={`relative cursor-pointer rounded-lg px-2.5 py-1 font-medium transition-colors ${
              isActive
                ? 'text-slate-950 dark:text-white'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {isActive && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: 'spring', bounce: 0.2, duration: 0.35 }}
                className="absolute inset-0 rounded-lg bg-white shadow-xs ring-1 ring-slate-200/70 dark:bg-slate-800 dark:ring-purple-500/30"
              />
            )}
            <span className="relative z-10">{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
