import { JFVideoPlayer, createError } from '../core/player';
import type {
  AdapterHost,
  AnalyticsConfig,
  AuthConfig,
  PlayerAdapter,
  QualityLevel,
  ResolvedSource,
  SourceInput,
  JFVideoPlayerLike,
  JFVideoPlugin,
} from '../core/types';

/** Structural ref contract matching `react-native-video` (v5 & v6). */
export interface RNVideoRefLike {
  seek(time: number, tolerance?: number): void;
  resume?(): void;
  pause?(): void;
  presentFullscreenPlayer?(): void;
  dismissFullscreenPlayer?(): void;
  enterPictureInPicture?(): void;
  exitPictureInPicture?(): void;
}

export interface RNVideoTrackLike {
  trackId?: number | string;
  index?: number;
  width?: number;
  height?: number;
  bitrate?: number;
  title?: string;
}

export interface RNSelectedVideoTrack {
  type: 'auto' | 'resolution' | 'index' | 'disabled';
  value?: number;
}

export interface RNVideoSourceProp {
  uri: string;
  headers?: Record<string, string>;
  type?: string;
}

/** Declarative props spread directly onto `<Video {...videoProps} />` from `react-native-video`. */
export interface RNVideoProps {
  source?: RNVideoSourceProp;
  paused: boolean;
  volume: number;
  muted: boolean;
  rate: number;
  poster?: string;
  repeat: boolean;
  controls: boolean;
  fullscreen: boolean;
  pictureInPicture: boolean;
  selectedVideoTrack?: RNSelectedVideoTrack;
}

/** Event handlers spread directly onto `<Video {...videoHandlers} />` from `react-native-video`. */
export interface RNVideoEventHandlers {
  onLoadStart(): void;
  onLoad(data: {
    duration?: number;
    currentTime?: number;
    videoTracks?: RNVideoTrackLike[];
  }): void;
  onProgress(data: {
    currentTime: number;
    playableDuration?: number;
    seekableDuration?: number;
  }): void;
  onBuffer(data: { isBuffering: boolean }): void;
  onEnd(): void;
  onError(data: {
    error?: {
      code?: number | string;
      errorCode?: number | string;
      errorString?: string;
      localizedDescription?: string;
      httpStatus?: number;
    };
  }): void;
  onPlaybackRateChange(data: { playbackRate: number }): void;
  onPlaybackStateChanged(data: { isPlaying: boolean; isSeeking?: boolean }): void;
  onFullscreenPlayerDidPresent(): void;
  onFullscreenPlayerDidDismiss(): void;
  onPictureInPictureStatusChanged(data: { isActive: boolean }): void;
}

export interface RNAdapterOptions {
  /** Show native platform controls. Default: false (custom RN UI). */
  controls?: boolean;
  /** Repeat video on completion. Default: false. */
  loop?: boolean;
  /** Enable PiP support prop on `<Video>`. Default: true. */
  pictureInPicture?: boolean;
  /** Callback fired whenever `<Video>` props update (connect to React `useState`). */
  onPropsChange?: (props: Readonly<RNVideoProps>) => void;
}

export interface CreateRNPlayerOptions extends RNAdapterOptions {
  source?: SourceInput;
  autoplay?: boolean;
  muted?: boolean;
  volume?: number;
  playbackRate?: number;
  auth?: AuthConfig;
  analytics?: AnalyticsConfig;
  plugins?: JFVideoPlugin[];
}

export interface RNPlayer extends JFVideoPlayerLike {
  readonly adapter: RNVideoAdapter;
  readonly videoProps: Readonly<RNVideoProps>;
  readonly videoHandlers: RNVideoEventHandlers;
  /** Subscribe to `<Video>` prop changes; immediately emits current props. */
  onPropsChange(listener: (props: Readonly<RNVideoProps>) => void): () => void;
  /** Pass directly to `<Video ref={player.bindRef} />`. */
  bindRef(ref: RNVideoRefLike | null): void;
  /** Start Douyin-style hold-to-boost playback (default 2x). Wire to `Pressable.onLongPress`. */
  startLongPressBoost(boostRate?: number): void;
  /** End hold-to-boost playback and restore previous rate. Wire to `Pressable.onPressOut`. */
  endLongPressBoost(): void;
}

function formatTrackLabel(track: RNVideoTrackLike, idx: number): string {
  if (track.title) return track.title;
  if (track.height) return `${track.height}p`;
  if (track.bitrate) return `${Math.round(track.bitrate / 1000)} kbps`;
  return `Level ${idx + 1}`;
}

function extractRnHttpStatus(err?: {
  code?: number | string;
  errorCode?: number | string;
  errorString?: string;
  localizedDescription?: string;
  httpStatus?: number;
}): number | undefined {
  if (typeof err?.httpStatus === 'number') return err.httpStatus;
  const numericCode = Number(err?.code ?? err?.errorCode);
  if (numericCode === 401 || numericCode === 403) return numericCode;
  const text = `${err?.errorString ?? ''} ${err?.localizedDescription ?? ''}`;
  if (/\b401\b/.test(text)) return 401;
  if (/\b403\b/.test(text)) return 403;
  return undefined;
}

export class RNVideoAdapter implements PlayerAdapter {
  readonly name = 'react-native';

  private host: AdapterHost | null = null;
  private videoRef: RNVideoRefLike | null = null;
  private readonly propsListeners = new Set<(props: Readonly<RNVideoProps>) => void>();
  private propsState: RNVideoProps;
  private videoTracks: RNVideoTrackLike[] = [];
  private loadGeneration = 0;

  readonly eventHandlers: RNVideoEventHandlers;

  constructor(options: RNAdapterOptions = {}) {
    this.propsState = {
      source: undefined,
      paused: true,
      volume: 1,
      muted: false,
      rate: 1,
      poster: undefined,
      repeat: Boolean(options.loop),
      controls: Boolean(options.controls),
      fullscreen: false,
      pictureInPicture: options.pictureInPicture ?? true,
      selectedVideoTrack: { type: 'auto' },
    };

    if (options.onPropsChange) {
      this.propsListeners.add(options.onPropsChange);
    }

    this.eventHandlers = {
      onLoadStart: () => {
        if (this.host?.getSnapshot().source) {
          this.host.emitState('loading');
        }
      },
      onLoad: (data) => {
        const duration = typeof data.duration === 'number' ? data.duration : Number.NaN;
        const isLive = !Number.isFinite(duration) || duration <= 0;
        this.host?.emitDuration(Number.isFinite(duration) ? duration : Number.POSITIVE_INFINITY, isLive);

        const hasMultiSource = Boolean(
          this.host?.getSnapshot().source?.sources &&
            (this.host.getSnapshot().source?.sources?.length ?? 0) > 0,
        );
        if (!hasMultiSource && Array.isArray(data.videoTracks) && data.videoTracks.length > 0) {
          this.videoTracks = data.videoTracks;
          const levels: QualityLevel[] = data.videoTracks.map((track, idx) => ({
            index: idx,
            label: formatTrackLabel(track, idx),
            height: track.height,
            width: track.width,
            bitrate: track.bitrate,
          }));
          this.host?.emitLevels(levels, -1);
        }

        const st = this.host?.getSnapshot().state;
        if (st === 'loading' || st === 'buffering') {
          this.host?.emitState(this.propsState.paused ? 'ready' : 'playing');
        }
      },
      onProgress: (data) => {
        const duration =
          typeof data.seekableDuration === 'number' && data.seekableDuration > 0
            ? data.seekableDuration
            : undefined;
        this.host?.emitTime(data.currentTime, duration);
        if (typeof data.playableDuration === 'number' && Number.isFinite(data.playableDuration)) {
          this.host?.emitBuffered(data.playableDuration);
        }
      },
      onBuffer: ({ isBuffering }) => {
        if (isBuffering && !this.propsState.paused) {
          this.host?.emitState('buffering');
        } else if (!isBuffering && !this.propsState.paused) {
          this.host?.emitState('playing');
        }
      },
      onEnd: () => {
        if (!this.propsState.repeat) {
          this.updateProps({ paused: true });
        }
        this.host?.emitEnded();
      },
      onError: (data) => {
        const err = data?.error;
        const httpStatus = extractRnHttpStatus(err);
        const isAuth = httpStatus === 401 || httpStatus === 403;
        const message =
          err?.localizedDescription || err?.errorString || 'React Native video playback error.';
        this.host?.emitError(
          createError(isAuth ? 'AUTH_FAILED' : 'NETWORK', message, true, {
            httpStatus,
            cause: data,
          }),
        );
      },
      onPlaybackRateChange: ({ playbackRate }) => {
        // react-native-video emits rate=0 when paused; ignore 0 for playbackRate tracking.
        if (playbackRate > 0) {
          this.host?.emitRate(playbackRate);
        }
      },
      onPlaybackStateChanged: ({ isPlaying }) => {
        const st = this.host?.getSnapshot().state;
        if (isPlaying) {
          this.host?.emitState('playing');
        } else if (st === 'playing' || st === 'buffering') {
          this.host?.emitState('paused');
        }
      },
      onFullscreenPlayerDidPresent: () => {
        this.updateProps({ fullscreen: true });
        this.host?.emitFullscreen(true);
      },
      onFullscreenPlayerDidDismiss: () => {
        this.updateProps({ fullscreen: false });
        this.host?.emitFullscreen(false);
      },
      onPictureInPictureStatusChanged: ({ isActive }) => {
        this.host?.emitPip(Boolean(isActive));
      },
    };
  }

  get videoProps(): Readonly<RNVideoProps> {
    return this.propsState;
  }

  onPropsChange(listener: (props: Readonly<RNVideoProps>) => void): () => void {
    this.propsListeners.add(listener);
    listener(this.cloneProps());
    return () => {
      this.propsListeners.delete(listener);
    };
  }

  bindRef(ref: RNVideoRefLike | null): void {
    this.videoRef = ref;
  }

  mount(host: AdapterHost): void {
    this.host = host;
    this.notifyProps();
  }

  async load(source: ResolvedSource): Promise<void> {
    const gen = ++this.loadGeneration;
    this.videoTracks = [];

    const transformed = this.host
      ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'stream' })
      : { url: source.url, headers: source.headers ?? {} };

    if (gen !== this.loadGeneration) return;

    const rnSource: RNVideoSourceProp = {
      uri: transformed.url,
      ...(Object.keys(transformed.headers).length > 0 ? { headers: transformed.headers } : {}),
      ...(source.format === 'hls' ? { type: 'm3u8' } : {}),
    };

    this.updateProps({
      source: rnSource,
      poster: source.poster,
      selectedVideoTrack: { type: 'auto' },
    });
  }

  async play(): Promise<void> {
    this.updateProps({ paused: false });
    this.videoRef?.resume?.();
    const st = this.host?.getSnapshot().state;
    if (st === 'ready' || st === 'paused' || st === 'ended') {
      this.host?.emitState('playing');
    }
  }

  pause(): void {
    this.updateProps({ paused: true });
    this.videoRef?.pause?.();
    if (this.host?.getSnapshot().state !== 'ended') {
      this.host?.emitState('paused');
    }
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    this.videoRef?.seek(seconds);
  }

  setVolume(volume: number): void {
    this.updateProps({ volume });
    this.host?.emitVolume(volume, this.propsState.muted);
  }

  setMuted(muted: boolean): void {
    this.updateProps({ muted });
    this.host?.emitVolume(this.propsState.volume, muted);
  }

  setPlaybackRate(rate: number): void {
    this.updateProps({ rate });
    this.host?.emitRate(rate);
  }

  setLevel(index: number): void {
    if (index < 0) {
      this.updateProps({ selectedVideoTrack: { type: 'auto' } });
      this.host?.emitLevelChange(-1);
      return;
    }
    const track = this.videoTracks[index];
    if (!track) return;
    const selectedVideoTrack: RNSelectedVideoTrack = track.height
      ? { type: 'resolution', value: track.height }
      : { type: 'index', value: track.index ?? index };
    this.updateProps({ selectedVideoTrack });
    this.host?.emitLevelChange(index);
  }

  setFullscreen(enabled: boolean): void {
    this.updateProps({ fullscreen: enabled });
    if (enabled) {
      this.videoRef?.presentFullscreenPlayer?.();
    } else {
      this.videoRef?.dismissFullscreenPlayer?.();
    }
    this.host?.emitFullscreen(enabled);
  }

  setPip(enabled: boolean): void {
    if (enabled) {
      this.videoRef?.enterPictureInPicture?.();
    } else {
      this.videoRef?.exitPictureInPicture?.();
    }
  }

  destroy(): void {
    this.loadGeneration += 1;
    this.videoRef?.pause?.();
    this.videoRef = null;
    this.videoTracks = [];
    this.host = null;
    this.propsListeners.clear();
  }

  private updateProps(patch: Partial<RNVideoProps>): void {
    this.propsState = { ...this.propsState, ...patch };
    this.notifyProps();
  }

  private cloneProps(): RNVideoProps {
    return {
      ...this.propsState,
      source: this.propsState.source
        ? {
            ...this.propsState.source,
            headers: this.propsState.source.headers
              ? { ...this.propsState.source.headers }
              : undefined,
          }
        : undefined,
      selectedVideoTrack: this.propsState.selectedVideoTrack
        ? { ...this.propsState.selectedVideoTrack }
        : undefined,
    };
  }

  private notifyProps(): void {
    const snapshot = this.cloneProps();
    for (const listener of [...this.propsListeners]) {
      listener(snapshot);
    }
  }
}

export function createRNPlayer(options: CreateRNPlayerOptions = {}): RNPlayer {
  const adapter = new RNVideoAdapter(options);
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
    get videoProps(): Readonly<RNVideoProps> {
      return adapter.videoProps;
    },
    get videoHandlers(): RNVideoEventHandlers {
      return adapter.eventHandlers;
    },
    onPropsChange(listener: (props: Readonly<RNVideoProps>) => void): () => void {
      return adapter.onPropsChange(listener);
    },
    bindRef(ref: RNVideoRefLike | null): void {
      adapter.bindRef(ref);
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
