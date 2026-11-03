import { supabase } from "@/lib/supabase";

/** display_id 固定前缀 */
const DISPLAY_ID_PREFIX = "#FM";

/** 从 "#FM001" 这类字符串中解析数字部分；解析失败返回 null */
function parseDisplayIdNumber(displayId: string): number | null {
  const match = /^#FM(\d+)$/i.exec(displayId.trim());
  if (!match) return null;
  const value = Number.parseInt(match[1]!, 10);
  return Number.isFinite(value) ? value : null;
}

/**
 * 查询失败时用时间戳末三位生成临时 ID，避免阻塞注册。
 * 例如 Date.now() 末三位 → #FM847
 */
function generateFallbackDisplayId(): string {
  const suffix = String(Date.now() % 1000).padStart(3, "0");
  return `${DISPLAY_ID_PREFIX}${suffix}`;
}

/**
 * 生成下一个对外展示 ID。
 * 格式固定为 #FM + 3 位数字，例如 #FM001、#FM123。
 * 通过扫描 profiles.display_id 取最大序号后 +1。
 */
export async function generateDisplayId(): Promise<string> {
  try {
    const { data, error } = await supabase.from("profiles").select("display_id");

    if (error) {
      console.error("[display-id] 查询 display_id 失败:", error.message);
      return generateFallbackDisplayId();
    }

    let maxNumber = 0;

    for (const row of data ?? []) {
      const raw = row.display_id;
      if (typeof raw !== "string") continue;
      const num = parseDisplayIdNumber(raw);
      if (num !== null && num > maxNumber) {
        maxNumber = num;
      }
    }

    // 无有效记录时从 1 开始 → #FM001
    const next = maxNumber + 1;
    return `${DISPLAY_ID_PREFIX}${String(next).padStart(3, "0")}`;
  } catch (err) {
    console.error("[display-id] 生成 display_id 异常:", err);
    return generateFallbackDisplayId();
  }
}
