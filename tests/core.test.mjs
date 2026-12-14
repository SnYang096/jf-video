import test from 'node:test';
import assert from 'node:assert/strict';
import {
  JFVideoPlayer,
  createError,
  detectStreamFormat,
  validateMediaUrl,
} from '../dist/core/index.js';
import { formatTime } from '../dist/web/index.js';

function createMockAdapter() {
  let host = null;
  const calls = [];
  const adapter = {
    name: 'mock',
    get host() {
      return host;
    },
    calls,
    mount(h) {
      host = h;
    },
    async load(source) {
      calls.push(['load', source]);
      host.emitDuration(source.isLive ? Infinity : 120, source.isLive);
      host.emitState('ready');
    },
    async play() {
      calls.push(['play']);
      host.emitState('playing');
    },
    pause() {
      calls.push(['pause']);
      host.emitState('paused');
    },
    seek(sec) {
      calls.push(['seek', sec]);
      host.emitTime(sec);
    },
    setVolume(v) {
      calls.push(['setVolume', v]);
      host.emitVolume(v, host.getSnapshot().muted);
    },
    setMuted(m) {
      calls.push(['setMuted', m]);
      host.emitVolume(host.getSnapshot().volume, m);
    },
    setPlaybackRate(r) {
      calls.push(['setPlaybackRate', r]);
      host.emitRate(r);
    },
    destroy() {
      calls.push(['destroy']);
    },
  };
  return adapter;
}

test('detectStreamFormat respects explicit override and strips query/hash', () => {
  assert.equal(detectStreamFormat('https://cdn.example.com/live/stream?token=1', 'hls'), 'hls');
  assert.equal(detectStreamFormat('https://cdn.example.com/a/b.m3u8?exp=99#t=10'), 'hls');
  assert.equal(detectStreamFormat('https://cdn.example.com/live.FLV?auth=abc'), 'flv');
  assert.equal(detectStreamFormat('/assets/demo.webm'), 'webm');
  assert.equal(detectStreamFormat('/assets/demo.mp4'), 'mp4');
  assert.equal(detectStreamFormat('https://cdn.example.com/stream/12345'), 'native');
});

test('validateMediaUrl blocks unsafe schemes and accepts valid URLs', () => {
  assert.equal(validateMediaUrl('https://example.com/v.mp4'), 'https://example.com/v.mp4');
  assert.equal(validateMediaUrl('/local/v.mp4'), '/local/v.mp4');
  assert.equal(validateMediaUrl('blob:https://example.com/123'), 'blob:https://example.com/123');
  assert.throws(() => validateMediaUrl('   '), /empty/i);
  assert.throws(() => validateMediaUrl('javascript:alert(1)'), /Unsupported media URL protocol/i);
});

test('playback lifecycle emits analytics (first_frame, buffering, heartbeat, seek, ended)', async () => {
  const adapter = createMockAdapter();
  const reports = [];
  const player = new JFVideoPlayer({
    adapter,
    analytics: {
      heartbeatIntervalMs: 30,
      onReport: (evt) => reports.push(evt),
    },
  });

  await player.load({ url: 'https://example.com/movie.mp4', meta: { videoId: 'v-01' } });
  await player.play();

  // Simulate buffering stall and recovery
  adapter.host.emitState('buffering');
  await new Promise((r) => setTimeout(r, 15));
  adapter.host.emitState('playing');

  // Wait for at least one heartbeat
  await new Promise((r) => setTimeout(r, 45));

  player.seek(42);
  player.setPlaybackRate(1.5);
  player.pause();
  const countAtPause = reports.filter((e) => e.name === 'heartbeat').length;
  assert.ok(countAtPause >= 1, 'should emit heartbeat while playing');

  await new Promise((r) => setTimeout(r, 45));
  assert.equal(
    reports.filter((e) => e.name === 'heartbeat').length,
    countAtPause,
    'heartbeat should stop while paused',
  );

  adapter.host.emitEnded();
  assert.equal(player.snapshot.state, 'ended');

  const names = reports.map((e) => e.name);
  assert.ok(names.includes('play_request'));
  assert.ok(names.includes('first_frame'));
  assert.ok(names.includes('buffering_start'));
  assert.ok(names.includes('buffering_end'));
  assert.ok(names.includes('seek'));
  assert.ok(names.includes('rate_change'));
  assert.ok(names.includes('pause'));
  assert.ok(names.includes('ended'));

  const bufEnd = reports.find((e) => e.name === 'buffering_end');
  assert.equal(bufEnd.stallCount, 1);
  assert.ok(bufEnd.stallDurationMs >= 10);
  assert.equal(bufEnd.meta.videoId, 'v-01');

  player.destroy();
});

test('auth resolveSource retries on 401 and restores playback position', async () => {
  const adapter = createMockAdapter();
  let resolveCount = 0;

  const player = new JFVideoPlayer({
    adapter,
    auth: {
      maxAuthRetries: 1,
      async resolveSource(src, reason) {
        resolveCount += 1;
        return {
          ...src,
          url: `https://cdn.example.com/video.m3u8?sig=${reason}_${resolveCount}`,
          headers: { Authorization: `Bearer token_${resolveCount}` },
        };
      },
      async transformRequest(ctx) {
        return {
          url: `${ctx.url}&signed=1`,
          headers: { ...ctx.headers, 'X-Kind': ctx.kind },
        };
      },
    },
  });

  await player.load({ url: 'https://cdn.example.com/video.m3u8' });
  await player.play();
  adapter.host.emitTime(35);

  const transformed = await adapter.host.transformRequest({
    url: 'https://cdn.example.com/seg1.ts',
    headers: {},
    kind: 'segment',
  });
  assert.equal(transformed.url, 'https://cdn.example.com/seg1.ts&signed=1');
  assert.equal(transformed.headers.Authorization, 'Bearer token_1');
  assert.equal(transformed.headers['X-Kind'], 'segment');

  // Trigger 401 auth failure -> should refresh once and seek back to 35s
  adapter.host.emitError(createError('AUTH_FAILED', 'Token expired', true, { httpStatus: 401 }));
  await new Promise((r) => setTimeout(r, 10));

  assert.equal(resolveCount, 2);
  assert.match(player.snapshot.source.url, /sig=auth_retry_2/);
  assert.ok(
    adapter.calls.some(([fn, arg]) => fn === 'seek' && arg === 35),
    'should restore position after auth retry',
  );

  // Second 401 exceeds maxAuthRetries -> transitions to fatal error
  adapter.host.emitError(createError('AUTH_FAILED', 'Still denied', true, { httpStatus: 401 }));
  assert.equal(player.snapshot.state, 'error');
  assert.equal(player.snapshot.error.code, 'AUTH_FAILED');

  player.destroy();
});

test('rapid sequential load() ignores stale async resolveSource results', async () => {
  const adapter = createMockAdapter();
  const player = new JFVideoPlayer({
    adapter,
    auth: {
      async resolveSource(src) {
        const delay = src.url.includes('slow') ? 40 : 5;
        await new Promise((r) => setTimeout(r, delay));
        return src;
      },
    },
  });

  const p1 = player.load('https://example.com/slow.mp4');
  const p2 = player.load('https://example.com/fast.mp4');
  await Promise.all([p1, p2]);

  assert.equal(player.snapshot.source.url, 'https://example.com/fast.mp4');
  player.destroy();
});

test('multi-quality source list preserves playback time and playing state on switch', async () => {
  const adapter = createMockAdapter();
  const player = new JFVideoPlayer({ adapter });

  await player.load({
    sources: [
      { label: '1080p', url: 'https://example.com/1080.mp4', height: 1080 },
      { label: '720p', url: 'https://example.com/720.mp4', height: 720 },
    ],
  });
  await player.play();
  adapter.host.emitTime(50);

  await player.setLevel(1);
  assert.equal(player.snapshot.currentLevel, 1);
  assert.equal(player.snapshot.source.url, 'https://example.com/720.mp4');
  assert.ok(adapter.calls.some(([fn, arg]) => fn === 'seek' && arg === 50));
  player.destroy();
});

test('multi-quality switch restores time even when adapter loads async and emits playing directly', async () => {
  const adapter = createMockAdapter();
  adapter.load = async (source) => {
    adapter.calls.push(['load', source]);
    // Simulate real HTMLVideoElement: load() returns before metadata/playing arrive.
  };

  const player = new JFVideoPlayer({ adapter });
  await player.load({
    sources: [
      { label: '1080p', url: 'https://example.com/1080.mp4', height: 1080 },
      { label: '480p', url: 'https://example.com/480.mp4', height: 480 },
    ],
  });
  adapter.host.emitDuration(120, false);
  adapter.host.emitState('ready');
  await player.play();
  adapter.host.emitTime(42);

  await player.setLevel(1);
  // Real browser may emit playing before ready when play() was kicked off during load
  adapter.host.emitDuration(120, false);
  adapter.host.emitState('playing');

  assert.equal(player.snapshot.currentLevel, 1);
  assert.ok(adapter.calls.some(([fn, arg]) => fn === 'seek' && arg === 42));
  player.destroy();
});

test('plugin setup and teardown run cleanly on destroy', () => {
  const adapter = createMockAdapter();
  let tornDown = false;
  const player = new JFVideoPlayer({
    adapter,
    plugins: [
      {
        name: 'demo-plugin',
        setup() {
          return () => {
            tornDown = true;
          };
        },
      },
    ],
  });
  player.destroy();
  assert.equal(tornDown, true);
});

test('formatTime handles standard, hours, and edge inputs', () => {
  assert.equal(formatTime(0), '00:00');
  assert.equal(formatTime(65), '01:05');
  assert.equal(formatTime(3661), '1:01:01');
  assert.equal(formatTime(-5), '00:00');
  assert.equal(formatTime(Number.NaN), '00:00');
});
