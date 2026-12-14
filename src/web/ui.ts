import type { QualityLevel, JFVideoPlayerLike } from '../core/types';
import { injectDefaultStyles } from './styles';

export interface WebUIOptions {
  /** Accent color CSS value (maps to --jfv-accent). Default: Douyin rose-red (#fe2c55). */
  accentColor?: string;
  /** Playback rates offered in the speed menu. Default: [2, 1.5, 1.25, 1, 0.75, 0.5]. */
  playbackRates?: number[];
  /** Auto-hide delay for controls during playback (ms). Default: 3000. */
  hideDelayMs?: number;
  /** Enable keyboard shortcuts when player container has focus. Default: true. */
  keyboardShortcuts?: boolean;
  /** Playback rate used when long-pressing left/right edge of the video. Set 0 to disable. Default: 2. */
  longPressRate?: number;
  /** Hold duration (ms) before long-press boost activates. Default: 300. */
  longPressDelayMs?: number;
}

const ICONS = {
  play: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 5.25c0-1.02 1.11-1.66 2-1.14l10.2 6.01c.86.51.86 1.75 0 2.26l-10.2 6.01c-.89.52-2-.12-2-1.14V5.25z"/></svg>',
  playLarge: '<svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 5.25c0-1.02 1.11-1.66 2-1.14l10.2 6.01c.86.51.86 1.75 0 2.26l-10.2 6.01c-.89.52-2-.12-2-1.14V5.25z"/></svg>',
  pause: '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.2" height="15" rx="1.6"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.6"/></svg>',
  volume: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none"/><path d="M15.2 8.8a4.5 4.5 0 0 1 0 6.4"/><path d="M18.1 6a8.5 8.5 0 0 1 0 12"/></svg>',
  muted: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5L6 9H3v6h3l5 4V5z" fill="currentColor" stroke="none"/><path d="M21 9l-6 6"/><path d="M15 9l6 6"/></svg>',
  pip: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="2.5"/><rect x="11.5" y="11" width="7" height="5.5" rx="1.2" fill="currentColor" stroke="none"/></svg>',
  fsEnter: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 4H5a1 1 0 0 0-1 1v3"/><path d="M16 4h3a1 1 0 0 1 1 1v3"/><path d="M20 16v3a1 1 0 0 1-1 1h-3"/><path d="M4 16v3a1 1 0 0 0 1 1h3"/></svg>',
  fsExit: '<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3a1 1 0 0 0 1-1V4"/><path d="M20 8h-3a1 1 0 0 1-1-1V4"/><path d="M16 20v-3a1 1 0 0 1 1-1h3"/><path d="M8 20v-3a1 1 0 0 0-1-1H4"/></svg>',
};

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export class WebPlayerUI {
  private readonly root: HTMLElement;
  private readonly video: HTMLVideoElement;
  private readonly player: JFVideoPlayerLike;
  private readonly options: Required<WebUIOptions>;

  private readonly centerBtn: HTMLButtonElement;
  private readonly spinner: HTMLDivElement;
  private readonly toastEl: HTMLDivElement;
  private readonly boostBadge: HTMLDivElement;
  private readonly errorBox: HTMLDivElement;
  private readonly errorMsg: HTMLDivElement;
  private readonly retryBtn: HTMLButtonElement;

  private readonly controls: HTMLDivElement;
  private readonly progressWrap: HTMLDivElement;
  private readonly progressBuffered: HTMLDivElement;
  private readonly progressPlayed: HTMLDivElement;
  private readonly progressThumb: HTMLDivElement;
  private readonly progressTip: HTMLDivElement;

  private readonly playBtn: HTMLButtonElement;
  private readonly timeEl: HTMLSpanElement;
  private readonly timeCurEl: HTMLSpanElement;
  private readonly timeDurEl: HTMLSpanElement;
  private readonly liveBadge: HTMLSpanElement;

  private readonly qualityWrap: HTMLDivElement;
  private readonly qualityBtn: HTMLButtonElement;
  private readonly qualityMenu: HTMLDivElement;

  private readonly rateWrap: HTMLDivElement;
  private readonly rateBtn: HTMLButtonElement;
  private readonly rateMenu: HTMLDivElement;

  private readonly volumeWrap: HTMLDivElement;
  private readonly muteBtn: HTMLButtonElement;
  private readonly volumePanel: HTMLDivElement;
  private readonly volumePct: HTMLSpanElement;
  private readonly volumeSlider: HTMLDivElement;
  private readonly volumeFill: HTMLDivElement;
  private readonly volumeThumb: HTMLDivElement;

  private readonly pipBtn: HTMLButtonElement;
  private readonly fsBtn: HTMLButtonElement;

  private readonly cleanups: Array<() => void> = [];
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressTimer: ReturnType<typeof setTimeout> | null = null;
  private longPressActive = false;
  private savedPlaybackRate = 1;
  private suppressNextClick = false;
  private dragging = false;
  private dragRatio = 0;
  private volumeDragging = false;
  private controlsHovered = false;

  constructor(
    root: HTMLElement,
    video: HTMLVideoElement,
    player: JFVideoPlayerLike,
    options: WebUIOptions = {},
  ) {
    injectDefaultStyles();

    this.root = root;
    this.video = video;
    this.player = player;
    this.options = {
      accentColor: options.accentColor ?? '',
      playbackRates: options.playbackRates ?? [2, 1.5, 1.25, 1, 0.75, 0.5],
      hideDelayMs: options.hideDelayMs ?? 3000,
      keyboardShortcuts: options.keyboardShortcuts ?? true,
      longPressRate: options.longPressRate ?? 2,
      longPressDelayMs: options.longPressDelayMs ?? 300,
    };

    this.root.classList.add('jfv-root');
    this.root.tabIndex = 0;
    this.root.setAttribute('role', 'region');
    this.root.setAttribute('aria-label', 'Video player');
    if (this.options.accentColor) {
      this.root.style.setProperty('--jfv-accent', this.options.accentColor);
    }

    this.video.classList.add('jfv-video');

    // Center play button
    this.centerBtn = this.el('button', 'jfv-center-btn');
    this.centerBtn.type = 'button';
    this.centerBtn.setAttribute('aria-label', 'Play video');
    this.centerBtn.innerHTML = ICONS.playLarge;

    // Buffering spinner
    this.spinner = this.el('div', 'jfv-spinner');
    this.spinner.hidden = true;

    // Switch feedback toast
    this.toastEl = this.el('div', 'jfv-toast');
    this.toastEl.setAttribute('role', 'status');
    this.toastEl.setAttribute('aria-live', 'polite');

    // Long-press 2x speed capsule
    this.boostBadge = this.el('div', 'jfv-boost-badge');
    this.boostBadge.hidden = true;
    const rateLabel = Number.isInteger(this.options.longPressRate)
      ? `${this.options.longPressRate}.0x`
      : `${this.options.longPressRate}x`;
    this.boostBadge.innerHTML = `<span class="jfv-boost-arrows" aria-hidden="true"><span>»</span><span>»</span></span><span>${rateLabel} 倍速播放中</span>`;

    // Error overlay
    this.errorBox = this.el('div', 'jfv-error');
    this.errorBox.hidden = true;
    this.errorMsg = this.el('div', 'jfv-error-msg');
    this.retryBtn = this.el('button', 'jfv-retry-btn');
    this.retryBtn.type = 'button';
    this.retryBtn.textContent = '重试';
    this.errorBox.append(this.errorMsg, this.retryBtn);

    // Controls container
    this.controls = this.el('div', 'jfv-controls');

    // Progress bar (Douyin ultra-slim expanding bar + hover timestamp pill)
    this.progressWrap = this.el('div', 'jfv-progress-wrap');
    this.progressWrap.setAttribute('role', 'slider');
    this.progressWrap.setAttribute('aria-label', 'Seek timeline');
    this.progressWrap.setAttribute('aria-valuemin', '0');
    this.progressWrap.setAttribute('aria-valuemax', '100');
    this.progressWrap.setAttribute('aria-valuenow', '0');

    const track = this.el('div', 'jfv-progress-track');
    this.progressBuffered = this.el('div', 'jfv-progress-buffered');
    this.progressPlayed = this.el('div', 'jfv-progress-played');
    this.progressThumb = this.el('div', 'jfv-progress-thumb');
    this.progressTip = this.el('div', 'jfv-progress-tip');
    this.progressTip.textContent = '00:00';
    track.append(this.progressBuffered, this.progressPlayed, this.progressThumb);
    this.progressWrap.append(this.progressTip, track);

    // Control bar buttons (Douyin Web layout: Left = Play + Time/Live; Right = Quality + Speed + Volume + PiP + Fullscreen)
    const bar = this.el('div', 'jfv-bar');
    const leftGroup = this.el('div', 'jfv-group');
    const rightGroup = this.el('div', 'jfv-group jfv-group-right');

    this.playBtn = this.el('button', 'jfv-btn');
    this.playBtn.type = 'button';
    this.playBtn.setAttribute('aria-label', 'Play');
    this.playBtn.innerHTML = ICONS.play;

    this.timeEl = this.el('span', 'jfv-time');
    this.timeCurEl = this.el('span', 'jfv-time-cur');
    this.timeCurEl.textContent = '00:00';
    const timeSep = this.el('span', 'jfv-time-sep');
    timeSep.textContent = ' / ';
    this.timeDurEl = this.el('span', 'jfv-time-dur');
    this.timeDurEl.textContent = '00:00';
    this.timeEl.append(this.timeCurEl, timeSep, this.timeDurEl);

    this.liveBadge = this.el('span', 'jfv-live-badge');
    this.liveBadge.textContent = 'LIVE';
    this.liveBadge.hidden = true;

    leftGroup.append(this.playBtn, this.timeEl, this.liveBadge);

    // Quality menu
    this.qualityWrap = this.el('div', 'jfv-menu-wrap');
    this.qualityWrap.hidden = true;
    this.qualityBtn = this.el('button', 'jfv-btn jfv-text-btn');
    this.qualityBtn.type = 'button';
    this.qualityBtn.setAttribute('aria-label', 'Quality');
    this.qualityBtn.textContent = '自动';
    this.qualityMenu = this.el('div', 'jfv-menu');
    this.qualityMenu.hidden = true;
    this.qualityWrap.append(this.qualityBtn, this.qualityMenu);

    // Playback rate menu
    this.rateWrap = this.el('div', 'jfv-menu-wrap');
    this.rateBtn = this.el('button', 'jfv-btn jfv-text-btn');
    this.rateBtn.type = 'button';
    this.rateBtn.setAttribute('aria-label', 'Playback speed');
    this.rateBtn.textContent = '倍速';
    this.rateMenu = this.el('div', 'jfv-menu');
    this.rateMenu.hidden = true;
    this.rateWrap.append(this.rateBtn, this.rateMenu);
    this.renderRateMenu();

    // Volume control with Douyin-style vertical popup slider
    this.volumeWrap = this.el('div', 'jfv-volume-wrap');
    this.muteBtn = this.el('button', 'jfv-btn');
    this.muteBtn.type = 'button';
    this.muteBtn.setAttribute('aria-label', 'Mute');
    this.muteBtn.innerHTML = ICONS.volume;

    this.volumePanel = this.el('div', 'jfv-volume-panel');
    this.volumePanel.hidden = true;
    this.volumePct = this.el('span', 'jfv-volume-pct');
    this.volumePct.textContent = '100%';
    this.volumeSlider = this.el('div', 'jfv-volume-slider');
    this.volumeSlider.setAttribute('role', 'slider');
    this.volumeSlider.setAttribute('aria-label', 'Volume');
    this.volumeSlider.setAttribute('aria-valuemin', '0');
    this.volumeSlider.setAttribute('aria-valuemax', '100');
    this.volumeSlider.setAttribute('aria-valuenow', '100');
    const volTrack = this.el('div', 'jfv-volume-track');
    this.volumeFill = this.el('div', 'jfv-volume-fill');
    this.volumeThumb = this.el('div', 'jfv-volume-thumb');
    volTrack.append(this.volumeFill, this.volumeThumb);
    this.volumeSlider.append(volTrack);
    this.volumePanel.append(this.volumePct, this.volumeSlider);
    this.volumeWrap.append(this.muteBtn, this.volumePanel);

    // PiP button
    this.pipBtn = this.el('button', 'jfv-btn');
    this.pipBtn.type = 'button';
    this.pipBtn.setAttribute('aria-label', 'Picture in Picture');
    this.pipBtn.innerHTML = ICONS.pip;
    this.pipBtn.hidden = !this.isPipSupported();

    // Fullscreen button
    this.fsBtn = this.el('button', 'jfv-btn');
    this.fsBtn.type = 'button';
    this.fsBtn.setAttribute('aria-label', 'Fullscreen');
    this.fsBtn.innerHTML = ICONS.fsEnter;

    rightGroup.append(this.qualityWrap, this.rateWrap, this.volumeWrap, this.pipBtn, this.fsBtn);
    bar.append(leftGroup, rightGroup);
    this.controls.append(this.progressWrap, bar);

    this.root.append(this.centerBtn, this.spinner, this.toastEl, this.boostBadge, this.errorBox, this.controls);

    this.bindUIEvents();
    this.bindPlayerEvents();
    this.syncAll();
  }

  destroy(): void {
    this.endLongPress(false);
    this.clearHideTimer();
    this.clearToastTimer();
    for (const cleanup of this.cleanups.splice(0)) {
      cleanup();
    }
    this.centerBtn.remove();
    this.spinner.remove();
    this.toastEl.remove();
    this.boostBadge.remove();
    this.errorBox.remove();
    this.controls.remove();
    this.root.classList.remove('jfv-root', 'jfv-controls-hidden');
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
  ): HTMLElementTagNameMap[K] {
    const node = document.createElement(tag);
    node.className = className;
    return node;
  }

  private isPipSupported(): boolean {
    const safariVideo = this.video as HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
    };
    return Boolean(
      (typeof document !== 'undefined' &&
        document.pictureInPictureEnabled &&
        typeof this.video.requestPictureInPicture === 'function') ||
        safariVideo.webkitSupportsPresentationMode?.('picture-in-picture'),
    );
  }

  private bindUIEvents(): void {
    const add = <T extends EventTarget>(
      target: T,
      event: string,
      handler: EventListenerOrEventListenerObject,
    ) => {
      target.addEventListener(event, handler);
      this.cleanups.push(() => target.removeEventListener(event, handler));
    };

    const togglePlay = () => {
      void this.player.togglePlay().catch(() => {
        // Error surfaced via error event and overlay.
      });
    };

    add(this.centerBtn, 'click', togglePlay);
    add(this.playBtn, 'click', togglePlay);
    add(this.retryBtn, 'click', () => {
      void this.player.retry().catch(() => {});
    });

    // Keep controls visible while interacting with the control bar
    add(this.controls, 'pointerenter', () => {
      this.controlsHovered = true;
      this.clearHideTimer();
    });
    add(this.controls, 'pointerleave', () => {
      this.controlsHovered = false;
      this.showControlsTemporarily();
    });

    // Click + Douyin long-press left/right edge for 2x playback speed
    let lastPointerType = 'mouse';
    let pressStartX = 0;
    let pressStartY = 0;
    let pressPointerId: number | null = null;

    add(this.video, 'pointerdown', (e) => {
      const pe = e as PointerEvent;
      lastPointerType = pe.pointerType || 'mouse';
      if (this.options.longPressRate <= 0) return;
      if (pe.pointerType === 'mouse' && pe.button !== 0) return;
      const snap = this.player.snapshot;
      if (snap.isLive || (snap.state !== 'playing' && snap.state !== 'buffering')) return;

      const rect = this.video.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = (pe.clientX - rect.left) / rect.width;
      // Trigger only on left 35% or right 35% edge zones (Douyin style)
      if (ratio > 0.35 && ratio < 0.65) return;

      pressStartX = pe.clientX;
      pressStartY = pe.clientY;
      pressPointerId = pe.pointerId;
      this.clearLongPressTimer();
      this.longPressTimer = setTimeout(() => {
        this.longPressTimer = null;
        const cur = this.player.snapshot;
        if (cur.isLive || (cur.state !== 'playing' && cur.state !== 'buffering')) return;
        this.longPressActive = true;
        this.suppressNextClick = true;
        this.savedPlaybackRate = cur.playbackRate;
        this.boostBadge.hidden = false;
        this.player.setPlaybackRate(this.options.longPressRate);
      }, this.options.longPressDelayMs);
    });

    add(window, 'pointermove', (e) => {
      if (this.longPressTimer === null) return;
      const pe = e as PointerEvent;
      if (pressPointerId !== null && pe.pointerId !== pressPointerId) return;
      if (Math.hypot(pe.clientX - pressStartX, pe.clientY - pressStartY) > 12) {
        this.clearLongPressTimer();
      }
    });

    const releaseLongPress = (e?: Event) => {
      if (e && pressPointerId !== null && (e as PointerEvent).pointerId !== pressPointerId) return;
      pressPointerId = null;
      this.endLongPress(true);
    };
    add(window, 'pointerup', releaseLongPress);
    add(window, 'pointercancel', releaseLongPress);
    add(window, 'blur', () => {
      pressPointerId = null;
      this.endLongPress(true);
    });
    add(this.video, 'contextmenu', (e) => {
      if (this.longPressActive || this.longPressTimer !== null) {
        e.preventDefault();
      }
    });

    add(this.video, 'click', () => {
      if (this.suppressNextClick) {
        this.suppressNextClick = false;
        return;
      }
      this.closeMenus();
      if (lastPointerType === 'touch') {
        if (this.root.classList.contains('jfv-controls-hidden')) {
          this.showControlsTemporarily();
        } else if (this.player.snapshot.state === 'playing') {
          this.hideControls();
        } else {
          togglePlay();
        }
        return;
      }
      togglePlay();
    });
    add(this.video, 'dblclick', () => {
      if (lastPointerType !== 'touch') {
        void this.player.setFullscreen(!this.player.snapshot.fullscreen).catch(() => {});
      }
    });

    // Auto-hide controls on pointer movement
    add(this.root, 'pointermove', () => this.showControlsTemporarily());
    add(this.root, 'pointerleave', () => {
      this.controlsHovered = false;
      if (this.player.snapshot.state === 'playing' && !this.dragging && !this.volumeDragging) {
        this.hideControls();
      }
    });

    // Seek progress bar (mouse + touch via Pointer Events + hover preview tooltip)
    const calcRatio = (clientX: number): number => {
      const rect = this.progressWrap.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    };

    const updateProgressTip = (ratio: number) => {
      const duration = this.player.snapshot.duration;
      this.progressTip.textContent = formatTime(ratio * duration);
      // Clamp tooltip position slightly inward so it doesn't clip at edges
      const clampedPct = Math.min(96, Math.max(4, ratio * 100));
      this.progressTip.style.left = `${clampedPct.toFixed(2)}%`;
    };

    add(this.progressWrap, 'pointerdown', (e) => {
      if (this.player.snapshot.isLive || this.player.snapshot.duration <= 0) return;
      const pe = e as PointerEvent;
      this.dragging = true;
      this.progressWrap.classList.add('jfv-dragging');
      this.progressWrap.setPointerCapture?.(pe.pointerId);
      this.dragRatio = calcRatio(pe.clientX);
      this.renderProgressRatio(this.dragRatio);
      updateProgressTip(this.dragRatio);
      this.showControlsTemporarily();
    });

    add(this.progressWrap, 'pointermove', (e) => {
      const pe = e as PointerEvent;
      const ratio = calcRatio(pe.clientX);
      updateProgressTip(ratio);
      if (!this.dragging) return;
      this.dragRatio = ratio;
      this.renderProgressRatio(this.dragRatio);
      this.timeCurEl.textContent = formatTime(this.dragRatio * this.player.snapshot.duration);
    });

    const finishDrag = () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.progressWrap.classList.remove('jfv-dragging');
      const duration = this.player.snapshot.duration;
      if (duration > 0) {
        this.player.seek(this.dragRatio * duration);
      }
    };
    add(this.progressWrap, 'pointerup', finishDrag);
    add(this.progressWrap, 'pointercancel', finishDrag);

    // Volume & vertical popup slider (Douyin style)
    const setVolumeFromClientY = (clientY: number) => {
      const rect = this.volumeSlider.getBoundingClientRect();
      if (rect.height <= 0) return;
      const ratio = Math.min(1, Math.max(0, (rect.bottom - clientY) / rect.height));
      this.player.setVolume(Number(ratio.toFixed(2)));
    };

    add(this.muteBtn, 'click', (e) => {
      e.stopPropagation();
      const snap = this.player.snapshot;
      if (snap.muted || snap.volume === 0) {
        this.player.setMuted(false);
        if (snap.volume === 0) this.player.setVolume(0.7);
      } else {
        this.player.setMuted(true);
      }
    });

    add(this.volumeWrap, 'pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'touch') return;
      this.closeMenus();
      this.volumePanel.hidden = false;
    });
    add(this.volumeWrap, 'pointerleave', (e) => {
      if ((e as PointerEvent).pointerType === 'touch' || this.volumeDragging) return;
      this.volumePanel.hidden = true;
    });

    add(this.volumeSlider, 'pointerdown', (e) => {
      e.stopPropagation();
      const pe = e as PointerEvent;
      this.volumeDragging = true;
      this.volumeSlider.setPointerCapture?.(pe.pointerId);
      setVolumeFromClientY(pe.clientY);
    });
    add(this.volumeSlider, 'pointermove', (e) => {
      if (!this.volumeDragging) return;
      setVolumeFromClientY((e as PointerEvent).clientY);
    });
    const finishVolumeDrag = () => {
      this.volumeDragging = false;
      if (!this.volumeWrap.matches(':hover')) {
        this.volumePanel.hidden = true;
      }
    };
    add(this.volumeSlider, 'pointerup', finishVolumeDrag);
    add(this.volumeSlider, 'pointercancel', finishVolumeDrag);

    // Hover + Click menus (Douyin desktop hover + mobile tap)
    const bindHoverAndClickMenu = (wrap: HTMLElement, btn: HTMLElement, menu: HTMLElement) => {
      add(wrap, 'pointerenter', (e) => {
        if ((e as PointerEvent).pointerType === 'touch') return;
        this.closeMenus();
        menu.hidden = false;
      });
      add(wrap, 'pointerleave', (e) => {
        if ((e as PointerEvent).pointerType === 'touch') return;
        menu.hidden = true;
      });
      add(btn, 'click', (e) => {
        e.stopPropagation();
        const willOpen = menu.hidden;
        this.closeMenus();
        menu.hidden = !willOpen;
      });
    };

    bindHoverAndClickMenu(this.qualityWrap, this.qualityBtn, this.qualityMenu);
    bindHoverAndClickMenu(this.rateWrap, this.rateBtn, this.rateMenu);

    add(document, 'click', () => this.closeMenus());

    // PiP & Fullscreen
    add(this.pipBtn, 'click', () => {
      void this.player.setPip(!this.player.snapshot.pip).catch(() => {
        this.showToast('视频加载完成后可使用画中画');
      });
    });

    add(this.fsBtn, 'click', () => {
      void this.player.setFullscreen(!this.player.snapshot.fullscreen).catch(() => {});
    });

    // Keyboard shortcuts
    if (this.options.keyboardShortcuts) {
      add(this.root, 'keydown', (e) => {
        const ke = e as KeyboardEvent;
        const snap = this.player.snapshot;
        switch (ke.key) {
          case ' ':
          case 'k':
          case 'K':
            ke.preventDefault();
            togglePlay();
            break;
          case 'ArrowLeft':
            if (!snap.isLive) {
              ke.preventDefault();
              this.player.seek(Math.max(0, snap.currentTime - 5));
            }
            break;
          case 'ArrowRight':
            if (!snap.isLive) {
              ke.preventDefault();
              this.player.seek(snap.currentTime + 5);
            }
            break;
          case 'ArrowUp':
            ke.preventDefault();
            this.player.setVolume(Math.min(1, snap.volume + 0.1));
            break;
          case 'ArrowDown':
            ke.preventDefault();
            this.player.setVolume(Math.max(0, snap.volume - 0.1));
            break;
          case 'm':
          case 'M':
            ke.preventDefault();
            this.player.setMuted(!snap.muted);
            break;
          case 'f':
          case 'F':
            ke.preventDefault();
            void this.player.setFullscreen(!snap.fullscreen).catch(() => {});
            break;
        }
        this.showControlsTemporarily();
      });
    }
  }

  private bindPlayerEvents(): void {
    const p = this.player;
    this.cleanups.push(
      p.on('statechange', () => {
        this.syncState();
        this.syncModeAndTime();
      }),
      p.on('timeupdate', () => this.syncTime()),
      p.on('progress', () => this.syncBuffered()),
      p.on('durationchange', () => this.syncModeAndTime()),
      p.on('volumechange', () => this.syncVolume()),
      p.on('ratechange', () => this.syncRate()),
      p.on('levelschange', () => this.renderQualityMenu()),
      p.on('levelchange', () => this.renderQualityMenu()),
      p.on('fullscreenchange', () => this.syncFullscreen()),
      p.on('error', () => this.syncState()),
    );
  }

  private syncAll(): void {
    this.syncState();
    this.syncModeAndTime();
    this.syncBuffered();
    this.syncVolume();
    this.syncRate();
    this.renderQualityMenu();
    this.syncFullscreen();
  }

  private syncState(): void {
    const { state, error } = this.player.snapshot;
    const isPlaying = state === 'playing' || state === 'buffering';

    this.playBtn.innerHTML = isPlaying ? ICONS.pause : ICONS.play;
    this.playBtn.setAttribute('aria-label', isPlaying ? 'Pause' : 'Play');

    this.spinner.hidden = state !== 'loading' && state !== 'buffering';
    this.centerBtn.hidden =
      state === 'playing' || state === 'loading' || state === 'buffering' || state === 'error';

    if (state === 'error' && error) {
      this.errorMsg.textContent = error.message;
      this.errorBox.hidden = false;
    } else {
      this.errorBox.hidden = true;
    }

    if (state === 'playing') {
      this.showControlsTemporarily();
    } else {
      if (state !== 'buffering') {
        this.endLongPress(true);
      }
      this.clearHideTimer();
      this.root.classList.remove('jfv-controls-hidden');
    }
  }

  private syncModeAndTime(): void {
    const { isLive } = this.player.snapshot;
    this.liveBadge.hidden = !isLive;
    this.progressWrap.hidden = isLive;
    this.timeEl.hidden = isLive;
    this.rateWrap.hidden = isLive;
    this.syncTime();
  }

  private syncTime(): void {
    const { currentTime, duration, isLive } = this.player.snapshot;
    if (isLive) return;
    if (!this.dragging) {
      const ratio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;
      this.renderProgressRatio(ratio);
      this.timeCurEl.textContent = formatTime(currentTime);
      this.timeDurEl.textContent = formatTime(duration);
    } else {
      this.timeCurEl.textContent = formatTime(this.dragRatio * duration);
      this.timeDurEl.textContent = formatTime(duration);
    }
  }

  private renderProgressRatio(ratio: number): void {
    const pct = `${(ratio * 100).toFixed(2)}%`;
    this.progressPlayed.style.width = pct;
    this.progressThumb.style.left = pct;
    this.progressWrap.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  }

  private syncBuffered(): void {
    const { bufferedEnd, duration, isLive } = this.player.snapshot;
    if (isLive || duration <= 0) {
      this.progressBuffered.style.width = '0%';
      return;
    }
    const pct = Math.min(100, Math.max(0, (bufferedEnd / duration) * 100));
    this.progressBuffered.style.width = `${pct.toFixed(2)}%`;
  }

  private syncVolume(): void {
    const { volume, muted } = this.player.snapshot;
    const isMuted = muted || volume === 0;
    const effective = isMuted ? 0 : volume;
    const pct = Math.round(effective * 100);
    this.muteBtn.innerHTML = isMuted ? ICONS.muted : ICONS.volume;
    this.muteBtn.setAttribute('aria-label', isMuted ? 'Unmute' : 'Mute');
    this.volumePct.textContent = `${pct}%`;
    this.volumeFill.style.height = `${pct}%`;
    this.volumeThumb.style.bottom = `${pct}%`;
    this.volumeSlider.setAttribute('aria-valuenow', String(pct));
  }

  private syncRate(): void {
    const rate = this.player.snapshot.playbackRate;
    const isDefault = Math.abs(rate - 1) < 0.001;
    this.rateBtn.textContent = isDefault ? '倍速' : `${rate}x`;
    this.rateBtn.classList.toggle('jfv-btn-highlight', !isDefault);
    this.renderRateMenu();
  }

  private renderRateMenu(): void {
    const current = this.player.snapshot.playbackRate;
    this.rateMenu.replaceChildren();
    for (const rate of this.options.playbackRates) {
      const item = this.el('button', 'jfv-menu-item');
      item.type = 'button';
      item.textContent = `${Number.isInteger(rate) ? `${rate}.0` : rate}x`;
      if (Math.abs(rate - current) < 0.001) item.classList.add('jfv-active');
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        this.player.setPlaybackRate(rate);
        this.showToast(`已切换至 ${rate}x 倍速`);
        this.closeMenus();
      });
      this.rateMenu.append(item);
    }
  }

  private renderQualityMenu(): void {
    const { levels, currentLevel, source } = this.player.snapshot;
    if (levels.length <= 1) {
      this.qualityWrap.hidden = true;
      return;
    }
    this.qualityWrap.hidden = false;
    this.qualityMenu.replaceChildren();

    const isAbrCapable = source?.format === 'hls' && !(source.sources && source.sources.length > 0);
    const items: Array<{ index: number; label: string }> = isAbrCapable
      ? [{ index: -1, label: '自动' }, ...levels.map((l: QualityLevel) => ({ index: l.index, label: l.label }))]
      : levels.map((l: QualityLevel) => ({ index: l.index, label: l.label }));

    const activeItem = items.find((i) => i.index === currentLevel) ?? items[0];
    this.qualityBtn.textContent = activeItem.label;

    for (const entry of items) {
      const btn = this.el('button', 'jfv-menu-item');
      btn.type = 'button';
      btn.textContent = entry.label;
      if (entry.index === currentLevel) btn.classList.add('jfv-active');
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (entry.index !== currentLevel) {
          this.showToast(`正在切换至 ${entry.label}`);
          void this.player.setLevel(entry.index).catch(() => {});
        }
        this.closeMenus();
      });
      this.qualityMenu.append(btn);
    }
  }

  private syncFullscreen(): void {
    const fs = this.player.snapshot.fullscreen;
    this.fsBtn.innerHTML = fs ? ICONS.fsExit : ICONS.fsEnter;
    this.fsBtn.setAttribute('aria-label', fs ? 'Exit fullscreen' : 'Fullscreen');
  }

  private closeMenus(): void {
    this.rateMenu.hidden = true;
    this.qualityMenu.hidden = true;
    this.volumePanel.hidden = true;
  }

  private isAnyMenuOpen(): boolean {
    return !this.rateMenu.hidden || !this.qualityMenu.hidden || !this.volumePanel.hidden;
  }

  private showToast(message: string): void {
    this.clearToastTimer();
    this.toastEl.textContent = message;
    this.toastEl.classList.add('jfv-toast-show');
    this.toastTimer = setTimeout(() => {
      this.toastEl.classList.remove('jfv-toast-show');
      this.toastTimer = null;
    }, 1600);
  }

  private showControlsTemporarily(): void {
    this.root.classList.remove('jfv-controls-hidden');
    this.clearHideTimer();
    if (
      this.player.snapshot.state === 'playing' &&
      !this.dragging &&
      !this.volumeDragging &&
      !this.controlsHovered &&
      !this.isAnyMenuOpen()
    ) {
      this.hideTimer = setTimeout(() => this.hideControls(), this.options.hideDelayMs);
    }
  }

  private hideControls(): void {
    this.closeMenus();
    this.root.classList.add('jfv-controls-hidden');
  }

  private clearHideTimer(): void {
    if (this.hideTimer !== null) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
  }

  private clearToastTimer(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  private clearLongPressTimer(): void {
    if (this.longPressTimer !== null) {
      clearTimeout(this.longPressTimer);
      this.longPressTimer = null;
    }
  }

  private endLongPress(restoreRate: boolean): void {
    this.clearLongPressTimer();
    if (!this.longPressActive) return;
    this.longPressActive = false;
    this.boostBadge.hidden = true;
    if (restoreRate && Math.abs(this.player.snapshot.playbackRate - this.savedPlaybackRate) > 0.001) {
      this.player.setPlaybackRate(this.savedPlaybackRate);
    }
    // Clear suppressNextClick on next tick in case pointerup occurred outside <video> and emits no click.
    setTimeout(() => {
      this.suppressNextClick = false;
    }, 0);
  }
}
