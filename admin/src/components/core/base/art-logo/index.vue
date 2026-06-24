<!-- 系统 logo：简历 + AI 智能化主题（内联 SVG，矢量可缩放，跟随主题主色） -->
<template>
  <div class="art-logo" :style="boxStyle">
    <!-- 简历卡片为主体，右上角 AI 智能火花节点点缀 -->
    <svg
      viewBox="0 0 48 48"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      focusable="false"
    >
      <!-- 简历卡片底 -->
      <rect x="8" y="5" width="26" height="38" rx="5" fill="var(--el-color-primary)" />
      <!-- 卡片高光（左侧浅色块，增加层次） -->
      <rect x="8" y="5" width="9" height="38" rx="5" fill="#fff" fill-opacity="0.16" />
      <!-- 头像圆点 -->
      <circle cx="15" cy="14" r="3" fill="#fff" />
      <!-- 简历文本行 -->
      <rect x="21" y="11" width="9" height="2.2" rx="1.1" fill="#fff" fill-opacity="0.9" />
      <rect x="21" y="16" width="6" height="2.2" rx="1.1" fill="#fff" fill-opacity="0.7" />
      <rect x="12" y="23" width="18" height="2.2" rx="1.1" fill="#fff" fill-opacity="0.85" />
      <rect x="12" y="28" width="18" height="2.2" rx="1.1" fill="#fff" fill-opacity="0.7" />
      <rect x="12" y="33" width="12" height="2.2" rx="1.1" fill="#fff" fill-opacity="0.55" />
      <!-- AI 智能节点：右下角神经网络/火花，象征智能化 -->
      <g>
        <circle cx="36" cy="34" r="8" fill="var(--el-color-primary)" />
        <circle cx="36" cy="34" r="8" fill="#fff" fill-opacity="0.12" />
        <!-- 四角星火花 -->
        <path d="M36 29.5l1.3 3.2 3.2 1.3-3.2 1.3-1.3 3.2-1.3-3.2-3.2-1.3 3.2-1.3z" fill="#fff" />
        <!-- 小卫星点 -->
        <circle cx="41" cy="29" r="1.3" fill="#fff" fill-opacity="0.85" />
      </g>
    </svg>
  </div>
</template>

<script setup lang="ts">
  defineOptions({ name: 'ArtLogo' })

  interface Props {
    /** logo 大小 */
    size?: number | string
  }

  const props = withDefaults(defineProps<Props>(), {
    size: 36
  })

  // 宽高一致，保持正方形比例
  const boxStyle = computed(() => ({
    width: `${props.size}px`,
    height: `${props.size}px`
  }))
</script>

<style lang="scss" scoped>
  .art-logo {
    display: flex;
    align-items: center;
    justify-content: center;

    svg {
      width: 100%;
      height: 100%;
    }
  }
</style>
