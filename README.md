# y-video

多端通用视频播放器 SDK。采用 **单包多入口** + **零平台依赖 Core + 各端 Adapter** 架构：

- `y-video/core`：纯 TypeScript 内核（状态机、事件总线、插件管线、鉴权刷新重试、QoE 播放埋点），**0 DOM 依赖**，可直接复用于 Web、微信/支付宝小程序、UniApp、Taro、React Native。
- `y-video/web`：Web（PC + 移动端 H5）适配器与开箱即用的响应式 UI，支持 MP4/WebM、HLS (`.m3u8`) 点播/直播、FLV 低延迟流、AES-128 Key / 自定义 Header 鉴权、DRM 透传、H5 `playsinline` 与 iOS 全屏/画中画兼容。

## 安装

```bash
pnpm add y-video
# 按需安装流媒体引擎（仅播 MP4 时无需安装）：
pnpm add hls.js      # HLS (.m3u8)
pnpm add mpegts.js   # FLV / 直播低延迟
```

## 快速上手（Web PC / H5）

```ts
import { createWebPlayer } from 'y-video/web';

const player = createWebPlayer({
  container: '#player',
  source: {
    url: 'https://example.com/stream/index.m3u8',
    type: 'hls', // 签名 URL 无后缀时建议显式指定
    isLive: false,
    meta: { videoId: 'vid-1001' },
  },
  autoplayMutedFallback: true,
  // 1. 自定义鉴权与加密 Key 拦截
  auth: {
    async resolveSource(src, reason) {
      // reason: 'initial' | 'auth_retry' (遇到 401/403 时自动触发刷新并断点续播)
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

// 销毁时自动释放 hls.js / mpegts.js、事件监听与定时器
// player.destroy();
```

### Headless 模式（关闭默认 UI）

```ts
const player = createWebPlayer({
  container: '#player',
  ui: false,
  nativeControls: false,
  source: 'https://example.com/demo.mp4',
});
```

## 跨端扩展（小程序 / UniApp / Taro / RN / Flutter）

JS/TS 生态的任意端只需实现 `y-video/core` 导出的最小 `PlayerAdapter` 接口，即可直接复用完整状态机、鉴权刷新重试与播放埋点：

```ts
import { YVideoPlayer, type PlayerAdapter } from 'y-video/core';

// 示例：微信小程序适配器骨架（后续可导出为 y-video/mp）
export function createWechatAdapter(videoId: string): PlayerAdapter {
  let ctx: any = null;
  let host: any = null;
  return {
    name: 'wechat-mp',
    mount(h) {
      host = h;
      ctx = wx.createVideoContext(videoId);
    },
    load(source) { /* 通过组件 props 更新 <video src={source.url} /> */ },
    async play() { ctx.play(); },
    pause() { ctx.pause(); },
    seek(s) { ctx.seek(s); },
    setVolume() {},
    setMuted() {},
    setPlaybackRate(r) { ctx.playbackRate(r); },
    destroy() { ctx = null; host = null; },
  };
}
```

> **关于 Flutter**：Flutter 为 Dart 生态，建议在同仓库下新增 `flutter/` Dart package，对齐 `PlayerSnapshot`、`PlaybackState`、`ErrorCode` 和 `AnalyticsEvent` 契约，底层封装 `video_player` 或 `media_kit`。

## 本地开发与验证

```bash
pnpm typecheck   # TypeScript 类型检查
pnpm build       # 构建 ESM / CJS / .d.ts 到 dist/
pnpm test        # 运行核心状态机、鉴权、埋点单元测试
pnpm dev         # 启动 demo/index.html 本地交互调试页
```
