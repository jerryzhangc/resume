<!-- 简历匹配工具 - 改写记录页：归档历次改写，支持查看、补填公司、重新载入、删除 -->
<template>
  <div class="resume-records">
    <!-- 顶部操作栏 -->
    <ElCard shadow="never" class="records-bar">
      <div class="bar-row">
        <div class="bar-info">
          <span class="bar-title">改写记录</span>
          <span class="bar-count">共 {{ rewriteRecords.length }} 条</span>
        </div>
        <ElButton
          v-if="rewriteRecords.length"
          type="danger"
          plain
          :icon="Delete"
          @click="handleClearAll"
        >
          清空全部
        </ElButton>
      </div>
      <div class="bar-tip">每次智能改写完成后自动归档，记录目标公司、岗位、评分与简历快照。</div>
    </ElCard>

    <!-- 记录列表 -->
    <ElScrollbar v-if="rewriteRecords.length" class="records-scrollbar">
      <div class="record-list">
        <ElCard v-for="rec in rewriteRecords" :key="rec.id" shadow="never" class="record-item">
          <div class="record-main">
            <div class="record-head">
              <span class="record-job">{{ rec.jobTitle || '未识别岗位' }}</span>
              <ElTag :type="rec.reached ? 'success' : 'warning'" size="small" effect="light">
                {{ rec.score }} 分 · {{ rec.reached ? '已达标' : '未达标' }}
              </ElTag>
            </div>
            <div class="record-meta">
              <span class="meta-company">
                <ElIcon><OfficeBuilding /></ElIcon>
                {{ rec.company || '未指定公司' }}
              </span>
              <span class="meta-time">{{ formatTime(rec.createdAt) }}</span>
            </div>
          </div>
          <div class="record-actions">
            <ElButton link type="primary" @click="openDetail(rec)">详情</ElButton>
            <ElButton link type="primary" @click="openCompanyEdit(rec)">补填公司</ElButton>
            <ElButton link type="primary" @click="handleLoad(rec)">重新载入</ElButton>
            <ElButton link type="danger" @click="handleRemove(rec)">删除</ElButton>
          </div>
        </ElCard>
      </div>
    </ElScrollbar>

    <!-- 空状态 -->
    <ElEmpty v-else description="暂无改写记录，完成一次智能改写后会自动归档" class="empty-block" />

    <!-- 详情弹窗 -->
    <ElDialog v-model="detailVisible" title="改写记录详情" width="640px">
      <div v-if="activeRecord" class="detail-body">
        <div class="detail-row">
          <span class="detail-label">目标岗位</span>
          <span class="detail-value">{{ activeRecord.jobTitle || '未识别岗位' }}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">目标公司</span>
          <span class="detail-value">{{ activeRecord.company || '未指定公司' }}</span>
        </div>
        <div class="detail-row">
          <span class="detail-label">综合评分</span>
          <span class="detail-value">
            {{ activeRecord.score }} 分 · {{ activeRecord.reached ? '已达标' : '未达标' }}
          </span>
        </div>
        <div class="detail-row">
          <span class="detail-label">归档时间</span>
          <span class="detail-value">{{ formatTime(activeRecord.createdAt) }}</span>
        </div>
        <div v-if="activeRecord.jdAnalysis.keywords.length" class="detail-block">
          <span class="detail-label">岗位关键词</span>
          <div class="detail-tags">
            <ElTag
              v-for="(kw, i) in activeRecord.jdAnalysis.keywords"
              :key="`dkw-${i}`"
              size="small"
              class="detail-tag"
            >
              {{ kw }}
            </ElTag>
          </div>
        </div>
        <div v-if="activeRecord.jdText" class="detail-block">
          <span class="detail-label">JD 原文</span>
          <p class="detail-jd">{{ activeRecord.jdText }}</p>
        </div>
      </div>
    </ElDialog>

    <!-- 补填公司弹窗 -->
    <ElDialog v-model="companyVisible" title="补填目标公司" width="420px">
      <ElInput
        v-model="companyInput"
        maxlength="60"
        show-word-limit
        placeholder="请输入目标公司名称"
      />
      <template #footer>
        <ElButton @click="companyVisible = false">取消</ElButton>
        <ElButton type="primary" @click="confirmCompany">保存</ElButton>
      </template>
    </ElDialog>
  </div>
</template>

<script setup lang="ts">
  // 改写记录页：展示归档记录，支持详情查看、补填公司、重新载入、删除
  import { ref } from 'vue'
  import { useRouter } from 'vue-router'
  import { ElMessage, ElMessageBox } from 'element-plus'
  import { Delete, OfficeBuilding } from '@element-plus/icons-vue'
  import { storeToRefs } from 'pinia'
  import { useResumeMatcherStore } from '@/store/modules/resumeMatcher'
  import type { RewriteRecord } from '@/types/resumeMatcher'

  defineOptions({ name: 'ResumeMatcherRecords' })

  const router = useRouter()
  const store = useResumeMatcherStore()
  const { rewriteRecords } = storeToRefs(store)

  // 详情弹窗
  const detailVisible = ref(false)
  // 补填公司弹窗
  const companyVisible = ref(false)
  // 当前操作的记录
  const activeRecord = ref<RewriteRecord | null>(null)
  // 公司名输入
  const companyInput = ref('')

  // 格式化时间戳为 yyyy-MM-dd HH:mm
  function formatTime(ts: number): string {
    const d = new Date(ts)
    const pad = (n: number): string => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
  }

  // 打开详情
  function openDetail(rec: RewriteRecord): void {
    activeRecord.value = rec
    detailVisible.value = true
  }

  // 打开补填公司弹窗
  function openCompanyEdit(rec: RewriteRecord): void {
    activeRecord.value = rec
    companyInput.value = rec.company
    companyVisible.value = true
  }

  // 确认补填公司
  function confirmCompany(): void {
    if (activeRecord.value) {
      store.updateRecordCompany(activeRecord.value.id, companyInput.value)
      const saved = companyInput.value.trim()
      ElMessage.success(saved ? `公司已更新为「${saved}」` : '已清空公司名')
    }
    companyVisible.value = false
  }

  // 重新载入到预览页
  async function handleLoad(rec: RewriteRecord): Promise<void> {
    try {
      await ElMessageBox.confirm('重新载入会覆盖当前的改写结果，是否继续？', '确认载入', {
        type: 'warning',
        confirmButtonText: '载入',
        cancelButtonText: '取消'
      })
      const ok = store.loadRewriteRecord(rec.id)
      if (ok) {
        ElMessage.success('已载入，前往预览查看')
        router.push('/resume-matcher/preview')
      } else {
        ElMessage.error('记录不存在，载入失败')
      }
    } catch {
      // 用户取消，无需处理
    }
  }

  // 删除单条
  async function handleRemove(rec: RewriteRecord): Promise<void> {
    try {
      await ElMessageBox.confirm('确认删除这条改写记录？删除后不可恢复。', '确认删除', {
        type: 'warning',
        confirmButtonText: '删除',
        cancelButtonText: '取消'
      })
      store.removeRewriteRecord(rec.id)
      ElMessage.success('已删除')
    } catch {
      // 用户取消，无需处理
    }
  }

  // 清空全部
  async function handleClearAll(): Promise<void> {
    try {
      await ElMessageBox.confirm('确认清空全部改写记录？此操作不可恢复。', '确认清空', {
        type: 'warning',
        confirmButtonText: '清空',
        cancelButtonText: '取消'
      })
      store.clearRewriteRecords()
      ElMessage.success('已清空全部记录')
    } catch {
      // 用户取消，无需处理
    }
  }
</script>

<style scoped lang="scss">
  .resume-records {
    height: 100%;
    display: flex;
    flex-direction: column;
    gap: 16px;

    .records-bar {
      flex-shrink: 0;
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 16px 20px;
      }

      .bar-row {
        display: flex;
        gap: 12px;
        align-items: center;
        justify-content: space-between;
      }

      .bar-info {
        display: flex;
        align-items: baseline;
        gap: 10px;

        .bar-title {
          font-size: 16px;
          font-weight: 600;
          color: var(--el-text-color-primary);
        }

        .bar-count {
          font-size: 13px;
          color: var(--el-text-color-secondary);
        }
      }

      .bar-tip {
        margin-top: 8px;
        font-size: 13px;
        color: var(--el-text-color-secondary);
      }
    }

    .records-scrollbar {
      flex: 1;
      overflow: hidden;

      :deep(.el-scrollbar__view) {
        padding-bottom: 20px;
      }
    }

    .record-list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .record-item {
      border: none !important;
      box-shadow: none !important;
      border-radius: 12px;

      :deep(.el-card__body) {
        padding: 16px 20px;
        display: flex;
        align-items: center;
        gap: 16px;
      }

      .record-main {
        flex: 1;
        min-width: 0;
      }

      .record-head {
        display: flex;
        align-items: center;
        gap: 10px;

        .record-job {
          font-size: 15px;
          font-weight: 600;
          color: var(--el-text-color-primary);
        }
      }

      .record-meta {
        margin-top: 8px;
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        font-size: 13px;
        color: var(--el-text-color-secondary);

        .meta-company {
          display: flex;
          align-items: center;
          gap: 4px;
        }
      }

      .record-actions {
        flex-shrink: 0;
        display: flex;
        gap: 12px;
        align-items: center;
        margin-left: auto;
      }
    }

    .empty-block {
      margin: auto;
    }

    // 详情弹窗
    .detail-body {
      .detail-row {
        display: flex;
        gap: 12px;
        margin-bottom: 12px;
        font-size: 14px;

        .detail-label {
          flex-shrink: 0;
          width: 80px;
          color: var(--el-text-color-secondary);
        }

        .detail-value {
          color: var(--el-text-color-primary);
        }
      }

      .detail-block {
        margin-bottom: 12px;

        .detail-label {
          display: block;
          margin-bottom: 8px;
          font-size: 14px;
          color: var(--el-text-color-secondary);
        }
      }

      .detail-tags {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;

        .detail-tag {
          margin: 0;
        }
      }

      .detail-jd {
        margin: 0;
        max-height: 200px;
        overflow-y: auto;
        padding: 12px;
        font-size: 13px;
        line-height: 1.7;
        white-space: pre-wrap;
        color: var(--el-text-color-regular);
        background: var(--el-fill-color-light);
        border-radius: 8px;
      }
    }
  }
</style>
