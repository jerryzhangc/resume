<!-- 简历匹配工具 - 基础简历页：上传 Word/PDF/图片或粘贴文本，AI 结构化为改写基准 -->
<template>
  <div class="resume-base">
    <!-- 未配置提示 -->
    <ElAlert
      v-if="!isConfigured"
      title="尚未配置大模型，无法解析简历"
      type="warning"
      :closable="false"
      show-icon
      class="config-alert"
    >
      <template #default>
        <ElButton link type="primary" @click="goSettings">前往设置</ElButton>
      </template>
    </ElAlert>

    <div class="base-columns">
      <!-- 左栏：上传 / 粘贴 -->
      <ElCard shadow="never" class="base-card input-card">
        <div class="card-title">导入基础简历</div>
        <ElTabs v-model="activeTab" class="input-tabs">
          <!-- 上传文件 -->
          <ElTabPane label="上传文件" name="file">
            <ElUpload
              drag
              :auto-upload="false"
              :show-file-list="false"
              accept=".docx,.pdf,.png,.jpg,.jpeg"
              :disabled="!isConfigured || parsing"
              :on-change="handleFileSelect"
            >
              <div class="upload-inner">
                <ElIcon class="upload-icon"><UploadFilled /></ElIcon>
                <div class="upload-text">将文件拖到此处，或<em>点击上传</em></div>
                <div class="upload-hint">支持 Word(.docx) / PDF / 图片(.png/.jpg)，10MB 以内</div>
              </div>
            </ElUpload>
            <div v-if="pickedFileName" class="picked-file">
              <ElIcon><Document /></ElIcon>
              <span class="file-name">{{ pickedFileName }}</span>
            </div>
          </ElTabPane>
          <!-- 粘贴文本 -->
          <ElTabPane label="粘贴文本" name="text">
            <ElInput
              v-model="pastedText"
              type="textarea"
              :rows="14"
              maxlength="12000"
              show-word-limit
              placeholder="将简历全文粘贴到这里，再点击下方「解析简历」"
              :disabled="!isConfigured || parsing"
            />
          </ElTabPane>
        </ElTabs>

        <div class="input-actions">
          <ElButton
            type="primary"
            :loading="parsing"
            :disabled="!isConfigured || !canParse"
            @click="handleParse"
          >
            解析简历
          </ElButton>
          <ElButton :disabled="parsing" @click="handleReset">恢复默认模版</ElButton>
        </div>
        <div v-if="parsing" class="parsing-tip">{{ parsingStage }}</div>
        <!-- 解析完成后显示下一步引导 -->
        <div v-if="resumeSource !== 'default' && !parsing" class="next-tip">
          <ElIcon class="next-icon"><CircleCheck /></ElIcon>
          <span>简历已解析完成，</span>
          <ElButton link type="primary" @click="goJd">前往解析目标岗位 →</ElButton>
        </div>
        <div class="input-tip">
          解析后将作为智能改写的基准。锁定层（姓名/公司/时间/数字）改写时不会被修改。
        </div>
      </ElCard>

      <!-- 右栏：当前基础简历预览 -->
      <ElCard shadow="never" class="base-card preview-card">
        <div class="card-title">
          当前基础简历
          <ElTag :type="sourceTag.type" size="small" effect="light" class="source-tag">
            {{ sourceTag.text }}
          </ElTag>
        </div>
        <ElScrollbar class="preview-scrollbar">
          <div class="resume-brief">
            <!-- 基本信息 -->
            <div class="brief-header">
              <span class="brief-name">{{ baseResume.baseInfo.name }}</span>
              <span class="brief-contact">
                {{ baseResume.baseInfo.phone }}
                <template v-if="baseResume.baseInfo.email">
                  | {{ baseResume.baseInfo.email }}
                </template>
              </span>
            </div>

            <!-- 自我评价 -->
            <section v-if="baseResume.summary" class="brief-section">
              <div class="brief-label">自我评价</div>
              <p class="brief-summary">{{ baseResume.summary }}</p>
            </section>

            <!-- 工作经历 -->
            <section v-if="baseResume.workExperiences.length" class="brief-section">
              <div class="brief-label">工作经历（{{ baseResume.workExperiences.length }}）</div>
              <div
                v-for="(work, wi) in baseResume.workExperiences"
                :key="`work-${wi}`"
                class="brief-item"
              >
                <div class="item-head">
                  <span class="item-company">{{ work.company }}</span>
                  <span class="item-meta">{{ work.period }} · {{ work.title }}</span>
                </div>
                <div class="item-tags">
                  <ElTag
                    v-for="(b, bi) in work.bullets"
                    :key="`wb-${wi}-${bi}`"
                    size="small"
                    class="brief-tag"
                  >
                    {{ b.tag }}
                  </ElTag>
                </div>
              </div>
            </section>

            <!-- 项目经历 -->
            <section v-if="baseResume.projectExperiences.length" class="brief-section">
              <div class="brief-label">项目经历（{{ baseResume.projectExperiences.length }}）</div>
              <div
                v-for="(proj, pi) in baseResume.projectExperiences"
                :key="`proj-${pi}`"
                class="brief-item"
              >
                <div class="item-company">{{ proj.name }}</div>
              </div>
            </section>

            <!-- 教育背景 -->
            <section v-if="baseResume.education.school" class="brief-section">
              <div class="brief-label">教育背景</div>
              <div class="brief-edu">
                {{ baseResume.education.period }} · {{ baseResume.education.school }} ·
                {{ baseResume.education.major }} · {{ baseResume.education.degree }}
              </div>
            </section>

            <!-- 个人技能 -->
            <section v-if="baseResume.skills.length" class="brief-section">
              <div class="brief-label">个人技能</div>
              <div class="item-tags">
                <ElTag
                  v-for="(s, si) in baseResume.skills"
                  :key="`skill-${si}`"
                  size="small"
                  type="success"
                  class="brief-tag"
                >
                  {{ s.tag }}
                </ElTag>
              </div>
            </section>
          </div>
        </ElScrollbar>
        <div class="preview-foot">
          <ElButton type="primary" plain :icon="ArrowRight" @click="goJd"
            >下一步：解析岗位</ElButton
          >
        </div>
      </ElCard>
    </div>
  </div>
</template>
<script setup lang="ts">
  // 基础简历页：上传文件或粘贴文本，调大模型结构化为改写基准
  import { ref, computed } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage } from 'element-plus'
  import type { UploadFile } from 'element-plus'
  import { UploadFilled, Document, ArrowRight, CircleCheck } from '@element-plus/icons-vue'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { parseResumeText, recognizeImageText } from '@/api/resumeMatcher'
  import {
    extractTextFromFile,
    detectFileKind,
    MAX_RESUME_FILE_SIZE
  } from '@/utils/resume/fileExtract'
  import type { ResumeSource } from '@/types/resumeMatcher'

  defineOptions({ name: 'ResumeMatcherBase' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { isConfigured, baseResume, resumeSource } = storeToRefs(store)

  // 当前输入模式：file=上传文件 / text=粘贴文本
  const activeTab = ref<'file' | 'text'>('file')
  // 粘贴的简历文本
  const pastedText = ref<string>('')
  // 已选文件对象（待解析）
  const pickedFile = ref<File | null>(null)
  // 已选文件名（展示用）
  const pickedFileName = ref<string>('')
  // 解析中状态
  const parsing = ref(false)
  // 解析阶段文案（提取文字 / 结构化中）
  const parsingStage = ref<string>('')

  // 来源标签：默认模版 / 已上传 / 已粘贴
  const sourceTag = computed<{ text: string; type: 'info' | 'success' }>(() => {
    if (resumeSource.value === 'uploaded') return { text: '已上传解析', type: 'success' }
    if (resumeSource.value === 'pasted') return { text: '已粘贴解析', type: 'success' }
    return { text: '默认模版', type: 'info' }
  })

  // 是否具备解析条件（按当前 Tab 判断）
  const canParse = computed<boolean>(() => {
    if (parsing.value) return false
    return activeTab.value === 'file' ? !!pickedFile.value : pastedText.value.trim().length >= 30
  })

  // 跳转设置页
  function goSettings(): void {
    router.push('/resume-matcher/settings')
  }

  // 跳转 JD 解析页
  function goJd(): void {
    router.push('/resume-matcher/analyze')
  }
  // 文件选择（ElUpload auto-upload=false，change 时仅记录文件，不自动上传）
  function handleFileSelect(uploadFile: UploadFile): void {
    const file = uploadFile.raw
    if (!file) return
    // 外部输入校验：类型与大小
    const kind = detectFileKind(file)
    if (kind === 'unsupported') {
      ElMessage.warning('暂不支持该文件类型，请上传 Word(.docx)、PDF 或图片')
      return
    }
    if (file.size > MAX_RESUME_FILE_SIZE) {
      ElMessage.warning('文件过大，请上传 10MB 以内的文件')
      return
    }
    pickedFile.value = file
    pickedFileName.value = file.name
  }

  // 将图片文件读为 base64 dataURL（供 OCR）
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

  // 从已选文件提取纯文本：图片走 OCR，docx/pdf 走文本提取
  async function extractFromPickedFile(file: File): Promise<string> {
    if (detectFileKind(file) === 'image') {
      parsingStage.value = '正在识别图片文字…'
      const dataUrl = await readFileAsDataUrl(file)
      return recognizeImageText(store.llmConfig, dataUrl)
    }
    parsingStage.value = '正在提取文件文字…'
    return extractTextFromFile(file)
  }

  // 解析简历：提取文本 → 大模型结构化 → 存为基准
  async function handleParse(): Promise<void> {
    if (!isConfigured.value || !canParse.value) return

    parsing.value = true
    try {
      let rawText = ''
      let source: ResumeSource = 'pasted'
      if (activeTab.value === 'file' && pickedFile.value) {
        rawText = await extractFromPickedFile(pickedFile.value)
        source = 'uploaded'
      } else {
        rawText = pastedText.value.trim()
        source = 'pasted'
      }

      parsingStage.value = '正在结构化解析简历…'
      // 超长简历仅解析前段，提示用户避免静默丢失经历
      if (rawText.length > 12000) {
        ElMessage.warning('简历内容较长，仅解析前 12000 字，建议精简后重试')
      }
      const resume = await parseResumeText(store.llmConfig, rawText)
      store.setBaseResume(resume, source)
      ElMessage.success('简历解析完成，已设为改写基准')
    } catch (error) {
      const message = error instanceof Error ? error.message : '解析失败，请重试'
      ElMessage.error(message)
    } finally {
      parsing.value = false
      parsingStage.value = ''
    }
  }

  // 恢复默认模版
  function handleReset(): void {
    store.resetBaseResume()
    pickedFile.value = null
    pickedFileName.value = ''
    pastedText.value = ''
    ElMessage.success('已恢复为默认简历模版')
  }
</script>

<style scoped lang="scss">
  .resume-base {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .config-alert {
      flex-shrink: 0;
    }

    .base-columns {
      flex: 1;
      display: flex;
      gap: 16px;
      overflow: hidden;
    }

    .base-card {
      flex: 1;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;
      overflow: hidden;
      display: flex;
      flex-direction: column;

      :deep(.el-card__body) {
        padding: 20px;
        height: 100%;
        display: flex;
        flex-direction: column;
      }
    }

    .card-title {
      flex-shrink: 0;
      margin-bottom: 16px;
      font-size: 15px;
      font-weight: 600;
      color: var(--el-text-color-primary);
      display: flex;
      align-items: center;

      .source-tag {
        margin-left: 10px;
      }
    }

    .input-tabs {
      flex-shrink: 0;
    }

    // 上传拖拽区内部布局
    .upload-inner {
      padding: 12px 0;

      .upload-icon {
        font-size: 42px;
        color: var(--el-text-color-placeholder);
      }

      .upload-text {
        margin-top: 8px;
        font-size: 14px;
        color: var(--el-text-color-regular);

        em {
          color: var(--el-color-primary);
          font-style: normal;
        }
      }

      .upload-hint {
        margin-top: 6px;
        font-size: 12px;
        color: var(--el-text-color-secondary);
      }
    }

    // 已选文件展示
    .picked-file {
      margin-top: 12px;
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 8px 12px;
      font-size: 13px;
      color: var(--el-text-color-regular);
      background: var(--el-fill-color-light);
      border-radius: 8px;

      .file-name {
        word-break: break-all;
      }
    }

    .input-actions {
      flex-shrink: 0;
      margin-top: 16px;
      display: flex;
      align-items: center;
      gap: 12px;
    }

    // 解析完成后的下一步引导
    .next-tip {
      flex-shrink: 0;
      margin-top: 12px;
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      color: var(--el-color-success);

      .next-icon {
        font-size: 15px;
      }
    }

    // 解析阶段提示
    .parsing-tip {
      flex-shrink: 0;
      margin-top: 12px;
      font-size: 13px;
      color: var(--el-color-primary);
    }

    .input-tip {
      flex-shrink: 0;
      margin-top: 8px;
      font-size: 12px;
      line-height: 1.5;
      color: var(--el-text-color-secondary);
    }

    .preview-scrollbar {
      flex: 1;
      overflow: hidden;
    }

    .preview-foot {
      flex-shrink: 0;
      margin-top: 16px;
      padding-top: 16px;
      border-top: 1px solid var(--el-border-color-lighter);
    }

    // 简历摘要预览
    .resume-brief {
      .brief-header {
        margin-bottom: 16px;
        padding-bottom: 12px;
        border-bottom: 1px solid var(--el-border-color-lighter);

        .brief-name {
          font-size: 18px;
          font-weight: 700;
          color: var(--el-text-color-primary);
        }

        .brief-contact {
          margin-left: 12px;
          font-size: 13px;
          color: var(--el-text-color-secondary);
        }
      }

      .brief-section {
        margin-bottom: 18px;

        .brief-label {
          margin-bottom: 8px;
          font-size: 13px;
          font-weight: 600;
          color: var(--el-color-primary);
        }

        .brief-summary {
          margin: 0;
          font-size: 13px;
          line-height: 1.7;
          color: var(--el-text-color-regular);
        }
      }

      .brief-item {
        margin-bottom: 12px;

        .item-head {
          display: flex;
          flex-wrap: wrap;
          align-items: baseline;
          gap: 10px;
        }

        .item-company {
          font-size: 14px;
          font-weight: 600;
          color: var(--el-text-color-primary);
        }

        .item-meta {
          font-size: 12px;
          color: var(--el-text-color-secondary);
        }

        .item-tags {
          margin-top: 6px;
          display: flex;
          flex-wrap: wrap;
          gap: 6px;

          .brief-tag {
            margin: 0;
          }
        }
      }

      .brief-edu {
        font-size: 13px;
        color: var(--el-text-color-regular);
      }

      .item-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;

        .brief-tag {
          margin: 0;
        }
      }
    }
  }
</style>
