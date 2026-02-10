/** Analytics data types for Slack Channel Analytics */

export interface ChannelInfo {
  id: string;
  name: string;
  numMembers: number;
  isArchived: boolean;
  isMember: boolean;
  purpose: string;
  topic: string;
}

export interface MessageInfo {
  ts: string;
  user: string;
  text: string;
  date: Date;
  dayOfWeek: number; // 0=Sunday, 6=Saturday
  hour: number;      // 0-23
}

export interface ChannelAnalytics {
  channel: ChannelInfo;
  totalMessages: number;
  uniqueContributors: Set<string>;
  contributorCounts: Map<string, number>;
  messagesByDay: Map<string, number>;    // 'YYYY-MM-DD' -> count
  messagesByHour: Map<number, number>;   // hour -> count
  messagesByDayOfWeek: Map<number, number>; // dayOfWeek -> count
}

export interface TopContributor {
  userId: string;
  messageCount: number;
  channelName: string;
}

export interface AnalyticsReport {
  totalChannels: number;
  totalMessages: number;
  totalContributors: number;
  activeChannels: ChannelAnalytics[];
  deadChannels: ChannelInfo[];
  inaccessibleChannels: ChannelInfo[];
  topChannels: { name: string; messageCount: number }[];
  topContributors: TopContributor[];
  heatmapData: number[][]; // [dayOfWeek][hour] = count
  userNames: Record<string, string>; // userId -> display name
  scanDate: Date;
  periodDays: number;
}
