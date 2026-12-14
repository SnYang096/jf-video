# @jerryfinn/jf-video

[English](./README.md) | 简体中文

轻量级多端通用视频播放器 SDK，采用 **单包多入口** + **零 DOM 依赖内核 + 各端适配器** 架构：

- `@jerryfinn/jf-video/core`：纯 TypeScript 播放内核（状态机、事件总线、插件管线、401/403 自动刷新鉴权并断点续播、QoE 播放质量埋点），**0 DOM 依赖**。
- `@jerryfinn/jf-video/web`：Web（PC + 移动端 H5）适配器与抖音风格响应式 UI，支持 MP4 / WebM / HLS (`.m3u8`) / FLV 低延迟流、多清晰度无感切流与进度恢复、长按画面左/右侧 2x 倍速播放、竖向悬浮音量胶囊、AES-128 Key / 自定义 Header 鉴权、DRM 透传、H5 `playsinline` 与 iOS 全屏/画中画兼容。
- `@jerryfinn/jf-video/uniapp`：零依赖 UniApp 适配器（兼容 Vue 2 / Vue 3、App、微信小程序等及 H5），自动同步 `<video>` 属性与事件、封装 `uni.createVideoContext`、鉴权重试与长按 2x 倍速。
- `@jerryfinn/jf-video/rn`：零依赖 React Native 适配器（兼容 `react-native-video` v5 / v6），支持声明式 props 驱动、HLS `videoTracks` 清晰度轨道切换、401/403 鉴权重试、全屏/画中画 ref 转发及长按 2x 倍速。

## 多端支持矩阵

| 平台 | 引入入口 | 运行时依赖 |
| :--- | :--- | :--- |
| Web PC / 移动端 H5 | `@jerryfinn/jf-video/web` | 浏览器原生 `<video>`；按需装 `hls.js`（HLS）/ `mpegts.js`（FLV） |
| UniApp（App / 小程序 / H5） | `@jerryfinn/jf-video/uniapp` | 内置 `<video>` + `uni.createVideoContext` |
| React Native（iOS / Android） | `@jerryfinn/jf-video/rn` | `react-native-video`（v5 或 v6） |
| 其他自定义端（Taro / 独立小程序等） | `@jerryfinn/jf-video/core` | 实现最小 `PlayerAdapter` 接口即可 |

## 安装

```bash
pnpm add @jerryfinn/jf-video

# 仅 Web 端播放流媒体时按需安装（纯 MP4、UniApp、RN 无需安装）：
pnpm add hls.js      # HLS (.m3u8)
pnpm add mpegts.js   # FLV / 直播低延迟
```

## 快速上手

### 1. Web（PC / 移动端 H5）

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
    accentColor: '#fe2c55', // 默认抖音玫红，可自定义
    longPressRate: 2,       // 长按左/右 35% 区域触发 2x 倍速（传 0 关闭）
    longPressDelayMs: 300,
  },
  // 1. 自定义鉴权与加密 Key 拦截
  auth: {
    async resolveSource(src, reason) {
      // reason: 'initial' | 'auth_retry'（遇到 401/403 自动触发刷新并断点续播）
      const res = await fetch(`/api/play-token?id=${src.meta?.videoId}&reason=${reason}`);
      const { signedUrl, token } = await res.json();
      return {
        ...src,
        url: signedUrl,
        headers: { Authorization: `Bearer ${token}` },
      };
    },
    async transformRequest(ctx) {
      // 拦截 manifest / segment / key (AES-128) / stream 请求
      if (ctx.kind === 'key') {
        return {
          url: `${ctx.url}?k_sig=xxx`,
          headers: { ...ctx.headers, 'X-Key-Auth': 'secret' },
        };
      }
    },
  },
  // 2. 播放质量（QoE）与行为埋点上报
  analytics: {
    heartbeatIntervalMs: 15_000,
    onReport(event) {
      // event.name: play_request | first_frame | playing | pause | seek
      //             buffering_start | buffering_end | heartbeat | quality_change | rate_change | ended | error
      navigator.sendBeacon?.('/api/video-metrics', JSON.stringify(event));
    },
  },
});

// 销毁时自动释放 hls.js / mpegts.js、事件监听、UI 与定时器：
// player.destroy();
```

#### Headless 模式（关闭内置 UI，完全自定义界面）

```ts
const player = createWebPlayer({
  container: '#player',
  ui: false,
  nativeControls: false,
  source: 'https://example.com/demo.mp4',
});
```

---

### 2. UniApp（Vue 3 / Vue 2 — App、小程序、H5）

> 请从 `@jerryfinn/jf-video/uniapp` 引入（不要从根入口 `@jerryfinn/jf-video` 引入），避免小程序/App 打包器扫描到 Web 端依赖。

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

### 3. React Native（`react-native-video` v5 / v6）

> 请从 `@jerryfinn/jf-video/rn` 引入，确保 Metro 打包器不会扫描 Web 端的动态导入（`hls.js` / `mpegts.js`）。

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
      {/* 长按 2x 倍速手势层 */}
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

### 4. 自定义端扩展（`@jerryfinn/jf-video/core`）

任意 JS/TS 运行时只需实现 `PlayerAdapter` 最小接口，即可直接复用完整状态机、鉴权刷新重试、多清晰度切换、插件系统与埋点上报：

```ts
import { JFVideoPlayer, type PlayerAdapter } from '@jerryfinn/jf-video/core';

const customAdapter: PlayerAdapter = {
  name: 'custom',
  mount(host) { /* 将底层播放器事件通过 host.emit*() 上报 */ },
  load(source) { /* 加载解析后的 source.url 与 source.headers */ },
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

## 本地开发与验证

```bash
pnpm install
pnpm typecheck   # TypeScript 类型检查
pnpm build       # 构建 ESM / CJS / .d.ts 到 dist/
pnpm test        # 运行内核、UniApp 与 RN 适配器单元测试
pnpm dev         # 启动 demo/index.html 交互调试台（内置离线多清晰度视频生成）
```

## 开源协议

[MIT](./LICENSE)
