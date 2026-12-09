(function (global) {
  const STORAGE_KEY = 'lockit_pwa_state_v1';

  function getTodayKey() {
    return new Date().toISOString().slice(0, 10);
  }

  function buildDefaultWeekly() {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const baseFocus = [45, 70, 55, 90, 65, 40, 25];
    const baseReclaimed = [20, 35, 30, 50, 40, 25, 15];
    return days.map((label, i) => ({
      label,
      focusMins: baseFocus[i],
      reclaimedMins: baseReclaimed[i]
    }));
  }

  function getDefaultState() {
    return {
      version: 1,
      lastActiveDate: getTodayKey(),
      activeProfileId: 'study',
      streakDays: 3,
      xp: 140,
      focusedTodayMins: 25,
      reclaimedTodayMins: 20,
      sessionsToday: 1,
      resistedToday: 2,
      strictMode: {
        enabled: false,
        tier: 'cooldown',
        pin: '1234'
      },
      mindfulPause: {
        enabled: true,
        seconds: 5
      },
      shortForm: [
        { id: 'yt_shorts', name: 'YouTube Shorts', desc: 'Block Shorts shelf & swipe feed while keeping search/subscriptions', enabled: true, blocks: 9 },
        { id: 'ig_reels', name: 'Instagram Reels', desc: 'Hide Reels tab & explore reels while keeping DMs open', enabled: true, blocks: 7 },
        { id: 'tiktok', name: 'TikTok Feed', desc: 'Lock For You infinite scroll feed', enabled: true, blocks: 5 },
        { id: 'snap_spotlight', name: 'Snapchat Spotlight', desc: 'Disable Spotlight discovery trap', enabled: false, blocks: 2 },
        { id: 'fb_reels', name: 'Facebook Reels', desc: 'Hide short-form video reels tab', enabled: false, blocks: 1 }
      ],
      limits: [
        { id: 'lim_yt', name: 'YouTube', domain: 'youtube.com', limitMins: 45, usedMins: 18 },
        { id: 'lim_ig', name: 'Instagram', domain: 'instagram.com', limitMins: 20, usedMins: 14 },
        { id: 'lim_reddit', name: 'Reddit', domain: 'reddit.com', limitMins: 25, usedMins: 25 },
        { id: 'lim_x', name: 'X / Twitter', domain: 'x.com', limitMins: 15, usedMins: 6 }
      ],
      whitelist: ['Phone & Dialer', 'Maps', 'Notes', 'docs.google.com', 'scholar.google.com'],
      schedules: [
        { id: 'sch_morning', name: 'Morning Deep Work', start: '08:30', end: '12:00', days: [1, 2, 3, 4, 5], strict: true, enabled: true },
        { id: 'sch_study', name: 'Evening Study Block', start: '18:00', end: '20:30', days: [1, 2, 3, 4, 5], strict: false, enabled: true },
        { id: 'sch_bedtime', name: 'Bedtime Wind-Down', start: '22:30', end: '06:30', days: [0, 1, 2, 3, 4, 5, 6], strict: true, enabled: true },
        { id: 'sch_weekend', name: 'Weekend Social Detox', start: '09:00', end: '13:00', days: [0, 6], strict: false, enabled: false }
      ],
      profiles: [
        {
          id: 'study',
          name: 'Study Mode',
          desc: 'Blocks Shorts/Reels • Mindful Pause on',
          strict: false,
          mindful: true,
          shortFormIds: ['yt_shorts', 'ig_reels', 'tiktok']
        },
        {
          id: 'monk',
          name: 'Monk Mode',
          desc: 'All short-form blocked + Strict Lock ON',
          strict: true,
          mindful: true,
          shortFormIds: ['yt_shorts', 'ig_reels', 'tiktok', 'snap_spotlight', 'fb_reels']
        },
        {
          id: 'sleep',
          name: 'Sleep Shield',
          desc: 'Evening wind-down + strict friction',
          strict: true,
          mindful: true,
          shortFormIds: ['yt_shorts', 'ig_reels', 'tiktok', 'fb_reels']
        },
        {
          id: 'detox',
          name: 'Social Detox',
          desc: 'Gentle mindful breathing pause only',
          strict: false,
          mindful: true,
          shortFormIds: ['ig_reels', 'tiktok']
        }
      ],
      weekly: buildDefaultWeekly(),
      logs: [
        { time: 'Today', text: 'Completed 25m Pomodoro • Deep focus', xp: '+25 XP' },
        { time: 'Today', text: 'Resisted YouTube Shorts via Mindful Pause', xp: '+15 XP' }
      ]
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return getDefaultState();
      const parsed = JSON.parse(raw);
      const base = getDefaultState();
      const merged = Object.assign({}, base, parsed, {
        strictMode: Object.assign({}, base.strictMode, parsed.strictMode || {}),
        mindfulPause: Object.assign({}, base.mindfulPause, parsed.mindfulPause || {})
      });
      const today = getTodayKey();
      if (merged.lastActiveDate !== today) {
        merged.lastActiveDate = today;
        merged.focusedTodayMins = 0;
        merged.reclaimedTodayMins = 0;
        merged.sessionsToday = 0;
        merged.resistedToday = 0;
        if (Array.isArray(merged.limits)) {
          merged.limits = merged.limits.map((l) => Object.assign({}, l, { usedMins: 0 }));
        }
      }
      return merged;
    } catch (_) {
      return getDefaultState();
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      // Ignore storage quota errors cleanly
    }
  }

  function computeFocusScore(state) {
    const raw =
      50 +
      Math.min(25, Math.round(state.focusedTodayMins * 0.4)) +
      Math.min(15, state.resistedToday * 3) +
      Math.min(10, state.streakDays * 2);
    return Math.min(100, Math.max(10, raw));
  }

  function getGardenStage(xp) {
    if (xp >= 1000) return { emoji: '🧘', rank: 'Zen Master', level: 5, next: 1500 };
    if (xp >= 500) return { emoji: '🌳', rank: 'Deep Oak', level: 4, next: 1000 };
    if (xp >= 250) return { emoji: '🌿', rank: 'Sapling', level: 3, next: 500 };
    if (xp >= 100) return { emoji: '🌱', rank: 'Sprout', level: 2, next: 250 };
    return { emoji: '🌰', rank: 'Focus Seed', level: 1, next: 100 };
  }

  global.LockItState = {
    getDefaultState,
    loadState,
    saveState,
    computeFocusScore,
    getGardenStage
  };
})(window);
