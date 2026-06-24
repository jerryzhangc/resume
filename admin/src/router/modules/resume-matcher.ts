import { AppRouteRecord } from '@/types/router'

/**
 * 简历智能匹配工具路由
 *
 * 子路由统一使用单段路径（如 analyze/rewrite），确保左侧菜单能正确识别为
 * 父菜单的直接子项并渲染（菜单树构建仅收录单段相对路径的子路由）。
 */
export const resumeMatcherRoutes: AppRouteRecord = {
  path: '/resume-matcher',
  name: 'ResumeMatcher',
  component: () => import('@/views/index/index.vue'),
  meta: {
    title: 'menus.resumeMatcher.title',
    icon: 'Document',
    isFirstLevel: true
  },
  children: [
    {
      path: '',
      name: 'ResumeMatcherIndex',
      component: () => import('@/views/resume-matcher/jd/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.title',
        keepAlive: true,
        isHide: true
      }
    },
    {
      path: 'base',
      name: 'ResumeMatcherBase',
      component: () => import('@/views/resume-matcher/base/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.base',
        icon: 'User',
        keepAlive: true
      }
    },
    {
      path: 'analyze',
      name: 'ResumeMatcherJd',
      component: () => import('@/views/resume-matcher/jd/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.jd',
        icon: 'EditPen',
        keepAlive: true
      }
    },
    {
      path: 'rewrite',
      name: 'ResumeMatcherRewrite',
      component: () => import('@/views/resume-matcher/match/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.match',
        icon: 'MagicStick',
        keepAlive: true
      }
    },
    {
      path: 'preview',
      name: 'ResumeMatcherPreview',
      component: () => import('@/views/resume-matcher/preview/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.preview',
        icon: 'View',
        keepAlive: true
      }
    },
    {
      path: 'export',
      name: 'ResumeMatcherExport',
      component: () => import('@/views/resume-matcher/export/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.export',
        icon: 'Download',
        keepAlive: true
      }
    },
    {
      path: 'records',
      name: 'ResumeMatcherRecords',
      component: () => import('@/views/resume-matcher/records/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.records',
        icon: 'Files',
        keepAlive: true
      }
    },
    {
      path: 'settings',
      name: 'ResumeMatcherSettings',
      component: () => import('@/views/resume-matcher/settings/index.vue'),
      meta: {
        title: 'menus.resumeMatcher.settings',
        icon: 'Setting',
        keepAlive: true
      }
    }
  ]
}
