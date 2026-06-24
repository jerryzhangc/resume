<!-- 简历匹配工具 - 导出页：预览最终排版，导出 Word（docx）或 PDF（浏览器打印） -->
<template>
  <div class="resume-export">
    <!-- 空状态 -->
    <ElEmpty v-if="!resume" description="尚无可导出的简历，请先完成智能改写" class="empty-block">
      <ElButton type="primary" @click="goMatch">前往改写</ElButton>
    </ElEmpty>

    <template v-else>
      <!-- 操作栏（打印时隐藏） -->
      <ElCard shadow="never" class="action-card no-print">
        <div class="action-row">
          <span class="action-hint">以下为最终排版预览，可导出为 Word 或 PDF</span>
          <div class="action-btns">
            <ElButton :icon="Download" :loading="exporting" @click="handleExportWord">
              导出 Word
            </ElButton>
            <ElButton type="primary" :icon="Printer" @click="handleExportPdf">导出 PDF</ElButton>
          </div>
        </div>
      </ElCard>

      <!-- 简历预览区 -->
      <ElScrollbar class="export-scrollbar no-print">
        <div ref="printRef" class="resume-paper">
          <!-- 头部 -->
          <div class="paper-header">
            <div class="paper-name">{{ resume.baseInfo.name }}</div>
            <div class="paper-contact">
              {{ resume.baseInfo.phone }} | {{ resume.baseInfo.email }}
            </div>
          </div>
          <!-- 自我评价 -->
          <section class="paper-section">
            <h3 class="paper-title">自我评价</h3>
            <p class="paper-text">{{ resume.summary }}</p>
          </section>

          <!-- 工作经历 -->
          <section class="paper-section">
            <h3 class="paper-title">工作经历</h3>
            <div v-for="(work, wi) in resume.workExperiences" :key="`w-${wi}`" class="paper-block">
              <div class="paper-company">
                <span>{{ work.period }}</span>
                <span>{{ work.company }}</span>
                <span>{{ work.title }}</span>
              </div>
              <p v-for="(proj, pi) in work.projects" :key="`wp-${wi}-${pi}`" class="paper-text">
                {{ proj }}
              </p>
              <p v-for="(b, bi) in work.bullets" :key="`wb-${wi}-${bi}`" class="paper-text">
                <span class="paper-tag">{{ b.tag }}：</span>{{ b.text }}
              </p>
            </div>
          </section>

          <!-- 项目经历 -->
          <section class="paper-section">
            <h3 class="paper-title">项目经历</h3>
            <div
              v-for="(proj, pi) in resume.projectExperiences"
              :key="`p-${pi}`"
              class="paper-block"
            >
              <div class="paper-projname">{{ proj.name }}</div>
              <p class="paper-text"
                ><span class="paper-tag">项目背景：</span>{{ proj.background }}</p
              >
              <p v-for="(c, ci) in proj.contents" :key="`pc-${pi}-${ci}`" class="paper-text">
                <span class="paper-tag">{{ c.tag }}：</span>{{ c.text }}
              </p>
              <p class="paper-text"><span class="paper-tag">项目成果：</span>{{ proj.result }}</p>
            </div>
          </section>

          <!-- 教育背景 -->
          <section class="paper-section">
            <h3 class="paper-title">教育背景</h3>
            <p class="paper-text paper-edu">
              <span>{{ resume.education.period }}</span>
              <span>{{ resume.education.school }}</span>
              <span>{{ resume.education.major }} | {{ resume.education.degree }}</span>
            </p>
          </section>

          <!-- 个人技能 -->
          <section class="paper-section">
            <h3 class="paper-title">个人技能</h3>
            <p v-for="(s, si) in resume.skills" :key="`s-${si}`" class="paper-text">
              <span class="paper-tag">{{ s.tag }}：</span>{{ s.text }}
            </p>
          </section>
        </div>
      </ElScrollbar>
    </template>
  </div>
</template>

<script setup lang="ts">
  // 导出页：预览最终排版，导出 Word（docx）或 PDF（浏览器打印）
  import { computed, ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { Download, Printer } from '@element-plus/icons-vue'
  import { ElMessage } from 'element-plus'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { exportResumeWord } from '@/utils/resume/exportWord'
  import { printResumePdf } from '@/utils/resume/exportPdf'
  import type { ResumeData } from '@/types/resumeMatcher'

  defineOptions({ name: 'ResumeMatcherExport' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { matchResult } = storeToRefs(store)

  const exporting = ref(false)
  // 简历预览节点引用（用于 PDF 打印）
  const printRef = ref<HTMLElement>()

  // 待导出简历（改写结果）
  const resume = computed<ResumeData | null>(() => matchResult.value?.rewritten ?? null)

  // 导出文件名：姓名 + 岗位
  const fileName = computed<string>(() => {
    const name = resume.value?.baseInfo.name ?? '简历'
    const job = store.jdAnalysis?.jobTitle ?? ''
    return job ? `${name}-${job}` : name
  })

  // 导出 Word
  async function handleExportWord(): Promise<void> {
    if (!resume.value) return
    exporting.value = true
    try {
      await exportResumeWord(resume.value, fileName.value)
      ElMessage.success('Word 已开始下载')
    } catch {
      ElMessage.error('Word 导出失败，请重试')
    } finally {
      exporting.value = false
    }
  }

  // 导出 PDF：克隆简历节点到隐藏 iframe 打印，规避后台框架
  function handleExportPdf(): void {
    if (!resume.value || !printRef.value) return
    printResumePdf(printRef.value, fileName.value)
  }

  function goMatch(): void {
    router.push('/resume-matcher/rewrite')
  }
</script>
<!-- PART_STYLE -->

<style scoped lang="scss">
  .resume-export {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .empty-block {
      margin: auto;
    }

    .action-card {
      flex-shrink: 0;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 12px 20px;
      }
    }

    .action-row {
      display: flex;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }

    .action-hint {
      font-size: 13px;
      color: var(--el-text-color-secondary);
    }

    .action-btns {
      display: flex;
      gap: 12px;
    }

    .export-scrollbar {
      flex: 1;
      overflow: hidden;

      :deep(.el-scrollbar__view) {
        padding-bottom: 20px;
      }
    }

    .resume-paper {
      // 屏幕预览撑满滚动区整行（PDF 导出走独立 iframe+PRINT_STYLE，不受此宽度影响）
      padding: 40px 48px;
      background: #fff;
      color: #333;
      font-family: '微软雅黑', 'Microsoft YaHei', sans-serif;
      box-shadow: 0 2px 12px rgb(0 0 0 / 8%);
    }

    .paper-header {
      text-align: center;
      margin-bottom: 20px;

      .paper-name {
        font-size: 24px;
        font-weight: 700;
      }

      .paper-contact {
        margin-top: 6px;
        font-size: 13px;
        color: #666;
      }
    }

    .paper-section {
      margin-bottom: 18px;

      .paper-title {
        margin: 0 0 10px;
        padding-bottom: 5px;
        font-size: 16px;
        font-weight: 600;
        color: #4472c4;
        border-bottom: 2px solid #4472c4;
      }
    }

    .paper-block {
      margin-bottom: 12px;
    }

    .paper-company {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      margin-bottom: 6px;
      font-size: 10.5pt;
      font-weight: 600;
    }

    .paper-projname {
      margin-bottom: 6px;
      font-size: 10.5pt;
      font-weight: 600;
    }

    .paper-text {
      margin: 0 0 6px;
      font-size: 10pt;
      line-height: 1.7;
      text-align: justify;

      .paper-tag {
        font-weight: 600;
      }
    }

    .paper-edu {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-weight: 600;
    }
  }
</style>
