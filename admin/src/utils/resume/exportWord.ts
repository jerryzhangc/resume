/**
 * 简历 Word 导出
 *
 * 用 docx 库按张晨简历模版版式生成 .docx：微软雅黑字体，
 * 姓名 18pt、板块标题 13pt、公司岗位行 10.5pt、正文 10pt，六大板块顺序。
 */
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  AlignmentType,
  BorderStyle,
  HeadingLevel
} from 'docx'
import { saveAs } from 'file-saver'
import type { ResumeData } from '@/types/resumeMatcher'

const FONT = '微软雅黑'
// docx 字号单位为半磅：磅值 × 2
const SIZE_NAME = 36 // 18pt 姓名
const SIZE_SECTION = 26 // 13pt 板块标题
const SIZE_COMPANY = 21 // 10.5pt 公司岗位行
const SIZE_BODY = 20 // 10pt 正文

/** 板块标题段落（底部蓝色边框） */
function sectionTitle(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_2,
    spacing: { before: 240, after: 120 },
    border: {
      bottom: { color: '4472C4', style: BorderStyle.SINGLE, size: 12, space: 2 }
    },
    children: [new TextRun({ text, font: FONT, size: SIZE_SECTION, bold: true, color: '4472C4' })]
  })
}

/** 公司/岗位行：时间 + 公司 + 岗位，加粗 */
function companyLine(period: string, company: string, title: string): Paragraph {
  return new Paragraph({
    spacing: { before: 120, after: 60 },
    children: [
      new TextRun({ text: `${period}    `, font: FONT, size: SIZE_COMPANY, bold: true }),
      new TextRun({ text: `${company}    `, font: FONT, size: SIZE_COMPANY, bold: true }),
      new TextRun({ text: title, font: FONT, size: SIZE_COMPANY, bold: true })
    ]
  })
}

/** 要点段落：「标签：正文」 */
function bulletLine(tag: string, text: string): Paragraph {
  return new Paragraph({
    spacing: { after: 40 },
    children: [
      new TextRun({ text: `${tag}：`, font: FONT, size: SIZE_BODY, bold: true }),
      new TextRun({ text, font: FONT, size: SIZE_BODY })
    ]
  })
}

/** 普通正文段落 */
function bodyLine(text: string, bold = false): Paragraph {
  return new Paragraph({
    spacing: { after: 40 },
    children: [new TextRun({ text, font: FONT, size: SIZE_BODY, bold })]
  })
}

/** 组装简历所有段落 */
function buildParagraphs(resume: ResumeData): Paragraph[] {
  const children: Paragraph[] = []

  // 头部：姓名 + 联系方式（居中）
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 60 },
      children: [
        new TextRun({ text: resume.baseInfo.name, font: FONT, size: SIZE_NAME, bold: true })
      ]
    })
  )
  children.push(
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { after: 120 },
      children: [
        new TextRun({
          text: `${resume.baseInfo.phone} | ${resume.baseInfo.email}`,
          font: FONT,
          size: SIZE_BODY
        })
      ]
    })
  )

  // 自我评价
  children.push(sectionTitle('自我评价'))
  children.push(bodyLine(resume.summary))

  // 工作经历
  children.push(sectionTitle('工作经历'))
  resume.workExperiences.forEach((work) => {
    children.push(companyLine(work.period, work.company, work.title))
    work.projects?.forEach((proj) => children.push(bodyLine(proj)))
    work.bullets.forEach((b) => children.push(bulletLine(b.tag, b.text)))
  })

  // 项目经历
  children.push(sectionTitle('项目经历'))
  resume.projectExperiences.forEach((proj) => {
    children.push(bodyLine(proj.name, true))
    children.push(bulletLine('项目背景', proj.background))
    proj.contents.forEach((c) => children.push(bulletLine(c.tag, c.text)))
    children.push(bulletLine('项目成果', proj.result))
  })

  // 教育背景
  children.push(sectionTitle('教育背景'))
  const edu = resume.education
  children.push(bodyLine(`${edu.period}    ${edu.school}    ${edu.major} | ${edu.degree}`, true))

  // 个人技能
  children.push(sectionTitle('个人技能'))
  resume.skills.forEach((s) => children.push(bulletLine(s.tag, s.text)))

  return children
}

/**
 * 导出简历为 Word 文档并触发下载
 * @param resume 简历数据
 * @param fileName 文件名（不含扩展名）
 */
export async function exportResumeWord(resume: ResumeData, fileName: string): Promise<void> {
  const doc = new Document({
    sections: [
      {
        properties: {},
        children: buildParagraphs(resume)
      }
    ]
  })

  const blob = await Packer.toBlob(doc)
  saveAs(blob, `${fileName}.docx`)
}
