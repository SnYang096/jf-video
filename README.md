# @jerryfinn/jf-video

English | [简体中文](./README.zh-CN.md)

A lightweight, cross-platform video player SDK built on a **single-package multi-entry** architecture: **zero-DOM TypeScript Core + platform adapters**.

- `@jerryfinn/jf-video/core` — Pure TypeScript playback kernel (state machine, event bus, plugin pipeline, automatic 401/403 token refresh & resume, QoE analytics). **Zero DOM dependencies.**
- `@jerryfinn/jf-video/web` — Web (PC & Mobile H5) adapter with a sleek Douyin/TikTok-style responsive UI: MP4 / WebM / HLS (`.m3u8`) / FLV low-latency streams, multi-quality switching with seamless position restore, hold left/right edge for 2x speed, vertical hover volume slider, AES-128 / custom header auth, DRM passthrough, H5 `playsinline`, iOS fullscreen & PiP.
- `@jerryfinn/jf-video/uniapp` — Zero-dependency UniApp adapter (Vue 2 / Vue 3, App, Mini Programs, H5) syncing `<video>` props & events, `uni.createVideoContext`, auth retry, and hold-to-2x boost.
- `@jerryfinn/jf-video/rn` — Zero-dependency React Native adapter compatible with `react-native-video` (v5 & v6), supporting declarative props, HLS `videoTracks` quality switching, 401/403 auth retry, fullscreen/PiP ref forwarding, and hold-to-2x boost.

## Platform Matrix

| Platform | Entry Point | Runtime Requirements |
| :--- | :--- | :--- |
| Web PC / Mobile H5 | `@jerryfinn/jf-video/web` | Native `<video>`; optional `hls.js` (HLS) / `mpegts.js` (FLV) |
| UniApp (App / Mini Program / H5) | `@jerryfinn/jf-video/uniapp` | Built-in `<video>` + `uni.createVideoContext` |
| React Native (iOS / Android) | `@jerryfinn/jf-video/rn` | `react-native-video` (v5 or v6) |
| Custom Runtimes (Taro, WeChat MP, etc.) | `@jerryfinn/jf-video/core` | Implement the minimal `PlayerAdapter` interface |

## Installation

```bash
pnpm add @jerryfinn/jf-video

# Optional streaming engines for Web (not needed for plain MP4, UniApp, or RN):
pnpm add hls.js      # HLS (.m3u8)
pnpm add mpegts.js   # FLV / low-latency live
```

## Quick Start

### 1. Web (PC / Mobile H5)

```ts
import { createWebPlayer } from '@jerryfinn/jf-video/web';

const player = createWebPlayer({
  container: '#player',
  source: {
    sources: [
      { label: '1080p', url: 'https://example.com/demo-1080p.mp4', height: 1080 },
      { label: '480p', url: 'https://example.com/demo-480p.mp4', height: 480 },
    ],
    meta: { videoId: 'vid-1001' },
  },
  autoplayMutedFallback: true,
  ui: {
    accentColor: '#fe2c55', // Default Douyin rose-red
    longPressRate: 2,       // Hold left/right 35% edge for 2x speed (0 to disable)
    longPressDelayMs: 300,
  },
  // 1. Custom auth & AES-128 key interception
  auth: {
    async resolveSource(src, reason) {
      // reason: 'initial' | 'auth_retry' (auto-refreshes & resumes on 401/403)
      const res = await fetch(`/api/play-token?id=${src.meta?.videoId}&reason=${reason}`);
      const { signedUrl, token } = await res.json();
      return {
        ...src,
        url: signedUrl,
        headers: { Authorization: `Bearer ${token}` },
      };
    },
    async transformRequest(ctx) {
      // Intercept manifest / segment / key (AES-128) / stream requests
      if (ctx.kind === 'key') {
        return {
          url: `${ctx.url}?k_sig=xxx`,
          headers: { ...ctx.headers, 'X-Key-Auth': 'secret' },
        };
      }
    },
  },
  // 2. Playback QoE & behavioral telemetry
  analytics: {
    heartbeatIntervalMs: 15_000,
    onReport(event) {
      // event.name: play_request | first_frame | playing | pause | seek
      //             buffering_start | buffering_end | heartbeat | quality_change | rate_change | ended | error
      navigator.sendBeacon?.('/api/video-metrics', JSON.stringify(event));
    },
  },
});

// Cleanly tears down hls.js / mpegts.js, listeners, UI, and timers:
// player.destroy();
```

#### Headless Web Mode (bring your own UI)

```ts
const player = createWebPlayer({
  container: '#player',
  ui: false,
  nativeControls: false,
  source: 'https://example.com/demo.mp4',
});
```

---

### 2. UniApp (Vue 3 / Vue 2 — App, Mini Programs, H5)

> Always import from `@jerryfinn/jf-video/uniapp` (not the root `@jerryfinn/jf-video` entry) so Mini Program / App bundlers never pull in browser-only Web code.

```vue
<template>
  <view class="player-box">
    <video
      :id="videoProps.id"
      :src="videoProps.src"
      :poster="videoProps.poster"
      :muted="videoProps.muted"
      :loop="videoProps.loop"
      :controls="videoProps.controls"
      :header="videoProps.headers"
      @play="player.videoEvents.onPlay"
      @pause="player.videoEvents.onPause"
      @ended="player.videoEvents.onEnded"
      @waiting="player.videoEvents.onWaiting"
      @timeupdate="player.videoEvents.onTimeUpdate"
      @loadedmetadata="player.videoEvents.onLoadedMetadata"
      @progress="player.videoEvents.onProgress"
      @fullscreenchange="player.videoEvents.onFullscreenChange"
      @error="player.videoEvents.onError"
      @longpress="player.startLongPressBoost(2)"
      @touchend="player.endLongPressBoost"
      @touchcancel="player.endLongPressBoost"
    />
  </view>
</template>

<script setup lang="ts">
import { getCurrentInstance, onBeforeUnmount, ref } from 'vue';
import { createUniAppPlayer, type UniVideoProps } from '@jerryfinn/jf-video/uniapp';

const instance = getCurrentInstance();
const player = createUniAppPlayer({
  videoId: 'jf-uni-video',
  componentInstance: instance?.proxy,
  source: {
    sources: [
      { label: '1080p', url: 'https://example.com/demo-1080p.mp4', height: 1080 },
      { label: '480p', url: 'https://example.com/demo-480p.mp4', height: 480 },
    ],
  },
});

const videoProps = ref<Readonly<UniVideoProps>>(player.videoProps);
const offProps = player.onPropsChange((next) => {
  videoProps.value = next;
});

onBeforeUnmount(() => {
  offProps();
  player.destroy();
});
</script>
```

---

### 3. React Native (`react-native-video` v5 / v6)

> Always import from `@jerryfinn/jf-video/rn` so Metro never scans Web dynamic imports (`hls.js` / `mpegts.js`).

```tsx
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Video from 'react-native-video';
import { createRNPlayer, type RNVideoProps } from '@jerryfinn/jf-video/rn';

export function JFVideoScreen() {
  const player = useMemo(
    () =>
      createRNPlayer({
        source: {
          url: 'https://example.com/stream/master.m3u8',
          type: 'hls',
        },
        auth: {
          async resolveSource(src, reason) {
            const token = await fetchPlayToken(reason);
            return { ...src, headers: { Authorization: `Bearer ${token}` } };
          },
        },
      }),
    [],
  );

  const [videoProps, setVideoProps] = useState<Readonly<RNVideoProps>>(player.videoProps);

  useEffect(() => {
    const off = player.onPropsChange(setVideoProps);
    return () => {
      off();
      player.destroy();
    };
  }, [player]);

  return (
    <View style={styles.box}>
      <Video
        ref={player.bindRef}
        style={StyleSheet.absoluteFill}
        {...videoProps}
        {...player.videoHandlers}
      />
      {/* Hold-to-2x overlay */}
      <Pressable
        style={StyleSheet.absoluteFill}
        delayLongPress={300}
        onPress={() => void player.togglePlay()}
        onLongPress={() => player.startLongPressBoost(2)}
        onPressOut={() => player.endLongPressBoost()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000' },
});
```

---

### 4. Custom Platform Adapter (`@jerryfinn/jf-video/core`)

Any JS/TS runtime can reuse the complete state machine, auth retry loop, multi-source quality switching, plugin API, and QoE analytics by implementing `PlayerAdapter`:

```ts
import { JFVideoPlayer, type PlayerAdapter } from '@jerryfinn/jf-video/core';

const customAdapter: PlayerAdapter = {
  name: 'custom',
  mount(host) { /* bind native events to host.emit*() */ },
  load(source) { /* load resolved source.url & source.headers */ },
  async play() {},
  pause() {},
  seek(seconds) {},
  setVolume(volume) {},
  setMuted(muted) {},
  setPlaybackRate(rate) {},
  destroy() {},
};

const player = new JFVideoPlayer({ adapter: customAdapter });
```

## Development

```bash
pnpm install
pnpm typecheck   # TypeScript type check
pnpm build       # Build ESM / CJS / .d.ts into dist/
pnpm test        # Run core & adapter unit tests
pnpm dev         # Launch demo/index.html interactive playground (includes offline multi-quality generator)
```

## License

[MIT](./LICENSE)
