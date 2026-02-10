/**
 * Core analytics engine: fetches channels and message history from Slack,
 * handles pagination and rate limits, and aggregates analytics data.
 */

import {
  ApiError,
  Client,
  ConversationsApi,
  ConversationsListErrorSchemaError,
  ConversationsHistoryErrorSchemaError,
  UsersApi,
  Environment,
  LogLevel,
  OAuthToken,
} from 'slack-apimatic-sdk-sdk';
import {
  ChannelInfo,
  ChannelAnalytics,
  AnalyticsReport,
  TopContributor,
} from './types';

const RATE_LIMIT_STATUS = 429;
const DEFAULT_RETRY_AFTER_MS = 5000;

/**
 * Sleep for a given number of milliseconds.
 */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Create the Slack SDK client using a bot token.
 * We pre-populate the OAuthToken with the bot token so the SDK
 * skips the OAuth authorization code flow.
 */
export function createSlackClient(botToken: string): Client {
  const presetToken: OAuthToken = {
    accessToken: botToken,
    tokenType: 'Bearer',
    expiry: BigInt(Math.floor(Date.now() / 1000) + 365 * 24 * 60 * 60), // 1 year from now
  };

  return new Client({
    authorizationCodeAuthCredentials: {
      oAuthClientId: 'placeholder',
      oAuthClientSecret: 'placeholder',
      oAuthRedirectUri: 'http://localhost',
      oAuthScopes: [],
      oAuthToken: presetToken,
    },
    timeout: 30000,
    environment: Environment.Production,
    logging: {
      logLevel: LogLevel.Warn,
      logRequest: { logBody: false },
      logResponse: { logHeaders: false },
    },
  });
}

/**
 * Fetch all channels using cursor-based pagination.
 * Handles rate limiting by respecting Retry-After headers.
 */
export async function fetchAllChannels(
  conversationsApi: ConversationsApi,
  token: string
): Promise<ChannelInfo[]> {
  const allChannels: ChannelInfo[] = [];
  let cursor: string | undefined = undefined;

  console.log('Fetching channels...');

  do {
    try {
      const response = await conversationsApi.conversationsList(
        undefined,                      // token (auth handled by Bearer header)
        false,                          // excludeArchived
        'public_channel,private_channel', // types
        200,                            // limit
        cursor                          // cursor
      );

      if (response.result) {
        const result = response.result as any;

        if (Array.isArray(result.channels)) {
          for (const ch of result.channels) {
            allChannels.push({
              id: ch.id ?? '',
              name: ch.name ?? ch.id ?? 'unknown',
              numMembers: ch.numMembers ?? ch.num_members ?? 0,
              isArchived: ch.isArchived ?? ch.is_archived ?? false,
              isMember: ch.isMember ?? ch.is_member ?? false,
              purpose:
                typeof ch.purpose === 'object'
                  ? ch.purpose?.value ?? ''
                  : ch.purpose ?? '',
              topic:
                typeof ch.topic === 'object'
                  ? ch.topic?.value ?? ''
                  : ch.topic ?? '',
            });
          }
        }

        // Extract next cursor
        if (result.responseMetadata) {
          const nc = result.responseMetadata.nextCursor ?? result.responseMetadata.next_cursor;
          cursor = nc && nc.length > 0 ? nc : undefined;
        } else if (result.response_metadata) {
          const nc = result.response_metadata.next_cursor;
          cursor = nc && nc.length > 0 ? nc : undefined;
        } else {
          cursor = undefined;
        }
      } else {
        cursor = undefined;
      }

      console.log(`  Fetched ${allChannels.length} channels so far...`);
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === RATE_LIMIT_STATUS) {
        const retryAfter = parseRetryAfter(error);
        console.log(`  Rate limited. Waiting ${retryAfter}ms...`);
        await sleep(retryAfter);
        continue; // Retry same page
      }

      if (error instanceof ConversationsListErrorSchemaError) {
        console.error('  conversations.list error:', error.result);
      }
      throw error;
    }
  } while (cursor);

  console.log(`Total channels fetched: ${allChannels.length}`);
  return allChannels;
}

/**
 * Fetch message history for a single channel over the last N days.
 * Uses cursor-based pagination and handles rate limits.
 */
export async function fetchChannelHistory(
  conversationsApi: ConversationsApi,
  token: string,
  channelId: string,
  daysBack: number
): Promise<{ ts: string; user?: string; text: string; subtype?: string }[]> {
  const messages: { ts: string; user?: string; text: string; subtype?: string }[] = [];
  const oldest = Math.floor(Date.now() / 1000) - daysBack * 24 * 60 * 60;
  let cursor: string | undefined = undefined;
  let hasMore = true;

  while (hasMore) {
    try {
      const response = await conversationsApi.conversationsHistory(
        undefined,   // token (auth handled by Bearer header)
        channelId,   // channel
        undefined,   // latest
        oldest,      // oldest
        undefined,   // inclusive
        200,         // limit
        cursor       // cursor
      );

      if (response.result) {
        const resultAny = response.result as any;

        // Check if the API returned an error (ok: false)
        if (resultAny.ok === false) {
          const errorCode = resultAny.error || 'unknown';
          if (errorCode === 'not_in_channel' || errorCode === 'channel_not_found') {
            console.log(`    [!] Bot is not a member of this channel — skipping (invite the bot to fix this)`);
          } else {
            console.log(`    [!] API error: ${errorCode} — skipping`);
          }
          return [];
        }

        const result = response.result;

        if (Array.isArray(result.messages)) {
          for (const msg of result.messages) {
            messages.push({
              ts: msg.ts,
              user: msg.user,
              text: msg.text,
              subtype: msg.subtype,
            });
          }
        }

        hasMore = result.hasMore ?? false;

        // Extract cursor from response — check both camelCase and snake_case
        if (resultAny.responseMetadata?.nextCursor) {
          cursor = resultAny.responseMetadata.nextCursor;
        } else if (resultAny.response_metadata?.next_cursor) {
          cursor = resultAny.response_metadata.next_cursor;
        } else {
          hasMore = false;
        }
      } else {
        hasMore = false;
      }
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === RATE_LIMIT_STATUS) {
        const retryAfter = parseRetryAfter(error);
        console.log(`  Rate limited on channel ${channelId}. Waiting ${retryAfter}ms...`);
        await sleep(retryAfter);
        continue; // Retry
      }

      if (error instanceof ApiError) {
        // Some channels may not be accessible (e.g., not_in_channel)
        const body = typeof error.body === 'string' ? error.body : '';
        if (body.includes('not_in_channel') || body.includes('channel_not_found')) {
          console.log(`  Skipping channel ${channelId}: not accessible`);
          return [];
        }
      }

      if (error instanceof ConversationsHistoryErrorSchemaError) {
        console.error(`  conversations.history error for ${channelId}:`, error.result);
        return [];
      }
      throw error;
    }
  }

  return messages;
}

/**
 * Fetch all workspace users and build a userId -> displayName map.
 * Uses cursor-based pagination.
 */
export async function fetchAllUsers(
  usersApi: UsersApi
): Promise<Record<string, string>> {
  const userMap: Record<string, string> = {};
  let cursor: string | undefined = undefined;

  console.log('Fetching user directory...');

  do {
    try {
      const response = await usersApi.usersList(
        undefined, // token (Bearer header)
        200,       // limit
        cursor,    // cursor
      );

      if (response.result) {
        const resultAny = response.result as any;

        if (resultAny.ok === false) {
          console.log(`  Warning: Could not fetch users (${resultAny.error}). User IDs will be shown instead of names.`);
          return userMap;
        }

        const members = resultAny.members ?? resultAny.result?.members ?? [];
        if (Array.isArray(members)) {
          for (const user of members) {
            const id = user.id;
            if (!id) continue;
            // Prefer real_name, then display name from profile, then name
            const displayName =
              user.real_name ||
              user.profile?.display_name ||
              user.profile?.real_name ||
              user.name ||
              id;
            userMap[id] = displayName;
          }
        }

        // Pagination
        const metadata = resultAny.responseMetadata ?? resultAny.response_metadata;
        const nc = metadata?.nextCursor ?? metadata?.next_cursor;
        cursor = nc && nc.length > 0 ? nc : undefined;
      } else {
        cursor = undefined;
      }
    } catch (error) {
      if (error instanceof ApiError && error.statusCode === 429) {
        const retryAfter = parseRetryAfter(error);
        console.log(`  Rate limited. Waiting ${retryAfter}ms...`);
        await sleep(retryAfter);
        continue;
      }
      console.log('  Warning: Could not fetch users. User IDs will be shown instead of names.');
      return userMap;
    }
  } while (cursor);

  console.log(`  Fetched ${Object.keys(userMap).length} users.`);
  return userMap;
}

/**
 * Parse Retry-After value from an API error.
 */
function parseRetryAfter(error: ApiError): number {
  if (error.headers) {
    const headers = error.headers as Record<string, string>;
    const retryAfter = headers['retry-after'] || headers['Retry-After'];
    if (retryAfter) {
      const seconds = parseInt(retryAfter, 10);
      if (!isNaN(seconds)) {
        return seconds * 1000;
      }
    }
  }
  return DEFAULT_RETRY_AFTER_MS;
}

/**
 * Run the full analytics scan across all channels.
 */
export async function runAnalytics(
  botToken: string,
  periodDays: number = 30
): Promise<AnalyticsReport> {
  const client = createSlackClient(botToken);
  const conversationsApi = new ConversationsApi(client);
  const usersApi = new UsersApi(client);

  // 1. Fetch all channels and users in parallel
  const [channels, userNames] = await Promise.all([
    fetchAllChannels(conversationsApi, botToken),
    fetchAllUsers(usersApi),
  ]);

  // Separate channels by accessibility
  const memberChannels = channels.filter((ch) => !ch.isArchived && ch.isMember);
  const nonMemberChannels = channels.filter((ch) => !ch.isArchived && !ch.isMember);
  const archivedChannels = channels.filter((ch) => ch.isArchived);

  if (nonMemberChannels.length > 0) {
    console.log(`\n  Note: Bot is not a member of ${nonMemberChannels.length} channel(s):`);
    for (const ch of nonMemberChannels) {
      console.log(`    - #${ch.name} (invite the bot to scan this channel)`);
    }
  }

  console.log(`\nScanning ${memberChannels.length} accessible channels for message history (last ${periodDays} days)...\n`);

  // 2. Fetch history for each channel and build analytics
  const channelAnalyticsList: ChannelAnalytics[] = [];
  const deadChannels: ChannelInfo[] = [];
  const inaccessibleChannels: ChannelInfo[] = [...nonMemberChannels, ...archivedChannels];

  const activeChannelInfos = memberChannels;

  // Heatmap: [dayOfWeek (0-6)][hour (0-23)] = message count
  const heatmap: number[][] = Array.from({ length: 7 }, () =>
    Array.from({ length: 24 }, () => 0)
  );

  let totalMessages = 0;
  const globalContributors = new Set<string>();

  for (let i = 0; i < activeChannelInfos.length; i++) {
    const ch = activeChannelInfos[i];
    console.log(`  [${i + 1}/${activeChannelInfos.length}] Scanning #${ch.name}...`);

    const rawMessages = await fetchChannelHistory(
      conversationsApi,
      botToken,
      ch.id,
      periodDays
    );

    // Filter out subtypes (join/leave/etc.) — only count real user messages
    const userMessages = rawMessages.filter(
      (m) => !m.subtype && m.user
    );

    if (userMessages.length === 0) {
      deadChannels.push(ch);
      continue;
    }

    const analytics: ChannelAnalytics = {
      channel: ch,
      totalMessages: userMessages.length,
      uniqueContributors: new Set<string>(),
      contributorCounts: new Map<string, number>(),
      messagesByDay: new Map<string, number>(),
      messagesByHour: new Map<number, number>(),
      messagesByDayOfWeek: new Map<number, number>(),
    };

    for (const msg of userMessages) {
      const ts = parseFloat(msg.ts);
      const date = new Date(ts * 1000);
      const dayKey = date.toISOString().split('T')[0];
      const hour = date.getHours();
      const dayOfWeek = date.getDay();

      // Contributors
      if (msg.user) {
        analytics.uniqueContributors.add(msg.user);
        globalContributors.add(msg.user);
        analytics.contributorCounts.set(
          msg.user,
          (analytics.contributorCounts.get(msg.user) ?? 0) + 1
        );
      }

      // Messages by day
      analytics.messagesByDay.set(
        dayKey,
        (analytics.messagesByDay.get(dayKey) ?? 0) + 1
      );

      // Messages by hour
      analytics.messagesByHour.set(
        hour,
        (analytics.messagesByHour.get(hour) ?? 0) + 1
      );

      // Messages by day of week
      analytics.messagesByDayOfWeek.set(
        dayOfWeek,
        (analytics.messagesByDayOfWeek.get(dayOfWeek) ?? 0) + 1
      );

      // Heatmap
      heatmap[dayOfWeek][hour]++;
    }

    totalMessages += userMessages.length;
    channelAnalyticsList.push(analytics);

    console.log(`    -> ${userMessages.length} messages, ${analytics.uniqueContributors.size} contributors`);

    // Brief pause between channels to be gentle on rate limits
    await sleep(300);
  }

  // 3. Build top channels list
  const topChannels = channelAnalyticsList
    .map((ca) => ({
      name: ca.channel.name,
      messageCount: ca.totalMessages,
    }))
    .sort((a, b) => b.messageCount - a.messageCount)
    .slice(0, 10);

  // 4. Build top contributors across all channels
  const globalContributorCounts = new Map<string, { count: number; topChannel: string }>();
  for (const ca of channelAnalyticsList) {
    for (const [userId, count] of ca.contributorCounts) {
      const existing = globalContributorCounts.get(userId);
      if (!existing || count > existing.count) {
        globalContributorCounts.set(userId, {
          count: (existing?.count ?? 0) + count,
          topChannel: ca.channel.name,
        });
      } else {
        globalContributorCounts.set(userId, {
          count: existing.count + count,
          topChannel: existing.topChannel,
        });
      }
    }
  }

  const topContributors: TopContributor[] = Array.from(globalContributorCounts.entries())
    .map(([userId, data]) => ({
      userId,
      messageCount: data.count,
      channelName: data.topChannel,
    }))
    .sort((a, b) => b.messageCount - a.messageCount)
    .slice(0, 10);

  return {
    totalChannels: channels.length,
    totalMessages,
    totalContributors: globalContributors.size,
    activeChannels: channelAnalyticsList,
    deadChannels,
    inaccessibleChannels,
    topChannels,
    topContributors,
    heatmapData: heatmap,
    userNames,
    scanDate: new Date(),
    periodDays,
  };
}
