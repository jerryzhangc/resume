/**
 * 文本词级差异计算（用于改写前后对比高亮）
 *
 * 将「改写前 → 改写后」两段文本切分为词元后，基于最长公共子序列（LCS）
 * 求出最小编辑路径，标出哪些词元被删除（仅存在于改写前）、新增（仅存在于改写后）、
 * 保留（两侧相同）。供预览页对比弹窗按段渲染红/绿高亮。
 *
 * 分词规则：中文逐字切分，连续的英文字母/数字/常见符号合并为一个词元，
 * 空白与标点单独成元，兼顾中英文混排简历文本。
 */

/** 词元差异类型：keep=未变；del=改写前删除；ins=改写后新增 */
export type DiffOp = 'keep' | 'del' | 'ins'

/** 单个词元差异片段 */
export interface DiffSegment {
  /** 差异类型 */
  op: DiffOp
  /** 片段文本 */
  text: string
}

/**
 * 将文本切分为词元
 *
 * 中文字符逐字成元（中文以字为最小语义单位，逐字比对更精准）；
 * 连续的英文字母、数字、点号/加号/斜杠等合并为一个词元（如 Axure、GMV、C++11、18亿）；
 * 其余字符（空格、标点）各自单独成元。
 * @param text 原始文本
 * @returns 词元数组
 */
function tokenize(text: string): string[] {
  const tokens: string[] = []
  // 连续的「字母 / 数字 / . + # / -」视为一个英文词或数值词
  const wordPattern = /[A-Za-z0-9.+#/_-]/
  let buffer = ''

  const flush = (): void => {
    if (buffer) {
      tokens.push(buffer)
      buffer = ''
    }
  }

  for (const ch of text) {
    if (wordPattern.test(ch)) {
      buffer += ch
    } else {
      flush()
      tokens.push(ch)
    }
  }
  flush()
  return tokens
}

/**
 * 计算两个词元序列的最长公共子序列长度表（动态规划）
 * @param a 词元序列 A
 * @param b 词元序列 B
 * @returns (a.length+1) × (b.length+1) 的 LCS 长度表
 */
function buildLcsTable(a: string[], b: string[]): number[][] {
  const m = a.length
  const n = b.length
  // dp[i][j] = a[i..] 与 b[j..] 的最长公共子序列长度
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0))

  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }
  return dp
}

/** 合并相邻同类型片段，减少 DOM 节点数 */
function mergeSegments(segments: DiffSegment[]): DiffSegment[] {
  const merged: DiffSegment[] = []
  for (const seg of segments) {
    const last = merged[merged.length - 1]
    if (last && last.op === seg.op) {
      last.text += seg.text
    } else {
      merged.push({ ...seg })
    }
  }
  return merged
}

/**
 * 计算改写前后的词级差异
 *
 * 基于 LCS 回溯出最小编辑序列：公共词元标记 keep，仅在 before 的标记 del，
 * 仅在 after 的标记 ins。相邻同类片段会被合并。
 * @param before 改写前文本
 * @param after 改写后文本
 * @returns 差异片段序列（按原文顺序）
 */
export function diffText(before: string, after: string): DiffSegment[] {
  const a = tokenize(before)
  const b = tokenize(after)

  // 超长文本降级：LCS 为 O(m*n) 时空复杂度，词元数过大时直接整段标记删除+新增，
  // 避免极端输入下的内存与耗时（简历单段通常 <300 字，几乎不会触发）
  if (a.length > 800 || b.length > 800) {
    const result: DiffSegment[] = []
    if (before) result.push({ op: 'del', text: before })
    if (after) result.push({ op: 'ins', text: after })
    return result
  }

  const dp = buildLcsTable(a, b)

  const segments: DiffSegment[] = []
  let i = 0
  let j = 0
  // 沿 LCS 表回溯：相等则 keep，否则按 dp 取删除或新增方向
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      segments.push({ op: 'keep', text: a[i] })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      segments.push({ op: 'del', text: a[i] })
      i++
    } else {
      segments.push({ op: 'ins', text: b[j] })
      j++
    }
  }
  // 处理尾部残余
  while (i < a.length) {
    segments.push({ op: 'del', text: a[i] })
    i++
  }
  while (j < b.length) {
    segments.push({ op: 'ins', text: b[j] })
    j++
  }

  return mergeSegments(segments)
}
