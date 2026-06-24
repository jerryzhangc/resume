<!-- 简历匹配工具 - 预览微调页：完整简历预览，锁定字段保护，改写字段可编辑并实时重算匹配度 -->
<template>
  <div class="resume-preview">
    <!-- 空状态 -->
    <ElEmpty v-if="!matchResult" description="尚无改写结果，请先完成智能改写" class="empty-block">
      <ElButton type="primary" @click="goMatch">前往改写</ElButton>
    </ElEmpty>

    <template v-else>
      <!-- 顶部匹配度概览 -->
      <ElCard shadow="never" class="overview-card">
        <div class="overview-row">
          <div class="overview-score">
            <span class="score-num" :style="{ color: scoreColor }">{{ matchResult.score }}</span>
            <span class="score-unit">分</span>
            <span class="score-label">实时匹配度</span>
          </div>
          <div class="overview-actions">
            <ElButton :icon="MagicStick" @click="openAssistant">AI 助手</ElButton>
            <ElButton :icon="View" @click="diffVisible = true">改写对比</ElButton>
            <ElButton type="primary" :icon="ArrowRight" @click="goExport">前往导出</ElButton>
          </div>
        </div>
        <div class="overview-tip">
          <template v-if="isDeep">
            深度匹配模式：仅公司名、任职时间、姓名联系方式为锁定的真实信息；岗位名、项目名、职责、教育等均可直接编辑，匹配度实时更新。
          </template>
          <template v-else>
            灰底带锁字段为锁定的真实信息，不可编辑；其余描述可直接修改，匹配度会实时更新。
          </template>
        </div>
      </ElCard>

      <!-- 简历正文滚动区 -->
      <ElScrollbar class="preview-scrollbar">
        <div class="resume-paper">
          <!-- 基本信息 -->
          <div class="resume-header">
            <div class="resume-name locked-field">{{ resume.baseInfo.name }}</div>
            <div class="resume-contact locked-field">
              {{ resume.baseInfo.phone }} | {{ resume.baseInfo.email }}
            </div>
          </div>
          <!-- 自我评价 -->
          <section class="resume-section">
            <h3 class="section-title">自我评价</h3>
            <ElInput
              v-model="resume.summary"
              type="textarea"
              autosize
              class="editable-field"
              @input="recalcScore"
              @focus="
                focusField(
                  '自我评价',
                  () => resume.summary,
                  (v) => (resume.summary = v)
                )
              "
            />
          </section>

          <!-- 工作经历 -->
          <section class="resume-section">
            <h3 class="section-title">工作经历</h3>
            <div v-for="(work, wi) in resume.workExperiences" :key="`work-${wi}`" class="work-item">
              <div class="work-head">
                <span class="work-period locked-field">{{ work.period }}</span>
                <span class="work-company locked-field">{{ work.company }}</span>
                <span v-if="!isDeep" class="work-title locked-field">{{ work.title }}</span>
                <ElInput
                  v-else
                  v-model="work.title"
                  class="work-title-edit"
                  @input="recalcScore"
                  @focus="
                    focusField(
                      '岗位名称',
                      () => work.title,
                      (v) => (work.title = v)
                    )
                  "
                />
              </div>
              <div v-for="(bullet, bi) in work.bullets" :key="`wb-${wi}-${bi}`" class="bullet-row">
                <span class="bullet-tag" :class="{ 'locked-field': !isDeep }">{{
                  bullet.tag
                }}</span>
                <ElInput
                  v-model="bullet.text"
                  type="textarea"
                  autosize
                  class="editable-field"
                  @input="recalcScore"
                  @focus="
                    focusField(
                      `工作经历 · ${bullet.tag}`,
                      () => bullet.text,
                      (v) => (bullet.text = v)
                    )
                  "
                />
              </div>
            </div>
          </section>
          <!-- 项目经历 -->
          <section class="resume-section">
            <h3 class="section-title">项目经历</h3>
            <div
              v-for="(proj, pi) in resume.projectExperiences"
              :key="`proj-${pi}`"
              class="proj-item"
            >
              <div v-if="!isDeep" class="proj-name locked-field">{{ proj.name }}</div>
              <ElInput
                v-else
                v-model="proj.name"
                class="proj-name-edit"
                @input="recalcScore"
                @focus="
                  focusField(
                    '项目名称',
                    () => proj.name,
                    (v) => (proj.name = v)
                  )
                "
              />
              <div class="bullet-row">
                <span class="bullet-tag locked-field">背景</span>
                <ElInput
                  v-model="proj.background"
                  type="textarea"
                  autosize
                  class="editable-field"
                  @input="recalcScore"
                  @focus="
                    focusField(
                      `${proj.name} · 背景`,
                      () => proj.background,
                      (v) => (proj.background = v)
                    )
                  "
                />
              </div>
              <div v-for="(c, ci) in proj.contents" :key="`pc-${pi}-${ci}`" class="bullet-row">
                <span class="bullet-tag" :class="{ 'locked-field': !isDeep }">{{ c.tag }}</span>
                <ElInput
                  v-model="c.text"
                  type="textarea"
                  autosize
                  class="editable-field"
                  @input="recalcScore"
                  @focus="
                    focusField(
                      `${proj.name} · ${c.tag}`,
                      () => c.text,
                      (v) => (c.text = v)
                    )
                  "
                />
              </div>
              <div class="bullet-row">
                <span class="bullet-tag locked-field">成果</span>
                <ElInput
                  v-model="proj.result"
                  type="textarea"
                  autosize
                  class="editable-field"
                  @input="recalcScore"
                  @focus="
                    focusField(
                      `${proj.name} · 成果`,
                      () => proj.result,
                      (v) => (proj.result = v)
                    )
                  "
                />
              </div>
            </div>
          </section>

          <!-- 教育背景 -->
          <section class="resume-section">
            <h3 class="section-title">教育背景</h3>
            <div v-if="!isDeep" class="edu-row locked-field">
              <span>{{ resume.education.period }}</span>
              <span>{{ resume.education.school }}</span>
              <span>{{ resume.education.major }}</span>
              <span>{{ resume.education.degree }}</span>
            </div>
            <div v-else class="edu-edit">
              <ElInput
                v-model="resume.education.period"
                placeholder="时间"
                class="edu-field"
                @input="recalcScore"
              />
              <ElInput
                v-model="resume.education.school"
                placeholder="学校"
                class="edu-field"
                @input="recalcScore"
              />
              <ElInput
                v-model="resume.education.major"
                placeholder="专业"
                class="edu-field"
                @input="recalcScore"
              />
              <ElInput
                v-model="resume.education.degree"
                placeholder="学历"
                class="edu-field"
                @input="recalcScore"
              />
            </div>
          </section>

          <!-- 个人技能 -->
          <section class="resume-section">
            <h3 class="section-title">个人技能</h3>
            <div v-for="(skill, si) in resume.skills" :key="`skill-${si}`" class="bullet-row">
              <span class="bullet-tag" :class="{ 'locked-field': !isDeep }">{{ skill.tag }}</span>
              <ElInput
                v-model="skill.text"
                type="textarea"
                autosize
                class="editable-field"
                @input="recalcScore"
                @focus="
                  focusField(
                    `个人技能 · ${skill.tag}`,
                    () => skill.text,
                    (v) => (skill.text = v)
                  )
                "
              />
            </div>
          </section>
        </div>
      </ElScrollbar>
    </template>
    <!-- 改写前后对比弹窗 -->
    <ElDialog v-model="diffVisible" title="改写前后对比" width="720px">
      <div class="diff-legend">
        <span class="legend-item"><i class="legend-dot del"></i>删除/修改前</span>
        <span class="legend-item"><i class="legend-dot ins"></i>新增/修改后</span>
      </div>
      <ElScrollbar max-height="60vh">
        <ElEmpty
          v-if="!highlightedDiffList.length"
          description="当前内容与原简历一致，暂无改写差异"
        />
        <div v-for="(d, di) in highlightedDiffList" :key="`diff-${di}`" class="diff-item">
          <div class="diff-field">{{ d.field }}</div>
          <div class="diff-before">
            <span class="diff-badge before">改写前</span>
            <span class="diff-text">
              <span
                v-for="(seg, si) in d.beforeSegments"
                :key="`b-${si}`"
                :class="{ 'seg-del': seg.op === 'del' }"
                >{{ seg.text }}</span
              >
            </span>
          </div>
          <div class="diff-after">
            <span class="diff-badge after">改写后</span>
            <span class="diff-text">
              <span
                v-for="(seg, si) in d.afterSegments"
                :key="`a-${si}`"
                :class="{ 'seg-ins': seg.op === 'ins' }"
                >{{ seg.text }}</span
              >
            </span>
          </div>
        </div>
      </ElScrollbar>
    </ElDialog>

    <!-- AI 润色助手抽屉 -->
    <AiAssistantDrawer
      v-model:visible="assistantVisible"
      :active-field="activeField"
      :config="store.llmConfig"
      :is-configured="isConfigured"
      :jd-analysis="jdAnalysis"
    />
  </div>
</template>

<script setup lang="ts">
  // 预览微调页：完整简历预览，改写字段可编辑并实时重算匹配度
  import { ref, computed, watch } from 'vue'
  import { useRouter } from 'vue-router'
  import { View, ArrowRight, MagicStick } from '@element-plus/icons-vue'
  import { ElMessage } from 'element-plus'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { calcMatchScore, calcDimensionalScore } from '@/utils/resume/matchScore'
  import { calcRewriteDiff } from '@/utils/resume/diff'
  import { diffText } from '@/utils/resume/textDiff'
  import type { DiffSegment } from '@/utils/resume/textDiff'
  import type { ResumeData, RewriteDiff } from '@/types/resumeMatcher'
  import AiAssistantDrawer from './components/AiAssistantDrawer.vue'
  import type { ActiveField } from './components/AiAssistantDrawer.vue'

  defineOptions({ name: 'ResumeMatcherPreview' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { matchResult, isConfigured, jdAnalysis } = storeToRefs(store)

  // 深度匹配模式：岗位名/项目名/教育等在改写阶段已放开，微调页同步允许编辑（与改写语义一致）
  const isDeep = computed<boolean>(() => store.rewriteMode === 'deep')

  const diffVisible = ref(false)
  // AI 助手抽屉可见性
  const assistantVisible = ref(false)
  // 当前聚焦的可编辑字段（用闭包读写，供 AI 助手定位润色目标）
  const activeField = ref<ActiveField | null>(null)

  // 本地可编辑简历副本（深拷贝，避免直接改 store）
  const resume = ref<ResumeData>(cloneRewritten())

  // 改写前后差异列表（基准为当前基础简历）
  const diffList = computed<RewriteDiff[]>(() => calcRewriteDiff(store.baseResume, resume.value))

  /** 带词级高亮的对比项：在整段基础上算出哪些词被删/增，供模板分别渲染红/绿 */
  interface HighlightedDiff {
    field: string
    /** 改写前片段（keep + del，del 标红） */
    beforeSegments: DiffSegment[]
    /** 改写后片段（keep + ins，ins 标绿） */
    afterSegments: DiffSegment[]
  }

  // 将整段对比映射为词级高亮片段；改写前只保留 keep/del，改写后只保留 keep/ins
  const highlightedDiffList = computed<HighlightedDiff[]>(() =>
    diffList.value.map((d) => {
      const segments = diffText(d.before, d.after)
      return {
        field: d.field,
        beforeSegments: segments.filter((s) => s.op !== 'ins'),
        afterSegments: segments.filter((s) => s.op !== 'del')
      }
    })
  )

  // 匹配度颜色
  const scoreColor = computed<string>(() => {
    const score = matchResult.value?.score ?? 0
    if (score >= 80) return '#67c23a'
    if (score >= 50) return '#e6a23c'
    return '#f56c6c'
  })

  // 从 store 取改写结果的深拷贝
  function cloneRewritten(): ResumeData {
    const base = matchResult.value?.rewritten ?? store.baseResume
    return JSON.parse(JSON.stringify(base))
  }

  // 标记是否为自身回写，避免 watch 把正在编辑的内容覆盖
  let isSelfUpdate = false

  // 编辑后实时重算匹配度与多维评分并回写 store
  function recalcScore(): void {
    if (!matchResult.value) return
    const jd = store.jdAnalysis
    const keywords = jd?.keywords ?? []
    const { score, hitKeywords, missKeywords } = calcMatchScore(resume.value, keywords)
    // 多维评分需完整 JD（无 JD 时退化为仅含关键词维度的兜底）
    const dimensional = jd
      ? calcDimensionalScore(resume.value, jd)
      : { total: score, grade: 'weak' as const, dimensions: [] }
    isSelfUpdate = true
    // 本地微调仅更新评分，保留已获取的 AI 点评（clearReview=false）
    store.setMatchResult(
      {
        score,
        hitKeywords,
        missKeywords,
        dimensional,
        rewritten: JSON.parse(JSON.stringify(resume.value)),
        diff: diffList.value
      },
      false
    )
    isSelfUpdate = false
  }

  function goMatch(): void {
    router.push('/resume-matcher/rewrite')
  }

  function goExport(): void {
    router.push('/resume-matcher/export')
  }

  // 记录当前聚焦的可编辑字段，供 AI 助手定位润色目标
  // set 包一层：AI 采纳写回后同步重算匹配度
  function focusField(label: string, get: () => string, set: (value: string) => void): void {
    activeField.value = {
      label,
      get,
      set: (value: string) => {
        set(value)
        recalcScore()
      }
    }
  }

  // 打开 AI 助手抽屉
  function openAssistant(): void {
    if (!isConfigured.value) {
      ElMessage.warning('尚未配置大模型，请先前往模型配置页填写接口信息')
      router.push('/resume-matcher/settings')
      return
    }
    assistantVisible.value = true
  }

  // store 改写结果变化时（如重新改写）刷新本地副本；自身回写不刷新
  watch(
    () => matchResult.value?.rewritten,
    () => {
      if (isSelfUpdate) return
      resume.value = cloneRewritten()
    }
  )
</script>
<!-- PART_STYLE -->

<style scoped lang="scss">
  .resume-preview {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .empty-block {
      margin: auto;
    }

    .overview-card {
      flex-shrink: 0;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 16px 20px;
      }
    }

    .overview-row {
      display: flex;
      gap: 12px;
      align-items: center;
      justify-content: space-between;
    }

    .overview-score {
      display: flex;
      align-items: baseline;
      gap: 4px;

      .score-num {
        font-size: 32px;
        font-weight: 700;
      }

      .score-unit {
        font-size: 14px;
        color: var(--el-text-color-secondary);
      }

      .score-label {
        margin-left: 12px;
        font-size: 14px;
        color: var(--el-text-color-secondary);
      }
    }

    .overview-actions {
      display: flex;
      gap: 12px;
    }

    .overview-tip {
      margin-top: 8px;
      font-size: 13px;
      color: var(--el-text-color-secondary);
    }

    .preview-scrollbar {
      flex: 1;
      overflow: hidden;

      :deep(.el-scrollbar__view) {
        padding-bottom: 20px;
      }
    }

    .resume-paper {
      // 撑满滚动区整行（与顶部概览卡片同宽），不再居中留白
      padding: 32px 40px;
      background: var(--el-bg-color);
      border-radius: 12px;
      font-family: '微软雅黑', 'Microsoft YaHei', sans-serif;
    }

    .resume-header {
      text-align: center;
      margin-bottom: 24px;

      .resume-name {
        font-size: 24px;
        font-weight: 700;
        color: var(--el-text-color-primary);
      }

      .resume-contact {
        margin-top: 6px;
        font-size: 13px;
        color: var(--el-text-color-regular);
      }
    }

    .resume-section {
      margin-bottom: 24px;

      .section-title {
        margin: 0 0 12px;
        padding-bottom: 6px;
        font-size: 16px;
        font-weight: 600;
        color: var(--el-color-primary);
        border-bottom: 2px solid var(--el-color-primary-light-7);
      }
    }

    .work-item,
    .proj-item {
      margin-bottom: 16px;
    }

    .work-head {
      display: flex;
      flex-wrap: wrap;
      gap: 12px;
      margin-bottom: 8px;
      font-size: 14px;
      font-weight: 600;
    }

    .proj-name {
      margin-bottom: 8px;
      font-size: 14px;
      font-weight: 600;
    }

    .edu-row {
      display: flex;
      flex-wrap: wrap;
      gap: 16px;
      font-size: 14px;
    }

    // 深度模式：岗位名/项目名可编辑输入框
    .work-title-edit {
      max-width: 220px;
    }

    .proj-name-edit {
      max-width: 320px;
      margin-bottom: 8px;
      font-weight: 600;
    }

    // 深度模式：教育背景四字段并排可编辑
    .edu-edit {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;

      .edu-field {
        flex: 1;
        min-width: 140px;
      }
    }

    .bullet-row {
      display: flex;
      align-items: flex-start;
      gap: 10px;
      margin-bottom: 8px;

      .bullet-tag {
        flex-shrink: 0;
        margin-top: 6px;
        min-width: 64px;
        font-size: 13px;
        font-weight: 600;
      }

      .editable-field {
        flex: 1;
      }
    }

    // 锁定字段：灰底 + 锁标
    .locked-field {
      position: relative;
      padding: 2px 6px;
      background: var(--el-fill-color-light);
      border-radius: 4px;
      color: var(--el-text-color-primary);
    }

    .bullet-tag.locked-field::after {
      content: '🔒';
      margin-left: 2px;
      font-size: 11px;
    }

    // diff 弹窗
    .diff-item {
      padding: 12px 0;
      border-bottom: 1px solid var(--el-border-color-lighter);

      .diff-field {
        margin-bottom: 8px;
        font-size: 13px;
        font-weight: 600;
        color: var(--el-color-primary);
      }

      .diff-before,
      .diff-after {
        display: flex;
        gap: 8px;
        margin-bottom: 6px;
        font-size: 13px;
        line-height: 1.6;
      }

      .diff-badge {
        flex-shrink: 0;
        padding: 0 6px;
        height: 20px;
        line-height: 20px;
        border-radius: 4px;
        font-size: 12px;

        &.before {
          background: var(--el-fill-color);
          color: var(--el-text-color-secondary);
        }

        &.after {
          background: var(--el-color-success-light-8);
          color: var(--el-color-success);
        }
      }

      .diff-text {
        flex: 1;
        color: var(--el-text-color-regular);

        // 改写前被删除/替换的词：红底 + 删除线
        .seg-del {
          background: var(--el-color-danger-light-8);
          color: var(--el-color-danger);
          text-decoration: line-through;
          border-radius: 2px;
        }

        // 改写后新增/替换的词：绿底
        .seg-ins {
          background: var(--el-color-success-light-8);
          color: var(--el-color-success);
          font-weight: 600;
          border-radius: 2px;
        }
      }
    }

    // diff 弹窗顶部图例
    .diff-legend {
      display: flex;
      gap: 20px;
      margin-bottom: 12px;
      font-size: 12px;
      color: var(--el-text-color-secondary);

      .legend-item {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .legend-dot {
        width: 12px;
        height: 12px;
        border-radius: 3px;

        &.del {
          background: var(--el-color-danger-light-8);
          border: 1px solid var(--el-color-danger-light-5);
        }

        &.ins {
          background: var(--el-color-success-light-8);
          border: 1px solid var(--el-color-success-light-5);
        }
      }
    }
  }
</style>
