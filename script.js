/* ==========================================================================
   ANTI GRAVITY — SMOOTH 60FPS SCROLL SEQUENCE ENGINE
   ========================================================================== */

const FRAME_CONFIG = {

  seq1: {
    folder:    'Landing Page Video to frames (1st page to 2nd page animation)',
    count:     300,            // frames 001–300
    prefix:    'ezgif-frame-', // EZGif default prefix
    digits:    3,              // zero-pad: 001, 002, ...
    ext:       '.png',         // file extension
  },

  seq2: {
    folder:    'Video to frames (2nd page to 3rd page animation)',
    count:     240,            // frames 001–240
    prefix:    'ezgif-frame-',
    digits:    3,
    ext:       '.png',
  },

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
  const preloadBar   = document.getElementById('preload-bar');
  const preloadTxt   = document.getElementById('preload-status');
  const page1        = document.getElementById('page-1');
  const page2        = document.getElementById('page-2');
  const page3        = document.getElementById('page-3');
  const progressFill = document.getElementById('scroll-progress-fill');

  const frames1 = [];
  const frames2 = [];
  const totalFrames = FRAME_CONFIG.seq1.count + FRAME_CONFIG.seq2.count;

  let totalLoaded     = 0;
  let frameRequestId  = null;
  let currentImg      = null;
  let targetProgress  = 0;
  let smoothProgress  = 0;
  let engineStarted   = false;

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

  // ── Preloading ───────────────────────────────────────────────────────────

  function loadSequence(urls, targetArray, callback) {
    let loaded = 0;
    urls.forEach((url, i) => {
      const img = new Image();
      img.onload = img.onerror = () => {
        loaded++;
        totalLoaded++;
        const pct = Math.round((totalLoaded / totalFrames) * 100);
        preloadBar.style.width = pct + '%';
        preloadTxt.textContent = `Initializing sequence ${pad(pct, 3)}%`;

        if (loaded === urls.length && callback) callback();
      };
      img.src = url;
      targetArray[i] = img;
    });
  }

  function startLoading() {
    const urls1 = buildFrameUrls(FRAME_CONFIG.seq1);
    const urls2 = buildFrameUrls(FRAME_CONFIG.seq2);

    let seq1Done = false;
    let seq2Done = false;

    function checkBothDone() {
      if (seq1Done && seq2Done) onAllLoaded();
    }

    loadSequence(urls1, frames1, () => { seq1Done = true; checkBothDone(); });
    loadSequence(urls2, frames2, () => { seq2Done = true; checkBothDone(); });

    const heroFirst = new Image();
    heroFirst.onload = () => { if (!currentImg) drawImage(heroFirst); };
    heroFirst.src = urls1[0];
  }

  function onAllLoaded() {
    preloadTxt.textContent = 'Sequence ready';
    setTimeout(() => {
      preload.classList.add('hidden');
      setTimeout(() => {
        if (preload.parentNode) preload.remove();
      }, 800);
      startScrollEngine();
    }, 250);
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
    return frameArray[index] || null;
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
