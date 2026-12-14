import { JFVideoPlayer } from '../core/player';
import type {
  AnalyticsConfig,
  AuthConfig,
  SourceInput,
  JFVideoPlayerLike,
  JFVideoPlugin,
} from '../core/types';
import {
  WebVideoAdapter,
  type HlsConstructorLike,
  type MpegtsModuleLike,
  type WebAdapterOptions,
} from './adapter';
import { WebPlayerUI, type WebUIOptions } from './ui';

export interface CreateWebPlayerOptions {
  /** Mount container element or CSS selector (required when `video` is not pre-mounted). */
  container?: HTMLElement | string;
  /** Optional existing <video> element to attach to. */
  video?: HTMLVideoElement;
  source?: SourceInput;
  autoplay?: boolean;
  muted?: boolean;
  volume?: number;
  playbackRate?: number;
  loop?: boolean;
  preload?: 'none' | 'metadata' | 'auto';
  playsInline?: boolean;
  /** If true, retries play() muted when browser autoplay policy rejects unmuted playback. */
  autoplayMutedFallback?: boolean;
  /** Enable built-in responsive UI (default: true). Pass false for headless mode. */
  ui?: boolean | WebUIOptions;
  /** Show browser native controls (useful when ui: false). Default: false. */
  nativeControls?: boolean;
  auth?: AuthConfig;
  analytics?: AnalyticsConfig;
  plugins?: JFVideoPlugin[];
  hls?: HlsConstructorLike;
  hlsConfig?: Record<string, unknown>;
  mpegts?: MpegtsModuleLike;
  mpegtsConfig?: Record<string, unknown>;
}

export interface WebPlayer extends JFVideoPlayerLike {
  readonly container: HTMLElement;
  readonly video: HTMLVideoElement;
  readonly adapter: WebVideoAdapter;
}

function resolveContainer(container?: HTMLElement | string): HTMLElement {
  if (!container) {
    throw new Error('createWebPlayer requires a `container` element or selector.');
  }
  if (typeof container === 'string') {
    const found = document.querySelector<HTMLElement>(container);
    if (!found) {
      throw new Error(`Player container not found for selector: ${container}`);
    }
    return found;
  }
  return container;
}

export function createWebPlayer(options: CreateWebPlayerOptions): WebPlayer {
  const container = resolveContainer(options.container);
  const enableUi = options.ui !== false;

  const adapterOptions: WebAdapterOptions = {
    video: options.video,
    fullscreenTarget: container,
    preload: options.preload,
    loop: options.loop,
    playsInline: options.playsInline,
    nativeControls: options.nativeControls ?? !enableUi,
    autoplayMutedFallback: options.autoplayMutedFallback,
    hls: options.hls,
    hlsConfig: options.hlsConfig,
    mpegts: options.mpegts,
    mpegtsConfig: options.mpegtsConfig,
  };

  const adapter = new WebVideoAdapter(adapterOptions);
  const ownsVideo = !options.video;

  if (adapter.video.parentElement !== container) {
    container.appendChild(adapter.video);
  }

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

  const ui = enableUi
    ? new WebPlayerUI(
        container,
        adapter.video,
        player,
        typeof options.ui === 'object' ? options.ui : {},
      )
    : null;

  const originalDestroy = player.destroy.bind(player);
  const webPlayer = Object.assign(player, {
    container,
    video: adapter.video,
    adapter,
    destroy(): void {
      ui?.destroy();
      originalDestroy();
      if (ownsVideo) {
        adapter.video.remove();
      }
    },
  });

  return webPlayer;
}

export { WebVideoAdapter } from './adapter';
export { WebPlayerUI, formatTime } from './ui';
export { DEFAULT_PLAYER_CSS, injectDefaultStyles } from './styles';
export type {
  HlsConstructorLike,
  HlsInstanceLike,
  MpegtsModuleLike,
  MpegtsPlayerLike,
  WebAdapterOptions,
} from './adapter';
export type { WebUIOptions } from './ui';
