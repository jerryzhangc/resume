/**
 * 简历改写前后差异计算
 *
 * 对比基础模版（改写前）与改写后简历的可改写字段，生成 RewriteDiff 列表，
 * 供预览页展示「改写前 → 改写后」对照。仅对比改写层字段，锁定层不参与。
 */
import type { ResumeData, RewriteDiff } from '@/types/resumeMatcher'

/** 若两值不同则记入 diff */
function pushIfChanged(list: RewriteDiff[], field: string, before: string, after: string): void {
  if (before !== after) {
    list.push({ field, before, after })
  }
}

/**
 * 计算改写前后的差异列表
 * @param original 基础模版（改写前）
 * @param rewritten 改写后简历
 * @returns 发生变化的改写层字段对照
 */
export function calcRewriteDiff(original: ResumeData, rewritten: ResumeData): RewriteDiff[] {
  const diff: RewriteDiff[] = []

  // 自我评价
  pushIfChanged(diff, 'summary', original.summary, rewritten.summary)

  // 工作经历职责描述
  original.workExperiences.forEach((work, i) => {
    work.bullets.forEach((bullet, j) => {
      const after = rewritten.workExperiences?.[i]?.bullets?.[j]?.text ?? bullet.text
      pushIfChanged(diff, `${work.company} · ${bullet.tag}`, bullet.text, after)
    })
  })

  // 项目经历
  original.projectExperiences.forEach((proj, i) => {
    const rp = rewritten.projectExperiences?.[i]
    pushIfChanged(diff, `${proj.name} · 背景`, proj.background, rp?.background ?? proj.background)
    proj.contents.forEach((content, j) => {
      const after = rp?.contents?.[j]?.text ?? content.text
      pushIfChanged(diff, `${proj.name} · ${content.tag}`, content.text, after)
    })
    pushIfChanged(diff, `${proj.name} · 成果`, proj.result, rp?.result ?? proj.result)
  })

  // 个人技能
  original.skills.forEach((skill, i) => {
    const after = rewritten.skills?.[i]?.text ?? skill.text
    pushIfChanged(diff, `技能 · ${skill.tag}`, skill.text, after)
  })

  return diff
}
