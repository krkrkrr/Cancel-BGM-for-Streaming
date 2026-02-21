(() => {
  'use strict';

  const LOG_PREFIX = '[BGM Canceller]';

  // --- State ---
  let audioCtx = null;
  let sourceNode = null;
  let currentVideoEl = null;

  // Graph nodes
  let dryGain = null;
  let wetGain = null;
  let splitter = null;
  let gainL = null;
  let gainR = null;
  let merger = null;
  let highpass = null;

  // Settings
  let enabled = false;
  let strength = 50; // 0-100

  // --- Audio graph setup ---

  function buildGraph(videoEl) {
    if (videoEl === currentVideoEl && sourceNode) return;

    teardownGraph();

    try {
      if (!audioCtx) {
        audioCtx = new AudioContext();
      }

      sourceNode = audioCtx.createMediaElementSource(videoEl);
      currentVideoEl = videoEl;

      // Dry path (original signal)
      dryGain = audioCtx.createGain();

      // Wet path: splitter -> gainL/R (*0.5) -> merger -> highpass -> wetGain
      splitter = audioCtx.createChannelSplitter(2);
      gainL = audioCtx.createGain();
      gainR = audioCtx.createGain();
      gainL.gain.value = 0.5;
      gainR.gain.value = 0.5;

      merger = audioCtx.createChannelMerger(2);

      highpass = audioCtx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 300;
      highpass.Q.value = 0.7;

      wetGain = audioCtx.createGain();

      // Connect dry path
      sourceNode.connect(dryGain);
      dryGain.connect(audioCtx.destination);

      // Connect wet path
      sourceNode.connect(splitter);
      splitter.connect(gainL, 0);
      splitter.connect(gainR, 1);
      gainL.connect(merger, 0, 0); // L -> merger input 0 -> L output
      gainR.connect(merger, 0, 1); // R -> merger input 0 -> R output
      merger.connect(highpass);
      highpass.connect(wetGain);
      wetGain.connect(audioCtx.destination);

      applyGains(false); // Apply without ramp on initial setup

      console.log(`${LOG_PREFIX} Video element found, audio graph built.`);
    } catch (err) {
      console.error(`${LOG_PREFIX} Failed to build audio graph:`, err);
      teardownGraph();
    }
  }

  function teardownGraph() {
    if (sourceNode) {
      try { sourceNode.disconnect(); } catch (_) {}
    }
    if (dryGain) {
      try { dryGain.disconnect(); } catch (_) {}
    }
    if (splitter) {
      try { splitter.disconnect(); } catch (_) {}
    }
    if (gainL) {
      try { gainL.disconnect(); } catch (_) {}
    }
    if (gainR) {
      try { gainR.disconnect(); } catch (_) {}
    }
    if (merger) {
      try { merger.disconnect(); } catch (_) {}
    }
    if (highpass) {
      try { highpass.disconnect(); } catch (_) {}
    }
    if (wetGain) {
      try { wetGain.disconnect(); } catch (_) {}
    }

    sourceNode = null;
    currentVideoEl = null;
    dryGain = null;
    wetGain = null;
    splitter = null;
    gainL = null;
    gainR = null;
    merger = null;
    highpass = null;

    console.log(`${LOG_PREFIX} Audio graph torn down.`);
  }

  function applyGains(ramp = true) {
    if (!dryGain || !wetGain) return;

    const s = enabled ? strength / 100 : 0;
    const targetDry = 1 - s;
    const targetWet = s;

    if (ramp && audioCtx) {
      const now = audioCtx.currentTime;
      const tau = 0.05; // 50ms time constant
      dryGain.gain.setTargetAtTime(targetDry, now, tau);
      wetGain.gain.setTargetAtTime(targetWet, now, tau);
    } else {
      dryGain.gain.value = targetDry;
      wetGain.gain.value = targetWet;
    }
  }

  // --- Video element detection ---

  function findVideoElement() {
    return document.querySelector('video');
  }

  function probeAndConnect() {
    const videoEl = findVideoElement();
    if (videoEl) {
      buildGraph(videoEl);
    } else {
      console.log(`${LOG_PREFIX} No video element found yet.`);
    }
  }

  // --- SPA navigation detection (3-layer) ---

  // Layer 1: MutationObserver for DOM changes
  const domObserver = new MutationObserver(() => {
    if (!currentVideoEl && findVideoElement()) {
      probeAndConnect();
    }
  });

  domObserver.observe(document.body, {
    childList: true,
    subtree: true,
  });

  // Layer 2: Patch history.pushState
  const originalPushState = history.pushState.bind(history);
  history.pushState = function (...args) {
    originalPushState(...args);
    onNavigate();
  };

  const originalReplaceState = history.replaceState.bind(history);
  history.replaceState = function (...args) {
    originalReplaceState(...args);
    onNavigate();
  };

  // Layer 3: popstate event
  window.addEventListener('popstate', onNavigate);

  function onNavigate() {
    console.log(`${LOG_PREFIX} Navigation detected, rebuilding audio graph.`);
    teardownGraph();
    setTimeout(probeAndConnect, 500);
  }

  // --- AudioContext resume ---

  // Resume on user interaction (autoplay policy fallback)
  document.addEventListener('click', () => {
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  }, { capture: true });

  // --- Message handling ---

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    const { type } = message;

    if (type === 'BGM_GET_STATUS') {
      sendResponse({
        enabled,
        strength,
        audioState: audioCtx ? audioCtx.state : 'none',
        hasVideo: !!currentVideoEl,
      });
      return false;
    }

    if (type === 'BGM_SET_ENABLED') {
      enabled = message.enabled;

      // Resume AudioContext on popup interaction
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
      }

      // If enabling but no graph yet, try to connect
      if (enabled && !sourceNode) {
        probeAndConnect();
      }

      applyGains(true);

      chrome.storage.local.set({ bgmEnabled: enabled });

      sendResponse({
        status: 'ok',
        audioState: audioCtx ? audioCtx.state : 'none',
      });
      return false;
    }

    if (type === 'BGM_SET_STRENGTH') {
      strength = Math.max(0, Math.min(100, message.strength));
      applyGains(true);

      chrome.storage.local.set({ bgmStrength: strength });

      sendResponse({ status: 'ok' });
      return false;
    }

    return false;
  });

  // --- Initialize ---

  chrome.storage.local.get(['bgmEnabled', 'bgmStrength'], (result) => {
    if (result.bgmEnabled !== undefined) enabled = result.bgmEnabled;
    if (result.bgmStrength !== undefined) strength = result.bgmStrength;
    probeAndConnect();
  });

})();
