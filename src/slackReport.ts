/**
 * Builds a rich Slack Block Kit report and posts it to a channel.
 */

import {
  ApiError,
  ChatApi,
  ChatPostMessageErrorSchemaError,
  Client,
} from 'slack-apimatic-sdk-sdk';
import { AnalyticsReport } from './types';
import { createSlackClient } from './analytics';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const HOUR_LABELS = [
  '12a', '1a', '2a', '3a', '4a', '5a', '6a', '7a', '8a', '9a', '10a', '11a',
  '12p', '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p', '10p', '11p',
];

/**
 * Generate an emoji-based heatmap string.
 * Uses colored squares to represent activity intensity.
 */
function buildEmojiHeatmap(heatmap: number[][]): string {
  // Find max value for normalization
  let maxVal = 0;
  for (const row of heatmap) {
    for (const val of row) {
      if (val > maxVal) maxVal = val;
    }
  }

  if (maxVal === 0) return '_No activity data._';

  const getEmoji = (val: number): string => {
    const ratio = val / maxVal;
    if (ratio === 0) return '\u2b1c'; // white square
    if (ratio < 0.25) return '\ud83d\udfe8'; // yellow square
    if (ratio < 0.5) return '\ud83d\udfe7'; // orange square
    if (ratio < 0.75) return '\ud83d\udfe5'; // red square
    return '\ud83d\udfe6'; // blue square (hottest)
  };

  // Build header row with hours (show every 3rd hour)
  let header = '`      `';
  for (let h = 0; h < 24; h += 3) {
    header += ` \`${HOUR_LABELS[h].padStart(3)}\``;
  }

  let grid = header + '\n';

  for (let d = 0; d < 7; d++) {
    let row = `\`${DAYS[d].padEnd(5)}\` `;
    for (let h = 0; h < 24; h += 3) {
      // Average the 3-hour block
      const avg = (heatmap[d][h] + (heatmap[d][h + 1] ?? 0) + (heatmap[d][h + 2] ?? 0)) / 3;
      row += getEmoji(avg);
    }
    grid += row + '\n';
  }

  grid += '\n\u2b1c None  \ud83d\udfe8 Low  \ud83d\udfe7 Medium  \ud83d\udfe5 High  \ud83d\udfe6 Peak';
  return grid;
}

/**
 * Build Block Kit blocks array for the Slack report.
 */
function buildBlocks(report: AnalyticsReport): object[] {
  const blocks: object[] = [];

  // Header
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: '\ud83d\udcca Slack Channel Analytics Report',
      emoji: true,
    },
  });

  // Summary section
  const summaryDate = report.scanDate.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });

  blocks.push({
    type: 'section',
    text: {
      type: 'mrkdwn',
      text: `*Report Date:* ${summaryDate}\n*Period:* Last ${report.periodDays} days`,
    },
  });

  blocks.push({ type: 'divider' });

  // Key metrics
  blocks.push({
    type: 'section',
    fields: [
      {
        type: 'mrkdwn',
        text: `*\ud83d\udce2 Total Channels*\n${report.totalChannels}`,
      },
      {
        type: 'mrkdwn',
        text: `*\ud83d\udcac Total Messages*\n${report.totalMessages.toLocaleString()}`,
      },
      {
        type: 'mrkdwn',
        text: `*\ud83d\udc65 Active Contributors*\n${report.totalContributors}`,
      },
      {
        type: 'mrkdwn',
        text: `*\ud83d\udeab Dead Channels*\n${report.deadChannels.length}`,
      },
    ],
  });

  blocks.push({ type: 'divider' });

  // Top 10 Most Active Channels
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: '\ud83c\udfc6 Top 10 Most Active Channels',
      emoji: true,
    },
  });

  if (report.topChannels.length > 0) {
    const maxMsgs = report.topChannels[0].messageCount;
    let channelList = '';
    for (let i = 0; i < report.topChannels.length; i++) {
      const ch = report.topChannels[i];
      const barLength = Math.max(1, Math.round((ch.messageCount / maxMsgs) * 20));
      const bar = '\u2588'.repeat(barLength);
      const medal = i === 0 ? '\ud83e\udd47' : i === 1 ? '\ud83e\udd48' : i === 2 ? '\ud83e\udd49' : `${i + 1}.`;
      channelList += `${medal} *#${ch.name}* — ${ch.messageCount.toLocaleString()} msgs\n\`${bar}\`\n`;
    }
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: channelList.trim() },
    });
  } else {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '_No active channels found._' },
    });
  }

  blocks.push({ type: 'divider' });

  // Top Contributors
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: '\u2b50 Top Contributors',
      emoji: true,
    },
  });

  if (report.topContributors.length > 0) {
    let contribList = '';
    for (let i = 0; i < Math.min(10, report.topContributors.length); i++) {
      const c = report.topContributors[i];
      const medal = i === 0 ? '\ud83e\udd47' : i === 1 ? '\ud83e\udd48' : i === 2 ? '\ud83e\udd49' : `${i + 1}.`;
      const displayName = report.userNames[c.userId];
      const nameLabel = displayName ? `*${displayName}* (<@${c.userId}>)` : `<@${c.userId}>`;
      contribList += `${medal} ${nameLabel} — ${c.messageCount.toLocaleString()} msgs (most active in #${c.channelName})\n`;
    }
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: contribList.trim() },
    });
  } else {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '_No contributors found._' },
    });
  }

  blocks.push({ type: 'divider' });

  // Activity Heatmap
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: '\ud83d\uddfa Activity Heatmap',
      emoji: true,
    },
  });

  blocks.push({
    type: 'section',
    text: {
      type: 'mrkdwn',
      text: buildEmojiHeatmap(report.heatmapData),
    },
  });

  blocks.push({ type: 'divider' });

  // Dead Channels
  blocks.push({
    type: 'header',
    text: {
      type: 'plain_text',
      text: '\ud83d\udc80 Dead Channels (0 messages in last ' + report.periodDays + ' days)',
      emoji: true,
    },
  });

  if (report.deadChannels.length > 0) {
    const deadList = report.deadChannels
      .slice(0, 20) // Show max 20
      .map((ch) => {
        const tag = ch.isArchived ? ' _(archived)_' : '';
        return `\u2022 #${ch.name}${tag}`;
      })
      .join('\n');

    let deadText = deadList;
    if (report.deadChannels.length > 20) {
      deadText += `\n_...and ${report.deadChannels.length - 20} more_`;
    }

    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: deadText },
    });
  } else {
    blocks.push({
      type: 'section',
      text: { type: 'mrkdwn', text: '_No dead channels! Every channel is active._ \ud83c\udf89' },
    });
  }

  // Footer
  blocks.push({ type: 'divider' });
  blocks.push({
    type: 'context',
    elements: [
      {
        type: 'mrkdwn',
        text: `\ud83e\udd16 Generated by Slack Channel Analytics Bot | ${summaryDate}`,
      },
    ],
  });

  return blocks;
}

/**
 * Post the analytics report to a Slack channel as a Block Kit message.
 * Slack has a 50-block limit per message, so we split if needed.
 */
export async function postSlackReport(
  botToken: string,
  channelId: string,
  report: AnalyticsReport
): Promise<void> {
  const client = createSlackClient(botToken);
  const chatApi = new ChatApi(client);
  const allBlocks = buildBlocks(report);

  // Slack allows max 50 blocks per message
  const MAX_BLOCKS = 50;
  const chunks: object[][] = [];

  for (let i = 0; i < allBlocks.length; i += MAX_BLOCKS) {
    chunks.push(allBlocks.slice(i, i + MAX_BLOCKS));
  }

  console.log(`\nPosting Slack report (${allBlocks.length} blocks in ${chunks.length} message(s))...`);

  for (let i = 0; i < chunks.length; i++) {
    const blocksJson = JSON.stringify(chunks[i]);

    try {
      const response = await chatApi.chatPostMessage(
        botToken,    // token is required (non-optional) for chatPostMessage
        channelId,
        undefined,   // asUser
        undefined,   // attachments
        blocksJson,  // blocks
        undefined,   // iconEmoji
        undefined,   // iconUrl
        undefined,   // linkNames
        undefined,   // mrkdwn
        undefined,   // parse
        undefined,   // replyBroadcast
        i === 0
          ? '\ud83d\udcca Slack Channel Analytics Report'
          : '\ud83d\udcca Report (continued)',  // text (fallback)
        undefined,   // threadTs
        undefined,   // unfurlLinks
        undefined,   // unfurlMedia
        undefined    // username
      );

      if (response.result) {
        console.log(`  Message ${i + 1}/${chunks.length} posted successfully (ts: ${response.result.ts})`);
      }
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 429) {
        const headers = error.headers as Record<string, string> | undefined;
        const retryAfter = headers?.['retry-after'] || headers?.['Retry-After'];
        const waitMs = retryAfter ? parseInt(retryAfter, 10) * 1000 : 5000;
        console.log(`  Rate limited. Waiting ${waitMs}ms...`);
        await new Promise((r) => setTimeout(r, waitMs));
        i--; // Retry this chunk
        continue;
      }

      if (error instanceof ChatPostMessageErrorSchemaError) {
        console.error('  chat.postMessage error:', error.result);
      }
      throw error;
    }
  }

  console.log('Slack report posted successfully!');
}
