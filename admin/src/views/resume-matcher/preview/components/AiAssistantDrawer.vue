<!-- 预览微调页 - AI 助手：左下角浮动对话框（无遮罩，可一边点选字段一边对话），让 AI 局部润色 -->
<template>
  <Teleport to="body">
    <!-- 无遮罩浮动面板：不阻挡背景，便于随时点选简历字段切换润色目标 -->
    <div v-if="visible" class="ai-float-panel">
      <!-- 标题栏 -->
      <div class="panel-header">
        <span class="panel-title">AI 润色助手</span>
        <ElButton link :icon="Close" class="panel-close" @click="emit('update:visible', false)" />
      </div>

      <div class="ai-assistant">
        <!-- 当前字段提示 -->
        <div class="field-bar">
          <template v-if="activeField">
            <span class="field-bar-label">当前编辑</span>
            <ElTag type="primary" effect="light" class="field-bar-tag">
              {{ activeField.label }}
            </ElTag>
          </template>
          <span v-else class="field-bar-empty">先在左侧点选一段可编辑内容，再来这里让 AI 润色</span>
        </div>

        <!-- 对话消息区 -->
        <ElScrollbar ref="scrollRef" class="msg-scroll">
          <ElEmpty
            v-if="!messages.length"
            :image-size="80"
            description="描述你想怎么改，或粘贴截图说明，AI 会给出润色结果"
          />
          <div v-for="(msg, mi) in messages" :key="`msg-${mi}`" class="msg-row" :class="msg.role">
            <!-- 用户消息：可含截图缩略图 + 文字 -->
            <div v-if="msg.role === 'user'" class="bubble user-bubble">
              <img v-if="msg.image" :src="msg.image" alt="截图" class="bubble-image" />
              <div v-if="msg.text" class="bubble-text">{{ msg.text }}</div>
            </div>
            <!-- AI 润色结果：展示文本 + 采纳按钮 -->
            <div v-else class="bubble ai-bubble">
              <div class="bubble-text">{{ msg.text }}</div>
              <div v-if="msg.adoptable" class="bubble-actions">
                <ElButton v-if="!msg.adopted" type="success" size="small" @click="handleAdopt(msg)">
                  采纳写入
                </ElButton>
                <ElTag v-else type="success" size="small" effect="plain">已采纳</ElTag>
              </div>
            </div>
          </div>
          <!-- 润色进行中 -->
          <div v-if="polishing" class="msg-row assistant">
            <div class="bubble ai-bubble loading-bubble">AI 正在润色…</div>
          </div>
        </ElScrollbar>
        <!-- 底部输入区 -->
        <div class="input-area">
          <!-- 待发送截图预览 -->
          <div v-if="pendingImage" class="pending-image">
            <img :src="pendingImage" alt="待发送截图" class="pending-thumb" />
            <ElButton link type="danger" size="small" @click="clearImage">移除截图</ElButton>
          </div>
          <ElInput
            v-model="instruction"
            type="textarea"
            :rows="3"
            maxlength="500"
            resize="none"
            placeholder="描述想怎么改，如「更突出 AIoT 经验」「精简成两句」；可 Ctrl/Cmd+V 粘贴截图"
            @paste="handlePaste"
            @keydown.enter.exact.prevent="handlePolish"
          />
          <div class="input-actions">
            <ElButton :icon="Picture" :disabled="polishing" @click="triggerUpload">截图</ElButton>
            <ElButton
              type="primary"
              :loading="polishing"
              :disabled="!activeField"
              @click="handlePolish"
            >
              润色
            </ElButton>
            <input
              ref="fileInputRef"
              type="file"
              accept="image/*"
              class="hidden-file-input"
              @change="handleFileChange"
            />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script lang="ts">
  /** 当前聚焦的可编辑字段：用闭包读写，抽屉无需感知字段路径 */
  export interface ActiveField {
    /** 字段展示名，如「自我评价」「需求梳理」 */
    label: string
    /** 读取该字段最新文本 */
    get: () => string
    /** 写回润色后的文本 */
    set: (value: string) => void
  }
</script>

<script setup lang="ts">
  // AI 润色助手抽屉：针对当前选中的改写层字段，结合文字指令/截图调用大模型局部润色
  import { ref, nextTick, watch } from 'vue'
  import { ElMessage, ElScrollbar } from 'element-plus'
  import { Picture, Close } from '@element-plus/icons-vue'
  import { polishField } from '@/api/resumeMatcher'
  import type { LlmConfig, JdAnalysis } from '@/types/resumeMatcher'

  /** 抽屉内的一条对话消息 */
  interface AssistantMessage {
    role: 'user' | 'assistant'
    /** 文本内容 */
    text: string
    /** 用户消息携带的截图（base64 dataURL） */
    image?: string
    /** AI 消息是否可采纳写入 */
    adoptable?: boolean
    /** AI 消息是否已被采纳 */
    adopted?: boolean
  }

  const props = defineProps<{
    visible: boolean
    activeField: ActiveField | null
    config: LlmConfig
    isConfigured: boolean
    jdAnalysis: JdAnalysis | null
  }>()

  const emit = defineEmits<{
    'update:visible': [value: boolean]
  }>()

  // 截图大小上限：10MB（与 OCR 一致）
  const MAX_IMAGE_SIZE = 10 * 1024 * 1024
  // 对话消息上限，超出时丢弃最早的，控制内存与渲染
  const MAX_MESSAGES = 20

  const instruction = ref('')
  const polishing = ref(false)
  const messages = ref<AssistantMessage[]>([])
  // 待发送的截图 dataURL
  const pendingImage = ref('')
  const fileInputRef = ref<HTMLInputElement>()
  const scrollRef = ref<InstanceType<typeof ElScrollbar>>()

  // 切换字段时清空上一段的对话，避免把别的字段结果误采纳到当前字段
  watch(
    () => props.activeField,
    () => {
      messages.value = []
      instruction.value = ''
      pendingImage.value = ''
    }
  )

  // 滚动到消息底部
  function scrollToBottom(): void {
    void nextTick(() => {
      scrollRef.value?.setScrollTop(999999)
    })
  }

  // 追加消息并维持长度上限
  function pushMessage(msg: AssistantMessage): void {
    messages.value.push(msg)
    if (messages.value.length > MAX_MESSAGES) {
      messages.value.splice(0, messages.value.length - MAX_MESSAGES)
    }
    scrollToBottom()
  }

  // 将图片文件读为 base64 dataURL
  function readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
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

  // 校验并暂存一张截图
  async function stageImage(file: File): Promise<void> {
    if (!file.type.startsWith('image/')) {
      ElMessage.warning('仅支持图片格式的截图')
      return
    }
    if (file.size > MAX_IMAGE_SIZE) {
      ElMessage.warning('图片过大，请上传 10MB 以内的截图')
      return
    }
    try {
      pendingImage.value = await readFileAsDataUrl(file)
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : '图片读取失败，请重试')
    }
  }

  // 粘贴：剪贴板含图片则暂存，否则放行默认文本粘贴
  function handlePaste(event: ClipboardEvent): void {
    const items = event.clipboardData?.items
    if (!items) return
    const imageItem = Array.from(items).find((item) => item.type.startsWith('image/'))
    if (!imageItem) return
    const file = imageItem.getAsFile()
    if (!file) return
    event.preventDefault()
    void stageImage(file)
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
      await stageImage(file)
    }
    input.value = ''
  }

  // 移除待发送截图
  function clearImage(): void {
    pendingImage.value = ''
  }

  // 执行润色：组装入参调用大模型，结果作为可采纳的 AI 消息追加
  async function handlePolish(): Promise<void> {
    if (!props.isConfigured) {
      ElMessage.warning('尚未配置大模型，请先前往模型配置页填写接口信息')
      return
    }
    const field = props.activeField
    if (!field) {
      ElMessage.warning('请先在左侧点选一段可编辑内容')
      return
    }
    const text = instruction.value.trim()
    if (!text) {
      ElMessage.warning('请先描述你希望如何修改这段内容')
      return
    }
    const currentText = field.get().trim()
    if (!currentText) {
      ElMessage.warning('当前字段内容为空，无需润色')
      return
    }

    const sentImage = pendingImage.value
    // 先回显用户消息
    pushMessage({ role: 'user', text, image: sentImage || undefined })
    instruction.value = ''
    pendingImage.value = ''

    polishing.value = true
    try {
      const polished = await polishField(props.config, {
        fieldLabel: field.label,
        currentText,
        instruction: text,
        imageDataUrl: sentImage || undefined,
        context: {
          jobTitle: props.jdAnalysis?.jobTitle,
          keywords: props.jdAnalysis?.keywords
        }
      })
      pushMessage({ role: 'assistant', text: polished, adoptable: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : '润色失败，请重试'
      pushMessage({ role: 'assistant', text: `润色失败：${message}` })
    } finally {
      polishing.value = false
    }
  }

  // 采纳：把 AI 润色结果写回当前字段
  function handleAdopt(msg: AssistantMessage): void {
    const field = props.activeField
    if (!field) {
      ElMessage.warning('当前没有选中字段，无法写入')
      return
    }
    field.set(msg.text)
    msg.adopted = true
    ElMessage.success('已写入并重算匹配度')
  }
</script>

<style scoped lang="scss">
  // 右下角浮动面板：固定定位、无遮罩，不阻挡背景操作
  .ai-float-panel {
    position: fixed;
    right: 20px;
    bottom: 20px;
    z-index: 2000;
    width: 400px;
    // 限定高度，超出由内部消息区滚动；不超过视口
    height: 600px;
    max-height: calc(100vh - 40px);
    display: flex;
    flex-direction: column;
    background: var(--el-bg-color);
    border: 1px solid var(--el-border-color-light);
    border-radius: 12px;
    box-shadow: 0 8px 32px rgb(0 0 0 / 16%);
    overflow: hidden;
  }

  // 标题栏
  .panel-header {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 14px 16px;
    border-bottom: 1px solid var(--el-border-color-light);

    .panel-title {
      font-size: 15px;
      font-weight: 600;
      color: var(--el-text-color-primary);
    }

    .panel-close {
      font-size: 18px;
      color: var(--el-text-color-secondary);
    }
  }

  .ai-assistant {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 16px;
  }

  // 当前字段提示条
  .field-bar {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 12px;
    background: var(--el-fill-color-light);
    border-radius: 8px;

    .field-bar-label {
      font-size: 13px;
      color: var(--el-text-color-secondary);
    }

    .field-bar-tag {
      font-weight: 600;
    }

    .field-bar-empty {
      font-size: 13px;
      line-height: 1.5;
      color: var(--el-text-color-secondary);
    }
  }

  // 对话消息滚动区
  .msg-scroll {
    flex: 1;
    overflow: hidden;

    :deep(.el-scrollbar__view) {
      display: flex;
      flex-direction: column;
      gap: 12px;
      padding: 4px;
    }
  }

  .msg-row {
    display: flex;

    &.user {
      justify-content: flex-end;
    }

    &.assistant {
      justify-content: flex-start;
    }
  }

  // 消息气泡
  .bubble {
    max-width: 85%;
    padding: 10px 12px;
    border-radius: 10px;
    font-size: 14px;
    line-height: 1.6;
    word-break: break-word;
    white-space: pre-wrap;

    .bubble-text {
      color: var(--el-text-color-primary);
    }
  }

  .user-bubble {
    background: var(--el-color-primary-light-9);
    border: 1px solid var(--el-color-primary-light-7);
  }

  .ai-bubble {
    background: var(--el-fill-color-light);
  }

  .loading-bubble {
    color: var(--el-text-color-secondary);
  }

  // 用户消息内的截图缩略图
  .bubble-image {
    display: block;
    max-width: 100%;
    max-height: 160px;
    margin-bottom: 6px;
    border-radius: 6px;
    object-fit: contain;
  }

  // AI 结果的采纳操作
  .bubble-actions {
    margin-top: 8px;
    display: flex;
    justify-content: flex-end;
  }

  // 底部输入区
  .input-area {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 12px;
    border-top: 1px solid var(--el-border-color-light);
  }

  // 待发送截图预览
  .pending-image {
    display: flex;
    align-items: center;
    gap: 8px;

    .pending-thumb {
      width: 48px;
      height: 48px;
      border-radius: 6px;
      object-fit: cover;
      border: 1px solid var(--el-border-color-light);
    }
  }

  .input-actions {
    display: flex;
    justify-content: flex-end;
    gap: 12px;

    // 隐藏的原生文件选择器，仅通过按钮触发
    .hidden-file-input {
      display: none;
    }
  }
</style>
