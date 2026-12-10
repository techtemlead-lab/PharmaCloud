'use client';

import { ChromaFlow, FilmGrain, FlutedGlass, Shader, Swirl } from 'shaders/react';

interface StoreOSPurpleShaderProps {
  isDark?: boolean;
  onReady?: () => void;
  onUnavailable?: () => void;
}

export function StoreOSPurpleShader({
  isDark = false,
  onReady,
  onUnavailable,
}: StoreOSPurpleShaderProps) {
  return (
    <Shader
      className="pointer-events-none absolute inset-0 h-full w-full"
      onReady={onReady}
      onUnavailable={() => onUnavailable?.()}
    >
      <Swirl
        colorA={isDark ? '#0b071a' : '#ffffff'}
        colorB={isDark ? '#3b1578' : '#e2d4ff'}
        detail={1.7}
        blend={isDark ? 48 : 54}
        speed={0.45}
      />
      <ChromaFlow
        baseColor={isDark ? '#140a2b' : '#f6f0ff'}
        upColor={isDark ? '#C084FC' : '#D8B4FE'}
        downColor={isDark ? '#7C3AED' : '#9333EA'}
        leftColor={isDark ? '#A855F7' : '#C084FC'}
        rightColor={isDark ? '#6D28D9' : '#7C3AED'}
        intensity={1.15}
        momentum={13}
        radius={3.5}
      />
      <FlutedGlass
        aberration={0.61}
        angle={31}
        frequency={8}
        highlight={isDark ? 0.16 : 0.12}
        highlightSoftness={0}
        highlightColor={isDark ? '#e9d5ff' : '#ffffff'}
        lightAngle={-90}
        refraction={4}
        shape="rounded"
        softness={1}
        speed={0.15}
      />
      <FilmGrain strength={0.05} />
    </Shader>
  );
}
