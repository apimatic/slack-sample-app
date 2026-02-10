/**
 * Generates a beautiful browser-based HTML report with Chart.js visualizations.
 */

import * as fs from 'fs';
import * as path from 'path';
import { AnalyticsReport } from './types';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Generate the HTML report as a string (no file I/O).
 */
export function generateHtmlString(report: AnalyticsReport): string {
  const topChannelNames = JSON.stringify(report.topChannels.map((c) => '#' + c.name));
  const topChannelCounts = JSON.stringify(report.topChannels.map((c) => c.messageCount));

  const topContribNames = JSON.stringify(report.topContributors.map((c) => report.userNames[c.userId] || c.userId));
  const topContribCounts = JSON.stringify(report.topContributors.map((c) => c.messageCount));
  const topContribChannels = JSON.stringify(report.topContributors.map((c) => c.channelName));

  const heatmapJson = JSON.stringify(report.heatmapData);

  const deadChannelRows = report.deadChannels
    .map(
      (ch) =>
        `<tr>
          <td>#${escapeHtml(ch.name)}</td>
          <td>${ch.numMembers}</td>
          <td>${ch.isArchived ? '<span class="badge badge-archived">Archived</span>' : '<span class="badge badge-inactive">Inactive</span>'}</td>
          <td>${escapeHtml(ch.purpose || ch.topic || '—')}</td>
        </tr>`
    )
    .join('\n');

  const scanDateStr = report.scanDate.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Slack Channel Analytics Report</title>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>
  <style>
    :root {
      --bg-primary: #0f0f23;
      --bg-card: #1a1a2e;
      --bg-card-hover: #222240;
      --text-primary: #e2e8f0;
      --text-secondary: #94a3b8;
      --accent-blue: #3b82f6;
      --accent-green: #22c55e;
      --accent-red: #ef4444;
      --accent-orange: #f97316;
      --accent-purple: #a855f7;
      --accent-yellow: #eab308;
      --border: #2d2d50;
    }

    * { margin: 0; padding: 0; box-sizing: border-box; }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
      background: var(--bg-primary);
      color: var(--text-primary);
      line-height: 1.6;
      min-height: 100vh;
    }

    .container {
      max-width: 1200px;
      margin: 0 auto;
      padding: 2rem;
    }

    .header {
      text-align: center;
      margin-bottom: 3rem;
      padding: 2rem;
      background: linear-gradient(135deg, #1e1e3f 0%, #2d1b4e 100%);
      border-radius: 16px;
      border: 1px solid var(--border);
    }

    .header h1 {
      font-size: 2.5rem;
      background: linear-gradient(135deg, var(--accent-blue), var(--accent-purple));
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      margin-bottom: 0.5rem;
    }

    .header .subtitle {
      color: var(--text-secondary);
      font-size: 1.1rem;
    }

    .metrics-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 1.5rem;
      margin-bottom: 2rem;
    }

    .metric-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.5rem;
      text-align: center;
      transition: transform 0.2s, border-color 0.2s;
    }

    .metric-card:hover {
      transform: translateY(-2px);
      border-color: var(--accent-blue);
    }

    .metric-card .value {
      font-size: 2.5rem;
      font-weight: 700;
      margin-bottom: 0.25rem;
    }

    .metric-card .label {
      color: var(--text-secondary);
      font-size: 0.9rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    .metric-card:nth-child(1) .value { color: var(--accent-blue); }
    .metric-card:nth-child(2) .value { color: var(--accent-green); }
    .metric-card:nth-child(3) .value { color: var(--accent-purple); }
    .metric-card:nth-child(4) .value { color: var(--accent-red); }

    .card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 1.5rem;
      margin-bottom: 2rem;
    }

    .card h2 {
      font-size: 1.4rem;
      margin-bottom: 1rem;
      display: flex;
      align-items: center;
      gap: 0.5rem;
    }

    .chart-container {
      position: relative;
      height: 400px;
      width: 100%;
    }

    .heatmap-grid {
      display: grid;
      grid-template-columns: 60px repeat(24, 1fr);
      gap: 2px;
      margin-top: 1rem;
    }

    .heatmap-cell {
      aspect-ratio: 1;
      border-radius: 3px;
      min-height: 20px;
      transition: transform 0.15s;
      cursor: pointer;
      position: relative;
    }

    .heatmap-cell:hover {
      transform: scale(1.3);
      z-index: 10;
    }

    .heatmap-label {
      display: flex;
      align-items: center;
      font-size: 0.75rem;
      color: var(--text-secondary);
      padding-right: 4px;
    }

    .heatmap-hour-label {
      text-align: center;
      font-size: 0.65rem;
      color: var(--text-secondary);
    }

    .heatmap-legend {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      margin-top: 1rem;
      justify-content: center;
      font-size: 0.8rem;
      color: var(--text-secondary);
    }

    .heatmap-legend-cell {
      width: 16px;
      height: 16px;
      border-radius: 3px;
    }

    table {
      width: 100%;
      border-collapse: collapse;
    }

    th, td {
      padding: 0.75rem 1rem;
      text-align: left;
      border-bottom: 1px solid var(--border);
    }

    th {
      color: var(--text-secondary);
      font-weight: 600;
      font-size: 0.85rem;
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }

    tr:hover td { background: var(--bg-card-hover); }

    .badge {
      padding: 0.2rem 0.6rem;
      border-radius: 12px;
      font-size: 0.75rem;
      font-weight: 600;
    }

    .badge-archived {
      background: rgba(239, 68, 68, 0.15);
      color: var(--accent-red);
    }

    .badge-inactive {
      background: rgba(249, 115, 22, 0.15);
      color: var(--accent-orange);
    }

    .footer {
      text-align: center;
      padding: 2rem;
      color: var(--text-secondary);
      font-size: 0.85rem;
      border-top: 1px solid var(--border);
      margin-top: 2rem;
    }

    .tooltip-text {
      display: none;
      position: absolute;
      bottom: 110%;
      left: 50%;
      transform: translateX(-50%);
      background: #333;
      color: #fff;
      padding: 4px 8px;
      border-radius: 4px;
      font-size: 0.7rem;
      white-space: nowrap;
      z-index: 100;
    }

    .heatmap-cell:hover .tooltip-text {
      display: block;
    }

    @media (max-width: 768px) {
      .container { padding: 1rem; }
      .header h1 { font-size: 1.5rem; }
      .metric-card .value { font-size: 1.8rem; }
      .chart-container { height: 300px; }
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>Slack Channel Analytics</h1>
      <p class="subtitle">Report generated on ${escapeHtml(scanDateStr)} &mdash; Last ${report.periodDays} days</p>
    </div>

    <div class="metrics-grid">
      <div class="metric-card">
        <div class="value">${report.totalChannels}</div>
        <div class="label">Total Channels</div>
      </div>
      <div class="metric-card">
        <div class="value">${report.totalMessages.toLocaleString()}</div>
        <div class="label">Total Messages</div>
      </div>
      <div class="metric-card">
        <div class="value">${report.totalContributors}</div>
        <div class="label">Active Contributors</div>
      </div>
      <div class="metric-card">
        <div class="value">${report.deadChannels.length}</div>
        <div class="label">Dead Channels</div>
      </div>
    </div>

    <div class="card">
      <h2>\ud83c\udfc6 Top Active Channels</h2>
      <div class="chart-container">
        <canvas id="topChannelsChart"></canvas>
      </div>
    </div>

    <div class="card">
      <h2>\u2b50 Top Contributors</h2>
      <div class="chart-container">
        <canvas id="topContributorsChart"></canvas>
      </div>
    </div>

    <div class="card">
      <h2>\ud83d\uddfa Activity Heatmap</h2>
      <p style="color: var(--text-secondary); margin-bottom: 0.5rem; font-size: 0.9rem;">Messages by day of week and hour (hover for details)</p>
      <div class="heatmap-grid" id="heatmapGrid"></div>
      <div class="heatmap-legend">
        <span>Less</span>
        <div class="heatmap-legend-cell" style="background: #1e1e3f;"></div>
        <div class="heatmap-legend-cell" style="background: #2d4a3e;"></div>
        <div class="heatmap-legend-cell" style="background: #3a7a4f;"></div>
        <div class="heatmap-legend-cell" style="background: #4caf50;"></div>
        <div class="heatmap-legend-cell" style="background: #8bc34a;"></div>
        <div class="heatmap-legend-cell" style="background: #ffeb3b;"></div>
        <span>More</span>
      </div>
    </div>

    <div class="card">
      <h2>\ud83d\udc80 Dead Channels (${report.deadChannels.length})</h2>
      ${
        report.deadChannels.length > 0
          ? `<div style="max-height: 500px; overflow-y: auto;">
              <table>
                <thead>
                  <tr>
                    <th>Channel</th>
                    <th>Members</th>
                    <th>Status</th>
                    <th>Purpose</th>
                  </tr>
                </thead>
                <tbody>
                  ${deadChannelRows}
                </tbody>
              </table>
            </div>`
          : `<p style="color: var(--text-secondary); text-align: center; padding: 2rem;">No dead channels! Every channel is active. \ud83c\udf89</p>`
      }
    </div>

    <div class="footer">
      Generated by Slack Channel Analytics Bot &mdash; ${escapeHtml(scanDateStr)}
    </div>
  </div>

  <script>
    // Chart.js configuration
    Chart.defaults.color = '#94a3b8';
    Chart.defaults.borderColor = '#2d2d50';
    Chart.defaults.font.family = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

    // Top Channels Bar Chart
    const topChannelsCtx = document.getElementById('topChannelsChart').getContext('2d');
    new Chart(topChannelsCtx, {
      type: 'bar',
      data: {
        labels: ${topChannelNames},
        datasets: [{
          label: 'Messages',
          data: ${topChannelCounts},
          backgroundColor: [
            'rgba(59, 130, 246, 0.8)',
            'rgba(168, 85, 247, 0.8)',
            'rgba(34, 197, 94, 0.8)',
            'rgba(249, 115, 22, 0.8)',
            'rgba(236, 72, 153, 0.8)',
            'rgba(20, 184, 166, 0.8)',
            'rgba(234, 179, 8, 0.8)',
            'rgba(239, 68, 68, 0.8)',
            'rgba(99, 102, 241, 0.8)',
            'rgba(244, 63, 94, 0.8)',
          ],
          borderColor: [
            'rgb(59, 130, 246)',
            'rgb(168, 85, 247)',
            'rgb(34, 197, 94)',
            'rgb(249, 115, 22)',
            'rgb(236, 72, 153)',
            'rgb(20, 184, 166)',
            'rgb(234, 179, 8)',
            'rgb(239, 68, 68)',
            'rgb(99, 102, 241)',
            'rgb(244, 63, 94)',
          ],
          borderWidth: 1,
          borderRadius: 6,
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            titleColor: '#fff',
            bodyColor: '#e2e8f0',
            borderColor: '#3b82f6',
            borderWidth: 1,
            cornerRadius: 8,
            padding: 12,
          }
        },
        scales: {
          y: {
            beginAtZero: true,
            grid: { color: 'rgba(45, 45, 80, 0.5)' },
            ticks: { color: '#94a3b8' }
          },
          x: {
            grid: { display: false },
            ticks: {
              color: '#94a3b8',
              maxRotation: 45,
              minRotation: 45,
            }
          }
        }
      }
    });

    // Top Contributors Chart
    const topContribCtx = document.getElementById('topContributorsChart').getContext('2d');
    const contribNames = ${topContribNames};
    const contribCounts = ${topContribCounts};
    const contribChannels = ${topContribChannels};

    new Chart(topContribCtx, {
      type: 'bar',
      data: {
        labels: contribNames,
        datasets: [{
          label: 'Messages',
          data: contribCounts,
          backgroundColor: 'rgba(168, 85, 247, 0.7)',
          borderColor: 'rgb(168, 85, 247)',
          borderWidth: 1,
          borderRadius: 6,
        }]
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              afterLabel: function(ctx) {
                return 'Most active in #' + contribChannels[ctx.dataIndex];
              }
            },
            backgroundColor: 'rgba(0, 0, 0, 0.8)',
            borderColor: '#a855f7',
            borderWidth: 1,
            cornerRadius: 8,
            padding: 12,
          }
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: 'rgba(45, 45, 80, 0.5)' },
          },
          y: {
            grid: { display: false },
          }
        }
      }
    });

    // Activity Heatmap
    const heatmapData = ${heatmapJson};
    const days = ${JSON.stringify(DAYS_SHORT)};
    const hours = Array.from({length: 24}, (_, i) => {
      if (i === 0) return '12a';
      if (i < 12) return i + 'a';
      if (i === 12) return '12p';
      return (i - 12) + 'p';
    });

    const grid = document.getElementById('heatmapGrid');

    // Find max for normalization
    let heatMax = 0;
    heatmapData.forEach(row => row.forEach(v => { if (v > heatMax) heatMax = v; }));

    function getHeatColor(val) {
      if (heatMax === 0) return '#1e1e3f';
      const ratio = val / heatMax;
      if (ratio === 0) return '#1e1e3f';
      if (ratio < 0.15) return '#2d4a3e';
      if (ratio < 0.3) return '#3a7a4f';
      if (ratio < 0.5) return '#4caf50';
      if (ratio < 0.75) return '#8bc34a';
      return '#ffeb3b';
    }

    // Header row (empty corner + hours)
    const corner = document.createElement('div');
    corner.className = 'heatmap-label';
    grid.appendChild(corner);

    for (let h = 0; h < 24; h++) {
      const hourLabel = document.createElement('div');
      hourLabel.className = 'heatmap-hour-label';
      hourLabel.textContent = h % 3 === 0 ? hours[h] : '';
      grid.appendChild(hourLabel);
    }

    // Data rows
    for (let d = 0; d < 7; d++) {
      const dayLabel = document.createElement('div');
      dayLabel.className = 'heatmap-label';
      dayLabel.textContent = days[d];
      grid.appendChild(dayLabel);

      for (let h = 0; h < 24; h++) {
        const cell = document.createElement('div');
        cell.className = 'heatmap-cell';
        cell.style.backgroundColor = getHeatColor(heatmapData[d][h]);

        const tooltip = document.createElement('span');
        tooltip.className = 'tooltip-text';
        tooltip.textContent = days[d] + ' ' + hours[h] + ': ' + heatmapData[d][h] + ' msgs';
        cell.appendChild(tooltip);

        grid.appendChild(cell);
      }
    }
  </script>
</body>
</html>`;

  return html;
}

/**
 * Generate the HTML report and write it to disk.
 * Returns the file path of the generated report.
 */
export function generateHtmlReport(report: AnalyticsReport, outputDir: string): string {
  const filePath = path.join(outputDir, 'slack-analytics-report.html');
  const html = generateHtmlString(report);
  fs.writeFileSync(filePath, html, 'utf-8');
  console.log(`\nHTML report generated: ${filePath}`);
  return filePath;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
