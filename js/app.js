(function () {
  const { loadState, saveState, getDefaultState, computeFocusScore, getGardenStage } = window.LockItState;
  const AudioEngine = window.LockItAudio;
  const { renderWeeklyChart } = window.LockItCharts;

  let state = loadState();
  let deferredInstallPrompt = null;

  // Timer runtime
  const timer = {
    mode: 'pomodoro', // pomodoro | deep | flow
    phase: 'focus', // focus | break
    focusMins: 25,
    breakMins: 5,
    remainingSec: 25 * 60,
    elapsedSec: 0,
    running: false,
    intervalId: null,
    wakeLock: null
  };

  // Strict modal callback
  let pendingStrictAction = null;
  let strictChallenge = null;
  let strictCooldownTimer = null;

  // Mindful pause runtime
  let mindfulInterval = null;
  let currentMindfulTarget = 'YouTube Shorts';

  const TAB_META = {
    focus: ['Focus Hub', 'Reclaim attention • 100% Free Forever'],
    blockers: ['Shield & Blockers', 'Shorts/Reels blocker, daily limits & strict friction'],
    schedules: ['Smart Schedules', 'Automated focus & bedtime shield windows'],
    insights: ['Insights & Garden', 'Your screen-time progress & focus milestones'],
    settings: ['App & PWA Settings', 'Install to home screen, backups & nudges']
  };

  const RING_CIRCUMFERENCE = 2 * Math.PI * 96; // r=96 -> 603.185

  function showToast(msg) {
    const container = document.getElementById('toast-container');
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 3200);
  }

  function persistAndRender() {
    saveState(state);
    renderAll();
  }

  function formatMMSS(totalSec) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  function getTodayWeekdayIndex() {
    // 0=Sun..6=Sat
    return new Date().getDay();
  }

  function getWeeklyChartTodayIndex() {
    // Map Sun(0)->6, Mon(1)->0..Sat(6)->5
    const d = getTodayWeekdayIndex();
    return d === 0 ? 6 : d - 1;
  }

  function addLog(text, xpLabel) {
    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    state.logs.unshift({ time: hhmm, text, xp: xpLabel || '' });
    if (state.logs.length > 20) state.logs.length = 20;
  }

  // ==================== NAVIGATION ====================
  function switchTab(tabId) {
    if (!TAB_META[tabId]) tabId = 'focus';
    document.querySelectorAll('.tab-view').forEach((v) => v.classList.remove('active'));
    const target = document.getElementById(`tab-${tabId}`);
    if (target) target.classList.add('active');

    document.querySelectorAll('.nav-btn, .bnav-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tabId);
    });

    const [title, sub] = TAB_META[tabId];
    document.getElementById('view-title').textContent = title;
    document.getElementById('view-subtitle').textContent = sub;

    if (tabId === 'insights') {
      requestAnimationFrame(() => {
        renderWeeklyChart(document.getElementById('weekly-chart'), state.weekly);
      });
    }
  }

  // ==================== TIMER & IMMERSIVE ====================
  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator && !timer.wakeLock) {
        timer.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (_) {}
  }

  function releaseWakeLock() {
    try {
      if (timer.wakeLock) {
        timer.wakeLock.release();
        timer.wakeLock = null;
      }
    } catch (_) {}
  }

  function syncTimerDisplay() {
    const display = document.getElementById('timer-display');
    const phaseLabel = document.getElementById('timer-phase-label');
    const metaLabel = document.getElementById('timer-meta-label');
    const ring = document.getElementById('timer-ring-progress');
    const toggleBtn = document.getElementById('btn-timer-toggle');
    const immClock = document.getElementById('immersive-clock');
    const immToggle = document.getElementById('btn-immersive-toggle');

    let shown = '00:00';
    let progress = 1;

    if (timer.mode === 'flow') {
      shown = formatMMSS(timer.elapsedSec);
      phaseLabel.textContent = 'FLOWMODORO';
      metaLabel.textContent = `Elapsed • Recommended break: ${Math.max(1, Math.floor(timer.elapsedSec / 300))}m`;
      progress = (timer.elapsedSec % 60) / 60;
    } else {
      shown = formatMMSS(timer.remainingSec);
      const total = (timer.phase === 'focus' ? timer.focusMins : timer.breakMins) * 60;
      progress = total > 0 ? timer.remainingSec / total : 1;
      phaseLabel.textContent = timer.phase === 'focus' ? 'FOCUS' : 'MINDFUL BREAK';
      metaLabel.textContent =
        timer.mode === 'pomodoro'
          ? `${timer.focusMins}m focus • ${timer.breakMins}m break`
          : `${timer.focusMins}m unbroken deep work`;
    }

    display.textContent = shown;
    if (immClock) immClock.textContent = shown;
    ring.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
    ring.style.strokeDashoffset = `${RING_CIRCUMFERENCE * (1 - progress)}`;

    const btnLabel = timer.running ? 'Pause' : timer.elapsedSec > 0 || timer.remainingSec < timer.focusMins * 60 ? 'Resume' : 'Start Focus';
    toggleBtn.textContent = btnLabel;
    if (immToggle) immToggle.textContent = timer.running ? 'Pause' : 'Start';
    document.title = timer.running ? `${shown} • Lock It` : 'Lock It — Calm Deep Focus';
  }

  function completeFocusBlock(minutesEarned) {
    const mins = Math.max(1, Math.round(minutesEarned));
    state.focusedTodayMins += mins;
    state.sessionsToday += 1;
    state.xp += mins;
    const todayIdx = getWeeklyChartTodayIndex();
    if (state.weekly[todayIdx]) {
      state.weekly[todayIdx].focusMins += mins;
    }
    const intention = document.getElementById('focus-intention').value.trim() || 'Deep Focus';
    addLog(`Completed ${mins}m • ${intention}`, `+${mins} XP`);
    AudioEngine.playChime();
    sendNotification('Focus Block Complete!', `Great work on "${intention}". +${mins} XP earned.`);
    showToast(`Session complete! +${mins}m focus logged (+${mins} XP)`);
  }

  function tickTimer() {
    if (timer.mode === 'flow') {
      timer.elapsedSec += 1;
      syncTimerDisplay();
      return;
    }

    if (timer.remainingSec > 0) {
      timer.remainingSec -= 1;
      syncTimerDisplay();
      return;
    }

    // Phase finished
    clearInterval(timer.intervalId);
    timer.intervalId = null;
    timer.running = false;
    releaseWakeLock();

    if (timer.phase === 'focus') {
      completeFocusBlock(timer.focusMins);
      if (timer.mode === 'pomodoro') {
        timer.phase = 'break';
        timer.remainingSec = timer.breakMins * 60;
        showToast('Time for a 5m mindful break!');
      } else {
        timer.remainingSec = timer.focusMins * 60;
      }
    } else {
      timer.phase = 'focus';
      timer.remainingSec = timer.focusMins * 60;
      AudioEngine.playChime();
      showToast('Break over — ready for next focus block!');
    }
    persistAndRender();
    syncTimerDisplay();
  }

  function startOrPauseTimer() {
    if (timer.running) {
      if (state.strictMode.enabled && timer.phase === 'focus') {
        requireStrictUnlock(() => {
          pauseTimerInternal();
        }, 'Strict Lock is active. Verify to pause your active focus session.');
        return;
      }
      pauseTimerInternal();
    } else {
      timer.running = true;
      requestWakeLock();
      timer.intervalId = setInterval(tickTimer, 1000);
      syncTimerDisplay();
    }
  }

  function pauseTimerInternal() {
    clearInterval(timer.intervalId);
    timer.intervalId = null;
    timer.running = false;
    releaseWakeLock();
    syncTimerDisplay();
  }

  function resetTimer() {
    const doReset = () => {
      pauseTimerInternal();
      timer.phase = 'focus';
      timer.elapsedSec = 0;
      timer.remainingSec = timer.focusMins * 60;
      syncTimerDisplay();
    };
    if (timer.running && state.strictMode.enabled) {
      requireStrictUnlock(doReset, 'Strict Lock is active. Verify to reset your active timer.');
    } else {
      doReset();
    }
  }

  function setTimerMode(mode) {
    pauseTimerInternal();
    timer.mode = mode;
    timer.phase = 'focus';
    timer.elapsedSec = 0;
    timer.remainingSec = timer.focusMins * 60;

    document.querySelectorAll('.seg-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    document.getElementById('timer-presets').classList.toggle('hidden', mode === 'flow');
    document.getElementById('btn-timer-finish-flow').classList.toggle('hidden', mode !== 'flow');
    syncTimerDisplay();
  }

  // ==================== STRICT LOCK FRICTION GATE ====================
  function requireStrictUnlock(onSuccess, customDesc) {
    if (!state.strictMode.enabled) {
      onSuccess();
      return;
    }
    pendingStrictAction = onSuccess;
    const modal = document.getElementById('strict-modal');
    const body = document.getElementById('strict-challenge-body');
    const err = document.getElementById('strict-error-msg');
    const verifyBtn = document.getElementById('btn-strict-verify');
    document.getElementById('strict-modal-desc').textContent =
      customDesc || 'Strict Lock is active. Complete this friction check to continue.';
    err.classList.add('hidden');
    err.textContent = '';

    clearInterval(strictCooldownTimer);

    const tier = state.strictMode.tier;
    if (tier === 'cooldown') {
      let left = 30;
      verifyBtn.disabled = true;
      body.innerHTML = `
        <div class="toggle-item">
          <div>
            <div class="item-title">30-Second Calm Cooldown</div>
            <div class="item-sub">Pause and let the urge pass. Unlock button activates in <strong id="strict-cd-num">${left}s</strong>.</div>
          </div>
        </div>`;
      strictChallenge = { type: 'cooldown', ready: false };
      strictCooldownTimer = setInterval(() => {
        left -= 1;
        const num = document.getElementById('strict-cd-num');
        if (num) num.textContent = `${Math.max(0, left)}s`;
        if (left <= 0) {
          clearInterval(strictCooldownTimer);
          strictChallenge.ready = true;
          verifyBtn.disabled = false;
        }
      }, 1000);
    } else if (tier === 'pin') {
      verifyBtn.disabled = false;
      body.innerHTML = `
        <label class="field-label">
          Enter your 4-digit Accountability PIN
          <input type="password" id="strict-verify-pin" class="input" maxlength="4" inputmode="numeric" placeholder="••••" autofocus />
        </label>`;
      strictChallenge = { type: 'pin' };
    } else {
      verifyBtn.disabled = false;
      const a = 12 + Math.floor(Math.random() * 17);
      const b = 11 + Math.floor(Math.random() * 19);
      const phrase = 'I choose long-term focus over impulse';
      body.innerHTML = `
        <div class="form-stack">
          <label class="field-label">
            Solve: What is <strong>${a} × ${b}</strong>?
            <input type="number" id="strict-math-ans" class="input" placeholder="Answer" />
          </label>
          <label class="field-label">
            Type exactly: <em>"${phrase}"</em>
            <input type="text" id="strict-phrase-ans" class="input" placeholder="Type accountability pledge..." />
          </label>
        </div>`;
      strictChallenge = { type: 'challenge', expectedMath: a * b, phrase };
    }

    modal.classList.remove('hidden');
  }

  function closeStrictModal() {
    clearInterval(strictCooldownTimer);
    pendingStrictAction = null;
    strictChallenge = null;
    document.getElementById('strict-modal').classList.add('hidden');
  }

  function verifyStrictUnlock() {
    const err = document.getElementById('strict-error-msg');
    if (!strictChallenge) return;

    if (strictChallenge.type === 'cooldown') {
      if (!strictChallenge.ready) return;
    } else if (strictChallenge.type === 'pin') {
      const val = (document.getElementById('strict-verify-pin')?.value || '').trim();
      if (val !== state.strictMode.pin) {
        err.textContent = 'Incorrect PIN. Stay locked in!';
        err.classList.remove('hidden');
        return;
      }
    } else if (strictChallenge.type === 'challenge') {
      const mathVal = Number(document.getElementById('strict-math-ans')?.value);
      const phraseVal = (document.getElementById('strict-phrase-ans')?.value || '').trim();
      if (mathVal !== strictChallenge.expectedMath) {
        err.textContent = 'Math answer is incorrect.';
        err.classList.remove('hidden');
        return;
      }
      if (phraseVal.toLowerCase() !== strictChallenge.phrase.toLowerCase()) {
        err.textContent = 'Please type the exact accountability pledge.';
        err.classList.remove('hidden');
        return;
      }
    }

    const cb = pendingStrictAction;
    closeStrictModal();
    if (cb) cb();
  }

  // ==================== MINDFUL PAUSE GATE ====================
  function openMindfulGate(targetName) {
    currentMindfulTarget = targetName || 'Distracting App';
    const modal = document.getElementById('mindful-modal');
    const secs = Number(state.mindfulPause.seconds || 5);
    let left = secs;

    document.getElementById('mindful-app-name').textContent = currentMindfulTarget;
    document.getElementById('mindful-target-badge').textContent = `${currentMindfulTarget} Intercepted`;
    document.getElementById('mindful-intention-input').value = '';
    const proceedBtn = document.getElementById('btn-mindful-proceed');
    const cdEl = document.getElementById('breath-countdown');
    const cueEl = document.getElementById('breath-cue');

    proceedBtn.disabled = true;
    proceedBtn.textContent = `Wait ${left}s to unlock 5m pass`;
    cdEl.textContent = String(left);
    cueEl.textContent = 'Inhale...';

    clearInterval(mindfulInterval);
    modal.classList.remove('hidden');

    mindfulInterval = setInterval(() => {
      left -= 1;
      cdEl.textContent = String(Math.max(0, left));
      cueEl.textContent = left % 4 < 2 ? 'Exhale...' : 'Inhale...';
      if (left <= 0) {
        clearInterval(mindfulInterval);
        cueEl.textContent = 'Ready';
        proceedBtn.disabled = false;
        proceedBtn.textContent = 'Take 5m Mindful Pass';
      } else {
        proceedBtn.textContent = `Wait ${left}s to unlock 5m pass`;
      }
    }, 1000);
  }

  function closeMindfulGate() {
    clearInterval(mindfulInterval);
    document.getElementById('mindful-modal').classList.add('hidden');
  }

  // ==================== NOTIFICATIONS ====================
  function sendNotification(title, body) {
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body, icon: './icons/icon-192.png' });
      } catch (_) {}
    }
  }

  function updateNotificationStatus() {
    const el = document.getElementById('notif-status-text');
    if (!el) return;
    if (!('Notification' in window)) {
      el.textContent = 'Notifications are not supported in this browser.';
    } else {
      el.textContent = `Notification status: ${Notification.permission}`;
    }
  }

  // ==================== RENDERING ====================
  function renderStats() {
    const score = computeFocusScore(state);
    const garden = getGardenStage(state.xp);

    document.getElementById('stat-focus-score').textContent = score;
    document.getElementById('stat-focus-rank').textContent = `${garden.rank} • Level ${garden.level}`;
    document.getElementById('stat-reclaimed').textContent = `${state.reclaimedTodayMins}m`;
    document.getElementById('stat-focused-today').textContent = `${state.focusedTodayMins}m`;
    document.getElementById('stat-sessions-count').textContent = `${state.sessionsToday} sessions done`;
    document.getElementById('stat-resisted').textContent = state.resistedToday;
    document.getElementById('streak-badge').textContent = `🔥 ${state.streakDays}d Streak`;

    const strictPill = document.getElementById('sidebar-strict-pill');
    const strictLabel = document.getElementById('sidebar-strict-label');
    strictPill.classList.toggle('active', state.strictMode.enabled);
    strictLabel.textContent = state.strictMode.enabled
      ? `Strict Lock: ${state.strictMode.tier.toUpperCase()}`
      : 'Strict Lock: Off';
  }

  function renderProfiles() {
    const grid = document.getElementById('focus-profiles-grid');
    grid.innerHTML = '';
    state.profiles.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `profile-card ${state.activeProfileId === p.id ? 'active' : ''}`;
      btn.innerHTML = `
        <div class="profile-name">
          <span>${p.name}</span>
          ${state.activeProfileId === p.id ? '<span class="badge badge-emerald">Active</span>' : ''}
        </div>
        <div class="profile-desc">${p.desc}</div>
      `;
      btn.addEventListener('click', () => {
        const applyProfile = () => {
          state.activeProfileId = p.id;
          state.strictMode.enabled = p.strict;
          state.mindfulPause.enabled = p.mindful;
          state.shortForm.forEach((sf) => {
            sf.enabled = p.shortFormIds.includes(sf.id);
          });
          addLog(`Activated profile: ${p.name}`, '');
          showToast(`${p.name} activated`);
          persistAndRender();
        };

        if (state.strictMode.enabled && !p.strict) {
          requireStrictUnlock(applyProfile, `Switching to ${p.name} lowers Strict Lock.`);
        } else {
          applyProfile();
        }
      });
      grid.appendChild(btn);
    });
  }

  function renderBlockers() {
    // Short-form list
    const sfList = document.getElementById('shortform-list');
    sfList.innerHTML = '';
    state.shortForm.forEach((sf) => {
      const row = document.createElement('div');
      row.className = 'toggle-item';
      row.innerHTML = `
        <div>
          <div class="item-title">${sf.name}</div>
          <div class="item-sub">${sf.desc} • <strong>${sf.blocks}</strong> blocks logged</div>
        </div>
        <div class="item-actions">
          <button class="btn btn-ghost btn-sm" type="button" data-sim-sf="${sf.id}">Test</button>
          <label class="switch">
            <input type="checkbox" ${sf.enabled ? 'checked' : ''} data-toggle-sf="${sf.id}" />
            <span class="slider"></span>
          </label>
        </div>
      `;
      sfList.appendChild(row);
    });

    sfList.querySelectorAll('[data-toggle-sf]').forEach((input) => {
      input.addEventListener('change', (e) => {
        const id = e.target.dataset.toggleSf;
        const item = state.shortForm.find((x) => x.id === id);
        if (!item) return;
        const wantEnable = e.target.checked;
        if (!wantEnable && state.strictMode.enabled) {
          e.target.checked = true;
          requireStrictUnlock(() => {
            item.enabled = false;
            persistAndRender();
          }, `Verify to unblock ${item.name}.`);
          return;
        }
        item.enabled = wantEnable;
        persistAndRender();
      });
    });

    sfList.querySelectorAll('[data-sim-sf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const item = state.shortForm.find((x) => x.id === btn.dataset.simSf);
        if (!item) return;
        if (!item.enabled && !state.mindfulPause.enabled) {
          showToast(`${item.name} blocker is currently OFF.`);
          return;
        }
        item.blocks += 1;
        saveState(state);
        openMindfulGate(item.name);
      });
    });

    // Strict controls
    document.getElementById('toggle-strict-mode').checked = state.strictMode.enabled;
    document.querySelectorAll('input[name="strictTier"]').forEach((r) => {
      r.checked = r.value === state.strictMode.tier;
    });
    document.getElementById('pin-setup-row').classList.toggle('hidden', state.strictMode.tier !== 'pin');

    // Mindful controls
    document.getElementById('toggle-mindful-pause').checked = state.mindfulPause.enabled;
    document.getElementById('mindful-seconds').value = String(state.mindfulPause.seconds);

    // Limits
    const limList = document.getElementById('limits-list');
    limList.innerHTML = '';
    state.limits.forEach((lim) => {
      const pct = Math.min(100, Math.round((lim.usedMins / lim.limitMins) * 100));
      const locked = lim.usedMins >= lim.limitMins;
      const row = document.createElement('div');
      row.className = 'limit-item';
      row.innerHTML = `
        <div class="limit-main">
          <div class="limit-top">
            <span class="item-title">${lim.name} <span class="muted-sm">(${lim.domain || 'app'})</span></span>
            <span class="badge ${locked ? 'badge-rose' : 'badge-emerald'}">${lim.usedMins} / ${lim.limitMins}m ${locked ? '• LOCKED' : ''}</span>
          </div>
          <div class="progress-bar"><div class="progress-fill ${locked ? 'locked' : ''}" style="width:${pct}%"></div></div>
        </div>
        <div class="item-actions">
          <button class="btn btn-soft btn-sm" type="button" data-use-lim="${lim.id}">+5m</button>
          <button class="btn btn-ghost btn-sm" type="button" data-del-lim="${lim.id}" aria-label="Remove limit">&times;</button>
        </div>
      `;
      limList.appendChild(row);
    });

    limList.querySelectorAll('[data-use-lim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lim = state.limits.find((x) => x.id === btn.dataset.useLim);
        if (!lim) return;
        if (lim.usedMins >= lim.limitMins) {
          openMindfulGate(`${lim.name} (Daily Cap Reached)`);
          return;
        }
        lim.usedMins = Math.min(lim.limitMins, lim.usedMins + 5);
        if (lim.usedMins >= lim.limitMins) {
          showToast(`${lim.name} hit its daily limit and is now locked!`);
        }
        persistAndRender();
      });
    });

    limList.querySelectorAll('[data-del-lim]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const del = () => {
          state.limits = state.limits.filter((x) => x.id !== btn.dataset.delLim);
          persistAndRender();
        };
        if (state.strictMode.enabled) {
          requireStrictUnlock(del, 'Verify to remove a daily app limit.');
        } else {
          del();
        }
      });
    });

    // Whitelist
    const wlEl = document.getElementById('whitelist-chips');
    wlEl.innerHTML = '';
    state.whitelist.forEach((item, idx) => {
      const chip = document.createElement('span');
      chip.className = 'wl-chip';
      chip.innerHTML = `${item} <button type="button" aria-label="Remove ${item}">&times;</button>`;
      chip.querySelector('button').addEventListener('click', () => {
        state.whitelist.splice(idx, 1);
        persistAndRender();
      });
      wlEl.appendChild(chip);
    });
  }

  function isScheduleLive(sch) {
    if (!sch.enabled) return false;
    const now = new Date();
    const day = now.getDay();
    if (!sch.days.includes(day)) return false;
    const cur = now.getHours() * 60 + now.getMinutes();
    const [sh, sm] = sch.start.split(':').map(Number);
    const [eh, em] = sch.end.split(':').map(Number);
    const startM = sh * 60 + sm;
    const endM = eh * 60 + em;
    if (startM <= endM) return cur >= startM && cur <= endM;
    return cur >= startM || cur <= endM; // overnight schedule
  }

  function renderSchedules() {
    const grid = document.getElementById('schedules-grid');
    grid.innerHTML = '';
    const dayLetters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const order = [1, 2, 3, 4, 5, 6, 0];

    state.schedules.forEach((sch) => {
      const live = isScheduleLive(sch);
      const card = document.createElement('div');
      card.className = `schedule-card ${live ? 'live' : ''}`;
      card.innerHTML = `
        <div class="card-header" style="margin-bottom:0">
          <div>
            <div class="item-title">${sch.name}</div>
            <div class="item-sub">${sch.start} – ${sch.end} ${sch.strict ? '• 🔒 Strict' : ''}</div>
          </div>
          <div class="item-actions">
            ${live ? '<span class="badge badge-emerald">Active Now</span>' : ''}
            <label class="switch">
              <input type="checkbox" ${sch.enabled ? 'checked' : ''} data-toggle-sch="${sch.id}" />
              <span class="slider"></span>
            </label>
          </div>
        </div>
        <div class="days-row">
          ${order.map((d) => `<span class="day-pill ${sch.days.includes(d) ? 'on' : ''}">${dayLetters[d]}</span>`).join('')}
        </div>
        <div style="display:flex;justify-content:flex-end">
          <button class="btn btn-ghost btn-sm" type="button" data-del-sch="${sch.id}">Delete</button>
        </div>
      `;
      grid.appendChild(card);
    });

    grid.querySelectorAll('[data-toggle-sch]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const sch = state.schedules.find((x) => x.id === e.target.dataset.toggleSch);
        if (!sch) return;
        if (!e.target.checked && state.strictMode.enabled) {
          e.target.checked = true;
          requireStrictUnlock(() => {
            sch.enabled = false;
            persistAndRender();
          }, `Verify to disable "${sch.name}".`);
          return;
        }
        sch.enabled = e.target.checked;
        persistAndRender();
      });
    });

    grid.querySelectorAll('[data-del-sch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const del = () => {
          state.schedules = state.schedules.filter((x) => x.id !== btn.dataset.delSch);
          persistAndRender();
        };
        if (state.strictMode.enabled) {
          requireStrictUnlock(del, 'Verify to delete a schedule while Strict Lock is active.');
        } else {
          del();
        }
      });
    });
  }

  function renderInsights() {
    renderWeeklyChart(document.getElementById('weekly-chart'), state.weekly);

    // Garden
    const garden = getGardenStage(state.xp);
    const pct = Math.min(100, Math.round((state.xp / garden.next) * 100));
    const gardenEl = document.getElementById('garden-card');
    gardenEl.innerHTML = `
      <div class="garden-hero">
        <div class="garden-emoji">${garden.emoji}</div>
        <div style="flex:1">
          <div class="item-title">${garden.rank} • Level ${garden.level}</div>
          <div class="item-sub">${state.xp} / ${garden.next} Focus XP</div>
          <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
        </div>
      </div>
      <div class="milestones-grid">
        <div class="milestone ${state.sessionsToday >= 1 ? 'unlocked' : ''}">⏱️ First Session Today</div>
        <div class="milestone ${state.resistedToday >= 3 ? 'unlocked' : ''}">🛡️ 3+ Temptations Resisted</div>
        <div class="milestone ${state.streakDays >= 3 ? 'unlocked' : ''}">🔥 3-Day Consistency</div>
        <div class="milestone ${state.xp >= 250 ? 'unlocked' : ''}">🌿 Sapling Rank (250 XP)</div>
      </div>
    `;

    // Trigger breakdown
    const trigEl = document.getElementById('triggers-breakdown');
    trigEl.innerHTML = '';
    const maxB = Math.max(1, ...state.shortForm.map((s) => s.blocks));
    state.shortForm.forEach((s) => {
      const w = Math.round((s.blocks / maxB) * 100);
      const row = document.createElement('div');
      row.className = 'toggle-item';
      row.innerHTML = `
        <div style="flex:1">
          <div class="limit-top">
            <span class="item-title">${s.name}</span>
            <span class="muted-sm">${s.blocks} intercepted</span>
          </div>
          <div class="progress-bar"><div class="progress-fill" style="width:${w}%"></div></div>
        </div>
      `;
      trigEl.appendChild(row);
    });

    // Recent log
    const logEl = document.getElementById('recent-log');
    logEl.innerHTML = '';
    state.logs.slice(0, 8).forEach((entry) => {
      const row = document.createElement('div');
      row.className = 'toggle-item';
      row.innerHTML = `
        <div>
          <div class="item-title">${entry.text}</div>
          <div class="item-sub">${entry.time}</div>
        </div>
        ${entry.xp ? `<span class="badge badge-emerald">${entry.xp}</span>` : ''}
      `;
      logEl.appendChild(row);
    });
  }

  function renderAll() {
    renderStats();
    renderProfiles();
    renderBlockers();
    renderSchedules();
    renderInsights();
    updateNotificationStatus();
  }

  // ==================== BOOKMARKLET ====================
  function buildBookmarkletHref() {
    const blockedDomains = state.limits.map((l) => l.domain).filter(Boolean);
    const shortFormEnabled = state.shortForm.some((s) => s.enabled);
    const code = `(() => {
      const h = location.hostname + location.pathname;
      const bad = ${JSON.stringify(blockedDomains)};
      const sf = ${shortFormEnabled};
      const isShort = sf && (/youtube\\.com\\/shorts|instagram\\.com\\/reels|tiktok\\.com|snapchat\\.com\\/spotlight|facebook\\.com\\/reel/i.test(location.href));
      const isBlockedDomain = bad.some(d => location.hostname.includes(d));
      if (isShort || isBlockedDomain) {
        document.documentElement.innerHTML = '<body style="margin:0;background:#0b1017;color:#f1f5f9;font-family:system-ui;display:flex;align-items:center;justify-content:center;min-height:100vh;text-align:center;padding:24px"><div><div style="font-size:48px">🛡️</div><h1 style="margin:12px 0">Blocked by Lock It</h1><p style="color:#94a3b8;max-width:360px">Breathe and reclaim your attention. Short-form feeds and distracting sites are shielded.</p><button onclick="history.back()" style="margin-top:14px;padding:12px 20px;border-radius:10px;border:none;background:#10b981;color:#062118;font-weight:700;cursor:pointer">Go Back</button></div></body>';
      } else {
        alert('Lock It Shield: This page is clear!');
      }
    })();`;
    return 'javascript:' + encodeURIComponent(code.replace(/\s+/g, ' '));
  }

  // ==================== EVENT BINDINGS ====================
  function initEvents() {
    // Navigation
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const t = btn.dataset.tab;
        location.hash = t;
        switchTab(t);
      });
    });

    // Timer mode & presets
    document.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => setTimerMode(btn.dataset.mode));
    });

    document.querySelectorAll('#timer-presets .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        if (timer.running) {
          showToast('Pause timer before changing duration.');
          return;
        }
        document.querySelectorAll('#timer-presets .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        timer.focusMins = Number(chip.dataset.mins);
        timer.phase = 'focus';
        timer.remainingSec = timer.focusMins * 60;
        syncTimerDisplay();
      });
    });

    document.getElementById('btn-timer-toggle').addEventListener('click', startOrPauseTimer);
    document.getElementById('btn-timer-reset').addEventListener('click', resetTimer);
    document.getElementById('btn-timer-finish-flow').addEventListener('click', () => {
      if (timer.elapsedSec < 60) {
        showToast('Stay in flow for at least 1 minute before logging.');
        return;
      }
      const mins = Math.round(timer.elapsedSec / 60);
      pauseTimerInternal();
      timer.elapsedSec = 0;
      completeFocusBlock(mins);
      persistAndRender();
      syncTimerDisplay();
    });

    // Immersive mode
    document.getElementById('btn-immersive').addEventListener('click', () => {
      const ov = document.getElementById('immersive-overlay');
      const intText = document.getElementById('focus-intention').value.trim() || 'Deep Focus Session';
      document.getElementById('immersive-intention').textContent = intText;
      document.getElementById('immersive-sound-label').textContent =
        AudioEngine.activeType ? `Ambient Sound: ${AudioEngine.activeType}` : 'Ambient Sound: Off';
      ov.classList.remove('hidden');
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    });

    document.getElementById('btn-immersive-toggle').addEventListener('click', startOrPauseTimer);
    document.getElementById('btn-immersive-exit').addEventListener('click', () => {
      const closeImm = () => {
        document.getElementById('immersive-overlay').classList.add('hidden');
        if (document.fullscreenElement && document.exitFullscreen) {
          document.exitFullscreen().catch(() => {});
        }
      };
      if (timer.running && state.strictMode.enabled) {
        requireStrictUnlock(closeImm, 'Verify to exit Immersive Lock while timer runs.');
      } else {
        closeImm();
      }
    });

    // Soundscapes
    document.querySelectorAll('.sound-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const active = AudioEngine.toggle(btn.dataset.sound);
        document.querySelectorAll('.sound-btn').forEach((b) => {
          b.classList.toggle('active', b.dataset.sound === active);
        });
        document.getElementById('sound-status-badge').textContent = active ? active.toUpperCase() : 'Off';
      });
    });

    document.getElementById('sound-volume').addEventListener('input', (e) => {
      const val = Number(e.target.value);
      document.getElementById('sound-volume-val').textContent = `${val}%`;
      AudioEngine.setVolume(val);
    });

    // Strict mode controls
    document.getElementById('toggle-strict-mode').addEventListener('change', (e) => {
      const want = e.target.checked;
      if (!want && state.strictMode.enabled) {
        e.target.checked = true;
        requireStrictUnlock(() => {
          state.strictMode.enabled = false;
          showToast('Strict Lock disabled');
          persistAndRender();
        }, 'Verify to disable Strict Lock Mode.');
        return;
      }
      state.strictMode.enabled = want;
      showToast(want ? 'Strict Lock Mode enabled!' : 'Strict Lock disabled');
      persistAndRender();
    });

    document.querySelectorAll('input[name="strictTier"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        const applyTier = () => {
          state.strictMode.tier = e.target.value;
          persistAndRender();
        };
        if (state.strictMode.enabled) {
          e.preventDefault();
          requireStrictUnlock(applyTier, 'Verify to change Strict Lock challenge tier.');
          renderBlockers();
        } else {
          applyTier();
        }
      });
    });

    document.getElementById('btn-save-pin').addEventListener('click', () => {
      const pin = document.getElementById('strict-pin-input').value.trim();
      if (!/^\d{4}$/.test(pin)) {
        showToast('Enter a valid 4-digit numeric PIN.');
        return;
      }
      state.strictMode.pin = pin;
      document.getElementById('strict-pin-input').value = '';
      showToast('Accountability PIN updated.');
      persistAndRender();
    });

    document.getElementById('btn-strict-cancel').addEventListener('click', closeStrictModal);
    document.getElementById('btn-strict-stay-locked').addEventListener('click', closeStrictModal);
    document.getElementById('btn-strict-verify').addEventListener('click', verifyStrictUnlock);

    // Mindful pause settings & test
    document.getElementById('toggle-mindful-pause').addEventListener('change', (e) => {
      state.mindfulPause.enabled = e.target.checked;
      persistAndRender();
    });
    document.getElementById('mindful-seconds').addEventListener('change', (e) => {
      state.mindfulPause.seconds = Number(e.target.value);
      persistAndRender();
    });
    document.getElementById('btn-test-mindful').addEventListener('click', () => openMindfulGate('YouTube Shorts'));
    document.getElementById('btn-mindful-resist').addEventListener('click', () => {
      closeMindfulGate();
      state.resistedToday += 1;
      state.reclaimedTodayMins += 10;
      state.xp += 15;
      const idx = getWeeklyChartTodayIndex();
      if (state.weekly[idx]) state.weekly[idx].reclaimedMins += 10;
      addLog(`Resisted ${currentMindfulTarget} via Mindful Pause`, '+15 XP');
      showToast('Temptation resisted! +10m reclaimed (+15 XP)');
      persistAndRender();
    });
    document.getElementById('btn-mindful-proceed').addEventListener('click', () => {
      const note = document.getElementById('mindful-intention-input').value.trim();
      closeMindfulGate();
      addLog(`5m mindful pass on ${currentMindfulTarget}${note ? ` (${note})` : ''}`, '');
      showToast(`5m mindful pass granted for ${currentMindfulTarget}`);
      persistAndRender();
    });

    // Whitelist
    document.getElementById('btn-add-whitelist').addEventListener('click', () => {
      const inp = document.getElementById('whitelist-input');
      const val = inp.value.trim();
      if (!val) return;
      if (!state.whitelist.includes(val)) state.whitelist.push(val);
      inp.value = '';
      persistAndRender();
    });

    // Add Limit Modal
    document.getElementById('btn-open-add-limit').addEventListener('click', () => {
      document.getElementById('limit-modal').classList.remove('hidden');
    });
    document.getElementById('limit-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('limit-name').value.trim();
      const domain = document.getElementById('limit-domain').value.trim();
      const limitMins = Number(document.getElementById('limit-minutes').value);
      if (!name || !limitMins) return;
      state.limits.push({
        id: `lim_${Date.now()}`,
        name,
        domain: domain || name.toLowerCase().replace(/\s+/g, '') + '.com',
        limitMins,
        usedMins: 0
      });
      e.target.reset();
      document.getElementById('limit-modal').classList.add('hidden');
      showToast(`Daily limit added for ${name}`);
      persistAndRender();
    });

    // Add Schedule Modal
    document.getElementById('btn-open-add-schedule').addEventListener('click', () => {
      document.getElementById('schedule-modal').classList.remove('hidden');
    });
    document.querySelectorAll('#sched-days-picker .day-chip').forEach((btn) => {
      btn.addEventListener('click', () => btn.classList.toggle('active'));
    });
    document.getElementById('schedule-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('sched-name').value.trim();
      const start = document.getElementById('sched-start').value;
      const end = document.getElementById('sched-end').value;
      const strict = document.getElementById('sched-strict').checked;
      const days = Array.from(document.querySelectorAll('#sched-days-picker .day-chip.active')).map((d) =>
        Number(d.dataset.day)
      );
      if (!name || !days.length) {
        showToast('Select a schedule name and at least one day.');
        return;
      }
      state.schedules.push({
        id: `sch_${Date.now()}`,
        name,
        start,
        end,
        days,
        strict,
        enabled: true
      });
      e.target.reset();
      document.getElementById('schedule-modal').classList.add('hidden');
      showToast(`Schedule "${name}" created`);
      persistAndRender();
    });

    // Bookmarklet modal
    document.getElementById('btn-bookmarklet-modal').addEventListener('click', () => {
      const link = document.getElementById('bookmarklet-link');
      link.href = buildBookmarkletHref();
      document.getElementById('bookmarklet-modal').classList.remove('hidden');
    });
    document.getElementById('btn-copy-bookmarklet').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(buildBookmarkletHref());
        showToast('Bookmarklet script copied!');
      } catch (_) {
        showToast('Drag the Shield button directly to your bookmarks bar.');
      }
    });

    // Close modals generically
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.getElementById(btn.dataset.closeModal).classList.add('hidden');
      });
    });

    // Notifications & Backup
    document.getElementById('btn-enable-notifications').addEventListener('click', async () => {
      if (!('Notification' in window)) return;
      const res = await Notification.requestPermission();
      updateNotificationStatus();
      showToast(`Notifications: ${res}`);
    });
    document.getElementById('btn-test-notification').addEventListener('click', () => {
      if ('Notification' in window && Notification.permission === 'granted') {
        sendNotification('Lock It Mindful Nudge', 'Time to stretch your eyes and hydrate!');
      } else {
        showToast('Enable browser notifications first.');
      }
    });

    document.getElementById('btn-export-json').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `lockit-backup-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Backup exported.');
    });

    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result);
          if (!parsed || !parsed.shortForm || !parsed.schedules) {
            throw new Error('Invalid backup');
          }
          state = parsed;
          persistAndRender();
          showToast('Backup restored!');
        } catch (_) {
          showToast('Invalid backup JSON file.');
        }
      };
      reader.readAsText(file);
    });

    document.getElementById('btn-reset-data').addEventListener('click', () => {
      const doReset = () => {
        state = getDefaultState();
        persistAndRender();
        showToast('App data reset to clean defaults.');
      };
      if (state.strictMode.enabled) {
        requireStrictUnlock(doReset, 'Verify to reset app data.');
      } else {
        doReset();
      }
    });

    // PWA Install handlers
    const installBtns = [
      document.getElementById('install-pwa-sidebar'),
      document.getElementById('install-pwa-top'),
      document.getElementById('btn-install-pwa-settings')
    ];

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      installBtns.forEach((b) => b && b.classList.remove('hidden'));
    });

    installBtns.forEach((btn) => {
      if (!btn) return;
      btn.addEventListener('click', async () => {
        if (deferredInstallPrompt) {
          deferredInstallPrompt.prompt();
          const { outcome } = await deferredInstallPrompt.userChoice;
          if (outcome === 'accepted') showToast('Lock It installed!');
          deferredInstallPrompt = null;
        } else {
          showToast('Use browser menu → "Install app" or "Add to Home Screen".');
        }
      });
    });

    window.addEventListener('resize', () => {
      if (document.getElementById('tab-insights').classList.contains('active')) {
        renderWeeklyChart(document.getElementById('weekly-chart'), state.weekly);
      }
    });
  }

  // ==================== SERVICE WORKER & BOOT ====================
  function registerSW() {
    const badge = document.getElementById('sw-status-badge');
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .register('./sw.js')
        .then(() => {
          if (badge) badge.textContent = 'Offline Ready';
        })
        .catch(() => {
          if (badge) badge.textContent = 'Serve over HTTP(S)';
        });
    } else if (badge) {
      badge.textContent = 'SW Unsupported';
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    initEvents();
    renderAll();
    syncTimerDisplay();
    registerSW();
    const initialHash = location.hash.replace('#', '');
    if (TAB_META[initialHash]) switchTab(initialHash);
  });
})();
