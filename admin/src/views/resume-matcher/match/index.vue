<!-- 简历匹配工具 - 智能改写页：基于 JD 改写简历描述层，输出匹配度与命中关键词 -->
<template>
  <div class="resume-match">
    <ElScrollbar class="match-scrollbar">
      <!-- 前置状态检查 -->
      <ElAlert
        v-if="!isConfigured"
        title="尚未配置大模型，无法改写。"
        type="warning"
        :closable="false"
        show-icon
        class="tip-alert"
      >
        <template #default>
          尚未配置大模型，无法改写。
          <ElButton link type="primary" @click="goSettings">前往设置</ElButton>
        </template>
      </ElAlert>

      <ElAlert
        v-else-if="!jdAnalysis"
        title="尚未解析岗位 JD，请先完成 JD 解析。"
        type="warning"
        :closable="false"
        show-icon
        class="tip-alert"
      >
        <template #default>
          尚未解析岗位 JD，请先完成 JD 解析。
          <ElButton link type="primary" @click="goJd">前往解析</ElButton>
        </template>
      </ElAlert>

      <!-- 触发区 -->
      <ElCard v-if="isConfigured && jdAnalysis" shadow="never" class="match-card trigger-card">
        <div class="trigger-row">
          <div class="trigger-info">
            <span class="trigger-label">目标岗位</span>
            <span class="trigger-job">{{ jdAnalysis.jobTitle }}</span>
          </div>
          <ElButton type="primary" :loading="rewriting" @click="handleRewrite">
            {{ rewriting ? rewritingLabel : matchResult ? '重新改写' : '开始智能改写' }}
          </ElButton>
        </div>

        <!-- 改写模式选择 -->
        <div class="mode-select">
          <span class="mode-label">改写模式</span>
          <ElRadioGroup
            :model-value="rewriteMode"
            :disabled="rewriting"
            @update:model-value="handleModeChange"
          >
            <ElRadioButton value="faithful">忠于基础简历</ElRadioButton>
            <ElRadioButton value="deep">深度匹配</ElRadioButton>
          </ElRadioGroup>
        </div>

        <div class="trigger-hint">{{ modeHint }}</div>
        <!-- 迭代过程：各轮得分 -->
        <div v-if="rewriteRounds.length" class="round-track">
          <span class="round-label">迭代过程</span>
          <span
            v-for="r in rewriteRounds"
            :key="`round-${r.round}`"
            class="round-chip"
            :class="{ reached: r.score >= currentTarget }"
          >
            第{{ r.round }}轮 {{ r.score }}分
          </span>
        </div>
      </ElCard>
      <!-- 结果概览 -->
      <ElCard v-if="matchResult" shadow="never" class="match-card result-card">
        <div class="result-head">
          <div class="score-block">
            <ElProgress
              type="circle"
              :percentage="dimensional.total"
              :width="120"
              :color="scoreColor"
            />
            <div class="score-caption">
              综合评分
              <ElTag :type="currentGrade.tagType" size="small" class="grade-tag" effect="light">
                {{ currentGrade.text }}
              </ElTag>
            </div>
            <!-- 达标状态：诚实展示是否冲到目标分 -->
            <div class="reach-hint" :class="{ reached: dimensional.total >= currentTarget }">
              {{
                dimensional.total >= currentTarget
                  ? `已达 ${currentTarget} 分目标`
                  : `未达 ${currentTarget} 分，已诚实呈现`
              }}
            </div>
          </div>
          <!-- 分维度评分 -->
          <div v-if="dimensional.dimensions.length" class="dimension-list">
            <div v-for="dim in dimensional.dimensions" :key="dim.key" class="dim-item">
              <div class="dim-head">
                <span class="dim-name">{{ dim.label }}</span>
                <span class="dim-weight">权重 {{ Math.round(dim.weight * 100) }}%</span>
                <span class="dim-score">{{ dim.score }}</span>
              </div>
              <ElProgress
                :percentage="dim.score"
                :stroke-width="8"
                :color="dimColor(dim.score)"
                :show-text="false"
              />
            </div>
          </div>
        </div>

        <!-- 关键词命中概览 -->
        <div class="keyword-summary">
          <div class="kw-group">
            <div class="kw-label">
              命中关键词
              <span class="kw-count hit">{{ matchResult.hitKeywords.length }}</span>
            </div>
            <div class="kw-cloud">
              <ElTag
                v-for="(kw, i) in matchResult.hitKeywords"
                :key="`hit-${i}`"
                type="success"
                class="kw-tag"
              >
                {{ kw }}
              </ElTag>
              <span v-if="!matchResult.hitKeywords.length" class="kw-empty">暂无</span>
            </div>
          </div>
          <div class="kw-group">
            <div class="kw-label">
              缺失关键词
              <span class="kw-count miss">{{ matchResult.missKeywords.length }}</span>
            </div>
            <div class="kw-cloud">
              <ElTag
                v-for="(kw, i) in matchResult.missKeywords"
                :key="`miss-${i}`"
                type="info"
                class="kw-tag"
              >
                {{ kw }}
              </ElTag>
              <span v-if="!matchResult.missKeywords.length" class="kw-empty">全部命中</span>
            </div>
          </div>
        </div>

        <ElAlert
          v-if="matchResult.missKeywords.length"
          :title="`仍有 ${matchResult.missKeywords.length} 个关键词未覆盖，缺失项多为张晨履历未涉及的能力，不会强行编造。`"
          type="info"
          :closable="false"
          show-icon
          class="miss-tip"
        />

        <!-- AI 点评 -->
        <div class="review-section">
          <div class="review-bar">
            <span class="review-title">AI 点评</span>
            <ElButton type="primary" plain :loading="reviewing" @click="handleReview">
              {{ aiReview ? '重新点评' : '获取 AI 点评' }}
            </ElButton>
          </div>
          <div v-if="aiReview" class="review-body">
            <p class="review-comment">{{ aiReview.comment }}</p>
            <div v-if="aiReview.suggestions.length" class="suggestion-list">
              <div class="suggestion-label">改进建议（勾选要采纳的，再按建议重新改写）</div>
              <ElCheckboxGroup v-model="adoptedSuggestions" class="suggestion-checks">
                <ElCheckbox
                  v-for="(item, i) in aiReview.suggestions"
                  :key="`sug-${i}`"
                  :value="item"
                  :label="item"
                  class="suggestion-check"
                />
              </ElCheckboxGroup>
              <div class="suggestion-actions">
                <span class="suggestion-count">已选 {{ adoptedSuggestions.length }} 条</span>
                <ElButton
                  type="primary"
                  :loading="rewriting"
                  :disabled="!adoptedSuggestions.length"
                  @click="handleRewriteBySuggestions"
                >
                  按选中建议重新改写
                </ElButton>
              </div>
            </div>
          </div>
          <div v-else class="review-empty">
            本地评分为客观规则基线；点击上方按钮，让大模型从 HR 视角给出匹配评语与改进建议。
          </div>
        </div>

        <div class="result-foot">
          <span class="result-foot-tip"
            >改写结果已保存，可前往预览页查看完整简历、微调并导出。</span
          >
          <ElButton type="success" :icon="ArrowRight" @click="goPreview"
            >下一步 → 预览微调</ElButton
          >
        </div>
      </ElCard>
    </ElScrollbar>
  </div>
</template>

<script setup lang="ts">
  // 智能改写页：调用大模型按锁定约束改写简历，计算匹配度并存 store
  import { ref, computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import { ArrowRight } from '@element-plus/icons-vue'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { reviewResume } from '@/api/resumeMatcher'
  import { flattenResume } from '@/utils/resume/matchScore'
  import {
    iterativeRewrite,
    TARGET_SCORE,
    TARGET_SCORE_DEEP,
    MAX_ROUNDS,
    MAX_ROUNDS_DEEP,
    type RewriteRound
  } from '@/utils/resume/iterativeRewrite'
  import type { MatchResult, ScoreGrade } from '@/types/resumeMatcher'

  defineOptions({ name: 'ResumeMatcherRewrite' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { isConfigured, jdAnalysis, matchResult, aiReview, rewriteMode } = storeToRefs(store)

  // 当前模式的目标综合分：deep 冲 98，faithful 冲 90（用于达标判定与文案展示）
  const currentTarget = computed<number>(() =>
    rewriteMode.value === 'deep' ? TARGET_SCORE_DEEP : TARGET_SCORE
  )

  // 基础简历来源文案：默认模版显示姓名，上传则提示来源
  const baseSourceLabel = computed<string>(() => {
    const name = store.baseResume.baseInfo.name || '当前'
    return store.resumeSource === 'default' ? `${name}基础简历` : `已上传的「${name}」简历`
  })

  // 当前改写模式的说明文案：明确各模式锁定/可改边界
  const modeHint = computed<string>(() => {
    if (rewriteMode.value === 'deep') {
      return (
        `深度匹配：除个人信息、工作公司与时间、真实数字保持不变外，` +
        `岗位名、项目名、职责、技能、教育背景、自我评价等均会被作为参考素材深度改写，尽力贴合岗位、冲刺 ${TARGET_SCORE_DEEP} 分以上（最多 ${MAX_ROUNDS_DEEP} 轮）。基于真实经历重塑，不会凭空编造数字或捏造经历。`
      )
    }
    return (
      `忠于基础简历：基于${baseSourceLabel.value}，公司、时间、岗位、项目名、数字等真实信息保持不变，` +
      `仅在事实底线内优化描述层表达，针对该岗位多轮迭代改写，冲刺综合评分 ${TARGET_SCORE} 分以上（最多 ${MAX_ROUNDS} 轮），缺失能力不会强行编造。`
    )
  })

  const rewriting = ref(false)
  // AI 点评加载态
  const reviewing = ref(false)
  // 迭代改写各轮得分记录（实时展示迭代过程）
  const rewriteRounds = ref<RewriteRound[]>([])
  // 当前正在进行的轮次（0 表示未开始）
  const currentRound = ref(0)
  // 用户从 AI 点评中勾选采纳的改进建议（用于按建议重新改写）
  const adoptedSuggestions = ref<string[]>([])

  // 改写按钮 loading 文案：展示当前迭代轮次
  const rewritingLabel = computed<string>(() =>
    currentRound.value > 0 ? `改写中 第${currentRound.value}轮…` : '改写中…'
  )

  // 安全读取多维评分：兼容历史持久化数据（旧 matchResult 无 dimensional 字段）
  const dimensional = computed(() => {
    const dim = matchResult.value?.dimensional
    if (dim) return dim
    // 旧数据兜底：用已有关键词匹配度作总分，维度明细置空
    const fallback = matchResult.value?.score ?? 0
    return { total: fallback, grade: 'weak' as ScoreGrade, dimensions: [] }
  })

  // 总分进度环颜色：低红、中橙、高绿
  const scoreColor = computed<string>(() => {
    const score = dimensional.value.total
    if (score >= 80) return '#67c23a'
    if (score >= 50) return '#e6a23c'
    return '#f56c6c'
  })

  // 评分等级文案与标签类型
  const gradeMeta: Record<ScoreGrade, { text: string; tagType: 'success' | 'warning' | 'info' }> = {
    excellent: { text: '优秀', tagType: 'success' },
    good: { text: '良好', tagType: 'warning' },
    fair: { text: '一般', tagType: 'info' },
    weak: { text: '待提升', tagType: 'info' }
  }

  // 当前等级展示信息
  const currentGrade = computed(() => gradeMeta[dimensional.value.grade])

  // 单条维度进度条颜色
  function dimColor(score: number): string {
    if (score >= 80) return '#67c23a'
    if (score >= 50) return '#e6a23c'
    return '#f56c6c'
  }

  // 跳转设置页
  function goSettings(): void {
    router.push('/resume-matcher/settings')
  }

  // 切换改写模式（运行时校验取值合法，避免非法值写入持久化 store）
  function handleModeChange(value: string | number | boolean | undefined): void {
    if (value === 'faithful' || value === 'deep') {
      store.setRewriteMode(value)
    }
  }

  // 跳转 JD 解析页
  function goJd(): void {
    router.push('/resume-matcher/analyze')
  }

  // 跳转预览微调页
  function goPreview(): void {
    router.push('/resume-matcher/preview')
  }

  // 执行迭代智能改写（共享逻辑）：循环改写直到综合评分达标或达最大轮次
  // @param adopted 用户采纳的 AI 点评建议（可选，按建议重新改写时传入）
  async function runRewrite(adopted?: string[]): Promise<void> {
    if (!isConfigured.value || !jdAnalysis.value) return

    rewriting.value = true
    rewriteRounds.value = []
    currentRound.value = 0
    // 改写开始即清空已采纳建议，与随之失效的 aiReview 保持同步（新点评会重新全选）
    adoptedSuggestions.value = []
    try {
      // 改写基准为当前基础简历（默认模版或用户上传解析的简历）
      const base = store.baseResume
      const outcome = await iterativeRewrite(
        store.llmConfig,
        base,
        jdAnalysis.value,
        // 每轮回调：实时更新轮次与得分
        (r) => {
          currentRound.value = r.round
          rewriteRounds.value = [...rewriteRounds.value, r]
        },
        rewriteMode.value,
        adopted
      )

      // 组装结果（取最佳轮次，diff 留待预览模块填充）
      const result: MatchResult = {
        score: outcome.dimensional.total,
        hitKeywords: outcome.hitKeywords,
        missKeywords: outcome.missKeywords,
        dimensional: outcome.dimensional,
        rewritten: outcome.rewritten,
        diff: []
      }
      // 重新改写产出新版本，旧 AI 点评失效（setMatchResult 默认清空 aiReview）
      store.setMatchResult(result)

      // 自动归档本次改写记录（公司/岗位/JD/快照/评分/时间）
      store.addRewriteRecord({
        company: jdAnalysis.value.company,
        jobTitle: jdAnalysis.value.jobTitle,
        jdText: store.jdText.slice(0, 5000),
        score: outcome.bestScore,
        reached: outcome.reached,
        resume: outcome.rewritten,
        jdAnalysis: jdAnalysis.value
      })

      if (outcome.reached) {
        ElMessage.success(`改写完成，综合评分 ${outcome.bestScore} 分，已达标`)
      } else {
        ElMessage.warning(
          `已迭代 ${outcome.rounds.length} 轮，最高 ${outcome.bestScore} 分。缺失项多为履历未覆盖的能力，未强行编造`
        )
      }
      // 数字诚实校验：检测到改写后出现原简历没有的数字时提示用户核实（不阻断、不自动改）
      if (outcome.fabricatedNumbers.length) {
        ElMessage({
          type: 'warning',
          duration: 6000,
          message: `请核实以下数字是否属实：${outcome.fabricatedNumbers.join('、')}。这些数字未出现在原简历中，建议在预览页确认或修正，避免与真实经历不符。`
        })
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '改写失败，请重试'
      ElMessage.error(message)
    } finally {
      rewriting.value = false
    }
  }

  // 常规智能改写（不带采纳建议）
  function handleRewrite(): void {
    void runRewrite()
  }

  // 按用户采纳的 AI 点评建议重新改写出最终版本
  function handleRewriteBySuggestions(): void {
    if (!adoptedSuggestions.value.length) {
      ElMessage.warning('请先勾选要采纳的改进建议')
      return
    }
    void runRewrite([...adoptedSuggestions.value])
  }

  // 获取 AI 点评（按需调大模型，与本地评分互补）
  async function handleReview(): Promise<void> {
    if (!jdAnalysis.value || !matchResult.value) return

    reviewing.value = true
    try {
      const resumeText = flattenResume(matchResult.value.rewritten)
      const review = await reviewResume(store.llmConfig, resumeText, jdAnalysis.value)
      store.setAiReview(review)
      // 默认全选建议，方便用户一键按全部建议重新改写（可按需取消）
      adoptedSuggestions.value = [...review.suggestions]
      ElMessage.success('AI 点评完成')
    } catch (error) {
      const message = error instanceof Error ? error.message : 'AI 点评失败，请重试'
      ElMessage.error(message)
    } finally {
      reviewing.value = false
    }
  }
</script>
<!-- PART_STYLE -->

<style scoped lang="scss">
  .resume-match {
    height: 100%;

    .match-scrollbar {
      height: 100%;

      :deep(.el-scrollbar__view) {
        padding-bottom: 20px;
      }
    }

    .tip-alert {
      margin-bottom: 16px;
    }

    .match-card {
      margin-bottom: 16px;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 20px;
      }
    }

    .trigger-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    .trigger-info {
      display: flex;
      align-items: center;
      gap: 12px;

      .trigger-label {
        font-size: 13px;
        color: var(--el-text-color-secondary);
      }

      .trigger-job {
        font-size: 18px;
        font-weight: 600;
        color: var(--el-color-primary);
      }
    }

    .trigger-hint {
      margin-top: 12px;
      font-size: 13px;
      line-height: 1.6;
      color: var(--el-text-color-secondary);
    }

    // 改写模式选择
    .mode-select {
      margin-top: 16px;
      display: flex;
      align-items: center;
      gap: 12px;

      .mode-label {
        font-size: 13px;
        font-weight: 600;
        color: var(--el-text-color-secondary);
      }
    }

    // 迭代过程轨迹
    .round-track {
      margin-top: 12px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;

      .round-label {
        font-size: 13px;
        font-weight: 600;
        color: var(--el-text-color-secondary);
      }

      .round-chip {
        padding: 2px 10px;
        font-size: 12px;
        color: var(--el-text-color-regular);
        background: var(--el-fill-color-light);
        border-radius: 10px;

        // 达标轮次高亮
        &.reached {
          color: var(--el-color-success);
          background: var(--el-color-success-light-9);
        }
      }
    }

    // 达标状态提示
    .reach-hint {
      margin-top: 6px;
      font-size: 12px;
      color: var(--el-color-warning);

      &.reached {
        color: var(--el-color-success);
      }
    }

    .result-head {
      display: flex;
      gap: 32px;
      align-items: flex-start;
    }

    .score-block {
      flex-shrink: 0;
      text-align: center;

      .score-caption {
        margin-top: 8px;
        font-size: 14px;
        color: var(--el-text-color-secondary);

        .grade-tag {
          margin-left: 6px;
        }
      }
    }

    // 分维度评分列表
    .dimension-list {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      gap: 14px;

      .dim-item {
        .dim-head {
          display: flex;
          align-items: baseline;
          margin-bottom: 6px;
          font-size: 13px;

          .dim-name {
            font-weight: 600;
            color: var(--el-text-color-primary);
          }

          .dim-weight {
            margin-left: 8px;
            font-size: 12px;
            color: var(--el-text-color-placeholder);
          }

          // 维度分值右对齐
          .dim-score {
            margin-left: auto;
            font-weight: 600;
            color: var(--el-text-color-regular);
          }
        }
      }
    }

    .keyword-summary {
      margin-top: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .kw-group {
      .kw-label {
        margin-bottom: 8px;
        font-size: 13px;
        font-weight: 600;
        color: var(--el-text-color-secondary);

        .kw-count {
          margin-left: 4px;

          &.hit {
            color: var(--el-color-success);
          }

          &.miss {
            color: var(--el-color-info);
          }
        }
      }

      .kw-cloud {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;

        .kw-tag {
          margin: 0;
        }

        .kw-empty {
          font-size: 13px;
          color: var(--el-text-color-placeholder);
        }
      }
    }

    .miss-tip {
      margin-top: 20px;
    }

    // AI 点评区
    .review-section {
      margin-top: 24px;
      padding-top: 20px;
      border-top: 1px solid var(--el-border-color-lighter);

      .review-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;

        .review-title {
          font-size: 15px;
          font-weight: 600;
          color: var(--el-text-color-primary);
        }
      }

      .review-body {
        margin-top: 16px;

        .review-comment {
          margin: 0;
          padding: 12px 16px;
          font-size: 14px;
          line-height: 1.7;
          color: var(--el-text-color-primary);
          background: var(--el-fill-color-light);
          border-radius: 8px;
        }

        .suggestion-list {
          margin-top: 16px;

          .suggestion-label {
            margin-bottom: 8px;
            font-size: 13px;
            font-weight: 600;
            color: var(--el-text-color-secondary);
          }

          // 建议复选框组：每条独占一行，长文本自动换行
          .suggestion-checks {
            display: flex;
            flex-direction: column;
            gap: 8px;

            .suggestion-check {
              height: auto;
              margin-right: 0;
              line-height: 1.6;
              white-space: normal;

              :deep(.el-checkbox__label) {
                font-size: 14px;
                color: var(--el-text-color-regular);
                white-space: normal;
              }
            }
          }

          // 采纳操作区
          .suggestion-actions {
            margin-top: 16px;
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 12px;

            .suggestion-count {
              font-size: 13px;
              color: var(--el-text-color-secondary);
            }
          }
        }
      }

      .review-empty {
        margin-top: 12px;
        font-size: 13px;
        line-height: 1.6;
        color: var(--el-text-color-secondary);
      }
    }

    .result-foot {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid var(--el-border-color-lighter);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;

      .result-foot-tip {
        font-size: 13px;
        color: var(--el-text-color-secondary);
      }
    }
  }
</style>
