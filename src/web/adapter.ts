import { createError } from '../core/player';
import type {
  AdapterHost,
  PlayerAdapter,
  QualityLevel,
  RequestKind,
  ResolvedSource,
} from '../core/types';

// Minimal structural types so callers do not need hls.js / mpegts.js installed unless used.
export interface HlsConstructorLike {
  isSupported(): boolean;
  Events: Record<string, string>;
  ErrorTypes: Record<string, string>;
  DefaultConfig: {
    loader: new (config: unknown) => {
      load(context: Record<string, unknown>, config: unknown, callbacks: unknown): void;
      abort?(): void;
      destroy?(): void;
    };
  };
  new (config?: Record<string, unknown>): HlsInstanceLike;
}

export interface HlsInstanceLike {
  levels: Array<{ height?: number; width?: number; bitrate?: number; name?: string }>;
  currentLevel: number;
  autoLevelEnabled?: boolean;
  loadSource(url: string): void;
  attachMedia(video: HTMLVideoElement): void;
  on(event: string, listener: (event: string, data: Record<string, unknown>) => void): void;
  startLoad(startPosition?: number): void;
  recoverMediaError(): void;
  destroy(): void;
}

export interface MpegtsModuleLike {
  isSupported(): boolean;
  Events: Record<string, string>;
  ErrorTypes?: Record<string, string>;
  createPlayer(
    mediaDataSource: Record<string, unknown>,
    config?: Record<string, unknown>,
  ): MpegtsPlayerLike;
}

export interface MpegtsPlayerLike {
  attachMediaElement(video: HTMLVideoElement): void;
  load(): void;
  play(): Promise<void> | void;
  pause(): void;
  unload(): void;
  detachMediaElement(): void;
  destroy(): void;
  on(event: string, listener: (...args: unknown[]) => void): void;
}

export interface WebAdapterOptions {
  /** Existing <video> element; if omitted, a new one is created. */
  video?: HTMLVideoElement;
  /** Element to put into fullscreen (usually the player root container including custom UI). */
  fullscreenTarget?: HTMLElement;
  preload?: 'none' | 'metadata' | 'auto';
  loop?: boolean;
  playsInline?: boolean;
  nativeControls?: boolean;
  /** If true, retries play() muted when browser autoplay policy rejects unmuted playback. */
  autoplayMutedFallback?: boolean;
  /** Optional externally provided hls.js constructor (e.g. from CDN or app bundle). */
  hls?: HlsConstructorLike;
  /** Extra configuration forwarded to hls.js. */
  hlsConfig?: Record<string, unknown>;
  /** Optional externally provided mpegts.js module. */
  mpegts?: MpegtsModuleLike;
  /** Extra configuration forwarded to mpegts.js. */
  mpegtsConfig?: Record<string, unknown>;
}

interface SafariVideoElement extends HTMLVideoElement {
  webkitEnterFullscreen?: () => void;
  webkitExitFullscreen?: () => void;
  webkitDisplayingFullscreen?: boolean;
  webkitSupportsPresentationMode?: (mode: string) => boolean;
  webkitSetPresentationMode?: (mode: string) => void;
  webkitPresentationMode?: string;
}

interface PrefixedDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface PrefixedElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

function classifyHlsRequestKind(context: Record<string, unknown>): RequestKind {
  const type = String(context.type ?? '').toLowerCase();
  const url = String(context.url ?? '').toLowerCase();
  if (type.includes('key') || url.includes('.key')) return 'key';
  if (type.includes('manifest') || type.includes('level') || url.includes('.m3u8')) {
    return 'manifest';
  }
  return 'segment';
}

function formatLevelLabel(
  level: { height?: number; width?: number; bitrate?: number; name?: string },
  index: number,
): string {
  if (level.name) return level.name;
  if (level.height) return `${level.height}p`;
  if (level.bitrate) return `${Math.round(level.bitrate / 1000)} kbps`;
  return `Level ${index + 1}`;
}

export class WebVideoAdapter implements PlayerAdapter {
  readonly name = 'web';
  readonly video: SafariVideoElement;

  private readonly options: WebAdapterOptions;
  private host: AdapterHost | null = null;
  private fullscreenTarget: HTMLElement | null;
  private hlsInstance: HlsInstanceLike | null = null;
  private mpegtsInstance: MpegtsPlayerLike | null = null;
  private removeDomListeners: Array<() => void> = [];
  private mediaRecoveryCount = 0;
  private loadGeneration = 0;

  constructor(options: WebAdapterOptions = {}) {
    this.options = options;
    this.video = (options.video ?? document.createElement('video')) as SafariVideoElement;
    this.fullscreenTarget = options.fullscreenTarget ?? null;
    this.configureVideoElement();
  }

  setFullscreenTarget(target: HTMLElement | null): void {
    this.fullscreenTarget = target;
  }

  mount(host: AdapterHost): void {
    this.host = host;
    this.bindEvents();
  }

  async load(source: ResolvedSource): Promise<void> {
    const gen = ++this.loadGeneration;
    this.cleanupEngine();
    this.mediaRecoveryCount = 0;

    if (source.poster) {
      this.video.poster = source.poster;
    } else {
      this.video.removeAttribute('poster');
    }

    if (source.withCredentials) {
      this.video.crossOrigin = 'use-credentials';
    } else if (source.headers && Object.keys(source.headers).length > 0) {
      this.video.crossOrigin = 'anonymous';
    }

    if (source.format === 'hls') {
      await this.loadHls(source, gen);
      return;
    }

    if (source.format === 'flv') {
      await this.loadFlv(source, gen);
      return;
    }

    const transformed = this.host
      ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'stream' })
      : { url: source.url, headers: {} };

    if (gen !== this.loadGeneration) return;
    this.video.src = transformed.url;
    this.video.load();
  }

  async play(): Promise<void> {
    try {
      await this.video.play();
    } catch (err) {
      if (
        this.options.autoplayMutedFallback &&
        !this.video.muted &&
        err instanceof Error &&
        err.name === 'NotAllowedError'
      ) {
        this.video.muted = true;
        this.host?.emitVolume(this.video.volume, true);
        await this.video.play();
        return;
      }
      throw err;
    }
  }

  pause(): void {
    this.video.pause();
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    this.video.currentTime = seconds;
  }

  setVolume(volume: number): void {
    this.video.volume = volume;
  }

  setMuted(muted: boolean): void {
    this.video.muted = muted;
  }

  setPlaybackRate(rate: number): void {
    this.video.playbackRate = rate;
  }

  setLevel(index: number): void {
    if (!this.hlsInstance) return;
    this.hlsInstance.currentLevel = index;
    this.host?.emitLevelChange(index);
  }

  async setFullscreen(enabled: boolean): Promise<void> {
    const doc = document as PrefixedDocument;
    const target = (this.fullscreenTarget ?? this.video) as PrefixedElement;

    if (enabled) {
      if (target.requestFullscreen) {
        await target.requestFullscreen();
        return;
      }
      if (target.webkitRequestFullscreen) {
        await target.webkitRequestFullscreen();
        return;
      }
      // iOS Safari only supports fullscreen on the native <video> element.
      if (this.video.webkitEnterFullscreen) {
        this.video.webkitEnterFullscreen();
        return;
      }
      throw createError('UNSUPPORTED', 'Fullscreen API is not supported in this browser.', false);
    }

    if (doc.fullscreenElement && doc.exitFullscreen) {
      await doc.exitFullscreen();
    } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
      await doc.webkitExitFullscreen();
    } else if (this.video.webkitDisplayingFullscreen && this.video.webkitExitFullscreen) {
      this.video.webkitExitFullscreen();
    }
  }

  async setPip(enabled: boolean): Promise<void> {
    if (enabled) {
      if (document.pictureInPictureEnabled && typeof this.video.requestPictureInPicture === 'function') {
        await this.video.requestPictureInPicture();
        return;
      }
      if (
        this.video.webkitSupportsPresentationMode?.('picture-in-picture') &&
        this.video.webkitSetPresentationMode
      ) {
        this.video.webkitSetPresentationMode('picture-in-picture');
        return;
      }
      throw createError('UNSUPPORTED', 'Picture-in-Picture is not supported in this browser.', false);
    }

    if (document.pictureInPictureElement && document.exitPictureInPicture) {
      await document.exitPictureInPicture();
    } else if (
      this.video.webkitPresentationMode === 'picture-in-picture' &&
      this.video.webkitSetPresentationMode
    ) {
      this.video.webkitSetPresentationMode('inline');
    }
  }

  destroy(): void {
    this.loadGeneration += 1;
    this.cleanupEngine();
    for (const off of this.removeDomListeners.splice(0)) {
      off();
    }
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.host = null;
  }

  private configureVideoElement(): void {
    const playsInline = this.options.playsInline ?? true;
    this.video.preload = this.options.preload ?? 'metadata';
    this.video.loop = Boolean(this.options.loop);
    this.video.controls = Boolean(this.options.nativeControls);

    if (playsInline) {
      this.video.playsInline = true;
      this.video.setAttribute('playsinline', '');
      this.video.setAttribute('webkit-playsinline', '');
      this.video.setAttribute('x5-playsinline', 'true');
      this.video.setAttribute('x5-video-player-type', 'h5');
    }
  }

  private async resolveHlsConstructor(): Promise<HlsConstructorLike> {
    if (this.options.hls) return this.options.hls;
    try {
      const mod = await import('hls.js');
      return (mod.default ?? mod) as unknown as HlsConstructorLike;
    } catch (cause) {
      throw createError(
        'UNSUPPORTED',
        'HLS playback requires `hls.js` (install `hls.js` or pass options.hls).',
        true,
        { cause },
      );
    }
  }

  private async resolveMpegtsModule(): Promise<MpegtsModuleLike> {
    if (this.options.mpegts) return this.options.mpegts;
    try {
      const mod = await import('mpegts.js');
      return (mod.default ?? mod) as unknown as MpegtsModuleLike;
    } catch (cause) {
      throw createError(
        'UNSUPPORTED',
        'FLV playback requires `mpegts.js` (install `mpegts.js` or pass options.mpegts).',
        true,
        { cause },
      );
    }
  }

  private async loadHls(source: ResolvedSource, gen: number): Promise<void> {
    const needsCustomHeaders = Boolean(
      (source.headers && Object.keys(source.headers).length > 0) || source.drm?.keySystems,
    );
    const canNativeHls = Boolean(this.video.canPlayType('application/vnd.apple.mpegurl'));

    let HlsCtor: HlsConstructorLike | null = null;
    try {
      HlsCtor = await this.resolveHlsConstructor();
    } catch (err) {
      if (canNativeHls && !needsCustomHeaders) {
        const transformed = this.host
          ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'manifest' })
          : { url: source.url, headers: {} };
        if (gen !== this.loadGeneration) return;
        this.video.src = transformed.url;
        this.video.load();
        return;
      }
      throw err;
    }

    if (gen !== this.loadGeneration) return;

    if (!HlsCtor.isSupported()) {
      if (canNativeHls) {
        const transformed = this.host
          ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'manifest' })
          : { url: source.url, headers: {} };
        if (gen !== this.loadGeneration) return;
        this.video.src = transformed.url;
        this.video.load();
        return;
      }
      throw createError('UNSUPPORTED', 'This browser does not support HLS playback.', true);
    }

    const host = this.host;
    const BaseLoader = HlsCtor.DefaultConfig.loader;
    // Track per-request transformed headers by URL for synchronous xhrSetup handoff.
    // ponytail: URL-keyed map assumes distinct concurrent request URLs; upgrade to custom XHR loader if identical URLs need divergent headers simultaneously.
    const pendingHeadersByUrl = new Map<string, Record<string, string>>();

    // Wrap hls.js loader so async auth.transformRequest works cleanly for manifests, segments, and AES-128 keys.
    class AuthAwareHlsLoader extends BaseLoader {
      private aborted = false;

      override load(context: Record<string, unknown>, config: unknown, callbacks: unknown): void {
        if (!host) {
          super.load(context, config, callbacks);
          return;
        }
        const rawUrl = String(context.url ?? '');
        const existingHeaders =
          context.headers && typeof context.headers === 'object'
            ? { ...(context.headers as Record<string, string>) }
            : {};
        const kind = classifyHlsRequestKind(context);

        void host
          .transformRequest({ url: rawUrl, headers: existingHeaders, kind })
          .then((transformed) => {
            if (this.aborted) return;
            context.url = transformed.url;
            if (Object.keys(transformed.headers).length > 0) {
              pendingHeadersByUrl.set(transformed.url, transformed.headers);
            }
            super.load(context, config, callbacks);
          })
          .catch((error) => {
            if (this.aborted) return;
            const cb = callbacks as {
              onError?: (err: unknown, ctx: unknown, net: unknown, stats: unknown) => void;
            };
            cb.onError?.({ code: 401, text: String(error) }, context, null, {});
          });
      }

      override abort(): void {
        this.aborted = true;
        super.abort?.();
      }
    }

    const drmSystems: Record<string, { licenseUrl: string }> = {};
    if (source.drm?.keySystems) {
      for (const [system, licenseUrl] of Object.entries(source.drm.keySystems)) {
        drmSystems[system] = { licenseUrl };
      }
    }

    const hlsConfig: Record<string, unknown> = {
      lowLatencyMode: source.isLive,
      backBufferLength: source.isLive ? 30 : 90,
      loader: AuthAwareHlsLoader,
      xhrSetup: (xhr: XMLHttpRequest, url: string) => {
        if (source.withCredentials) {
          xhr.withCredentials = true;
        }
        const headers = pendingHeadersByUrl.get(url) ?? source.headers ?? {};
        pendingHeadersByUrl.delete(url);
        for (const [k, v] of Object.entries(headers)) {
          xhr.setRequestHeader(k, v);
        }
      },
      ...(Object.keys(drmSystems).length > 0 ? { emeEnabled: true, drmSystems } : {}),
      ...this.options.hlsConfig,
    };

    const hls = new HlsCtor(hlsConfig);
    this.hlsInstance = hls;

    hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
      const levels: QualityLevel[] = hls.levels.map((lvl, idx) => ({
        index: idx,
        label: formatLevelLabel(lvl, idx),
        height: lvl.height,
        width: lvl.width,
        bitrate: lvl.bitrate,
      }));
      if (levels.length > 0) {
        this.host?.emitLevels(levels, hls.currentLevel);
      }
    });

    hls.on(HlsCtor.Events.LEVEL_LOADED, (_evt, data) => {
      const details = data.details as { live?: boolean; totalduration?: number } | undefined;
      if (details?.live) {
        this.host?.emitDuration(Number.POSITIVE_INFINITY, true);
      }
    });

    hls.on(HlsCtor.Events.LEVEL_SWITCHED, (_evt, data) => {
      if (typeof data.level === 'number') {
        this.host?.emitLevelChange(hls.autoLevelEnabled ? -1 : data.level);
      }
    });

    hls.on(HlsCtor.Events.ERROR, (_evt, data) => {
      const fatal = Boolean(data.fatal);
      const response = data.response as { code?: number; text?: string } | undefined;
      const httpStatus = response?.code;
      const type = String(data.type ?? '');
      const details = String(data.details ?? 'HLS error');

      if (!fatal) return;

      if (httpStatus === 401 || httpStatus === 403) {
        this.host?.emitError(
          createError('AUTH_FAILED', `HLS authorization failed (${httpStatus}): ${details}`, true, {
            httpStatus,
            cause: data,
          }),
        );
        return;
      }

      if (type === HlsCtor.ErrorTypes.MEDIA_ERROR && this.mediaRecoveryCount < 1) {
        this.mediaRecoveryCount += 1;
        hls.recoverMediaError();
        return;
      }

      const code =
        type === HlsCtor.ErrorTypes.NETWORK_ERROR
          ? 'NETWORK'
          : type === HlsCtor.ErrorTypes.MEDIA_ERROR
            ? 'DECODE'
            : 'UNKNOWN';

      this.host?.emitError(
        createError(code, `HLS fatal error: ${details}`, true, { httpStatus, cause: data }),
      );
    });

    hls.attachMedia(this.video);
    hls.loadSource(source.url);
  }

  private async loadFlv(source: ResolvedSource, gen: number): Promise<void> {
    const mpegts = await this.resolveMpegtsModule();
    if (gen !== this.loadGeneration) return;

    if (!mpegts.isSupported()) {
      throw createError('UNSUPPORTED', 'This browser does not support MSE FLV playback.', true);
    }

    const transformed = this.host
      ? await this.host.transformRequest({ url: source.url, headers: {}, kind: 'stream' })
      : { url: source.url, headers: source.headers ?? {} };

    if (gen !== this.loadGeneration) return;

    const player = mpegts.createPlayer(
      {
        type: 'flv',
        isLive: source.isLive,
        url: transformed.url,
        cors: true,
        withCredentials: Boolean(source.withCredentials),
      },
      {
        // Keep worker off by default to stay compatible with strict CSP headers; callers can opt in via mpegtsConfig.
        enableWorker: false,
        lazyLoad: !source.isLive,
        liveBufferLatencyChasing: source.isLive,
        liveBufferLatencyMaxLatency: 1.5,
        liveBufferLatencyMinRemain: 0.3,
        headers: transformed.headers,
        ...this.options.mpegtsConfig,
      },
    );

    this.mpegtsInstance = player;

    player.on(mpegts.Events.ERROR, (errorType: unknown, errorDetail: unknown, info: unknown) => {
      const infoObj = info as { code?: number; msg?: string } | undefined;
      const httpStatus = typeof infoObj?.code === 'number' ? infoObj.code : undefined;
      const isAuth = httpStatus === 401 || httpStatus === 403;
      const errTypeStr = String(errorType ?? '');
      const code = isAuth
        ? 'AUTH_FAILED'
        : errTypeStr.toLowerCase().includes('network')
          ? 'NETWORK'
          : errTypeStr.toLowerCase().includes('media')
            ? 'DECODE'
            : 'UNKNOWN';

      this.host?.emitError(
        createError(
          code,
          `FLV error (${errTypeStr}): ${String(errorDetail ?? infoObj?.msg ?? 'unknown')}`,
          true,
          { httpStatus, cause: { errorType, errorDetail, info } },
        ),
      );
    });

    player.attachMediaElement(this.video);
    player.load();
  }

  private cleanupEngine(): void {
    if (this.hlsInstance) {
      try {
        this.hlsInstance.destroy();
      } catch {
        // Ignore cleanup errors.
      }
      this.hlsInstance = null;
    }

    if (this.mpegtsInstance) {
      try {
        this.mpegtsInstance.unload();
        this.mpegtsInstance.detachMediaElement();
        this.mpegtsInstance.destroy();
      } catch {
        // Ignore cleanup errors.
      }
      this.mpegtsInstance = null;
    }
  }

  private bindEvents(): void {
    const v = this.video;
    const on = <T extends EventTarget>(
      target: T,
      event: string,
      handler: EventListenerOrEventListenerObject,
    ) => {
      target.addEventListener(event, handler);
      this.removeDomListeners.push(() => target.removeEventListener(event, handler));
    };

    on(v, 'loadstart', () => {
      if (this.host?.getSnapshot().source) {
        this.host.emitState('loading');
      }
    });

    on(v, 'loadedmetadata', () => {
      const duration = v.duration;
      const isLive = !Number.isFinite(duration) && !v.currentSrc.startsWith('blob:');
      this.host?.emitDuration(duration, isLive);
    });

    on(v, 'canplay', () => {
      const state = this.host?.getSnapshot().state;
      if (state === 'loading' || state === 'buffering') {
        this.host?.emitState(v.paused ? 'ready' : 'playing');
      }
    });

    on(v, 'playing', () => {
      this.host?.emitState('playing');
    });

    on(v, 'pause', () => {
      if (!v.ended) {
        this.host?.emitState('paused');
      }
    });

    on(v, 'waiting', () => {
      if (!v.paused && !v.ended) {
        this.host?.emitState('buffering');
      }
    });

    on(v, 'ended', () => {
      this.host?.emitEnded();
    });

    on(v, 'timeupdate', () => {
      this.host?.emitTime(v.currentTime, Number.isFinite(v.duration) ? v.duration : undefined);
    });

    on(v, 'durationchange', () => {
      const isLive = !Number.isFinite(v.duration) && !v.currentSrc.startsWith('blob:');
      this.host?.emitDuration(v.duration, isLive);
    });

    on(v, 'progress', () => {
      if (v.buffered.length > 0) {
        this.host?.emitBuffered(v.buffered.end(v.buffered.length - 1));
      }
    });

    on(v, 'volumechange', () => {
      this.host?.emitVolume(v.volume, v.muted);
    });

    on(v, 'ratechange', () => {
      this.host?.emitRate(v.playbackRate);
    });

    on(v, 'error', () => {
      // Ignore error events when HLS/FLV engine owns error reporting or src was intentionally cleared.
      if (this.hlsInstance || this.mpegtsInstance || !this.host?.getSnapshot().source) return;
      const mediaErr = v.error;
      const code =
        mediaErr?.code === 2
          ? 'NETWORK'
          : mediaErr?.code === 3
            ? 'DECODE'
            : mediaErr?.code === 4
              ? 'UNSUPPORTED'
              : 'UNKNOWN';
      this.host.emitError(
        createError(code, mediaErr?.message || `Media element error (code ${mediaErr?.code ?? 0})`, true, {
          cause: mediaErr,
        }),
      );
    });

    // Fullscreen listeners (standard + webkit + iOS Safari video fullscreen)
    const syncFullscreen = () => {
      const doc = document as PrefixedDocument;
      const target = this.fullscreenTarget ?? this.video;
      const fsEl = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
      const active =
        fsEl === target || fsEl === this.video || Boolean(this.video.webkitDisplayingFullscreen);
      this.host?.emitFullscreen(active);
    };

    on(document, 'fullscreenchange', syncFullscreen);
    on(document, 'webkitfullscreenchange', syncFullscreen);
    on(v, 'webkitbeginfullscreen', () => this.host?.emitFullscreen(true));
    on(v, 'webkitendfullscreen', () => this.host?.emitFullscreen(false));

    // PiP listeners
    on(v, 'enterpictureinpicture', () => this.host?.emitPip(true));
    on(v, 'leavepictureinpicture', () => this.host?.emitPip(false));
    on(v, 'webkitpresentationmodechanged', () => {
      this.host?.emitPip(this.video.webkitPresentationMode === 'picture-in-picture');
    });
  }
}
