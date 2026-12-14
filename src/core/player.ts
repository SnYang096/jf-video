import type {
  AdapterHost,
  AnalyticsConfig,
  AnalyticsEvent,
  AnalyticsEventName,
  AuthConfig,
  CorePlayerOptions,
  EventListener,
  PlaybackState,
  PlayerAdapter,
  PlayerError,
  PlayerEventMap,
  PlayerEventName,
  PlayerSnapshot,
  QualityLevel,
  RequestContext,
  ResolvedSource,
  SourceConfig,
  SourceInput,
  StreamFormat,
  JFVideoPlayerLike,
  JFVideoPlugin,
} from './types';

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'blob:', 'data:', 'file:']);

export function validateMediaUrl(url: string): string {
  const trimmed = url.trim();
  if (!trimmed) {
    throw createError('SOURCE_INVALID', 'Media URL must not be empty.', true);
  }
  // Allow relative URLs (e.g. /videos/demo.mp4 or ./demo.m3u8)
  if (trimmed.startsWith('/') || trimmed.startsWith('./') || trimmed.startsWith('../')) {
    return trimmed;
  }
  // Reject dangerous schemes like javascript: or vbscript:
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(trimmed);
  if (schemeMatch) {
    const protocol = `${schemeMatch[1].toLowerCase()}:`;
    if (!ALLOWED_PROTOCOLS.has(protocol)) {
      throw createError('SOURCE_INVALID', `Unsupported media URL protocol: ${protocol}`, true);
    }
  }
  return trimmed;
}

export function detectStreamFormat(url: string, explicitType?: StreamFormat): StreamFormat {
  if (explicitType) return explicitType;
  const cleanPath = url.split('#')[0].split('?')[0].toLowerCase();
  if (cleanPath.endsWith('.m3u8')) return 'hls';
  if (cleanPath.endsWith('.flv')) return 'flv';
  if (cleanPath.endsWith('.webm')) return 'webm';
  if (cleanPath.endsWith('.mp4') || cleanPath.endsWith('.m4v')) return 'mp4';
  return 'native';
}

export function normalizeSourceInput(input: SourceInput): SourceConfig {
  if (typeof input === 'string') {
    return { url: input };
  }
  return { ...input };
}

export class JFVideoError extends Error implements PlayerError {
  readonly code: PlayerError['code'];
  readonly fatal: boolean;
  readonly httpStatus?: number;
  readonly cause?: unknown;

  constructor(
    code: PlayerError['code'],
    message: string,
    fatal = true,
    extra?: { httpStatus?: number; cause?: unknown },
  ) {
    super(message);
    this.name = 'JFVideoError';
    this.code = code;
    this.fatal = fatal;
    this.httpStatus = extra?.httpStatus;
    this.cause = extra?.cause;
  }

  toJSON(): PlayerError {
    return {
      code: this.code,
      message: this.message,
      fatal: this.fatal,
      httpStatus: this.httpStatus,
    };
  }
}

export function createError(
  code: PlayerError['code'],
  message: string,
  fatal = true,
  extra?: { httpStatus?: number; cause?: unknown },
): JFVideoError {
  return new JFVideoError(code, message, fatal, extra);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function createSessionId(): string {
  return `jfv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export class JFVideoPlayer implements JFVideoPlayerLike {
  private readonly adapter: PlayerAdapter;
  private readonly auth?: AuthConfig;
  private readonly analytics?: AnalyticsConfig;
  private readonly listeners = new Map<PlayerEventName, Set<EventListener<PlayerEventName>>>();
  private readonly pluginCleanups: Array<() => void> = [];

  private stateData: PlayerSnapshot;
  private rawSource: SourceConfig | null = null;
  private destroyed = false;
  private loadSeq = 0;
  private authRetries = 0;
  private pendingRestoreTime: number | null = null;
  private pendingAutoPlay = false;

  // Analytics session metrics
  private sessionId = createSessionId();
  private playRequestedAt: number | null = null;
  private firstFrameReported = false;
  private bufferingStartedAt: number | null = null;
  private stallCount = 0;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;

  constructor(options: CorePlayerOptions) {
    this.adapter = options.adapter;
    this.auth = options.auth;
    this.analytics = options.analytics;

    const initialVolume = clamp(options.volume ?? 1, 0, 1);
    const initialMuted = Boolean(options.muted);
    const initialRate = clamp(options.playbackRate ?? 1, 0.25, 4);

    this.stateData = {
      state: 'idle',
      currentTime: 0,
      duration: 0,
      bufferedEnd: 0,
      volume: initialVolume,
      muted: initialMuted,
      playbackRate: initialRate,
      isLive: false,
      fullscreen: false,
      pip: false,
      levels: [],
      currentLevel: -1,
      error: null,
      source: null,
    };

    const host: AdapterHost = {
      emitState: (next) => this.handleAdapterState(next),
      emitTime: (currentTime, duration) => this.handleTimeUpdate(currentTime, duration),
      emitBuffered: (bufferedEnd) => this.handleBuffered(bufferedEnd),
      emitDuration: (duration, isLive) => this.handleDuration(duration, isLive),
      emitVolume: (volume, muted) => this.handleVolume(volume, muted),
      emitRate: (rate) => this.handleRate(rate),
      emitLevels: (levels, currentLevel) => this.handleLevels(levels, currentLevel),
      emitLevelChange: (currentLevel) => this.handleLevelChange(currentLevel),
      emitFullscreen: (fullscreen) => this.handleFullscreen(fullscreen),
      emitPip: (pip) => this.handlePip(pip),
      emitError: (error) => this.handleAdapterError(error),
      emitEnded: () => this.handleEnded(),
      transformRequest: (ctx) => this.transformRequest(ctx),
      getSnapshot: () => this.snapshot,
    };

    this.adapter.mount(host);
    this.adapter.setVolume(initialVolume);
    this.adapter.setMuted(initialMuted);
    this.adapter.setPlaybackRate(initialRate);

    if (options.plugins) {
      for (const plugin of options.plugins) {
        this.use(plugin);
      }
    }

    if (options.source) {
      this.pendingAutoPlay = Boolean(options.autoplay);
      void this.load(options.source).catch(() => {
        // Error is already surfaced through state and `error` event.
      });
    }
  }

  get snapshot(): Readonly<PlayerSnapshot> {
    return this.stateData;
  }

  async load(input: SourceInput): Promise<void> {
    this.assertNotDestroyed();
    this.rawSource = normalizeSourceInput(input);
    this.authRetries = 0;
    this.pendingRestoreTime = null;
    this.resetAnalyticsSession();
    await this.loadInternal(this.rawSource, 'initial', 0);
  }

  private async loadInternal(
    inputConfig: SourceConfig,
    reason: 'initial' | 'auth_retry',
    sourceIndex: number,
  ): Promise<void> {
    const seq = ++this.loadSeq;
    this.stateData.error = null;
    this.transition('loading');

    let resolvedConfig: SourceConfig;
    try {
      resolvedConfig = this.auth?.resolveSource
        ? await this.auth.resolveSource({ ...inputConfig }, reason)
        : { ...inputConfig };
    } catch (cause) {
      if (seq !== this.loadSeq || this.destroyed) return;
      const err = createError('AUTH_FAILED', 'Failed to resolve playback source.', true, { cause });
      this.reportError(err);
      throw err;
    }

    if (seq !== this.loadSeq || this.destroyed) return;

    const qualityList = resolvedConfig.sources ?? [];
    const activeQuality = qualityList[sourceIndex] ?? qualityList[0];
    const targetUrl = activeQuality?.url ?? resolvedConfig.url ?? '';

    let validatedUrl: string;
    try {
      validatedUrl = validateMediaUrl(targetUrl);
    } catch (cause) {
      const err =
        cause && typeof cause === 'object' && 'code' in cause
          ? (cause as PlayerError)
          : createError('SOURCE_INVALID', 'Invalid media URL.', true, { cause });
      this.reportError(err);
      throw err;
    }

    const format = detectStreamFormat(validatedUrl, activeQuality?.type ?? resolvedConfig.type);
    const resolved: ResolvedSource = {
      ...resolvedConfig,
      url: validatedUrl,
      format,
      isLive: Boolean(resolvedConfig.isLive),
    };

    this.stateData.source = resolved;
    this.stateData.isLive = resolved.isLive;
    this.stateData.currentTime = 0;
    this.stateData.duration = 0;
    this.stateData.bufferedEnd = 0;

    if (qualityList.length > 0) {
      const levels: QualityLevel[] = qualityList.map((item, idx) => ({
        index: idx,
        label: item.label,
        height: item.height,
        width: item.width,
        bitrate: item.bitrate,
        url: item.url,
      }));
      this.handleLevels(levels, Math.min(sourceIndex, levels.length - 1));
    } else {
      this.handleLevels([], -1);
    }

    try {
      await this.adapter.load(resolved);
    } catch (cause) {
      if (seq !== this.loadSeq || this.destroyed) return;
      const err =
        cause && typeof cause === 'object' && 'code' in cause
          ? (cause as PlayerError)
          : createError('UNKNOWN', 'Adapter failed to load media source.', true, { cause });
      this.handleAdapterError(err);
      throw err;
    }

    if (seq !== this.loadSeq || this.destroyed) return;

    if (this.pendingAutoPlay) {
      this.pendingAutoPlay = false;
      void this.play().catch(() => {
        // Autoplay rejection is surfaced as AUTOPLAY_BLOCKED.
      });
    }
  }

  async play(): Promise<void> {
    this.assertNotDestroyed();
    if (this.playRequestedAt === null) {
      this.playRequestedAt = Date.now();
    }
    this.emitAnalytics('play_request');
    try {
      await this.adapter.play();
    } catch (cause) {
      const isNotAllowed =
        cause instanceof Error &&
        (cause.name === 'NotAllowedError' || /not allowed|user gesture|autoplay/i.test(cause.message));
      const err = createError(
        isNotAllowed ? 'AUTOPLAY_BLOCKED' : 'UNKNOWN',
        isNotAllowed
          ? 'Playback was blocked by browser autoplay policy.'
          : cause instanceof Error
            ? cause.message
            : 'Playback failed.',
        !isNotAllowed,
        { cause },
      );
      if (isNotAllowed) {
        this.transition('paused');
        this.emit('error', err);
        this.emitAnalytics('error', { error: err });
      } else {
        this.reportError(err);
      }
      throw err;
    }
  }

  pause(): void {
    this.assertNotDestroyed();
    this.adapter.pause();
  }

  async togglePlay(): Promise<void> {
    if (this.stateData.state === 'playing' || this.stateData.state === 'buffering') {
      this.pause();
    } else {
      await this.play();
    }
  }

  seek(seconds: number): void {
    this.assertNotDestroyed();
    if (!Number.isFinite(seconds) || this.stateData.isLive) return;
    const maxTime = this.stateData.duration > 0 ? this.stateData.duration : Number.POSITIVE_INFINITY;
    const clamped = clamp(seconds, 0, maxTime);
    const fromTime = this.stateData.currentTime;
    this.adapter.seek(clamped);
    this.emitAnalytics('seek', { fromTime, toTime: clamped });
  }

  setVolume(volume: number): void {
    this.assertNotDestroyed();
    if (!Number.isFinite(volume)) return;
    const next = clamp(volume, 0, 1);
    this.adapter.setVolume(next);
    if (next > 0 && this.stateData.muted) {
      this.adapter.setMuted(false);
    }
  }

  setMuted(muted: boolean): void {
    this.assertNotDestroyed();
    this.adapter.setMuted(Boolean(muted));
  }

  setPlaybackRate(rate: number): void {
    this.assertNotDestroyed();
    if (!Number.isFinite(rate)) return;
    const clamped = clamp(rate, 0.25, 4);
    this.adapter.setPlaybackRate(clamped);
  }

  async setLevel(index: number): Promise<void> {
    this.assertNotDestroyed();
    const sources = this.stateData.source?.sources;
    if (sources && sources.length > 0 && index >= 0 && index < sources.length) {
      const wasPlaying =
        this.stateData.state === 'playing' || this.stateData.state === 'buffering';
      this.pendingRestoreTime = this.stateData.isLive ? null : this.stateData.currentTime;
      this.pendingAutoPlay = wasPlaying;
      await this.loadInternal(this.rawSource ?? this.stateData.source!, 'initial', index);
      const level = this.stateData.levels[index];
      if (level) {
        this.emitAnalytics('quality_change', { level });
      }
      return;
    }

    if (this.adapter.setLevel) {
      await this.adapter.setLevel(index);
      const level =
        index === -1
          ? ({ index: -1, label: 'Auto' } as const)
          : this.stateData.levels.find((l) => l.index === index);
      if (level) {
        this.emitAnalytics('quality_change', { level });
      }
    }
  }

  async setFullscreen(enabled: boolean): Promise<void> {
    this.assertNotDestroyed();
    if (this.adapter.setFullscreen) {
      await this.adapter.setFullscreen(Boolean(enabled));
    }
  }

  async setPip(enabled: boolean): Promise<void> {
    this.assertNotDestroyed();
    if (this.adapter.setPip) {
      await this.adapter.setPip(Boolean(enabled));
    }
  }

  async retry(): Promise<void> {
    this.assertNotDestroyed();
    if (!this.rawSource) return;
    const resumeAt = this.stateData.isLive ? null : this.stateData.currentTime;
    this.pendingRestoreTime = resumeAt && resumeAt > 0 ? resumeAt : null;
    this.pendingAutoPlay = true;
    await this.loadInternal(this.rawSource, 'initial', Math.max(0, this.stateData.currentLevel));
  }

  use(plugin: JFVideoPlugin): () => void {
    this.assertNotDestroyed();
    const teardown = plugin.setup(this);
    const cleanup = () => {
      if (typeof teardown === 'function') teardown();
    };
    this.pluginCleanups.push(cleanup);
    return cleanup;
  }

  on<K extends PlayerEventName>(event: K, listener: EventListener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener as EventListener<PlayerEventName>);
    return () => this.off(event, listener);
  }

  once<K extends PlayerEventName>(event: K, listener: EventListener<K>): () => void {
    const wrapper: EventListener<K> = (payload) => {
      this.off(event, wrapper);
      listener(payload);
    };
    return this.on(event, wrapper);
  }

  off<K extends PlayerEventName>(event: K, listener: EventListener<K>): void {
    this.listeners.get(event)?.delete(listener as EventListener<PlayerEventName>);
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopHeartbeat();
    this.emit('destroy', undefined);

    for (const cleanup of this.pluginCleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // Ignore teardown failures to guarantee full cleanup.
      }
    }

    this.adapter.destroy();
    this.listeners.clear();
  }

  private assertNotDestroyed(): void {
    if (this.destroyed) {
      throw new Error('JFVideoPlayer instance has already been destroyed.');
    }
  }

  private emit<K extends PlayerEventName>(event: K, payload: PlayerEventMap[K]): void {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    for (const listener of [...set]) {
      listener(payload);
    }
  }

  private transition(next: PlaybackState): void {
    const prev = this.stateData.state;
    if (prev === next) return;
    this.stateData.state = next;
    this.emit('statechange', { prev, next });
  }

  private handleAdapterState(next: PlaybackState): void {
    if (this.destroyed) return;
    const prev = this.stateData.state;

    if ((next === 'ready' || next === 'playing') && this.pendingRestoreTime !== null) {
      const target = this.pendingRestoreTime;
      this.pendingRestoreTime = null;
      const maxTime = this.stateData.duration > 0 ? this.stateData.duration : target;
      this.adapter.seek(Math.min(target, maxTime));
    }

    if (next === 'buffering' && prev === 'playing') {
      this.bufferingStartedAt = Date.now();
      this.stallCount += 1;
      this.emitAnalytics('buffering_start', { stallCount: this.stallCount });
    }

    if (next === 'playing') {
      if (this.bufferingStartedAt !== null) {
        const stallDurationMs = Date.now() - this.bufferingStartedAt;
        this.bufferingStartedAt = null;
        this.emitAnalytics('buffering_end', {
          stallDurationMs,
          stallCount: this.stallCount,
        });
      }
      if (!this.firstFrameReported) {
        this.firstFrameReported = true;
        const firstFrameMs =
          this.playRequestedAt !== null ? Math.max(0, Date.now() - this.playRequestedAt) : 0;
        this.emitAnalytics('first_frame', { firstFrameMs });
      }
      this.startHeartbeat();
      if (prev !== 'playing') {
        this.emitAnalytics('playing');
      }
    } else {
      this.stopHeartbeat();
      if (next === 'paused' && prev === 'playing') {
        this.emitAnalytics('pause');
      }
    }

    this.transition(next);
  }

  private handleTimeUpdate(currentTime: number, duration?: number): void {
    if (this.destroyed) return;
    if (Number.isFinite(currentTime)) {
      this.stateData.currentTime = Math.max(0, currentTime);
    }
    if (duration !== undefined && Number.isFinite(duration) && duration >= 0) {
      this.stateData.duration = duration;
    }
    this.emit('timeupdate', {
      currentTime: this.stateData.currentTime,
      duration: this.stateData.duration,
    });
  }

  private handleBuffered(bufferedEnd: number): void {
    if (this.destroyed || !Number.isFinite(bufferedEnd)) return;
    this.stateData.bufferedEnd = Math.max(0, bufferedEnd);
    this.emit('progress', {
      bufferedEnd: this.stateData.bufferedEnd,
      duration: this.stateData.duration,
    });
  }

  private handleDuration(duration: number, isLive?: boolean): void {
    if (this.destroyed) return;
    const live = isLive ?? !Number.isFinite(duration);
    this.stateData.isLive = live || Boolean(this.stateData.source?.isLive);
    this.stateData.duration = Number.isFinite(duration) && duration >= 0 ? duration : 0;
    if (!this.stateData.isLive && this.stateData.duration > 0 && this.pendingRestoreTime !== null) {
      const target = Math.min(this.pendingRestoreTime, this.stateData.duration);
      this.pendingRestoreTime = null;
      this.adapter.seek(target);
    }
    this.emit('durationchange', {
      duration: this.stateData.duration,
      isLive: this.stateData.isLive,
    });
  }

  private handleVolume(volume: number, muted: boolean): void {
    if (this.destroyed) return;
    this.stateData.volume = clamp(volume, 0, 1);
    this.stateData.muted = muted;
    this.emit('volumechange', { volume: this.stateData.volume, muted: this.stateData.muted });
  }

  private handleRate(playbackRate: number): void {
    if (this.destroyed || playbackRate === this.stateData.playbackRate) return;
    this.stateData.playbackRate = playbackRate;
    this.emit('ratechange', { playbackRate });
    this.emitAnalytics('rate_change');
  }

  private handleLevels(levels: QualityLevel[], currentLevel: number): void {
    if (this.destroyed) return;
    this.stateData.levels = levels;
    this.stateData.currentLevel = currentLevel;
    this.emit('levelschange', { levels, currentLevel });
  }

  private handleLevelChange(currentLevel: number): void {
    if (this.destroyed) return;
    this.stateData.currentLevel = currentLevel;
    const level = this.stateData.levels.find((l) => l.index === currentLevel) ?? null;
    this.emit('levelchange', { currentLevel, level });
  }

  private handleFullscreen(fullscreen: boolean): void {
    if (this.destroyed || fullscreen === this.stateData.fullscreen) return;
    this.stateData.fullscreen = fullscreen;
    this.emit('fullscreenchange', { fullscreen });
  }

  private handlePip(pip: boolean): void {
    if (this.destroyed || pip === this.stateData.pip) return;
    this.stateData.pip = pip;
    this.emit('pipchange', { pip });
  }

  private handleEnded(): void {
    if (this.destroyed) return;
    this.stopHeartbeat();
    this.transition('ended');
    this.emit('ended', undefined);
    this.emitAnalytics('ended');
  }

  private handleAdapterError(error: PlayerError): void {
    if (this.destroyed) return;
    const maxRetries = this.auth?.maxAuthRetries ?? 1;
    const isAuthFailure =
      error.code === 'AUTH_FAILED' || error.httpStatus === 401 || error.httpStatus === 403;

    if (
      isAuthFailure &&
      this.auth?.resolveSource &&
      this.rawSource &&
      this.authRetries < maxRetries
    ) {
      this.authRetries += 1;
      this.pendingRestoreTime = this.stateData.isLive ? null : this.stateData.currentTime;
      this.pendingAutoPlay = true;
      void this.loadInternal(
        this.rawSource,
        'auth_retry',
        Math.max(0, this.stateData.currentLevel),
      ).catch(() => {
        // Handled by loadInternal error path.
      });
      return;
    }

    this.reportError(error);
  }

  private reportError(error: PlayerError): void {
    this.stopHeartbeat();
    if (error.fatal) {
      this.stateData.error = error;
      this.transition('error');
    }
    this.emit('error', error);
    this.emitAnalytics('error', { error });
  }

  private async transformRequest(
    ctx: Omit<RequestContext, 'source'>,
  ): Promise<{ url: string; headers: Record<string, string> }> {
    const source = this.stateData.source;
    const mergedHeaders: Record<string, string> = {
      ...(source?.headers ?? {}),
      ...ctx.headers,
    };
    if (!this.auth?.transformRequest || !source) {
      return { url: ctx.url, headers: mergedHeaders };
    }
    const transformed = await this.auth.transformRequest({
      url: ctx.url,
      headers: mergedHeaders,
      kind: ctx.kind,
      source,
    });
    return {
      url: transformed?.url ?? ctx.url,
      headers: transformed?.headers ?? mergedHeaders,
    };
  }

  private resetAnalyticsSession(): void {
    this.stopHeartbeat();
    this.sessionId = createSessionId();
    this.playRequestedAt = null;
    this.firstFrameReported = false;
    this.bufferingStartedAt = null;
    this.stallCount = 0;
  }

  private startHeartbeat(): void {
    const interval = this.analytics?.heartbeatIntervalMs ?? 15_000;
    if (interval <= 0 || this.heartbeatTimer !== null) return;
    this.heartbeatTimer = setInterval(() => {
      if (this.destroyed || this.stateData.state !== 'playing') return;
      this.emitAnalytics('heartbeat');
    }, interval);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private emitAnalytics(
    name: AnalyticsEventName,
    extra?: Partial<
      Pick<
        AnalyticsEvent,
        'firstFrameMs' | 'stallDurationMs' | 'stallCount' | 'fromTime' | 'toTime' | 'level' | 'error'
      >
    >,
  ): void {
    const event: AnalyticsEvent = {
      name,
      sessionId: this.sessionId,
      timestamp: Date.now(),
      url: this.stateData.source?.url,
      format: this.stateData.source?.format,
      isLive: this.stateData.isLive,
      currentTime: this.stateData.currentTime,
      duration: this.stateData.duration,
      playbackRate: this.stateData.playbackRate,
      meta: this.stateData.source?.meta,
      ...extra,
    };
    this.emit('analytics', event);
    if (this.analytics?.onReport) {
      try {
        this.analytics.onReport(event);
      } catch {
        // Never allow telemetry reporter bugs to disrupt playback.
      }
    }
  }
}
