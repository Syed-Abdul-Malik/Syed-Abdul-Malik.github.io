/* ==========================================================================
   ANTI GRAVITY — SMOOTH 60FPS SCROLL SEQUENCE ENGINE
   ========================================================================== */

const FRAME_CONFIG = {

  seq1: {
    folder:    'Landing Page Video to frames (1st page to 2nd page animation)',
    count:     300,            // frames 001–300
    prefix:    'ezgif-frame-', // EZGif default prefix
    digits:    3,              // zero-pad: 001, 002, ...
    ext:       '.jpg',         // optimized JPEG frames
  },

  seq2: {
    folder:    'Video to frames (2nd page to 3rd page animation)',
    count:     240,            // frames 001–240
    prefix:    'ezgif-frame-',
    digits:    3,
    ext:       '.jpg',
  },

  /* ── Progressive Preload Tuning ── */
  preloadStride:      6,       // Initial unlock loads every Nth frame (~51 keyframes)
  preloadConcurrency: 8,       // Bounded parallel requests for fast HTTP/2 streaming
  minPreloadMs:       850,     // Brief ignition display even on instant cache hits

  /* ── Scroll zones (non-overlapping panel fade groups) ── */
  zones: {
    seq1Start:    0.06,
    seq1End:      0.56,
    seq2Start:    0.56,
    seq2End:      0.95,

    // Text panel visibility windows [fadeInStart, fullyVisible, startFadeOut, gone]
    page1: [0.00, 0.00, 0.04, 0.10],
    page2: [0.48, 0.55, 0.72, 0.79],
    page3: [0.82, 0.89, 1.01, 1.02],
  },

  /* ── Layout mode ── */
  fitMode: 'cover',

  /* ── Total scroll height in svh units (10 * 100svh = 1000svh) ── */
  scrollMultiplier: 10,

  /* ── Smooth scroll interpolation factor (keeps >= 24fps fluid scrub) ── */
  scrubDamping: 0.14,
};

/* ==========================================================================
   ENGINE
   ========================================================================== */

(function () {
  'use strict';

  const canvas       = document.getElementById('frame-canvas');
  const ctx          = canvas.getContext('2d');
  const preload      = document.getElementById('preload-screen');
  const fireCanvas   = document.getElementById('fire-canvas');
  const fireCtx      = fireCanvas ? fireCanvas.getContext('2d') : null;
  const preloadBar   = document.getElementById('preload-bar');
  const preloadTxt   = document.getElementById('preload-status');
  const preloadPct   = document.getElementById('preload-pct');
  const page1        = document.getElementById('page-1');
  const page2        = document.getElementById('page-2');
  const page3        = document.getElementById('page-3');
  const progressFill = document.getElementById('scroll-progress-fill');

  const frames1 = [];
  const frames2 = [];

  let loadRatio       = 0;
  let frameRequestId  = null;
  let fireRequestId   = null;
  let currentImg      = null;
  let targetProgress  = 0;
  let smoothProgress  = 0;
  let engineStarted   = false;
  let stopFireLoop    = null;

  function pad(n, digits) {
    return String(n).padStart(digits, '0');
  }

  function buildFrameUrls(seqCfg) {
    const urls = [];
    for (let i = 1; i <= seqCfg.count; i++) {
      urls.push(encodeURI(`${seqCfg.folder}/${seqCfg.prefix}${pad(i, seqCfg.digits)}${seqCfg.ext}`));
    }
    return urls;
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function clamp(x, min, max) {
    return Math.max(min, Math.min(max, x));
  }

  function mapRange(value, inMin, inMax, outMin, outMax) {
    const t = clamp((value - inMin) / (inMax - inMin), 0, 1);
    return lerp(outMin, outMax, t);
  }

  function panelOpacity(progress, win) {
    const [fi, fv, fo, g] = win;
    if (progress < fi) return 0;
    if (progress < fv) return mapRange(progress, fi, fv, 0, 1);
    if (progress < fo) return 1;
    if (progress < g)  return mapRange(progress, fo, g, 1, 0);
    return 0;
  }

  // ── Canvas sizing ────────────────────────────────────────────────────────

  function resizeCanvas() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw  = window.innerWidth;
    const vh  = window.innerHeight;

    canvas.width        = Math.round(vw * dpr);
    canvas.height       = Math.round(vh * dpr);
    canvas.style.width  = '100%';
    canvas.style.height = '100%';

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    if (currentImg) drawImage(currentImg);
  }

  function drawImage(img) {
    if (!img || !img.complete || img.naturalWidth === 0) return;
    currentImg = img;

    const vw = window.innerWidth;
    const vh = window.innerHeight;
    ctx.clearRect(0, 0, vw, vh);

    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const scale = FRAME_CONFIG.fitMode === 'cover'
      ? Math.max(vw / iw, vh / ih)
      : Math.min(vw / iw, vh / ih);

    const sw = iw * scale;
    const sh = ih * scale;
    const sx = (vw - sw) / 2;
    const sy = (vh - sh) / 2;
    ctx.drawImage(img, sx, sy, sw, sh);
  }

  // ── Interactive Fire Ember Preloader ────────────────────────────────────

  function initFirePreloader() {
    if (!fireCanvas || !fireCtx || !preload) return () => {};

    const particles = [];
    const pointer = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.58, active: false, vx: 0, vy: 0 };
    let fw = 0;
    let fh = 0;

    function sizeFireCanvas() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      fw = window.innerWidth;
      fh = window.innerHeight;
      fireCanvas.width  = Math.round(fw * dpr);
      fireCanvas.height = Math.round(fh * dpr);
      fireCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function spawnEmber(x, y, burst) {
      const angle = burst ? (Math.random() * Math.PI * 2) : (-Math.PI / 2 + (Math.random() - 0.5) * 0.7);
      const speed = burst ? (1.2 + Math.random() * 4.2) : (0.8 + Math.random() * 2.2);
      return {
        x: x !== undefined ? x : Math.random() * fw,
        y: y !== undefined ? y : fh + Math.random() * 40,
        vx: Math.cos(angle) * speed * (burst ? 1 : 0.45),
        vy: burst ? Math.sin(angle) * speed - 0.9 : -(1.1 + Math.random() * 2.4 + loadRatio * 1.4),
        radius: burst ? (1.8 + Math.random() * 3.4) : (1.2 + Math.random() * 2.8),
        life: 0,
        maxLife: burst ? (42 + Math.random() * 36) : (85 + Math.random() * 95),
        hue: 22 + Math.random() * 20, // warm fire amber-gold range
        flicker: Math.random() * Math.PI * 2,
      };
    }

    sizeFireCanvas();
    for (let i = 0; i < 65; i++) {
      const p = spawnEmber(Math.random() * fw, Math.random() * fh, false);
      p.life = Math.random() * p.maxLife * 0.7;
      particles.push(p);
    }

    function updatePointer(clientX, clientY) {
      pointer.vx = (clientX - pointer.x) * 0.35;
      pointer.vy = (clientY - pointer.y) * 0.35;
      pointer.x = clientX;
      pointer.y = clientY;
      pointer.active = true;
      preload.style.setProperty('--fire-x', `${clientX}px`);
      preload.style.setProperty('--fire-y', `${clientY}px`);

      for (let i = 0; i < 3; i++) {
        if (particles.length < 180) {
          particles.push(spawnEmber(
            clientX + (Math.random() - 0.5) * 16,
            clientY + (Math.random() - 0.5) * 16,
            true
          ));
        }
      }
    }

    function onPointerMove(e) {
      updatePointer(e.clientX, e.clientY);
    }

    function onPointerDown(e) {
      updatePointer(e.clientX, e.clientY);
      for (let i = 0; i < 20; i++) {
        if (particles.length < 220) {
          particles.push(spawnEmber(e.clientX, e.clientY, true));
        }
      }
    }

    function onTouchMove(e) {
      if (e.touches && e.touches[0]) {
        updatePointer(e.touches[0].clientX, e.touches[0].clientY);
      }
    }

    preload.addEventListener('pointermove', onPointerMove, { passive: true });
    preload.addEventListener('pointerdown', onPointerDown, { passive: true });
    preload.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('resize', sizeFireCanvas);

    function renderFire() {
      fireCtx.clearRect(0, 0, fw, fh);
      fireCtx.globalCompositeOperation = 'lighter';

      // Bottom ember bed glow scaled by load progress
      const bedH = fh * (0.28 + loadRatio * 0.16);
      const bedGrad = fireCtx.createLinearGradient(0, fh, 0, fh - bedH);
      bedGrad.addColorStop(0, `hsla(24, 95%, 42%, ${0.22 + loadRatio * 0.20})`);
      bedGrad.addColorStop(0.5, `hsla(32, 90%, 48%, ${0.07 + loadRatio * 0.08})`);
      bedGrad.addColorStop(1, 'hsla(34, 90%, 50%, 0)');
      fireCtx.fillStyle = bedGrad;
      fireCtx.fillRect(0, fh - bedH, fw, bedH);

      const targetCount = Math.round(70 + loadRatio * 55);
      while (particles.length < targetCount) {
        particles.push(spawnEmber(undefined, undefined, false));
      }

      // Shed occasional rising sparks from "Igniting the portfolio." status line
      if (preloadTxt && Math.random() < (0.22 + loadRatio * 0.35) && particles.length < 180) {
        const rect = preloadTxt.getBoundingClientRect();
        if (rect.width > 0) {
          const sx = rect.left + Math.random() * rect.width;
          const sy = rect.top + Math.random() * rect.height * 0.7;
          const spark = spawnEmber(sx, sy, false);
          spark.radius = 0.9 + Math.random() * 1.6;
          spark.maxLife = 36 + Math.random() * 34;
          particles.push(spark);
        }
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life++;
        if (p.life >= p.maxLife || p.y < -30) {
          particles.splice(i, 1);
          continue;
        }

        // Gentle turbulent updraft
        p.vx += Math.sin(p.life * 0.08 + p.flicker) * 0.03;

        // Cursor swirl interaction
        if (pointer.active) {
          const dx = pointer.x - p.x;
          const dy = pointer.y - p.y;
          const distSq = dx * dx + dy * dy;
          if (distSq < 28000 && distSq > 16) {
            const force = (1 - distSq / 28000) * 0.18;
            p.vx += (dx / Math.sqrt(distSq)) * force + pointer.vx * 0.025;
            p.vy += (dy / Math.sqrt(distSq)) * force - 0.06;
          }
        }

        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;

        const lifeRatio = p.life / p.maxLife;
        const alpha = Math.sin(lifeRatio * Math.PI) * (0.45 + loadRatio * 0.35);
        const r = p.radius * (1 - lifeRatio * 0.45);

        const grad = fireCtx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
        grad.addColorStop(0, `hsla(${p.hue + 14}, 100%, 82%, ${alpha})`);
        grad.addColorStop(0.4, `hsla(${p.hue}, 96%, 56%, ${alpha * 0.72})`);
        grad.addColorStop(1, `hsla(${p.hue - 6}, 90%, 40%, 0)`);

        fireCtx.fillStyle = grad;
        fireCtx.beginPath();
        fireCtx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
        fireCtx.fill();
      }

      fireCtx.globalCompositeOperation = 'source-over';
      fireRequestId = requestAnimationFrame(renderFire);
    }

    fireRequestId = requestAnimationFrame(renderFire);

    return function cleanupFire() {
      if (fireRequestId) cancelAnimationFrame(fireRequestId);
      preload.removeEventListener('pointermove', onPointerMove);
      preload.removeEventListener('pointerdown', onPointerDown);
      preload.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', sizeFireCanvas);
    };
  }

  // ── Preloading (Progressive Keyframes + Background Hydration) ───────────

  function isFrameReady(img) {
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }

  function loadFrameTask(task, onSettled) {
    const { url, targetArray, index, onReady } = task;
    if (targetArray[index]) {
      onSettled();
      return;
    }
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (onReady) onReady(img);
      onSettled();
    };
    img.onerror = () => {
      onSettled();
    };
    targetArray[index] = img;
    img.src = url;
  }

  function runQueue(tasks, concurrency, onEachDone, onComplete) {
    if (!tasks.length) {
      if (onComplete) onComplete();
      return;
    }
    let nextIdx = 0;
    let settled = 0;
    const workerCount = Math.min(concurrency, tasks.length);

    function next() {
      if (nextIdx >= tasks.length) return;
      const task = tasks[nextIdx++];
      loadFrameTask(task, () => {
        settled++;
        if (onEachDone) onEachDone(settled, tasks.length);
        if (settled === tasks.length) {
          if (onComplete) onComplete();
        } else {
          next();
        }
      });
    }

    for (let w = 0; w < workerCount; w++) {
      next();
    }
  }

  function buildPriorityQueues(urls1, urls2) {
    const stride = Math.max(1, FRAME_CONFIG.preloadStride || 6);
    const critical = [];
    const background = [];
    const seen1 = new Set();
    const seen2 = new Set();

    function pushTask(queue, urls, targetArray, index, seen, onReady) {
      if (index < 0 || index >= urls.length || seen.has(index)) return;
      seen.add(index);
      queue.push({ url: urls[index], targetArray, index, onReady });
    }

    // Tier 1: Hero frame + seq1 keyframes + seq2 anchor frame
    pushTask(critical, urls1, frames1, 0, seen1, (img) => {
      if (!currentImg) drawImage(img);
    });
    for (let i = stride; i < urls1.length; i += stride) {
      pushTask(critical, urls1, frames1, i, seen1);
    }
    pushTask(critical, urls1, frames1, urls1.length - 1, seen1);
    pushTask(critical, urls2, frames2, 0, seen2);

    // Tier 2: Interleaved remaining seq1 frames (halving pass, then rest)
    for (let step = 2; step >= 1; step--) {
      for (let i = 0; i < urls1.length; i += step) {
        pushTask(background, urls1, frames1, i, seen1);
      }
    }

    // Tier 2 continued: seq2 keyframes, then remaining seq2 frames
    for (let i = stride; i < urls2.length; i += stride) {
      pushTask(background, urls2, frames2, i, seen2);
    }
    pushTask(background, urls2, frames2, urls2.length - 1, seen2);
    for (let step = 2; step >= 1; step--) {
      for (let i = 0; i < urls2.length; i += step) {
        pushTask(background, urls2, frames2, i, seen2);
      }
    }

    return { critical, background };
  }

  function updatePreloadUI(ratio) {
    loadRatio = clamp(ratio, 0, 1);
    const pct = Math.round(loadRatio * 100);
    if (preloadBar) preloadBar.style.width = pct + '%';
    if (preload) preload.style.setProperty('--ignite-progress', loadRatio.toFixed(3));
    if (preloadPct) {
      preloadPct.textContent = `${pad(pct, 3)}%`;
    } else if (preloadTxt) {
      preloadTxt.textContent = `Igniting the portfolio. ${pad(pct, 3)}%`;
    }
  }

  function startLoading() {
    stopFireLoop = initFirePreloader();
    const loadStart = performance.now();

    const urls1 = buildFrameUrls(FRAME_CONFIG.seq1);
    const urls2 = buildFrameUrls(FRAME_CONFIG.seq2);
    const { critical, background } = buildPriorityQueues(urls1, urls2);
    const concurrency = FRAME_CONFIG.preloadConcurrency || 8;

    runQueue(
      critical,
      concurrency,
      (done, total) => updatePreloadUI(done / total),
      () => {
        const elapsed = performance.now() - loadStart;
        const waitMs = Math.max(0, (FRAME_CONFIG.minPreloadMs || 0) - elapsed);
        setTimeout(() => {
          onInitialReady();
          // Silently hydrate remaining intermediate frames and seq2 in the background
          runQueue(background, Math.max(4, concurrency - 2));
        }, waitMs);
      }
    );
  }

  function onInitialReady() {
    updatePreloadUI(1);
    setTimeout(() => {
      preload.classList.add('hidden');
      setTimeout(() => {
        if (stopFireLoop) stopFireLoop();
        if (preload.parentNode) preload.remove();
      }, 850);
      startScrollEngine();
    }, 240);
  }

  // ── Scroll Engine ────────────────────────────────────────────────────────

  function setBodyHeight() {
    document.body.style.height = (FRAME_CONFIG.scrollMultiplier * 100) + 'svh';
  }

  function readTargetProgress() {
    const maxScroll = Math.max(1, document.body.scrollHeight - window.innerHeight);
    return clamp(window.scrollY / maxScroll, 0, 1);
  }

  function getFrameForSequence(progress, seqStart, seqEnd, frameArray) {
    const t = clamp((progress - seqStart) / (seqEnd - seqStart), 0, 1);
    const index = Math.round(t * (frameArray.length - 1));
    if (isFrameReady(frameArray[index])) return frameArray[index];

    // Graceful nearest-loaded-frame fallback during background hydration
    const len = frameArray.length;
    for (let d = 1; d < len; d++) {
      if (index - d >= 0 && isFrameReady(frameArray[index - d])) return frameArray[index - d];
      if (index + d < len && isFrameReady(frameArray[index + d])) return frameArray[index + d];
    }
    return null;
  }

  function updateSlide(el, visible) {
    const target = el.querySelector('.slide-target');
    if (!target) return;
    target.classList.toggle('slid-in', visible);
  }

  function tick() {
    targetProgress = readTargetProgress();
    const diff = targetProgress - smoothProgress;

    if (Math.abs(diff) < 0.00025) {
      smoothProgress = targetProgress;
    } else {
      smoothProgress += diff * FRAME_CONFIG.scrubDamping;
    }

    const z = FRAME_CONFIG.zones;

    // Frame selection
    let img = null;
    if (smoothProgress <= z.seq1End) {
      img = getFrameForSequence(smoothProgress, z.seq1Start, z.seq1End, frames1);
    } else {
      img = getFrameForSequence(smoothProgress, z.seq2Start, z.seq2End, frames2);
    }

    if (img && img !== currentImg) {
      drawImage(img);
    } else if (!img && frames1[0] && frames1[0] !== currentImg) {
      drawImage(frames1[0]);
    }

    // Group-level panel fades
    const op1 = panelOpacity(smoothProgress, z.page1);
    const op2 = panelOpacity(smoothProgress, z.page2);
    const op3 = panelOpacity(smoothProgress, z.page3);

    page1.style.opacity = op1;
    page2.style.opacity = op2;
    page3.style.opacity = op3;

    updateSlide(page2, op2 > 0.01);
    updateSlide(page3, op3 > 0.01);

    if (op3 > 0.15 && !page3.classList.contains('is-visible')) {
      page3.classList.add('is-visible');
    } else if (op3 < 0.04) {
      page3.classList.remove('is-visible');
    }

    progressFill.style.height = (smoothProgress * 100) + '%';

    frameRequestId = requestAnimationFrame(tick);
  }

  function startScrollEngine() {
    if (engineStarted) return;
    engineStarted = true;
    targetProgress = readTargetProgress();
    smoothProgress = targetProgress;
    if (frameRequestId) cancelAnimationFrame(frameRequestId);
    frameRequestId = requestAnimationFrame(tick);
  }

  // ── Init ─────────────────────────────────────────────────────────────────

  function init() {
    setBodyHeight();
    resizeCanvas();
    startLoading();

    window.addEventListener('resize', () => {
      setBodyHeight();
      resizeCanvas();
    });

    window.addEventListener('scroll', () => {
      targetProgress = readTargetProgress();
    }, { passive: true });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
