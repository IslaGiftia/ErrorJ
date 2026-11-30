import { defineConfig } from 'vitepress'
import data from './standards.mjs'

// GitHub Pages 部署在子路径（https://<user>.github.io/<repo>/）时，
// 由 CI 传入 KB_BASE=/<repo>/；本地运行保持 '/'。
const rawBase = process.env.KB_BASE || '/'
const base = rawBase.endsWith('/') ? rawBase : rawBase + '/'

const sidebar = [
  {
    text: '开始使用',
    items: [
      { text: '使用说明', link: '/guide/' },
      { text: '标准总览', link: '/standards/' }
    ]
  },
  ...data.groups,
  {
    text: '其他',
    items: [
      { text: '勘误与使用注意', link: '/errata' },
      { text: '关于本知识库', link: '/about' }
    ]
  }
]

export default defineConfig({
  lang: 'zh-CN',
  title: '标准知识库',
  description: '企业标准参考标准知识库：GB/T 2423 环境试验、抽样检验、包装标志等 12 份标准全文检索。',
  base,
  cleanUrls: true,
  lastUpdated: false,
  head: [
    ['link', { rel: 'icon', type: 'image/svg+xml', href: `${base}logo.svg` }],
    ['meta', { name: 'theme-color', content: '#3451b2' }]
  ],

  markdown: {
    image: { lazyLoading: true },
    lineNumbers: false
  },

  themeConfig: {
    logo: '/logo.svg',
    siteTitle: '标准知识库',

    nav: [
      { text: '首页', link: '/' },
      { text: '使用说明', link: '/guide/' },
      { text: '标准总览', link: '/standards/' },
      { text: '勘误', link: '/errata' },
      { text: '关于', link: '/about' }
    ],

    sidebar,

    outline: { level: [2, 3], label: '本页目录' },

    docFooter: { prev: '上一篇', next: '下一篇' },
    returnToTopLabel: '回到顶部',
    sidebarMenuLabel: '标准目录',
    darkModeSwitchLabel: '外观',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    externalLinkIcon: true,

    footer: {
      message: '内容来源于标准影印件，仅供内部技术参考；正式引用请以标准正式出版物为准。',
      copyright: '企业标准参考标准知识库'
    },

    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索标准内容', buttonAriaLabel: '搜索标准内容' },
          modal: {
            displayDetails: '显示详细列表',
            resetButtonTitle: '清除查询条件',
            backButtonTitle: '返回',
            noResultsText: '没有找到相关内容，试试更短的关键词',
            footer: {
              selectText: '选择',
              selectKeyAriaLabel: '回车',
              navigateText: '切换',
              navigateUpKeyAriaLabel: '上箭头',
              navigateDownKeyAriaLabel: '下箭头',
              closeText: '关闭',
              closeKeyAriaLabel: 'Esc'
            }
          }
        }
      }
    }
  }
})
