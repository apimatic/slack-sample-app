/**
 * Slack Channel Analytics - Web Interface
 *
 * Starts a local web server with a config form.
 * User enters credentials in the browser, the app scans Slack,
 * posts a Block Kit report, and displays a Chart.js dashboard.
 */

import { exec } from 'child_process';
import { platform } from 'os';
import express from 'express';
import { runAnalytics } from './analytics';
import { postSlackReport } from './slackReport';
import { generateHtmlString } from './htmlReport';

const PORT = 3000;

// ─── Landing Page (Config Form) ─────────────────────────────────

function getFormPage(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Slack Channel Analytics</title>
  <style>
    :root {
      --bg-primary: #0f0f23;
      --bg-card: #1a1a2e;
      --text-primary: #e2e8f0;
      --text-secondary: #94a3b8;
      --accent-blue: #3b82f6;
      --accent-purple: #a855f7;
      --accent-red: #ef4444;
      --border: #2d2d50;
    }
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg-primary);
      color: var(--text-primary);
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .container {
      width: 100%;
      max-width: 520px;
      padding: 2rem;
    }
    .header {
      text-align: center;
      margin-bottom: 2.5rem;
    }
    .header h1 {
      font-size: 2rem;
      background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      margin-bottom: 0.5rem;
    }
    .header p {
      color: var(--text-secondary);
      font-size: 0.95rem;
    }
    .card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 16px;
      padding: 2rem;
    }
    .field {
      margin-bottom: 1.5rem;
    }
    .field label {
      display: block;
      font-size: 0.85rem;
      font-weight: 600;
      color: var(--text-secondary);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 0.5rem;
    }
    .field input {
      width: 100%;
      padding: 0.75rem 1rem;
      background: var(--bg-primary);
      border: 1px solid var(--border);
      border-radius: 8px;
      color: var(--text-primary);
      font-size: 0.95rem;
      font-family: 'SF Mono', 'Fira Code', monospace;
      outline: none;
      transition: border-color 0.2s;
    }
    .field input:focus {
      border-color: var(--accent-blue);
    }
    .field input::placeholder {
      color: #475569;
    }
    .field .hint {
      font-size: 0.75rem;
      color: #475569;
      margin-top: 0.35rem;
    }
    .btn {
      width: 100%;
      padding: 0.85rem;
      background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
      border: none;
      border-radius: 8px;
      color: white;
      font-size: 1rem;
      font-weight: 600;
      cursor: pointer;
      transition: opacity 0.2s, transform 0.1s;
    }
    .btn:hover { opacity: 0.9; }
    .btn:active { transform: scale(0.98); }
    .btn:disabled {
      opacity: 0.5;
      cursor: not-allowed;
      transform: none;
    }
    .error {
      background: rgba(239, 68, 68, 0.1);
      border: 1px solid rgba(239, 68, 68, 0.3);
      color: var(--accent-red);
      padding: 0.75rem 1rem;
      border-radius: 8px;
      font-size: 0.85rem;
      margin-bottom: 1.5rem;
      display: none;
    }
    .loading {
      display: none;
      text-align: center;
      padding: 3rem 1rem;
    }
    .loading .spinner {
      width: 48px;
      height: 48px;
      border: 4px solid var(--border);
      border-top-color: var(--accent-blue);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
      margin: 0 auto 1.5rem;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .loading h2 {
      font-size: 1.2rem;
      margin-bottom: 0.5rem;
    }
    .loading p {
      color: var(--text-secondary);
      font-size: 0.9rem;
    }
    .loading .status {
      color: var(--accent-blue);
      font-family: monospace;
      font-size: 0.8rem;
      margin-top: 1rem;
      min-height: 1.2em;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Slack Channel Analytics</h1>
      <p>Enter your Slack credentials to generate a workspace analytics report</p>
    </div>

    <div class="card" id="formCard">
      <div class="error" id="errorBox"></div>
      <form id="configForm">
        <div class="field">
          <label>Bot Token</label>
          <input type="password" id="botToken" placeholder="xoxb-..." required autocomplete="off" />
          <div class="hint">Your Slack bot token (starts with xoxb-)</div>
        </div>
        <div class="field">
          <label>Report Channel ID</label>
          <input type="text" id="channelId" placeholder="C0123456789" required autocomplete="off" />
          <div class="hint">Channel ID where the report will be posted</div>
        </div>
        <div class="field">
          <label>Analysis Period (Days)</label>
          <input type="number" id="periodDays" value="30" min="1" max="365" />
          <div class="hint">Number of days to analyze (1-365)</div>
        </div>
        <button type="submit" class="btn" id="submitBtn">Run Analysis</button>
      </form>
    </div>

    <div class="loading" id="loadingCard">
      <div class="card">
        <div class="spinner"></div>
        <h2>Analyzing your workspace...</h2>
        <p>Scanning channels, fetching messages, and building your report.</p>
        <p>This may take a minute depending on workspace size.</p>
        <div class="status" id="statusText">Connecting to Slack...</div>
      </div>
    </div>
  </div>

  <script>
    const form = document.getElementById('configForm');
    const formCard = document.getElementById('formCard');
    const loadingCard = document.getElementById('loadingCard');
    const errorBox = document.getElementById('errorBox');
    const submitBtn = document.getElementById('submitBtn');
    const statusText = document.getElementById('statusText');

    const statuses = [
      'Connecting to Slack...',
      'Fetching channel list...',
      'Scanning message history...',
      'Analyzing activity patterns...',
      'Building heatmap data...',
      'Posting report to Slack...',
      'Generating charts...',
    ];
    let statusIdx = 0;
    let statusInterval;

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      errorBox.style.display = 'none';

      const botToken = document.getElementById('botToken').value.trim();
      const channelId = document.getElementById('channelId').value.trim();
      const periodDays = parseInt(document.getElementById('periodDays').value) || 30;

      // Validate
      if (!botToken.startsWith('xoxb-')) {
        errorBox.textContent = 'Bot token must start with "xoxb-"';
        errorBox.style.display = 'block';
        return;
      }
      if (!/^[CG][A-Z0-9]{8,}$/i.test(channelId)) {
        errorBox.textContent = 'Channel ID must start with C or G followed by alphanumeric characters';
        errorBox.style.display = 'block';
        return;
      }

      // Show loading
      formCard.style.display = 'none';
      loadingCard.style.display = 'block';
      statusIdx = 0;
      statusText.textContent = statuses[0];
      statusInterval = setInterval(() => {
        statusIdx = (statusIdx + 1) % statuses.length;
        statusText.textContent = statuses[statusIdx];
      }, 4000);

      try {
        const res = await fetch('/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ botToken, channelId, periodDays }),
        });

        clearInterval(statusInterval);

        if (!res.ok) {
          const data = await res.json();
          throw new Error(data.error || 'Analysis failed');
        }

        // Replace entire page with the report HTML
        const html = await res.text();
        document.open();
        document.write(html);
        document.close();
      } catch (err) {
        clearInterval(statusInterval);
        loadingCard.style.display = 'none';
        formCard.style.display = 'block';
        errorBox.textContent = err.message || 'Something went wrong. Check the terminal for details.';
        errorBox.style.display = 'block';
      }
    });
  </script>
</body>
</html>`;
}

// ─── Browser Auto-Open ──────────────────────────────────────────

function openBrowser(url: string): void {
  const plat = platform();
  let command: string;
  if (plat === 'win32') {
    command = `start "" "${url}"`;
  } else if (plat === 'darwin') {
    command = `open "${url}"`;
  } else {
    command = `xdg-open "${url}"`;
  }
  exec(command, () => {});
}

// ─── Server ─────────────────────────────────────────────────────

function startServer(): void {
  const app = express();
  app.use(express.json());

  // Serve the config form
  app.get('/', (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(getFormPage());
  });

  // Run analytics and return report
  app.post('/analyze', async (req, res) => {
    const { botToken, channelId, periodDays } = req.body;

    // Validate inputs
    if (!botToken || !botToken.startsWith('xoxb-')) {
      res.status(400).json({ error: 'Invalid bot token. Must start with xoxb-' });
      return;
    }
    if (!channelId || !/^[CG][A-Z0-9]{8,}$/i.test(channelId)) {
      res.status(400).json({ error: 'Invalid channel ID.' });
      return;
    }

    const days = parseInt(periodDays) || 30;

    console.log(`\n--- New Analysis Request ---`);
    console.log(`  Channel: ${channelId}`);
    console.log(`  Period: ${days} days\n`);

    try {
      // Step 1: Run analytics
      console.log('Step 1: Scanning channels & messages...');
      const report = await runAnalytics(botToken, days);

      console.log(`\n  Summary: ${report.totalChannels} channels, ${report.totalMessages} messages, ${report.totalContributors} contributors`);

      // Step 2: Post Slack report
      console.log('\nStep 2: Posting Slack report...');
      await postSlackReport(botToken, channelId, report);
      console.log('  Slack report posted!');

      // Step 3: Return HTML report
      console.log('Step 3: Generating HTML report...');
      const html = generateHtmlString(report);
      console.log('  Done!\n');

      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(html);
    } catch (error: any) {
      console.error('Analysis error:', error.message || error);
      const message = error.message || 'Analysis failed. Check terminal for details.';
      res.status(500).json({ error: message });
    }
  });

  const server = app.listen(PORT, () => {
    const url = `http://localhost:${PORT}`;
    console.log('===========================================');
    console.log('  Slack Channel Analytics');
    console.log('===========================================');
    console.log(`\n  Open your browser: ${url}`);
    console.log('  Press Ctrl+C to stop.\n');
    openBrowser(url);
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other process or try again.`);
      process.exit(1);
    }
    throw err;
  });
}

// ─── Start ──────────────────────────────────────────────────────

startServer();
