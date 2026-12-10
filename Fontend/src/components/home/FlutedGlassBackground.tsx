'use client';

import dynamic from 'next/dynamic';
import { Component, type ReactNode, useEffect, useRef, useState } from 'react';

interface FlutedGlassBackgroundProps {
  isDark?: boolean;
}

const StoreOSPurpleShader = dynamic(
  () => import('./StoreOSPurpleShader').then((mod) => mod.StoreOSPurpleShader),
  { ssr: false }
);

interface ShaderErrorBoundaryProps {
  onError: () => void;
  children: ReactNode;
}

interface ShaderErrorBoundaryState {
  hasError: boolean;
}

class ShaderErrorBoundary extends Component<
  ShaderErrorBoundaryProps,
  ShaderErrorBoundaryState
> {
  state: ShaderErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ShaderErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch() {
    this.props.onError();
  }

  render() {
    if (this.state.hasError) return null;
    return this.props.children;
  }
}

const VERTEX_SHADER_SOURCE = `
  attribute vec2 aPosition;
  void main() {
    gl_Position = vec4(aPosition, 0.0, 1.0);
  }
`;

// Angle-corrected WebGL fallback matching StoreOS's 31 deg "/" diagonal fluted glass
const FRAGMENT_SHADER_SOURCE = `
  precision highp float;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform vec2 uMouse;
  uniform float uMouseActive;
  uniform float uDark;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise2D(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);

    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));

    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  float fbm3(vec2 p) {
    float value = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      value += amp * noise2D(p);
      p = p * 2.02 + vec2(11.3, 7.7);
      amp *= 0.5;
    }
    return value;
  }

  float softBloom(vec2 uv, vec2 center, vec2 radii, float aspect) {
    vec2 d = (uv - center) * vec2(aspect, 1.0) / radii;
    return exp(-dot(d, d) * 1.45);
  }

  vec3 sampleBackdrop(vec2 sampleUv, float aspect) {
    float t = uTime * 0.14;

    // Layer 1: Swirl / cloud base (detail ~ 1.7)
    vec2 swirlUv = sampleUv * vec2(aspect * 1.7, 1.7);
    float warp = fbm3(swirlUv + vec2(t * 0.22, -t * 0.16));
    float cloud = fbm3(swirlUv * 1.25 + vec2(warp * 0.65 - t * 0.12, warp * 0.45 + t * 0.14));

    vec3 lightBase = mix(
      vec3(1.0, 1.0, 1.0),
      vec3(0.898, 0.847, 1.0), // #e5d8ff soft luminous lavender
      smoothstep(0.22, 0.86, cloud)
    );
    vec3 darkBase = mix(
      vec3(0.043, 0.027, 0.102), // #0b071a
      vec3(0.231, 0.082, 0.471), // #3b1578
      smoothstep(0.18, 0.88, cloud)
    );
    vec3 baseColor = mix(lightBase, darkBase, uDark);

    // Layer 2: Ambient + pointer-reactive ChromaFlow-style purple blooms
    vec2 centerViolet = vec2(0.80 + 0.06 * sin(t * 0.8), 0.70 + 0.06 * cos(t * 0.7));
    vec2 centerAmethyst = vec2(0.18 + 0.06 * cos(t * 0.7), 0.34 + 0.07 * sin(t * 0.85));
    vec2 centerOrchid = vec2(0.52 + 0.08 * sin(t * 0.6 + 1.2), 0.24 + 0.06 * cos(t * 0.7));

    float bViolet = softBloom(sampleUv, centerViolet, vec2(0.54, 0.44), aspect);
    float bAmethyst = softBloom(sampleUv, centerAmethyst, vec2(0.56, 0.46), aspect);
    float bOrchid = softBloom(sampleUv, centerOrchid, vec2(0.68, 0.36), aspect);
    float bMouse = softBloom(sampleUv, uMouse, vec2(0.36, 0.32), aspect) * uMouseActive;

    vec3 colViolet = vec3(0.486, 0.227, 0.929);   // #7C3AED
    vec3 colAmethyst = vec3(0.576, 0.200, 0.918); // #9333EA
    vec3 colOrchid = vec3(0.753, 0.518, 0.988);   // #C084FC
    vec3 colLilac = vec3(0.847, 0.706, 0.996);    // #D8B4FE

    float lightScale = 0.28 + 0.20 * smoothstep(0.80, 0.15, sampleUv.y);
    float darkScale = 0.52 + 0.18 * cloud;
    float s = mix(lightScale, darkScale, uDark);

    vec3 color = baseColor;
    color = mix(color, colViolet, clamp(bViolet * 0.54 * s, 0.0, 0.68));
    color = mix(color, colAmethyst, clamp(bAmethyst * 0.50 * s, 0.0, 0.65));
    color = mix(color, colOrchid, clamp(bOrchid * 0.58 * s, 0.0, 0.70));
    color = mix(color, mix(colLilac, colAmethyst, 0.35), clamp(bMouse * mix(0.48, 0.68, uDark), 0.0, 0.72));

    return color;
  }

  void main() {
    vec2 uv = gl_FragCoord.xy / max(uResolution, vec2(1.0));
    float aspect = uResolution.x / max(uResolution.y, 1.0);

    // Layer 3: 31 deg "/" diagonal flutes matching storeos.dev (frequency ~ 8 along longest axis)
    vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
    float theta = radians(31.0);
    float c = cos(theta);
    float s = sin(theta);
    vec2 perp = vec2(c, -s);

    float fluteCoord = dot(p, perp);
    float longestFactor = 8.0 / max(aspect, 1.0);
    float cell = fract(fluteCoord * longestFactor + uTime * 0.015);

    float x = cell * 2.0 - 1.0;
    float cyl = sin(x * 1.5707963);
    float seam = 1.0 - smoothstep(0.0, 0.045, cell) * smoothstep(1.0, 0.955, cell);
    float bodyMask = 1.0 - seam;

    // Rounded cylindrical refraction (refraction: 4) + chromatic aberration (aberration: 0.61)
    vec2 baseRefract = perp * (cyl * 0.064) / vec2(aspect, 1.0);
    vec2 aberration = perp * (cyl * 0.011) / vec2(aspect, 1.0);

    vec2 uvR = clamp(uv + baseRefract + aberration * 1.15, 0.0, 1.0);
    vec2 uvG = clamp(uv + baseRefract, 0.0, 1.0);
    vec2 uvB = clamp(uv + baseRefract - aberration * 1.25, 0.0, 1.0);

    vec3 color = vec3(
      sampleBackdrop(uvR, aspect).r,
      sampleBackdrop(uvG, aspect).g,
      sampleBackdrop(uvB, aspect).b
    );

    // Prismatic purple/lavender/orchid dispersion fringe at flute curvature shoulders
    float prismEdge = pow(abs(x), 3.4) * bodyMask;
    vec3 prismTint = mix(
      vec3(0.76, 0.64, 1.0),
      vec3(0.92, 0.58, 0.99),
      0.5 + 0.5 * cyl
    );
    color = mix(color, prismTint, prismEdge * mix(0.18, 0.26, uDark));

    // Tight crisp architectural white specular highlight (highlightSoftness: 0, lightAngle: -90)
    float crispEdge = smoothstep(0.68, 0.95, x) * bodyMask;
    float broadSheen = smoothstep(-0.1, 0.85, x) * bodyMask * 0.08;
    float shadowTrough = smoothstep(-0.15, -0.94, x) * bodyMask;

    vec3 specColor = mix(vec3(1.0, 0.995, 1.0), vec3(0.88, 0.80, 1.0), uDark);
    color += specColor * (crispEdge * mix(0.28, 0.22, uDark) + broadSheen);

    vec3 troughColor = mix(vec3(0.83, 0.78, 0.95), vec3(0.02, 0.01, 0.06), uDark);
    color = mix(color, troughColor, shadowTrough * mix(0.22, 0.34, uDark));

    // Crisp seam edge separation
    color += specColor * seam * mix(0.18, 0.14, uDark);

    // Layer 4: Subtle film grain (strength: 0.05)
    float grain = (hash21(gl_FragCoord.xy + fract(uTime * 13.7) * 100.0) - 0.5) * 0.045;
    color = clamp(color + grain, 0.0, 1.0);

    gl_FragColor = vec4(color, 1.0);
  }
`;

function compileShader(
  gl: WebGLRenderingContext,
  type: number,
  source: string
): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

type GpuMode = 'checking' | 'webgpu' | 'fallback';

export function FlutedGlassBackground({ isDark = false }: FlutedGlassBackgroundProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const darkRef = useRef(isDark);
  const [gpuMode, setGpuMode] = useState<GpuMode>('checking');
  const [shaderReady, setShaderReady] = useState(false);
  const [webglReady, setWebglReady] = useState(true);

  useEffect(() => {
    darkRef.current = isDark;
  }, [isDark]);

  // Probe real WebGPU adapter availability + prefers-reduced-motion on client
  useEffect(() => {
    let cancelled = false;

    const motionQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    if (motionQuery?.matches) {
      setGpuMode('fallback');
      return;
    }

    async function probeWebGpu() {
      try {
        if (typeof navigator === 'undefined' || !('gpu' in navigator)) {
          if (!cancelled) setGpuMode('fallback');
          return;
        }
        const gpu = (navigator as Navigator & {
          gpu?: { requestAdapter: () => Promise<unknown | null> };
        }).gpu;
        const adapter = await gpu?.requestAdapter();
        if (!cancelled) {
          setGpuMode(adapter ? 'webgpu' : 'fallback');
        }
      } catch {
        if (!cancelled) setGpuMode('fallback');
      }
    }

    void probeWebGpu();

    const handleMotionChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setGpuMode('fallback');
        setShaderReady(false);
      } else {
        void probeWebGpu();
      }
    };

    motionQuery?.addEventListener('change', handleMotionChange);
    return () => {
      cancelled = true;
      motionQuery?.removeEventListener('change', handleMotionChange);
    };
  }, []);

  // Run upgraded angle-corrected WebGL fallback whenever shaders/react WebGPU is not active
  const showWebglFallback = gpuMode !== 'webgpu' || !shaderReady;

  useEffect(() => {
    if (!showWebglFallback) return;

    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const contextOptions: WebGLContextAttributes = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    };

    const gl =
      (canvas.getContext('webgl2', contextOptions) as WebGLRenderingContext | null) ||
      (canvas.getContext('webgl', contextOptions) as WebGLRenderingContext | null) ||
      (canvas.getContext('experimental-webgl', contextOptions) as WebGLRenderingContext | null);

    if (!gl) {
      setWebglReady(false);
      return;
    }

    const vertexShader = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vertexShader || !fragmentShader) {
      if (vertexShader) gl.deleteShader(vertexShader);
      if (fragmentShader) gl.deleteShader(fragmentShader);
      setWebglReady(false);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      setWebglReady(false);
      return;
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);
    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
      setWebglReady(false);
      return;
    }

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const aPositionLoc = gl.getAttribLocation(program, 'aPosition');
    const uResolutionLoc = gl.getUniformLocation(program, 'uResolution');
    const uTimeLoc = gl.getUniformLocation(program, 'uTime');
    const uMouseLoc = gl.getUniformLocation(program, 'uMouse');
    const uMouseActiveLoc = gl.getUniformLocation(program, 'uMouseActive');
    const uDarkLoc = gl.getUniformLocation(program, 'uDark');

    gl.useProgram(program);
    gl.enableVertexAttribArray(aPositionLoc);
    gl.vertexAttribPointer(aPositionLoc, 2, gl.FLOAT, false, 0, 0);

    const motionQuery =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;

    let reducedMotion = motionQuery?.matches ?? false;
    let rafId = 0;
    let disposed = false;
    let targetMouseX = 0.52;
    let targetMouseY = 0.56;
    let currentMouseX = 0.52;
    let currentMouseY = 0.56;
    let targetMouseActive = 0;
    let currentMouseActive = 0;
    let currentDark = darkRef.current ? 1 : 0;
    const startTime = performance.now();

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.floor(rect.width * dpr));
      const height = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
    };

    const drawFrame = (now: number) => {
      if (disposed) return;

      const targetDark = darkRef.current ? 1 : 0;
      if (reducedMotion) {
        currentDark = targetDark;
        currentMouseX = targetMouseX;
        currentMouseY = targetMouseY;
        currentMouseActive = 0;
      } else {
        currentDark += (targetDark - currentDark) * 0.08;
        currentMouseX += (targetMouseX - currentMouseX) * 0.06;
        currentMouseY += (targetMouseY - currentMouseY) * 0.06;
        currentMouseActive += (targetMouseActive - currentMouseActive) * 0.05;
      }

      const elapsed = reducedMotion ? 0 : (now - startTime) * 0.001;

      gl.useProgram(program);
      gl.uniform2f(uResolutionLoc, canvas.width, canvas.height);
      gl.uniform1f(uTimeLoc, elapsed);
      gl.uniform2f(uMouseLoc, currentMouseX, currentMouseY);
      gl.uniform1f(uMouseActiveLoc, currentMouseActive);
      gl.uniform1f(uDarkLoc, currentDark);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    };

    const tick = (now: number) => {
      if (disposed || reducedMotion) return;
      drawFrame(now);
      rafId = window.requestAnimationFrame(tick);
    };

    updateSize();
    drawFrame(performance.now());
    if (!reducedMotion) {
      rafId = window.requestAnimationFrame(tick);
    }

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            updateSize();
            if (reducedMotion) {
              drawFrame(performance.now());
            }
          })
        : null;
    resizeObserver?.observe(container);

    const handlePointerMove = (event: PointerEvent) => {
      if (reducedMotion) return;
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const inBounds =
        event.clientX >= rect.left &&
        event.clientX <= rect.right &&
        event.clientY >= rect.top &&
        event.clientY <= rect.bottom;
      if (!inBounds) {
        targetMouseActive = 0;
        return;
      }
      targetMouseX = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
      targetMouseY = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top) / rect.height));
      targetMouseActive = 1;
    };

    const handlePointerLeave = () => {
      targetMouseActive = 0;
    };

    const handleMotionChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      drawFrame(performance.now());
      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeave);
    motionQuery?.addEventListener('change', handleMotionChange);

    let themeCheckTimer = 0;
    if (reducedMotion) {
      themeCheckTimer = window.setInterval(() => {
        if ((darkRef.current ? 1 : 0) !== currentDark) {
          drawFrame(performance.now());
        }
      }, 250);
    }

    return () => {
      disposed = true;
      if (rafId) window.cancelAnimationFrame(rafId);
      if (themeCheckTimer) window.clearInterval(themeCheckTimer);
      resizeObserver?.disconnect();
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeave);
      motionQuery?.removeEventListener('change', handleMotionChange);
      if (buffer) gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);
    };
  }, [showWebglFallback]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden bg-[#f3edff] dark:bg-[#0b071a]"
    >
      {/* Instant SSR / No-GPU CSS Fluted Purple Glass Fallback (Light Mode, 121deg "/" ribs) */}
      <div
        className="absolute inset-0 dark:hidden"
        style={{
          backgroundImage: [
            'repeating-linear-gradient(121deg, rgba(255,255,255,0.72) 0px, rgba(255,255,255,0.12) 22px, rgba(167,139,250,0.18) 54px, rgba(124,58,237,0.08) 72px, rgba(255,255,255,0.68) 78px)',
            'radial-gradient(ellipse 55% 48% at 78% 28%, rgba(124,58,237,0.34), transparent 70%)',
            'radial-gradient(ellipse 56% 50% at 20% 68%, rgba(147,51,234,0.32), transparent 72%)',
            'radial-gradient(ellipse 68% 42% at 50% 78%, rgba(192,132,252,0.42), transparent 70%)',
            'radial-gradient(ellipse 46% 38% at 24% 18%, rgba(196,181,253,0.48), transparent 72%)',
          ].join(', '),
        }}
      />

      {/* Instant SSR / No-GPU CSS Fluted Purple Glass Fallback (Dark Mode, 121deg "/" ribs) */}
      <div
        className="absolute inset-0 hidden dark:block"
        style={{
          backgroundImage: [
            'repeating-linear-gradient(121deg, rgba(216,180,254,0.14) 0px, rgba(124,58,237,0.04) 26px, rgba(10,6,24,0.36) 56px, rgba(167,139,250,0.12) 76px)',
            'radial-gradient(ellipse 55% 48% at 78% 28%, rgba(124,58,237,0.42), transparent 70%)',
            'radial-gradient(ellipse 56% 50% at 20% 68%, rgba(147,51,234,0.38), transparent 72%)',
            'radial-gradient(ellipse 68% 42% at 50% 78%, rgba(192,132,252,0.28), transparent 70%)',
            'radial-gradient(ellipse 46% 38% at 24% 18%, rgba(139,92,246,0.32), transparent 72%)',
          ].join(', '),
        }}
      />

      {/* Angle-Corrected WebGL Fallback Canvas (shown when WebGPU unavailable or initializing) */}
      {showWebglFallback && webglReady && (
        <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      )}

      {/* Primary StoreOS Engine: shaders/react WebGPU 4-Layer Pipeline in Purple */}
      {gpuMode === 'webgpu' && (
        <ShaderErrorBoundary
          onError={() => {
            setShaderReady(false);
            setGpuMode('fallback');
          }}
        >
          <StoreOSPurpleShader
            isDark={isDark}
            onReady={() => setShaderReady(true)}
            onUnavailable={() => {
              setShaderReady(false);
              setGpuMode('fallback');
            }}
          />
        </ShaderErrorBoundary>
      )}

      {/* Seamless Bottom Dissolve into Page Surface */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent via-white/70 to-white dark:via-slate-950/70 dark:to-slate-950" />
    </div>
  );
}
