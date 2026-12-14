const STYLE_ID = 'jf-video-default-styles';

export const DEFAULT_PLAYER_CSS = `
.yv-root {
  --yv-accent: #fe2c55;
  --yv-bg: #000;
  --yv-surface: rgba(22, 24, 35, 0.92);
  --yv-text: #ffffff;
  --yv-muted: rgba(255, 255, 255, 0.65);
  --yv-radius: 12px;
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: var(--yv-bg);
  color: var(--yv-text);
  border-radius: var(--yv-radius);
  overflow: hidden;
  user-select: none;
  -webkit-user-select: none;
  touch-action: manipulation;
  font-family: "PingFang SC", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  font-size: 13px;
  outline: none;
}

.yv-root:fullscreen,
.yv-root:-webkit-full-screen {
  border-radius: 0;
  width: 100vw;
  height: 100vh;
  aspect-ratio: auto;
}

.yv-root:focus-visible {
  box-shadow: 0 0 0 2px var(--yv-accent);
}

.yv-video {
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  background: #000;
}

/* Center play button — soft Douyin translucent icon */
.yv-center-btn {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 68px;
  height: 68px;
  border-radius: 999px;
  border: none;
  background: rgba(0, 0, 0, 0.36);
  backdrop-filter: blur(6px);
  color: rgba(255, 255, 255, 0.94);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 0.18s ease, background 0.18s ease, opacity 0.18s ease;
  z-index: 3;
}

.yv-center-btn svg {
  margin-left: 3px;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.35));
}

.yv-center-btn:hover {
  transform: scale(1.08);
  background: rgba(0, 0, 0, 0.52);
}

.yv-center-btn[hidden] {
  display: none;
}

/* Buffering spinner */
.yv-spinner {
  position: absolute;
  inset: 0;
  margin: auto;
  width: 38px;
  height: 38px;
  border-radius: 999px;
  border: 3px solid rgba(255, 255, 255, 0.18);
  border-top-color: var(--yv-accent);
  animation: yv-spin 0.75s linear infinite;
  z-index: 4;
  pointer-events: none;
}

.yv-spinner[hidden] {
  display: none;
}

@keyframes yv-spin {
  to { transform: rotate(360deg); }
}

/* Toast notification (quality / speed switch feedback) */
.yv-toast {
  position: absolute;
  left: 16px;
  bottom: 68px;
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--yv-surface);
  backdrop-filter: blur(10px);
  color: var(--yv-text);
  font-size: 12px;
  font-weight: 500;
  pointer-events: none;
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 5;
}

.yv-toast.yv-toast-show {
  opacity: 1;
  transform: translateY(0);
}

/* Long-press 2x speed indicator — Douyin top-center capsule */
.yv-boost-badge {
  position: absolute;
  top: 16px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(22, 24, 35, 0.78);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #fff;
  font-size: 12px;
  font-weight: 500;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  pointer-events: none;
  z-index: 5;
}

.yv-boost-badge[hidden] {
  display: none;
}

.yv-boost-arrows {
  display: inline-flex;
  align-items: center;
  color: var(--yv-accent);
  font-weight: 700;
  letter-spacing: -1px;
}

.yv-boost-arrows span {
  animation: yv-chevron 0.9s ease-in-out infinite;
}

.yv-boost-arrows span:nth-child(2) {
  animation-delay: 0.2s;
}

@keyframes yv-chevron {
  0%, 100% { opacity: 0.3; }
  50% { opacity: 1; }
}

/* Error overlay */
.yv-error {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 20px;
  text-align: center;
  background: rgba(10, 11, 16, 0.88);
  z-index: 6;
}

.yv-error[hidden] {
  display: none;
}

.yv-error-msg {
  max-width: 420px;
  line-height: 1.5;
  color: var(--yv-text);
}

.yv-retry-btn {
  padding: 7px 18px;
  border-radius: 999px;
  border: none;
  background: var(--yv-accent);
  color: #fff;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.yv-retry-btn:hover {
  filter: brightness(1.08);
}

/* Bottom control bar — Douyin Web sleek gradient bar */
.yv-controls {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  padding: 28px 16px 8px;
  background: linear-gradient(
    to top,
    rgba(0, 0, 0, 0.78) 0%,
    rgba(0, 0, 0, 0.34) 58%,
    transparent 100%
  );
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 4;
  transition: opacity 0.22s ease, transform 0.22s ease;
}

.yv-root.yv-controls-hidden .yv-controls {
  opacity: 0;
  pointer-events: none;
  transform: translateY(4px);
}

/* Ultra-slim expanding progress bar */
.yv-progress-wrap {
  position: relative;
  height: 18px;
  display: flex;
  align-items: center;
  cursor: pointer;
  touch-action: none;
}

.yv-progress-wrap[hidden] {
  display: none;
}

.yv-progress-track {
  position: relative;
  width: 100%;
  height: 3px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
  transition: height 0.14s ease;
}

.yv-progress-wrap:hover .yv-progress-track,
.yv-progress-wrap.yv-dragging .yv-progress-track {
  height: 5px;
}

.yv-progress-buffered {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.42);
}

.yv-progress-played {
  position: absolute;
  inset: 0 auto 0 0;
  width: 0%;
  border-radius: 999px;
  background: var(--yv-accent);
}

.yv-progress-thumb {
  position: absolute;
  top: 50%;
  left: 0%;
  width: 12px;
  height: 12px;
  border-radius: 999px;
  background: #fff;
  box-shadow: 0 0 0 3px rgba(254, 44, 85, 0.28), 0 1px 4px rgba(0, 0, 0, 0.5);
  transform: translate(-50%, -50%) scale(0);
  transition: transform 0.14s ease;
}

.yv-progress-wrap:hover .yv-progress-thumb,
.yv-progress-wrap.yv-dragging .yv-progress-thumb {
  transform: translate(-50%, -50%) scale(1);
}

/* Hover timestamp preview pill */
.yv-progress-tip {
  position: absolute;
  bottom: 20px;
  left: 0;
  transform: translateX(-50%);
  padding: 3px 7px;
  border-radius: 5px;
  background: var(--yv-surface);
  color: #fff;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.12s ease;
}

.yv-progress-wrap:hover .yv-progress-tip,
.yv-progress-wrap.yv-dragging .yv-progress-tip {
  opacity: 1;
}

/* Main bottom action bar */
.yv-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  height: 36px;
}

.yv-group {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.yv-group-right {
  gap: 10px;
}

.yv-btn {
  position: relative;
  height: 32px;
  min-width: 32px;
  padding: 0 4px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: rgba(255, 255, 255, 0.9);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  transition: color 0.14s ease, transform 0.14s ease, opacity 0.14s ease;
}

.yv-btn:hover {
  color: #fff;
  transform: scale(1.06);
}

.yv-btn:active {
  transform: scale(0.95);
}

.yv-btn:focus-visible {
  outline: 2px solid var(--yv-accent);
  outline-offset: 1px;
}

.yv-btn[hidden] {
  display: none;
}

/* Douyin-style crisp text controls (Quality / Speed) */
.yv-text-btn {
  min-width: auto;
  padding: 0 6px;
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
  color: rgba(255, 255, 255, 0.88);
}

.yv-text-btn:hover {
  transform: none;
  color: #fff;
}

.yv-text-btn.yv-btn-highlight {
  color: var(--yv-accent);
}

.yv-time {
  display: inline-flex;
  align-items: center;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  padding: 0 6px;
}

.yv-time[hidden] {
  display: none;
}

.yv-time-cur {
  color: #fff;
  font-weight: 500;
}

.yv-time-sep,
.yv-time-dur {
  color: var(--yv-muted);
}

.yv-live-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 9px;
  border-radius: 999px;
  background: rgba(254, 44, 85, 0.22);
  color: #ff6b86;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.04em;
}

.yv-live-badge::before {
  content: "";
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--yv-accent);
  animation: yv-pulse 1.4s ease-in-out infinite;
}

.yv-live-badge[hidden] {
  display: none;
}

@keyframes yv-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.8); }
}

/* Popover wrapper with invisible hover bridge so cursor moves smoothly into menu */
.yv-menu-wrap,
.yv-volume-wrap {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.yv-menu-wrap[hidden],
.yv-volume-wrap[hidden] {
  display: none;
}

.yv-menu-wrap::after,
.yv-volume-wrap::after {
  content: "";
  position: absolute;
  left: -8px;
  right: -8px;
  bottom: 100%;
  height: 14px;
}

/* Centered frosted dark popover (Douyin style) */
.yv-menu {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 10px);
  transform: translateX(-50%);
  min-width: 78px;
  padding: 6px 4px;
  border-radius: 10px;
  background: var(--yv-surface);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 6;
}

.yv-menu[hidden] {
  display: none;
}

.yv-menu-item {
  border: none;
  border-radius: 6px;
  background: transparent;
  color: rgba(255, 255, 255, 0.84);
  padding: 6px 14px;
  text-align: center;
  cursor: pointer;
  font-size: 13px;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease;
}

.yv-menu-item:hover {
  background: rgba(255, 255, 255, 0.09);
  color: #fff;
}

.yv-menu-item.yv-active {
  color: var(--yv-accent);
  font-weight: 600;
}

/* Douyin vertical volume capsule above speaker icon */
.yv-volume-panel {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 10px);
  transform: translateX(-50%);
  width: 38px;
  padding: 10px 0 12px;
  border-radius: 10px;
  background: var(--yv-surface);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
  border: 1px solid rgba(255, 255, 255, 0.08);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  z-index: 6;
}

.yv-volume-panel[hidden] {
  display: none;
}

.yv-volume-pct {
  font-size: 11px;
  color: rgba(255, 255, 255, 0.88);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}

.yv-volume-slider {
  position: relative;
  width: 24px;
  height: 88px;
  display: flex;
  justify-content: center;
  cursor: pointer;
  touch-action: none;
}

.yv-volume-track {
  position: relative;
  width: 3px;
  height: 100%;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.24);
}

.yv-volume-fill {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 100%;
  border-radius: 999px;
  background: var(--yv-accent);
}

.yv-volume-thumb {
  position: absolute;
  left: 50%;
  bottom: 100%;
  width: 11px;
  height: 11px;
  border-radius: 999px;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
  transform: translate(-50%, 50%);
}

@media (max-width: 640px) {
  .yv-controls {
    padding: 20px 10px 6px;
  }
  .yv-group-right {
    gap: 4px;
  }
  .yv-volume-panel {
    display: none !important;
  }
  .yv-center-btn {
    width: 56px;
    height: 56px;
  }
  .yv-time {
    font-size: 12px;
  }
  .yv-text-btn {
    font-size: 12px;
    padding: 0 4px;
  }
}
`;

export function injectDefaultStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = DEFAULT_PLAYER_CSS;
  document.head.appendChild(style);
}
