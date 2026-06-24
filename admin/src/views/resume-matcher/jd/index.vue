<!-- 简历匹配工具 - JD 录入与解析页：粘贴岗位需求，AI 提取结构化岗位画像 -->
<template>
  <div class="jd-analyze">
    <!-- 未配置提示 -->
    <ElAlert
      v-if="!isConfigured"
      title="尚未配置大模型，无法解析。请先前往设置页填写接口信息。"
      type="warning"
      :closable="false"
      show-icon
      class="config-alert"
    >
      <template #default>
        尚未配置大模型，无法解析。
        <ElButton link type="primary" @click="goSettings">前往设置</ElButton>
      </template>
    </ElAlert>

    <div class="jd-columns">
      <!-- 左栏：JD 输入 -->
      <ElCard shadow="never" class="jd-card input-card">
        <div class="card-title">岗位需求（JD）</div>
        <div v-loading="recognizing" element-loading-text="正在识别截图文字…" class="textarea-wrap">
          <ElInput
            v-model="jdInput"
            type="textarea"
            :rows="16"
            maxlength="5000"
            show-word-limit
            placeholder="粘贴目标岗位的完整 JD（岗位职责 + 任职要求），也可直接粘贴截图自动识别文字"
            class="jd-textarea"
            @paste="handlePaste"
          />
        </div>
        <div class="input-actions">
          <ElButton
            type="primary"
            :loading="analyzing"
            :disabled="!isConfigured"
            @click="handleAnalyze"
          >
            解析岗位
          </ElButton>
          <ElButton
            :loading="recognizing"
            :disabled="!isConfigured || analyzing"
            @click="triggerUpload"
          >
            上传截图识别
          </ElButton>
          <ElButton :disabled="analyzing || recognizing" @click="handleClear">清空</ElButton>
          <!-- 隐藏的文件选择器：点击上方按钮触发 -->
          <input
            ref="fileInputRef"
            type="file"
            accept="image/*"
            class="hidden-file-input"
            @change="handleFileChange"
          />
        </div>
        <div class="input-tip">支持 Ctrl/Cmd+V 直接粘贴截图，或上传图片，识别文字后追加到上方</div>
      </ElCard>
      <!-- 右栏：解析结果画像 -->
      <ElCard shadow="never" class="jd-card result-card">
        <div class="card-title">岗位画像</div>
        <ElScrollbar v-if="jdAnalysis" class="result-scrollbar">
          <div class="result-block">
            <div class="block-label">岗位名称</div>
            <div class="job-title">{{ jdAnalysis.jobTitle }}</div>
          </div>

          <div v-if="jdAnalysis.keywords.length" class="result-block">
            <div class="block-label">核心关键词</div>
            <div class="tag-cloud">
              <ElTag
                v-for="(kw, i) in jdAnalysis.keywords"
                :key="`kw-${i}`"
                type="primary"
                class="tag-item"
              >
                {{ kw }}
              </ElTag>
            </div>
          </div>

          <div v-if="jdAnalysis.requiredSkills.length" class="result-block">
            <div class="block-label">硬技能要求</div>
            <div class="tag-cloud">
              <ElTag
                v-for="(skill, i) in jdAnalysis.requiredSkills"
                :key="`skill-${i}`"
                type="success"
                class="tag-item"
              >
                {{ skill }}
              </ElTag>
            </div>
          </div>

          <div v-if="jdAnalysis.responsibilities.length" class="result-block">
            <div class="block-label">职责要点</div>
            <ul class="point-list">
              <li v-for="(item, i) in jdAnalysis.responsibilities" :key="`resp-${i}`">
                {{ item }}
              </li>
            </ul>
          </div>

          <div v-if="jdAnalysis.niceToHave.length" class="result-block">
            <div class="block-label">加分项</div>
            <ul class="point-list">
              <li v-for="(item, i) in jdAnalysis.niceToHave" :key="`nice-${i}`">{{ item }}</li>
            </ul>
          </div>
        </ElScrollbar>

        <!-- 操作区：结构对齐左栏（按钮行 + 下方提示），保证与左侧按钮同一水平线 -->
        <template v-if="jdAnalysis">
          <div class="next-step-actions">
            <ElButton type="success" @click="goRewrite"> 下一步 → 智能改写 </ElButton>
          </div>
          <div class="next-step-tip">开始对齐简历内容</div>
        </template>

        <ElEmpty v-else description="粘贴 JD 并点击解析后，这里展示岗位画像" />
      </ElCard>
    </div>
  </div>
</template>

<script setup lang="ts">
  // JD 录入与解析页：粘贴岗位需求，调用大模型提取结构化岗位画像
  import { ref, onMounted } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { analyzeJd, recognizeImageText } from '@/api/resumeMatcher'

  defineOptions({ name: 'ResumeMatcherJd' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { isConfigured, jdAnalysis } = storeToRefs(store)

  // JD 输入文本（本地编辑态，确认解析后才入 store）
  const jdInput = ref<string>(store.jdText)
  const analyzing = ref(false)
  // 截图识别中
  const recognizing = ref(false)
  // 隐藏的文件选择器引用
  const fileInputRef = ref<HTMLInputElement>()

  // JD 文本框上限（与 maxlength 一致）
  const MAX_JD_LENGTH = 5000
  // 截图大小上限：10MB
  const MAX_IMAGE_SIZE = 10 * 1024 * 1024

  // 跳转设置页
  function goSettings(): void {
    router.push('/resume-matcher/settings')
  }

  // 跳转智能改写页
  function goRewrite(): void {
    router.push('/resume-matcher/rewrite')
  }

  // 将图片文件读为 base64 dataURL
  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        // readAsDataURL 正常返回 string，读取中断时可能为 null，需守卫
        if (typeof reader.result === 'string') {
          resolve(reader.result)
        } else {
          reject(new Error('图片读取失败，请重试'))
        }
      }
      reader.onerror = () => reject(new Error('图片读取失败，请重试'))
      reader.readAsDataURL(file)
    })
  }

  // 将识别出的文字追加到 JD 文本框（保留已有内容，超长截断）
  function appendRecognizedText(text: string): void {
    const existing = jdInput.value.trim()
    const merged = existing ? `${existing}\n${text}` : text
    if (merged.length > MAX_JD_LENGTH) {
      jdInput.value = merged.slice(0, MAX_JD_LENGTH)
      ElMessage.warning('识别内容较多，已截断至 5000 字上限')
    } else {
      jdInput.value = merged
    }
  }

  // 核心：校验并识别一张图片，写回文本框
  async function recognizeImageFile(file: File): Promise<void> {
    if (!isConfigured.value) {
      ElMessage.warning('尚未配置大模型，无法识别。请先前往设置页填写接口信息')
      return
    }
    if (!file.type.startsWith('image/')) {
      ElMessage.warning('仅支持图片格式的截图')
      return
    }
    if (file.size > MAX_IMAGE_SIZE) {
      ElMessage.warning('图片过大，请上传 10MB 以内的截图')
      return
    }

    recognizing.value = true
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const text = await recognizeImageText(store.llmConfig, dataUrl)
      appendRecognizedText(text)
      ElMessage.success('识别完成，已追加到 JD 文本框')
    } catch (error) {
      const message = error instanceof Error ? error.message : '识别失败，请重试'
      ElMessage.error(message)
    } finally {
      recognizing.value = false
    }
  }

  // 文本框粘贴：若剪贴板含图片则拦截走识别，否则放行默认文本粘贴
  function handlePaste(event: ClipboardEvent): void {
    const items = event.clipboardData?.items
    if (!items) return
    const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    // 阻止把图片二进制当文本粘进输入框
    event.preventDefault()
    void recognizeImageFile(file)
  }

  // 触发隐藏的文件选择器
  function triggerUpload(): void {
    fileInputRef.value?.click()
  }

  // 文件选择回调
  async function handleFileChange(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    if (file) {
      await recognizeImageFile(file)
    }
    // 清空，保证连续选同一文件也能再次触发 change
    input.value = ''
  }

  // 解析 JD
  async function handleAnalyze(): Promise<void> {
    const text = jdInput.value.trim()
    if (text.length < 20) {
      ElMessage.warning('JD 内容过短，请粘贴完整的岗位需求（至少 20 字）')
      return
    }

    analyzing.value = true
    try {
      const analysis = await analyzeJd(store.llmConfig, text)
      store.setJdAnalysis(text, analysis)
      ElMessage.success('解析完成')
    } catch (error) {
      const message = error instanceof Error ? error.message : '解析失败，请重试'
      ElMessage.error(message)
    } finally {
      analyzing.value = false
    }
  }

  // 清空输入与结果
  function handleClear(): void {
    jdInput.value = ''
    store.clearJd()
  }

  onMounted(() => {
    // 回填上次的 JD 原文
    jdInput.value = store.jdText
  })
</script>
<!-- PART_STYLE -->

<style scoped lang="scss">
  .jd-analyze {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .config-alert {
      flex-shrink: 0;
    }

    .jd-columns {
      flex: 1;
      display: flex;
      gap: 16px;
      overflow: hidden;
    }

    .jd-card {
      flex: 1;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;
      overflow: hidden;
      display: flex;
      gap: 12px;
      flex-direction: column;

      :deep(.el-card__body) {
        padding: 20px;
        height: 100%;
        display: flex;
        gap: 12px;
        flex-direction: column;
      }
    }

    .card-title {
      flex-shrink: 0;
      margin-bottom: 16px;
      font-size: 15px;
      font-weight: 600;
      color: var(--el-text-color-primary);
    }

    // 包裹文本框，承载识别 loading 遮罩
    .textarea-wrap {
      flex: 1;
      display: flex;
      gap: 12px;
      overflow: hidden;
    }

    .jd-textarea {
      flex: 1;

      :deep(.el-textarea__inner) {
        height: 100%;
        resize: none;
      }
    }

    .input-actions {
      flex-shrink: 0;
      margin-top: 16px;
      display: flex;
      gap: 12px;
      align-items: center;

      // 隐藏的原生文件选择器，仅通过按钮触发
      .hidden-file-input {
        display: none;
      }
    }

    // 操作区下方的辅助说明
    .input-tip {
      flex-shrink: 0;
      margin-top: 8px;
      font-size: 12px;
      line-height: 1.5;
      color: var(--el-text-color-secondary);
    }

    .result-scrollbar {
      flex: 1;
      overflow: hidden;
    }

    .result-block {
      margin-bottom: 20px;

      .block-label {
        margin-bottom: 8px;
        font-size: 13px;
        font-weight: 600;
        color: var(--el-text-color-secondary);
      }

      .job-title {
        font-size: 18px;
        font-weight: 600;
        color: var(--el-color-primary);
      }
    }

    .tag-cloud {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;

      .tag-item {
        margin: 0;
      }
    }

    .point-list {
      margin: 0;
      padding-left: 18px;

      li {
        margin-bottom: 6px;
        font-size: 14px;
        line-height: 1.6;
        color: var(--el-text-color-primary);
      }
    }

    // 右栏操作区：与左栏 input-actions 同样的 margin-top，使两侧按钮水平对齐
    .next-step-actions {
      flex-shrink: 0;
      margin-top: 16px;
      display: flex;
      justify-content: flex-end;
      align-items: center;
    }

    .next-step-tip {
      flex-shrink: 0;
      margin-top: 8px;
      font-size: 12px;
      line-height: 1.5;
      text-align: right;
      color: var(--el-text-color-secondary);
    }
  }
</style>
