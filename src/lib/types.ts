export interface HistoryEntry {
  videoId: string;
  title: string;
  channel: string;
  channelUrl?: string;
  time: Date;
  /** 読み込んだファイル名（ファイル別集計用） */
  source?: string;
}

export interface VideoMeta {
  durationSec: number;
  categoryId: string;
  categoryTitle: string;
  channelTitle: string;
  /** 削除・非公開などで API が返さなかった動画（再取得を避けるための印） */
  unavailable?: boolean;
}

export type MetaMap = Record<string, VideoMeta>;

export interface WatchedItem extends HistoryEntry {
  /** 推定視聴秒数。メタ情報がなければ null */
  watchSec: number | null;
  category: string;
}
