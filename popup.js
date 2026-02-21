(() => {
  'use strict';

  const toggleEl = document.getElementById('toggle');
  const strengthEl = document.getElementById('strength');
  const strengthValueEl = document.getElementById('strength-value');
  const statusDotEl = document.getElementById('status-dot');
  const statusTextEl = document.getElementById('status-text');

  let currentTabId = null;

  function sendMessage(message) {
    return new Promise((resolve) => {
      if (!currentTabId) {
        resolve(null);
        return;
      }
      chrome.tabs.sendMessage(currentTabId, message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
        } else {
          resolve(response);
        }
      });
    });
  }

  function updateStatus(hasVideo, audioState, isEnabled) {
    if (!hasVideo) {
      statusDotEl.className = 'status-dot warning';
      statusTextEl.textContent = '動画が見つかりません';
    } else if (audioState === 'suspended') {
      statusDotEl.className = 'status-dot warning';
      statusTextEl.textContent = '音声を再生してください';
    } else if (audioState === 'running' && isEnabled) {
      statusDotEl.className = 'status-dot active';
      statusTextEl.textContent = '処理中';
    } else if (audioState === 'running') {
      statusDotEl.className = 'status-dot active';
      statusTextEl.textContent = '待機中';
    } else if (audioState === 'none') {
      statusDotEl.className = 'status-dot';
      statusTextEl.textContent = '未接続';
    } else {
      statusDotEl.className = 'status-dot';
      statusTextEl.textContent = audioState;
    }
  }

  function setSliderEnabled(enabled) {
    strengthEl.disabled = !enabled;
  }

  async function initialize() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab) return;
    currentTabId = tab.id;

    const response = await sendMessage({ type: 'BGM_GET_STATUS' });

    if (!response) {
      statusDotEl.className = 'status-dot warning';
      statusTextEl.textContent = 'YouTubeページで開いてください';
      return;
    }

    const { enabled, strength, audioState, hasVideo } = response;

    toggleEl.checked = enabled;
    strengthEl.value = strength;
    strengthValueEl.textContent = `${strength}%`;
    setSliderEnabled(enabled);
    updateStatus(hasVideo, audioState, enabled);
  }

  toggleEl.addEventListener('change', async () => {
    const enabled = toggleEl.checked;
    setSliderEnabled(enabled);

    const response = await sendMessage({ type: 'BGM_SET_ENABLED', enabled });

    if (response) {
      updateStatus(true, response.audioState, enabled);
    }
  });

  strengthEl.addEventListener('input', () => {
    const strength = parseInt(strengthEl.value, 10);
    strengthValueEl.textContent = `${strength}%`;
  });

  strengthEl.addEventListener('change', async () => {
    const strength = parseInt(strengthEl.value, 10);
    await sendMessage({ type: 'BGM_SET_STRENGTH', strength });
  });

  initialize();
})();
