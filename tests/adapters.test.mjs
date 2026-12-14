import test from 'node:test';
import assert from 'node:assert/strict';
import { createUniAppPlayer } from '../dist/uniapp/index.js';
import { createRNPlayer } from '../dist/rn/index.js';

test('UniApp adapter syncs props, forwards VideoContext calls, retries 401, and handles long-press boost', async () => {
  const ctxCalls = [];
  const mockCtx = {
    play: () => ctxCalls.push(['play']),
    pause: () => ctxCalls.push(['pause']),
    seek: (sec) => ctxCalls.push(['seek', sec]),
    playbackRate: (rate) => ctxCalls.push(['playbackRate', rate]),
    requestFullScreen: (opts) => ctxCalls.push(['requestFullScreen', opts]),
    exitFullScreen: () => ctxCalls.push(['exitFullScreen']),
    stop: () => ctxCalls.push(['stop']),
  };

  let authCalls = 0;
  let latestProps = null;

  const player = createUniAppPlayer({
    videoId: 'demo-video',
    uniGlobal: { createVideoContext: () => mockCtx },
    fullscreenDirection: 90,
    auth: {
      async resolveSource(src, reason) {
        authCalls += 1;
        return {
          ...src,
          url: `https://cdn.example.com/v.mp4?try=${reason}_${authCalls}`,
          headers: { Authorization: `Bearer tok_${authCalls}` },
        };
      },
    },
  });

  const offProps = player.onPropsChange((props) => {
    latestProps = props;
  });

  await player.load({ url: 'https://cdn.example.com/v.mp4', poster: 'https://cdn.example.com/p.jpg' });
  assert.equal(latestProps.id, 'demo-video');
  assert.equal(latestProps.src, 'https://cdn.example.com/v.mp4?try=initial_1');
  assert.equal(latestProps.headers.Authorization, 'Bearer tok_1');
  assert.equal(latestProps.poster, 'https://cdn.example.com/p.jpg');

  player.videoEvents.onLoadedMetadata({ detail: { duration: 100 } });
  assert.equal(player.snapshot.state, 'ready');
  assert.equal(player.snapshot.duration, 100);

  await player.play();
  player.videoEvents.onPlay();
  player.videoEvents.onTimeUpdate({ detail: { currentTime: 28, duration: 100 } });
  player.videoEvents.onProgress({ detail: { buffered: 60 } });
  assert.equal(player.snapshot.bufferedEnd, 60);

  // Douyin-style long-press 2x boost preserves custom rate (1.25x)
  player.setPlaybackRate(1.25);
  player.startLongPressBoost(2);
  assert.equal(player.snapshot.playbackRate, 2);
  player.endLongPressBoost();
  assert.equal(player.snapshot.playbackRate, 1.25);

  // Fullscreen forwarding
  await player.setFullscreen(true);
  player.videoEvents.onFullscreenChange({ detail: { fullScreen: true } });
  assert.equal(player.snapshot.fullscreen, true);
  assert.ok(ctxCalls.some(([fn, arg]) => fn === 'requestFullScreen' && arg?.direction === 90));

  // 401 error triggers auth refresh and restores playback position once metadata arrives
  player.videoEvents.onError({ detail: { statusCode: 401, errMsg: '401 Unauthorized' } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(authCalls, 2);
  assert.equal(latestProps.src, 'https://cdn.example.com/v.mp4?try=auth_retry_2');

  player.videoEvents.onLoadedMetadata({ detail: { duration: 100 } });
  assert.ok(ctxCalls.some(([fn, arg]) => fn === 'seek' && arg === 28));

  offProps();
  player.destroy();
  assert.ok(ctxCalls.some(([fn]) => fn === 'stop'));
});

test('React Native adapter binds props/ref, switches HLS videoTracks, retries 401, and handles long-press boost', async () => {
  const refCalls = [];
  const mockRef = {
    seek: (sec) => refCalls.push(['seek', sec]),
    resume: () => refCalls.push(['resume']),
    pause: () => refCalls.push(['pause']),
    presentFullscreenPlayer: () => refCalls.push(['presentFullscreenPlayer']),
    dismissFullscreenPlayer: () => refCalls.push(['dismissFullscreenPlayer']),
    enterPictureInPicture: () => refCalls.push(['enterPictureInPicture']),
    exitPictureInPicture: () => refCalls.push(['exitPictureInPicture']),
  };

  let authCalls = 0;
  let latestProps = null;

  const player = createRNPlayer({
    auth: {
      async resolveSource(src, reason) {
        authCalls += 1;
        return {
          ...src,
          url: `https://cdn.example.com/live/index.m3u8?try=${reason}_${authCalls}`,
          headers: { 'X-Token': `rn_${authCalls}` },
        };
      },
    },
  });

  player.bindRef(mockRef);
  const offProps = player.onPropsChange((props) => {
    latestProps = props;
  });

  await player.load({ url: 'https://cdn.example.com/live/index.m3u8', type: 'hls' });
  assert.equal(latestProps.source.uri, 'https://cdn.example.com/live/index.m3u8?try=initial_1');
  assert.equal(latestProps.source.headers['X-Token'], 'rn_1');
  assert.equal(latestProps.source.type, 'm3u8');
  assert.equal(latestProps.paused, true);

  player.videoHandlers.onLoad({
    duration: 240,
    videoTracks: [
      { index: 0, height: 1080, width: 1920, bitrate: 4500000 },
      { index: 1, height: 720, width: 1280, bitrate: 2000000 },
    ],
  });
  assert.equal(player.snapshot.state, 'ready');
  assert.equal(player.snapshot.levels.length, 2);
  assert.equal(player.snapshot.levels[0].label, '1080p');

  await player.setLevel(1);
  assert.deepEqual(latestProps.selectedVideoTrack, { type: 'resolution', value: 720 });
  assert.equal(player.snapshot.currentLevel, 1);

  await player.setLevel(-1);
  assert.deepEqual(latestProps.selectedVideoTrack, { type: 'auto' });

  await player.play();
  assert.equal(latestProps.paused, false);
  assert.equal(player.snapshot.state, 'playing');

  player.videoHandlers.onProgress({ currentTime: 64, playableDuration: 90, seekableDuration: 240 });
  assert.equal(player.snapshot.currentTime, 64);
  assert.equal(player.snapshot.bufferedEnd, 90);

  // Douyin-style long-press 2x boost restores previous rate
  player.setPlaybackRate(1.5);
  assert.equal(latestProps.rate, 1.5);
  player.startLongPressBoost(2);
  assert.equal(latestProps.rate, 2);
  player.endLongPressBoost();
  assert.equal(latestProps.rate, 1.5);

  // Fullscreen & PiP ref forwarding
  await player.setFullscreen(true);
  await player.setPip(true);
  player.videoHandlers.onPictureInPictureStatusChanged({ isActive: true });
  assert.equal(player.snapshot.pip, true);
  assert.ok(refCalls.some(([fn]) => fn === 'presentFullscreenPlayer'));
  assert.ok(refCalls.some(([fn]) => fn === 'enterPictureInPicture'));

  // 401 error triggers auth retry and restores seek position on next onLoad
  player.videoHandlers.onError({ error: { code: 401, errorString: 'HTTP 401' } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(authCalls, 2);
  assert.equal(latestProps.source.uri, 'https://cdn.example.com/live/index.m3u8?try=auth_retry_2');

  player.videoHandlers.onLoad({ duration: 240 });
  assert.ok(refCalls.some(([fn, arg]) => fn === 'seek' && arg === 64));

  offProps();
  player.destroy();
  assert.ok(refCalls.some(([fn]) => fn === 'pause'));
});
