# Lock It — Calm Deep Focus & App Blocker (PWA)

**Lock It** is a free-forever, privacy-first Progressive Web App (PWA) inspired by Regain — built in plain **HTML, CSS, and JavaScript** with zero frameworks, zero ads, and all premium features unlocked out of the box.

## Features

- **Focus Timer Suite**: Pomodoro (`25m/5m`), Deep Work (`15–90m`), and Flowmodoro (count-up with proportional break recommendations) + **Immersive Fullscreen Lock** and Screen Wake Lock support.
- **Offline Ambient Soundscapes (Web Audio API)**: Live synthesized *Soft Rain*, *Brown Noise*, *40Hz Binaural Focus Hum*, and *Air Breeze* with volume slider — zero external audio files.
- **Short-Form Doomscroll Blocker**: Toggle rules for YouTube Shorts, Instagram Reels, TikTok, Snapchat Spotlight, and Facebook Reels + a **Browser Shield Bookmarklet** to intercept distracting tabs.
- **Mindful Pause ("Breathe First")**: Animated breathing gate + intention check before opening distracting apps/sites, logging reclaimed minutes and Focus XP.
- **Strict Lock Mode (3 Free Friction Tiers)**:
  1. **Cooldown Delay** (30s countdown)
  2. **4-Digit Accountability PIN**
  3. **Mental Math + Intention Pledge**
- **Daily App & Site Limits + Emergency Whitelist**: Per-app usage caps and always-allowed safe tools.
- **Smart Schedules & Bedtime Wind-Down**: Weekday/weekend rules with live *Active Now* detection.
- **Insights & Focus Garden**: 7-day Focus vs. Reclaimed Time chart, trigger breakdown, milestones, and JSON backup/restore.
- **Installable PWA**: `manifest.json`, PNG/SVG icons, and `sw.js` offline service worker.

## Preview Locally (Windows PowerShell)

PWAs require `http://localhost` or `https://` for Service Worker & Home Screen install prompts. Since no extra runtimes are required on Windows, run this in PowerShell inside the `lock-it` folder:

```powershell
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:4173/")
$listener.Start()
Write-Host "Serving Lock It at http://localhost:4173/"
Start-Process "http://localhost:4173/"
$mime = @{ ".html"="text/html"; ".css"="text/css"; ".js"="application/javascript"; ".json"="application/manifest+json"; ".svg"="image/svg+xml"; ".png"="image/png" }
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $rel = $ctx.Request.Url.AbsolutePath.TrimStart('/')
  if (-not $rel) { $rel = "index.html" }
  $file = Join-Path (Get-Location) $rel
  if (Test-Path $file -PathType Leaf) {
    $ext = [System.IO.Path]::GetExtension($file).ToLower()
    $ctx.Response.ContentType = if ($mime[$ext]) { $mime[$ext] } else { "application/octet-stream" }
    $bytes = [System.IO.File]::ReadAllBytes($file)
    $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
  } else {
    $ctx.Response.StatusCode = 404
  }
  $ctx.Response.Close()
}
```

Or with Python / Node if installed:
```bash
python -m http.server 4173
# or
npx serve .
```

## Deploy to GitHub Pages (Instant Mobile Install)

1. Push this folder to your GitHub repository.
2. Go to **Settings → Pages → Build and deployment → Source: GitHub Actions** (using `.github/workflows/pages.yml`).
3. Open your `https://<username>.github.io/<repo>/` link on Android Chrome or iOS Safari and tap **Install app** / **Add to Home Screen**.
