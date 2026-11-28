import { mkdirSync, existsSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { categoryName } from "../src/lib/categories";
import type { MetaMap } from "../src/lib/types";

export interface MetaRow {
  id: string;
  durationSec: number;
  categoryId: string;
  channelTitle: string;
  /** 削除・非公開などで API が返さなかった動画 */
  unavailable?: boolean;
}

const CHUNK = 500; // SQLite の変数上限に収める

/**
 * 動画メタ情報の SQLite ストア。動画 ID を主キーにして、変更した行だけを書く。
 * rev は書き込みバッチごとに増える番号で、クライアントが差分（rev より新しい行）だけ取得するために使う。
 * カテゴリ名は保存せず、ID から categoryName で復元する。
 */
export class MetaStore {
  private db: DatabaseSync;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS videos (
        id TEXT PRIMARY KEY,
        duration INTEGER NOT NULL,
        category_id TEXT NOT NULL,
        channel TEXT NOT NULL,
        unavailable INTEGER NOT NULL DEFAULT 0,
        rev INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS videos_rev ON videos (rev);
    `);
  }

  count(): number {
    return Number(this.db.prepare("SELECT COUNT(*) AS n FROM videos").get()?.n ?? 0);
  }

  maxRev(): number {
    return Number(this.db.prepare("SELECT COALESCE(MAX(rev), 0) AS r FROM videos").get()?.r ?? 0);
  }

  /** ids のうち未保存のもの（取得不可として保存済みのものは含まない） */
  missing(ids: string[]): string[] {
    const known = new Set<string>();
    for (let i = 0; i < ids.length; i += CHUNK) {
      const part = ids.slice(i, i + CHUNK);
      const rows = this.db.prepare(`SELECT id FROM videos WHERE id IN (${part.map(() => "?").join(",")})`).all(...part);
      for (const r of rows) known.add(String(r.id));
    }
    return ids.filter((id) => !known.has(id));
  }

  /** 1 トランザクションで保存し、このバッチの rev を返す */
  upsert(rows: MetaRow[]): number {
    const rev = this.maxRev() + 1;
    const stmt = this.db.prepare(
      `INSERT INTO videos (id, duration, category_id, channel, unavailable, rev) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET duration = excluded.duration, category_id = excluded.category_id,
         channel = excluded.channel, unavailable = excluded.unavailable, rev = excluded.rev`,
    );
    this.db.exec("BEGIN");
    try {
      for (const r of rows) stmt.run(r.id, r.durationSec, r.categoryId, r.channelTitle, r.unavailable ? 1 : 0, rev);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    return rev;
  }

  /** rev より新しい行を、ブラウザが使う MetaMap の形で返す */
  since(rev: number): { rev: number; rows: MetaMap } {
    const rows: MetaMap = {};
    for (const r of this.db.prepare("SELECT * FROM videos WHERE rev > ?").all(rev)) {
      const unavailable = Number(r.unavailable) === 1;
      const categoryId = String(r.category_id);
      rows[String(r.id)] = {
        durationSec: Number(r.duration),
        categoryId,
        categoryTitle: unavailable ? "" : categoryName(categoryId, ""),
        channelTitle: String(r.channel),
        ...(unavailable ? { unavailable: true } : {}),
      };
    }
    return { rev: this.maxRev(), rows };
  }

  /** 旧形式の meta.json から取り込む（空のときだけ。JSON 自体は読むだけで変更しない） */
  importJson(path: string): number {
    if (this.count() > 0 || !existsSync(path)) return 0;
    const old = JSON.parse(readFileSync(path, "utf8")) as MetaMap;
    const rows = Object.entries(old).map(([id, m]) => ({
      id,
      durationSec: m.durationSec,
      categoryId: m.categoryId,
      channelTitle: m.channelTitle,
      unavailable: m.unavailable,
    }));
    if (rows.length) this.upsert(rows);
    this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)"); // 取り込み直後の WAL を本体に反映
    return rows.length;
  }

  close(): void {
    this.db.close();
  }
}
