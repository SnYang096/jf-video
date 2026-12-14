import { JFVideoPlayer, createError } from '../core/player';
import type {
  AdapterHost,
  AnalyticsConfig,
  AuthConfig,
  PlayerAdapter,
  ResolvedSource,
  SourceInput,
  JFVideoPlayerLike,
  JFVideoPlugin,
} from '../core/types';

/** Minimal structural type matching `uni.createVideoContext()` across H5 / Mini Programs / App. */
export interface UniVideoContextLike {
  play(): void;
  pause(): void;
  seek(position: number): void;
  playbackRate?(rate: number): void;
  requestFullScreen?(options?: { direction?: -90 | 0 | 90 }): void;
  exitFullScreen?(): void;
  stop?(): void;
}

export interface UniGlobalLike {
  createVideoContext(videoId: string, componentInstance?: unknown): UniVideoContextLike;
}

/** Declarative props to bind onto UniApp's `<video>` component. */
export interface UniVideoProps {
  id: string;
  src: string;
  poster?: string;
  muted: boolean;
  loop: boolean;
  controls: boolean;
  isLive: boolean;
  headers: Record<string, string>;
}

export interface UniEventLike<T = Record<string, unknown>> {
  detail?: T;
}

/** Event handlers to bind onto UniApp's `<video>` component (@play, @pause, @timeupdate, etc.). */
export interface UniVideoEventHandlers {
  onPlay(): void;
  onPause(): void;
  onEnded(): void;
  onWaiting(): void;
  onTimeUpdate(event?: UniEventLike<{ currentTime?: number; duration?: number }>): void;
  onLoadedMetadata(event?: UniEventLike<{ duration?: number }>): void;
  onProgress(event?: UniEventLike<{ buffered?: number }>): void;
  onFullscreenChange(event?: UniEventLike<{ fullScreen?: boolean; fullscreen?: boolean }>): void;
  onError(event?: UniEventLike<{ errMsg?: string; code?: number; statusCode?: number }>): void;
}

export interface UniAppAdapterOptions {
  /** Matches `<video id="...">` in your UniApp template. */
  videoId: string;
  /** Optional Vue component instance (`this` in Vue 2, `getCurrentInstance()?.proxy` in Vue 3). */
  componentInstance?: unknown;
  /** Optional explicit VideoContext (overrides lazy `uni.createVideoContext` lookup). */
  videoContext?: UniVideoContextLike;
  /** Optional `uni` global override (useful for testing or custom runtimes). */
  uniGlobal?: UniGlobalLike;
  /** Show UniApp native video controls. Default: true. */
  controls?: boolean;
  loop?: boolean;
  /** Fullscreen orientation passed to `requestFullScreen`. */
  fullscreenDirection?: -90 | 0 | 90;
  /** Callback fired whenever `<video>` props change (sync to reactive state in Vue 2 / Vue 3). */
  onPropsChange?: (props: Readonly<UniVideoProps>) => void;
}

export interface CreateUniAppPlayerOptions extends UniAppAdapterOptions {
  source?: SourceInput;
  autoplay?: boolean;
  muted?: boolean;
  volume?: number;
  playbackRate?: number;
  auth?: AuthConfig;
  analytics?: AnalyticsConfig;
  plugins?: JFVideoPlugin[];
}

export interface UniAppPlayer extends JFVideoPlayerLike {
  readonly adapter: UniAppVideoAdapter;
  readonly videoProps: Readonly<UniVideoProps>;
  readonly videoEvents: UniVideoEventHandlers;
  /** Subscribe to `<video>` prop changes; immediately invokes listener with current props. */
  onPropsChange(listener: (props: Readonly<UniVideoProps>) => void): () => void;
  /** Manually bind a `VideoContext` created in `onReady` / `mounted`. */
  bindContext(ctx: UniVideoContextLike | null): void;
  /** Start Douyin-style hold-to-boost playback (default 2x). Call `endLongPressBoost()` on touchend/cancel. */
  startLongPressBoost(boostRate?: number): void;
  /** End hold-to-boost playback and restore previous playback rate. */
  endLongPressBoost(): void;
}

function getGlobalUni(explicit?: UniGlobalLike): UniGlobalLike | null {
  if (explicit) return explicit;
  const g = globalThis as { uni?: UniGlobalLike };
  return g.uni && typeof g.uni.createVideoContext === 'function' ? g.uni : null;
}

function extractHttpStatus(detail?: { code?: number; statusCode?: number; errMsg?: string }): number | undefined {
  if (typeof detail?.statusCode === 'number') return detail.statusCode;
  if (typeof detail?.code === 'number' && (detail.code === 401 || detail.code === 403)) {
    return detail.code;
  }
  const msg = detail?.errMsg ?? '';
  if (/\b401\b/.test(msg)) return 401;
  if (/\b403\b/.test(msg)) return 403;
  return undefined;
}

export class UniAppVideoAdapter implements PlayerAdapter {
  readonly name = 'uniapp';

  private readonly options: UniAppAdapterOptions;
  private host: AdapterHost | null = null;
  private context: UniVideoContextLike | null;
  private readonly propsListeners = new Set<(props: Readonly<UniVideoProps>) => void>();
  private propsState: UniVideoProps;
  private currentVolume = 1;
  private loadGeneration = 0;

  readonly eventHandlers: UniVideoEventHandlers;

  constructor(options: UniAppAdapterOptions) {
    this.options = options;
    this.context = options.videoContext ?? null;
    this.propsState = {
      id: options.videoId,
      src: '',
      poster: undefined,
      muted: false,
      loop: Boolean(options.loop),
      controls: options.controls ?? true,
      isLive: false,
      headers: {},
    };
    if (options.onPropsChange) {
      this.propsListeners.add(options.onPropsChange);
    }

    this.eventHandlers = {
      onPlay: () => {
        this.host?.emitState('playing');
      },
      onPause: () => {
        if (this.host?.getSnapshot().state !== 'ended') {
          this.host?.emitState('paused');
        }
      },
      onEnded: () => {
        this.host?.emitEnded();
      },
      onWaiting: () => {
        const st = this.host?.getSnapshot().state;
        if (st === 'playing' || st === 'loading') {
          this.host?.emitState('buffering');
        }
      },
      onTimeUpdate: (event) => {
        const currentTime = Number(event?.detail?.currentTime);
        const duration = event?.detail?.duration;
        if (Number.isFinite(currentTime)) {
          this.host?.emitTime(
            currentTime,
            typeof duration === 'number' && Number.isFinite(duration) ? duration : undefined,
          );
        }
      },
      onLoadedMetadata: (event) => {
        const duration = Number(event?.detail?.duration);
        if (Number.isFinite(duration) && duration >= 0) {
          this.host?.emitDuration(duration, this.propsState.isLive);
        }
        const st = this.host?.getSnapshot().state;
        if (st === 'loading') {
          this.host?.emitState('ready');
        }
      },
      onProgress: (event) => {
        const pct = Number(event?.detail?.buffered);
        const duration = this.host?.getSnapshot().duration ?? 0;
        if (Number.isFinite(pct) && duration > 0) {
          // UniApp MiniProgram reports `buffered` as percentage (0-100).
          const endSec = pct <= 100 ? (pct / 100) * duration : pct;
          this.host?.emitBuffered(Math.min(duration, Math.max(0, endSec)));
        }
      },
      onFullscreenChange: (event) => {
        const active = Boolean(event?.detail?.fullScreen ?? event?.detail?.fullscreen);
        this.host?.emitFullscreen(active);
      },
      onError: (event) => {
        const detail = event?.detail;
        const httpStatus = extractHttpStatus(detail);
        const isAuth = httpStatus === 401 || httpStatus === 403;
        this.host?.emitError(
          createError(
            isAuth ? 'AUTH_FAILED' : 'NETWORK',
            detail?.errMsg || 'UniApp video playback error.',
            true,
            { httpStatus, cause: detail },
          ),
        );
      },
    };
  }

  get videoProps(): Readonly<UniVideoProps> {
    return this.propsState;
  }

  onPropsChange(listener: (props: Readonly<UniVideoProps>) => void): () => void {
    this.propsListeners.add(listener);
    listener({ ...this.propsState, headers: { ...this.propsState.headers } });
    return () => {
      this.propsListeners.delete(listener);
    };
  }

  bindContext(ctx: UniVideoContextLike | null): void {
    this.context = ctx;
  }

  mount(host: AdapterHost): void {
    this.host = host;
    this.notifyProps();
  }

  async load(source: ResolvedSource): Promise<void> {
    const gen = ++this.loadGeneration;
    const transformed = this.host
      ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'stream' })
      : { url: source.url, headers: source.headers ?? {} };

    if (gen !== this.loadGeneration) return;

    this.propsState = {
      ...this.propsState,
      src: transformed.url,
      poster: source.poster,
      isLive: source.isLive,
      headers: { ...transformed.headers },
    };
    this.notifyProps();
  }

  async play(): Promise<void> {
    this.resolveContext()?.play();
  }

  pause(): void {
    this.resolveContext()?.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    this.resolveContext()?.seek(seconds);
  }

  setVolume(volume: number): void {
    // ponytail: UniApp VideoContext has no programmatic volume API; track logical volume and toggle `muted` when 0.
    this.currentVolume = volume;
    const shouldMute = volume === 0;
    if (shouldMute !== this.propsState.muted) {
      this.propsState = { ...this.propsState, muted: shouldMute };
      this.notifyProps();
    }
    this.host?.emitVolume(this.currentVolume, this.propsState.muted);
  }

  setMuted(muted: boolean): void {
    this.propsState = { ...this.propsState, muted };
    this.notifyProps();
    this.host?.emitVolume(this.currentVolume, muted);
  }

  setPlaybackRate(rate: number): void {
    this.resolveContext()?.playbackRate?.(rate);
    this.host?.emitRate(rate);
  }

  setFullscreen(enabled: boolean): void {
    const ctx = this.resolveContext();
    if (!ctx) return;
    if (enabled) {
      ctx.requestFullScreen?.(
        this.options.fullscreenDirection !== undefined
          ? { direction: this.options.fullscreenDirection }
          : undefined,
      );
    } else {
      ctx.exitFullScreen?.();
    }
  }

  destroy(): void {
    this.loadGeneration += 1;
    this.context?.stop?.();
    this.context?.pause();
    this.context = null;
    this.host = null;
    this.propsListeners.clear();
  }

  private resolveContext(): UniVideoContextLike | null {
    if (this.context) return this.context;
    const uni = getGlobalUni(this.options.uniGlobal);
    if (!uni) return null;
    this.context = uni.createVideoContext(this.options.videoId, this.options.componentInstance);
    return this.context;
  }

  private notifyProps(): void {
    const snapshot: UniVideoProps = {
      ...this.propsState,
      headers: { ...this.propsState.headers },
    };
    for (const listener of [...this.propsListeners]) {
      listener(snapshot);
    }
  }
}

export function createUniAppPlayer(options: CreateUniAppPlayerOptions): UniAppPlayer {
  const adapter = new UniAppVideoAdapter(options);
  const player = new JFVideoPlayer({
    adapter,
    source: options.source,
    autoplay: options.autoplay,
    muted: options.muted,
    volume: options.volume,
    playbackRate: options.playbackRate,
    auth: options.auth,
    analytics: options.analytics,
    plugins: options.plugins,
  });

  let boostActive = false;
  let savedRate = player.snapshot.playbackRate;

  const originalDestroy = player.destroy.bind(player);

  return Object.assign(player, {
    adapter,
    get videoProps(): Readonly<UniVideoProps> {
      return adapter.videoProps;
    },
    get videoEvents(): UniVideoEventHandlers {
      return adapter.eventHandlers;
    },
    onPropsChange(listener: (props: Readonly<UniVideoProps>) => void): () => void {
      return adapter.onPropsChange(listener);
    },
    bindContext(ctx: UniVideoContextLike | null): void {
      adapter.bindContext(ctx);
    },
    startLongPressBoost(boostRate = 2): void {
      const snap = player.snapshot;
      if (boostActive || snap.isLive || (snap.state !== 'playing' && snap.state !== 'buffering')) {
        return;
      }
      boostActive = true;
      savedRate = snap.playbackRate;
      player.setPlaybackRate(boostRate);
    },
    endLongPressBoost(): void {
      if (!boostActive) return;
      boostActive = false;
      player.setPlaybackRate(savedRate);
    },
    destroy(): void {
      boostActive = false;
      originalDestroy();
    },
  });
}
