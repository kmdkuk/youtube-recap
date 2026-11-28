export interface HistoryEntry {
  videoId: string;
  title: string;
  channel: string;
  channelUrl?: string;
  time: Date;
}

export interface VideoMeta {
  durationSec: number;
  categoryId: string;
  categoryTitle: string;
  channelTitle: string;
}

export type MetaMap = Record<string, VideoMeta>;

export interface WatchedItem extends HistoryEntry {
  /** 推定視聴秒数。メタ情報がなければ null */
  watchSec: number | null;
  category: string;
}
