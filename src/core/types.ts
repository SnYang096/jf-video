export type StreamFormat = 'native' | 'mp4' | 'webm' | 'hls' | 'flv';

export type PlaybackState =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'playing'
  | 'paused'
  | 'buffering'
  | 'ended'
  | 'error';

export type ErrorCode =
  | 'SOURCE_INVALID'
  | 'NETWORK'
  | 'AUTH_FAILED'
  | 'DECODE'
  | 'UNSUPPORTED'
  | 'AUTOPLAY_BLOCKED'
  | 'UNKNOWN';

export interface PlayerError {
  code: ErrorCode;
  message: string;
  httpStatus?: number;
  fatal: boolean;
  cause?: unknown;
}

export interface QualitySource {
  label: string;
  url: string;
  type?: StreamFormat;
  height?: number;
  width?: number;
  bitrate?: number;
}

export interface QualityLevel {
  index: number;
  label: string;
  height?: number;
  width?: number;
  bitrate?: number;
  url?: string;
}

export interface DrmConfig {
  /** EME key system -> license server URL map, e.g. { 'com.widevine.alpha': 'https://...' } */
  keySystems?: Record<string, string>;
  licenseUrl?: string;
  licenseHeaders?: Record<string, string>;
}

export interface SourceConfig {
  url?: string;
  /** Optional multi-bitrate/multi-resolution source list (e.g. 1080P/720P MP4s) */
  sources?: QualitySource[];
  /** Explicit format override (recommended when signed URLs have no file extension) */
  type?: StreamFormat;
  isLive?: boolean;
  poster?: string;
  headers?: Record<string, string>;
  withCredentials?: boolean;
  drm?: DrmConfig;
  /** Arbitrary business metadata forwarded to auth hooks and analytics events */
  meta?: Record<string, unknown>;
}

export type SourceInput = string | SourceConfig;

export interface ResolvedSource extends SourceConfig {
  url: string;
  format: StreamFormat;
  isLive: boolean;
}

export type RequestKind = 'manifest' | 'segment' | 'key' | 'stream' | 'license';

export interface RequestContext {
  url: string;
  headers: Record<string, string>;
  kind: RequestKind;
  source: ResolvedSource;
}

export interface TransformedRequest {
  url?: string;
  headers?: Record<string, string>;
}

export interface AuthConfig {
  /**
   * Resolve or sign a playback source before loading (and again on 401/403 retry).
   * Ideal for fetching temporary signed URLs, auth headers, or decryption tokens.
   */
  resolveSource?: (
    source: SourceConfig,
    reason: 'initial' | 'auth_retry',
  ) => Promise<SourceConfig> | SourceConfig;
  /**
   * Intercept network requests (HLS manifest/segments/AES-128 keys, FLV streams, DRM licenses)
   * to inject tokens, headers, or dynamic query signatures.
   */
  transformRequest?: (
    ctx: RequestContext,
  ) => Promise<TransformedRequest | void> | TransformedRequest | void;
  /** Maximum automatic retries after an AUTH_FAILED error. Default: 1. */
  maxAuthRetries?: number;
}

export type AnalyticsEventName =
  | 'play_request'
  | 'first_frame'
  | 'playing'
  | 'pause'
  | 'seek'
  | 'buffering_start'
  | 'buffering_end'
  | 'heartbeat'
  | 'quality_change'
  | 'rate_change'
  | 'ended'
  | 'error';

export interface AnalyticsEvent {
  name: AnalyticsEventName;
  sessionId: string;
  timestamp: number;
  url?: string;
  format?: StreamFormat;
  isLive: boolean;
  currentTime: number;
  duration: number;
  playbackRate: number;
  meta?: Record<string, unknown>;
  /** Populated on `first_frame` */
  firstFrameMs?: number;
  /** Populated on `buffering_end` */
  stallDurationMs?: number;
  /** Total stalls observed in the current playback session */
  stallCount?: number;
  /** Populated on `seek` */
  fromTime?: number;
  toTime?: number;
  /** Populated on `quality_change` */
  level?: QualityLevel | { index: -1; label: 'Auto' };
  /** Populated on `error` */
  error?: PlayerError;
}

export interface AnalyticsConfig {
  onReport: (event: AnalyticsEvent) => void;
  /** Heartbeat interval while actively playing (ms). Set 0 to disable. Default: 15000. */
  heartbeatIntervalMs?: number;
}

export interface PlayerSnapshot {
  state: PlaybackState;
  currentTime: number;
  duration: number;
  bufferedEnd: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  isLive: boolean;
  fullscreen: boolean;
  pip: boolean;
  levels: QualityLevel[];
  /** -1 indicates automatic bitrate selection (ABR) */
  currentLevel: number;
  error: PlayerError | null;
  source: ResolvedSource | null;
}

export interface PlayerEventMap {
  statechange: { prev: PlaybackState; next: PlaybackState };
  timeupdate: { currentTime: number; duration: number };
  progress: { bufferedEnd: number; duration: number };
  durationchange: { duration: number; isLive: boolean };
  volumechange: { volume: number; muted: boolean };
  ratechange: { playbackRate: number };
  levelschange: { levels: QualityLevel[]; currentLevel: number };
  levelchange: { currentLevel: number; level: QualityLevel | null };
  fullscreenchange: { fullscreen: boolean };
  pipchange: { pip: boolean };
  error: PlayerError;
  ended: void;
  analytics: AnalyticsEvent;
  destroy: void;
}

export type PlayerEventName = keyof PlayerEventMap;
export type EventListener<K extends PlayerEventName> = (payload: PlayerEventMap[K]) => void;

export interface AdapterHost {
  emitState(state: PlaybackState): void;
  emitTime(currentTime: number, duration?: number): void;
  emitBuffered(bufferedEnd: number): void;
  emitDuration(duration: number, isLive?: boolean): void;
  emitVolume(volume: number, muted: boolean): void;
  emitRate(playbackRate: number): void;
  emitLevels(levels: QualityLevel[], currentLevel: number): void;
  emitLevelChange(currentLevel: number): void;
  emitFullscreen(fullscreen: boolean): void;
  emitPip(pip: boolean): void;
  emitError(error: PlayerError): void;
  emitEnded(): void;
  transformRequest(ctx: Omit<RequestContext, 'source'>): Promise<{ url: string; headers: Record<string, string> }>;
  getSnapshot(): Readonly<PlayerSnapshot>;
}

/**
 * Minimal cross-platform contract every runtime adapter (Web, Mini Program, RN, UniApp/Taro) implements.
 */
export interface PlayerAdapter {
  readonly name: string;
  mount(host: AdapterHost): void;
  load(source: ResolvedSource): Promise<void> | void;
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setLevel?(index: number): Promise<void> | void;
  setFullscreen?(enabled: boolean): Promise<void> | void;
  setPip?(enabled: boolean): Promise<void> | void;
  destroy(): void;
}

export interface JFVideoPlugin {
  name: string;
  setup(player: JFVideoPlayerLike): void | (() => void);
}

export interface CorePlayerOptions {
  adapter: PlayerAdapter;
  source?: SourceInput;
  autoplay?: boolean;
  muted?: boolean;
  volume?: number;
  playbackRate?: number;
  auth?: AuthConfig;
  analytics?: AnalyticsConfig;
  plugins?: JFVideoPlugin[];
}

export interface JFVideoPlayerLike {
  readonly snapshot: Readonly<PlayerSnapshot>;
  load(input: SourceInput): Promise<void>;
  play(): Promise<void>;
  pause(): void;
  togglePlay(): Promise<void>;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setLevel(index: number): Promise<void>;
  setFullscreen(enabled: boolean): Promise<void>;
  setPip(enabled: boolean): Promise<void>;
  retry(): Promise<void>;
  use(plugin: JFVideoPlugin): () => void;
  on<K extends PlayerEventName>(event: K, listener: EventListener<K>): () => void;
  once<K extends PlayerEventName>(event: K, listener: EventListener<K>): () => void;
  off<K extends PlayerEventName>(event: K, listener: EventListener<K>): void;
  destroy(): void;
}
