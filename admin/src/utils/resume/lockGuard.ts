/**
 * 简历锁定字段校验与回滚
 *
 * 大模型改写后无法 100% 保证不碰锁定字段，此处在代码层强制兜底。
 * 锁定边界随改写模式不同：
 * - faithful（忠于基础简历）：锁定 姓名/联系方式/公司/时间/岗位/学校/项目名/各 tag；
 *   改写层字段若丢失原文数字则整体回滚（保护真实数据）
 * - deep（深度匹配，更激进）：仅锁定 个人信息（姓名/电话/邮箱）与每段工作的「公司名 + 任职时间」
 *   作为事实锚点；岗位名/项目名/职责/技能/tag/自我评价/教育全部跟随模型，且不必沿用原简历结构
 *   （可增删重组条目）。数字不再逐字段硬回退（结构放开无法一一对应），改由 detectFabricatedNumbers
 *   做全局白名单检测后软警示，由用户核实。
 */
import type { ResumeData, RewriteMode, WorkExperience } from '@/types/resumeMatcher'

/** 深拷贝（结构简单，用 JSON 即可） */
function clone(data: ResumeData): ResumeData {
  return JSON.parse(JSON.stringify(data))
}

/** 提取文本中的数字序列（含千分位、小数、百分比中的数值） */
function extractNumbers(text: string): string[] {
  const matches = text.match(/\d[\d,]*\.?\d*/g)
  return matches ? matches.slice() : []
}

/**
 * 判断改写文本是否保留了原文的全部数字
 * @param original 原文
 * @param rewritten 改写后文本
 * @returns 数字未丢失返回 true
 */
function keepsAllNumbers(original: string, rewritten: string): boolean {
  const originalNums = extractNumbers(original)
  if (originalNums.length === 0) return true
  const rewrittenNums = extractNumbers(rewritten)
  return originalNums.every((num) => rewrittenNums.includes(num))
}

/** 取改写后的安全文本：丢数字则回滚原文 */
function safeText(original: string, rewritten: unknown): string {
  if (typeof rewritten !== 'string' || rewritten.trim() === '') return original
  return keepsAllNumbers(original, rewritten) ? rewritten : original
}

/**
 * 应用锁定字段校验，返回校验后的完整简历
 * @param original 基础模版（改写前唯一基准）
 * @param rewritten 大模型改写后的简历
 * @param mode 改写模式：faithful 锁定多数硬事实并逐字段守数字；deep 仅锁个人信息+公司+时间，其余放开
 * @returns 锁定字段已强制回滚的安全简历
 */
export function applyLockGuard(
  original: ResumeData,
  rewritten: ResumeData,
  mode: RewriteMode = 'faithful'
): ResumeData {
  return mode === 'deep' ? guardDeep(original, rewritten) : guardFaithful(original, rewritten)
}

/**
 * faithful 模式守卫：锁定公司/时间/岗位/学校/项目名/各 tag/数字，仅描述层可改且数字不可丢。
 * 结构严格沿用原简历（条目数量不变）。
 */
function guardFaithful(original: ResumeData, rewritten: ResumeData): ResumeData {
  const result = clone(original)

  // 基本信息：锁定（姓名/电话/邮箱属个人信息）；自我评价：可改写，但数字不可丢
  result.summary = safeText(original.summary, rewritten?.summary)

  // 工作经历：company/period/title/tag 全锁定；bullets.text 可改写（数字不可丢）
  result.workExperiences = original.workExperiences.map((work, i) => {
    const rw = rewritten?.workExperiences?.[i]
    return {
      period: work.period,
      company: work.company,
      title: work.title,
      projects: work.projects,
      bullets: work.bullets.map((bullet, j) => ({
        tag: bullet.tag,
        text: safeText(bullet.text, rw?.bullets?.[j]?.text)
      }))
    }
  })

  // 项目经历：name/tag 锁定；background/contents.text/result 可改写
  result.projectExperiences = original.projectExperiences.map((proj, i) => {
    const rp = rewritten?.projectExperiences?.[i]
    return {
      name: proj.name,
      background: safeText(proj.background, rp?.background),
      contents: proj.contents.map((content, j) => ({
        tag: content.tag,
        text: safeText(content.text, rp?.contents?.[j]?.text)
      })),
      result: safeText(proj.result, rp?.result)
    }
  })

  // 教育背景：全部锁定（学历不可伪造）
  result.education = { ...original.education }

  // 个人技能：tag 锁定；text 可改写
  result.skills = original.skills.map((skill, i) => ({
    tag: skill.tag,
    text: safeText(skill.text, rewritten?.skills?.[i]?.text)
  }))

  return result
}

/** deep 模式取文本：模型返回非空字符串则用，否则回退原值 */
function pickText(rewritten: unknown, fallback: string): string {
  return typeof rewritten === 'string' && rewritten.trim() !== '' ? rewritten : fallback
}

/** deep 模式取字符串数组：模型返回数组则过滤空项，否则回退原数组 */
function pickStrArray(rewritten: unknown, fallback: string[]): string[] {
  if (!Array.isArray(rewritten)) return fallback
  const arr = rewritten.filter((s): s is string => typeof s === 'string' && s.trim() !== '')
  return arr.length ? arr : fallback
}

/** deep 模式规范化 bullet 列表：过滤空项；结果为空则回退原列表（保证段落不空） */
function pickBullets(
  rewritten: unknown,
  fallback: { tag: string; text: string }[]
): { tag: string; text: string }[] {
  if (!Array.isArray(rewritten)) return fallback
  const bullets = rewritten
    .map((item) => {
      const obj = (item ?? {}) as Record<string, unknown>
      const tag = typeof obj.tag === 'string' ? obj.tag.trim() : ''
      const text = typeof obj.text === 'string' ? obj.text.trim() : ''
      return { tag, text }
    })
    .filter((b) => b.tag || b.text)
  return bullets.length ? bullets : fallback
}

/**
 * deep 模式守卫：仅锁定个人信息与每段工作的「公司名 + 任职时间」作为事实锚点，
 * 其余字段（岗位名/职责/项目/技能/tag/自我评价/教育）全部跟随模型，结构可增删重组。
 * 数字不在此处逐字段回退，由 detectFabricatedNumbers 全局检测后软警示。
 */
function guardDeep(original: ResumeData, rewritten: ResumeData): ResumeData {
  const result = clone(original)

  // 个人信息：锁定（clone 已带原值，不取模型）
  // 自我评价：完全跟随模型
  result.summary = pickText(rewritten?.summary, original.summary)

  // 工作经历：以原始段为锚点（保证段数、公司、时间真实），段内其余全放开
  result.workExperiences = original.workExperiences.map((work, i) => {
    const rw = rewritten?.workExperiences?.[i] as Partial<WorkExperience> | undefined
    return {
      period: work.period, // 锚点：锁定
      company: work.company, // 锚点：锁定
      title: pickText(rw?.title, work.title),
      projects: pickStrArray(rw?.projects, work.projects ?? []),
      bullets: pickBullets(rw?.bullets, work.bullets)
    }
  })

  // 项目经历：完全跟随模型（数量可变）；模型未返回则回退原项目
  const rwProjects = rewritten?.projectExperiences
  result.projectExperiences =
    Array.isArray(rwProjects) && rwProjects.length
      ? rwProjects.map((rp, i) => {
          const orig = original.projectExperiences[i]
          return {
            name: pickText(rp?.name, orig?.name ?? ''),
            background: pickText(rp?.background, orig?.background ?? ''),
            contents: pickBullets(rp?.contents, orig?.contents ?? []),
            result: pickText(rp?.result, orig?.result ?? '')
          }
        })
      : clone(original).projectExperiences

  // 教育背景：deep 模式跟随模型（用户已确认放开），各字段空则回退原值
  const rwEdu = rewritten?.education
  result.education = {
    period: pickText(rwEdu?.period, original.education.period),
    school: pickText(rwEdu?.school, original.education.school),
    major: pickText(rwEdu?.major, original.education.major),
    degree: pickText(rwEdu?.degree, original.education.degree)
  }

  // 个人技能：完全跟随模型（数量可变）
  result.skills = pickBullets(rewritten?.skills, original.skills)

  return result
}

/** 提取文本中的全部数字序列（用于数字白名单比对） */
function collectNumbers(data: ResumeData): string[] {
  // 直接对序列化结果提取数字：字段值之外不会引入额外数字，简单且覆盖全字段
  return extractNumbers(JSON.stringify(data))
}

/**
 * 检测改写后简历中疑似新增（编造）的数字
 *
 * deep 模式结构放开后无法逐字段守数字，改为全局白名单比对：
 * 以原简历出现的所有数字为白名单，改写后出现但不在白名单中的数字即疑似新增，
 * 返回去重列表供调用方软警示，由用户核实，不静默修改内容。
 * @param original 改写前基准简历
 * @param guarded 守卫后的改写简历
 * @returns 疑似新增数字的去重列表（为空表示未发现编造）
 */
export function detectFabricatedNumbers(original: ResumeData, guarded: ResumeData): string[] {
  const whitelist = new Set(collectNumbers(original))
  const used = collectNumbers(guarded)
  const fabricated = used.filter((num) => !whitelist.has(num))
  return Array.from(new Set(fabricated))
}
