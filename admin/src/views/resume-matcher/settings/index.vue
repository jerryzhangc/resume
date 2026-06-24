<!-- 简历匹配工具 - 设置页：配置大模型接口地址、密钥、模型名 -->
<template>
  <div class="resume-settings">
    <ElScrollbar class="settings-scrollbar">
      <ElCard shadow="never" class="settings-card">
        <!-- 配置状态提示 -->
        <ElAlert
          :title="
            isConfigured
              ? '已配置大模型，可正常使用智能匹配功能'
              : '尚未配置大模型，请填写以下信息后保存'
          "
          :type="isConfigured ? 'success' : 'warning'"
          :closable="false"
          show-icon
          class="status-alert"
        />

        <!-- 安全提示 -->
        <ElAlert
          title="API Key 仅保存在本地浏览器，不会上传至任何服务器。请勿在公共设备上保存密钥。"
          type="info"
          :closable="false"
          show-icon
          class="security-alert"
        />

        <!-- 配置表单 -->
        <ElForm
          ref="formRef"
          :model="form"
          :rules="rules"
          label-width="120px"
          class="settings-form"
        >
          <ElFormItem label="模型厂商" prop="provider">
            <ElSelect
              v-model="form.provider"
              placeholder="请选择大模型厂商"
              class="provider-select"
              @change="handleProviderChange"
            >
              <ElOption
                v-for="item in providerPresets"
                :key="item.value"
                :label="item.label"
                :value="item.value"
              />
            </ElSelect>
            <div class="field-tip">选择厂商后自动带出接口地址与示例模型名，均可手动修改</div>
          </ElFormItem>

          <ElFormItem label="接口地址" prop="baseURL">
            <ElInput v-model="form.baseURL" placeholder="如 https://api.openai.com/v1" clearable />
            <div class="field-tip">
              OpenAI 兼容协议的 baseURL
              <ElButton v-if="currentPreset.apiKeyUrl" link type="primary" @click="openApiKeyUrl">
                前往 {{ currentPreset.label }} 申请 Key
              </ElButton>
            </div>
          </ElFormItem>

          <ElFormItem label="API Key" prop="apiKey">
            <ElInput
              v-model="form.apiKey"
              type="password"
              placeholder="请输入 API Key"
              show-password
              clearable
            />
          </ElFormItem>
          <ElFormItem label="模型名称" prop="model">
            <ElInput v-model="form.model" :placeholder="currentPreset.modelPlaceholder" clearable />
            <div class="field-tip">要调用的模型标识，需与所选接口支持的模型一致</div>
          </ElFormItem>

          <ElFormItem>
            <div class="form-actions">
              <ElButton type="primary" :loading="saving" @click="handleSave">保存配置</ElButton>
              <ElButton :loading="testing" @click="handleTest">测试连接</ElButton>
              <ElButton @click="handleReset">重置</ElButton>
            </div>
          </ElFormItem>
        </ElForm>
      </ElCard>
    </ElScrollbar>
  </div>
</template>

<script setup lang="ts">
  // 设置页：配置并测试大模型接口
  import { reactive, ref, computed, onMounted } from 'vue'
  import type { FormInstance, FormRules } from 'element-plus'
  import { ElMessage } from 'element-plus'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import { testConnection } from '@/api/resumeMatcher'
  import type { LlmConfig, LlmProvider } from '@/types/resumeMatcher'
  import { PROVIDER_PRESETS, getProviderPreset } from '@/data/llmProviders'

  defineOptions({ name: 'ResumeMatcherSettings' })

  const store = useResumeMatcherStore()
  const { isConfigured } = storeToRefs(store)

  const formRef = ref<FormInstance>()
  const saving = ref(false)
  const testing = ref(false)

  // 厂商预设列表
  const providerPresets = PROVIDER_PRESETS

  // 表单数据
  const form = reactive<LlmConfig>({
    provider: 'custom',
    baseURL: '',
    apiKey: '',
    model: ''
  })

  // 当前选中厂商的预设（用于占位提示、申请 Key 链接）
  const currentPreset = computed(() => getProviderPreset(form.provider))

  // 校验规则
  const rules: FormRules<LlmConfig> = {
    provider: [{ required: true, message: '请选择模型厂商', trigger: 'change' }],
    baseURL: [
      { required: true, message: '请输入接口地址', trigger: 'blur' },
      {
        validator: (_rule, value: string, callback) => {
          if (!/^https?:\/\/.+/.test((value || '').trim())) {
            callback(new Error('请输入合法的 URL（以 http:// 或 https:// 开头）'))
          } else {
            callback()
          }
        },
        trigger: 'blur'
      }
    ],
    apiKey: [{ required: true, message: '请输入 API Key', trigger: 'blur' }],
    model: [{ required: true, message: '请输入模型名称', trigger: 'blur' }]
  }

  // 切换厂商：带出预设的接口地址与示例模型名（不预填 Key）
  function handleProviderChange(provider: LlmProvider): void {
    const preset = getProviderPreset(provider)
    // 自定义不覆盖用户已填内容；其余厂商带出预设地址与模型名
    if (provider !== 'custom') {
      form.baseURL = preset.baseURL
      form.model = preset.defaultModel
    }
    formRef.value?.clearValidate(['baseURL', 'model'])
  }

  // 打开厂商申请 Key 的官方页面
  function openApiKeyUrl(): void {
    if (currentPreset.value.apiKeyUrl) {
      window.open(currentPreset.value.apiKeyUrl, '_blank', 'noopener,noreferrer')
    }
  }

  // 从 store 回填表单
  function fillFromStore(): void {
    form.provider = store.llmConfig.provider || 'custom'
    form.baseURL = store.llmConfig.baseURL
    form.apiKey = store.llmConfig.apiKey
    form.model = store.llmConfig.model
  }

  // 保存配置
  async function handleSave(): Promise<void> {
    if (!formRef.value) return
    saving.value = true
    try {
      await formRef.value.validate()
      store.setLlmConfig({ ...form })
      ElMessage.success('配置已保存')
    } catch {
      // 校验未通过，错误由表单内联展示
    } finally {
      saving.value = false
    }
  }

  // 测试连接
  async function handleTest(): Promise<void> {
    if (!formRef.value) return
    testing.value = true
    try {
      await formRef.value.validate()
      const result = await testConnection({ ...form })
      if (result.ok) {
        ElMessage.success(result.message)
      } else {
        ElMessage.error(result.message)
      }
    } catch {
      // 校验未通过，错误由表单内联展示
    } finally {
      testing.value = false
    }
  }

  // 重置为已保存的配置
  function handleReset(): void {
    fillFromStore()
    formRef.value?.clearValidate()
  }

  onMounted(() => {
    fillFromStore()
  })
</script>
<!-- PART_STYLE -->

<style scoped lang="scss">
  .resume-settings {
    height: 100%;

    .settings-scrollbar {
      height: 100%;

      :deep(.el-scrollbar__view) {
        padding-bottom: 20px;
      }
    }

    .settings-card {
      // 撑满整行，与导出/预览页保持一致
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 20px;
      }
    }

    .status-alert {
      margin-bottom: 12px;
    }

    .security-alert {
      margin-bottom: 20px;
    }

    .settings-form {
      .provider-select {
        width: 100%;
      }

      .field-tip {
        width: 100%;
        margin-top: 4px;
        font-size: 12px;
        line-height: 1.5;
        color: var(--el-text-color-secondary);
      }
    }

    .form-actions {
      display: flex;
      gap: 12px;
    }
  }
</style>
